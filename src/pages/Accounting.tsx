import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format, endOfMonth, addMonths, addDays, startOfMonth, isBefore, isSameMonth } from "date-fns";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";
import { useHireQuotations } from "@/hooks/useHireQuotations";
import { useMaintenanceLogs } from "@/hooks/useMaintenanceLogs";
import { useScaffolds } from "@/hooks/useScaffolds";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Printer, CalendarDays, DollarSign, Users, Search, ClipboardList } from "lucide-react";
import { generateHireQuotationReportPDF, HireQuotationReportData } from "@/lib/pdfGenerator";
import { asDateOrToday, formatReportDate, formatReportDateTime, resolveDispatchDateFromHistoryPayload, toIsoDateOrToday } from "@/lib/accountingDates";
import { getEquipmentTargetWeeklyRate } from "@/lib/equipmentTargetWeeklyRates";

const currency = new Intl.NumberFormat("en-KE", {
  style: "currency",
  currency: "KES",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const resolveDispatchDateFromHistory = (
  deliveryHistoryPayload: unknown,
  quotationId: string,
  quotationNumber?: string | null
) => {
  const persistedDispatchDate = resolveDispatchDateFromHistoryPayload(deliveryHistoryPayload);
  if (persistedDispatchDate) return persistedDispatchDate;

  if (typeof window === "undefined") return null;

  const keys = [
    `hire-delivery-history:${quotationId}`,
    quotationNumber ? `hire-delivery-history:${quotationNumber}` : null,
  ].filter(Boolean) as string[];

  for (const key of keys) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;

      const parsed = JSON.parse(raw);
      const resolvedDate = resolveDispatchDateFromHistoryPayload(parsed);
      if (resolvedDate) return resolvedDate;
    } catch {
      // Ignore invalid localStorage payloads and continue to the next key.
    }
  }

  return null;
};

const COMPANY_NAME = "OTNO Access Solutions";
const COMPANY_ADDRESS = "P.O.BOX 142-00502 Nairobi Karen";
const COMPANY_LOCATION = "Embakasi, Old North Airport Rd";
const COMPANY_WEBSITE = "otno.ke";
const COMPANY_EMAIL = "info@otno.ke";

const deriveInvoiceNumber = (quotationNumber: string, fallbackSequence: number) => {
  const quotedSequence = Number.parseInt(quotationNumber.replace(/\D/g, ""), 10);
  if (Number.isFinite(quotedSequence) && quotedSequence >= 1000) {
    return `INV-${String(quotedSequence - 1000).padStart(4, "0")}`;
  }
  return `INV-${String(fallbackSequence).padStart(4, "0")}`;
};

/** Returns the exact number of billable DAYS (not weeks). */
/**
 * Billing starts the day AFTER dispatch.
 * e.g. dispatched 12 Mar → first billable day is 13 Mar (day 1), week 1 ends 19 Mar.
 * On the dispatch day itself, 0 days are billed.
 */
const calculateBillableDays = (dispatchDateValue: string, billingDate: Date) => {
  const dispatchDate = asDateOrToday(dispatchDateValue);
  const elapsedDays = differenceInCalendarDays(billingDate, dispatchDate);
  // elapsedDays == 0 on dispatch day (0 billable), == 1 the next day (1 billable day), etc.
  return Math.max(elapsedDays, 0);
};

/** Fractional weeks (days / 7) used for billing calculations. */
const billableDaysToWeeks = (days: number) => days / 7;

/** Bills each calendar day as a fraction of that month’s selected rate. */
const calculateMonthlyBillingUnits = (startExclusive: string | Date, endInclusive: string | Date) => {
  const toUtcDay = (value: string | Date) => {
    const date = value instanceof Date ? value : asDateOrToday(value);
    return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  };
  const cursor = toUtcDay(startExclusive);
  const end = toUtcDay(endInclusive);
  cursor.setUTCDate(cursor.getUTCDate() + 1);
  let units = 0;
  while (cursor <= end) {
    const daysInMonth = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
    units += 1 / daysInMonth;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return units;
};

const formatMonthlyUnitsLabel = (units: number) => {
  if (units <= 0) return "0 months";
  const rounded = Math.round(units);
  if (Math.abs(units - rounded) < 0.0001) return `${rounded} month${rounded === 1 ? "" : "s"}`;
  return `${units.toFixed(2)} months`;
};

/** Human-readable label: "2 weeks 4 days", "1 week", "3 days", etc. */
const formatWeeksDaysLabel = (days: number) => {
  const fullWeeks = Math.floor(days / 7);
  const remainderDays = days % 7;
  const weekPart = fullWeeks > 0 ? `${fullWeeks} week${fullWeeks !== 1 ? "s" : ""}` : "";
  const dayPart = remainderDays > 0 ? `${remainderDays} day${remainderDays !== 1 ? "s" : ""}` : "";
  if (weekPart && dayPart) return `${weekPart} ${dayPart}`;
  return weekPart || dayPart || "1 day";
};

const calculateMonthlyInvoiceWeeks = (periodStart: Date, periodEnd: Date, isFirstBillingMonth: boolean) => {
  if (!isFirstBillingMonth) return 4;

  const elapsedDays = differenceInCalendarDays(periodEnd, periodStart) + 1;
  return Math.max(Math.floor(elapsedDays / 7), 0);
};

const escapeHtml = (value: string) =>
  value.split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;").split('"').join("&quot;").split("'").join("&#39;");

const renderAccountingReportHeader = ({
  documentTitle,
  documentNumber,
  documentDate,
  client,
  site,
  siteAddress,
  contactName,
  contactPhone,
  createdBy,
  extraRows = "",
  showBrandSubtitle = true,
}: {
  documentTitle: string;
  documentNumber: string;
  documentDate: string;
  client: string;
  site: string;
  siteAddress: string;
  contactName: string;
  contactPhone: string;
  createdBy: string;
  extraRows?: string;
  showBrandSubtitle?: boolean;
}) => `
  <div class="print-header">
    <div class="header-grid">
      <div class="left-block">
        <div class="brand-top">
          <img src="${window.location.origin}/otn-logo-red.png" alt="Logo" class="logo"/>
          <div>
            <div class="brand-title">${COMPANY_NAME}</div>
            ${showBrandSubtitle ? '<div class="brand-subtitle">A Division of OTNO Access Group</div>' : ""}
          </div>
        </div>
        <div class="panel client-panel" style="border-width:0.5px;border-color:#aaa;">
          <h3 style="font-size:14px;margin-bottom:6px;border-bottom:none;padding-bottom:0;">${escapeHtml(client)}</h3>
          <div class="client-address" style="font-size:9px;">${escapeHtml(siteAddress || "-")}</div>
          <div class="spacer"></div>
          <div class="row"><span class="lbl">Contact</span><span class="sep">:</span><span class="val">${escapeHtml(contactName || "-")}</span></div>
          <div class="row"><span class="lbl">Cell No</span><span class="sep">:</span><span class="val">${escapeHtml(contactPhone || "-")}</span></div>
          <div style="margin-top:8px;padding-top:6px;border-top:1px solid #e5e7eb;">
            <div style="font-size:8px;font-weight:800;text-transform:uppercase;color:#6b7280;margin-bottom:4px;">Site Details</div>
            <div class="row"><span class="lbl">Site Name</span><span class="sep">:</span><span class="val">${escapeHtml(site || "-")}</span></div>
            <div class="row"><span class="lbl">Site Address</span><span class="sep">:</span><span class="val">${escapeHtml(siteAddress || "-")}</span></div>
            <div class="row"><span class="lbl">Contact</span><span class="sep">:</span><span class="val">${escapeHtml(contactName || "-")}</span></div>
            <div class="row"><span class="lbl">Cell No</span><span class="sep">:</span><span class="val">${escapeHtml(contactPhone || "-")}</span></div>
          </div>
        </div>
      </div>
      <div class="right-block">
        <h1>${escapeHtml(documentTitle)}</h1>
        <div class="panel">
          <h3>Document Details</h3>
          <div class="row"><span class="lbl">Document No</span><span class="sep">:</span><span class="val">${escapeHtml(documentNumber)}</span></div>
          <div class="row"><span class="lbl">Document Type</span><span class="sep">:</span><span class="val">${escapeHtml(documentTitle)}</span></div>
          <div class="row"><span class="lbl">Document Date</span><span class="sep">:</span><span class="val">${escapeHtml(formatReportDate(documentDate))}</span></div>
          <div class="row"><span class="lbl">Printed</span><span class="sep">:</span><span class="val">${formatReportDateTime(new Date())}</span></div>
          ${extraRows}
        </div>
        <div class="panel">
          <h3>Company Details</h3>
          <div class="row"><span class="lbl">Company</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_NAME)}</span></div>
          <div class="row"><span class="lbl">Address</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_ADDRESS)}</span></div>
          <div class="row"><span class="lbl">Location</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_LOCATION)}</span></div>
          <div class="row"><span class="lbl">Website</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_WEBSITE)}</span></div>
          <div class="row"><span class="lbl">Email</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_EMAIL)}</span></div>
          <div class="row"><span class="lbl">Prepared By</span><span class="sep">:</span><span class="val">${escapeHtml(createdBy || "-")}</span></div>
        </div>
      </div>
    </div>
  </div>
`;

type HireLineBreakdown = {
  partNumber: string;
  item: string;
  quantity: number;
  weeklyRate: number;
  discountRate: number;
  effectiveWeeklyRate: number;
  billingFrequency: "weekly" | "monthly";
  monthlyRate: number;
  effectiveMonthlyRate: number;
  monthlyUnits: number;
  monthlyUnitsLabel: string;
  /** Fractional weeks (days / 7) used for amount calculation */
  weeks: number;
  /** Display label e.g. "2 weeks 4 days" */
  weeksLabel: string;
  lineTotal: number;
  /** True when this quantity has already been returned — billing has stopped, excluded from totals */
  isReturned?: boolean;
  /** ISO date the quantity was returned (only for returned rows) */
  returnDate?: string;
};

type PolicyLineBreakdown = {
  partNumber: string;
  item: string;
  condition: "dirty" | "damaged" | "scrap";
  quantity: number;
  basePrice: number;
  multiplierLabel: string;
  lineTotal: number;
};

type DeliveryHistorySiteRecord = {
  siteNumber?: string;
};

/** Billing data for a single dispatch batch */
type DispatchBatch = {
  batchNumber: number;
  deliveryNoteNumber: string;
  dispatchDate: string;
  hireDays: number;
  hireWeeks: number;
  hireWeeksLabel: string;
  lines: HireLineBreakdown[];
  /** Billable total for items still on hire only (returned items excluded) */
  batchHireTotal: number;
  /** Reference amount for already-returned items in this batch (not billed) */
  batchReturnedReference?: number;
};

type ClientInvoice = {
  id: string;
  invoiceNumber: string;
  quotationNumber: string;
  accountNumber: string;
  client: string;
  site: string;
  siteAddress: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  dispatchDate: string;
  /** Total billable days */
  hireDays: number;
  /** Fractional weeks (hireDays / 7) */
  hireWeeks: number;
  /** Human label e.g. "2 weeks 4 days" */
  hireWeeksLabel: string;
  hireTotal: number;
  policyTotal: number;
  grandTotal: number;
  hireBreakdown: HireLineBreakdown[];
  policyBreakdown: PolicyLineBreakdown[];
  createdBy: string;
  createdDate: string;
  workflowStatus: string;
  /** Per-batch billing breakdown for multi-dispatch invoices */
  dispatchBatches: DispatchBatch[];
};

const renderTaxInvoiceHeader = (invoice: ClientInvoice, billingDateStr: string) => {
  const hasBatches = invoice.dispatchBatches.length > 1;
  const dispatchDateRow = hasBatches
    ? invoice.dispatchBatches.map(b =>
        `<div class="row"><span class="lbl">Batch ${b.batchNumber} Dispatch</span><span class="sep">:</span><span class="val">${escapeHtml(formatReportDate(b.dispatchDate))} — ${escapeHtml(b.hireWeeksLabel)}</span></div>`
      ).join("")
    : `<div class="row"><span class="lbl">Dispatch Date</span><span class="sep">:</span><span class="val">${escapeHtml(formatReportDate(invoice.dispatchDate))}</span></div>
       <div class="row"><span class="lbl">Hire Period</span><span class="sep">:</span><span class="val">${escapeHtml(invoice.hireWeeksLabel)} (${invoice.hireDays} days)</span></div>`;

  return renderAccountingReportHeader({
    documentTitle: "Tax Invoice",
    documentNumber: invoice.invoiceNumber,
    documentDate: billingDateStr,
    client: invoice.client,
    site: invoice.site,
    siteAddress: invoice.siteAddress || "-",
    contactName: invoice.contactName || "-",
    contactPhone: invoice.contactPhone || "-",
    createdBy: invoice.createdBy,
    showBrandSubtitle: false,
    extraRows: `
      <div class="row"><span class="lbl">Quotation No</span><span class="sep">:</span><span class="val">${escapeHtml(invoice.quotationNumber)}</span></div>
      ${dispatchDateRow}
    `,
  });
};

const openInvoicePrint = (invoice: ClientInvoice, billingDateStr: string) => {
  const win = window.open("", "_blank");
  if (!win) { alert("Please allow popups to print invoices"); return; }

  // ── Build hire section: per-batch if multiple dispatches, flat if single ──
  const hasBatches = invoice.dispatchBatches.length > 0;

  const hireSection = hasBatches
    ? invoice.dispatchBatches.map((batch, bi) => {
        const onHireLines = batch.lines.filter(l => !l.isReturned);
        const returnedLines = batch.lines.filter(l => l.isReturned);

        const batchRows = onHireLines.length > 0
          ? onHireLines.map(l => `
            <tr>
              <td>${escapeHtml(l.partNumber)}</td>
              <td>${escapeHtml(l.item)}</td>
              <td class="r">${l.quantity}</td>
              <td class="r">${escapeHtml(l.billingFrequency === "monthly" ? l.monthlyUnitsLabel : l.weeksLabel)}</td>
              <td class="r">${currency.format(l.billingFrequency === "monthly" ? l.monthlyRate : l.weeklyRate)} / ${l.billingFrequency === "monthly" ? "month" : "week"}</td>
              <td class="r">${l.discountRate}%</td>
              <td class="r">${currency.format(l.billingFrequency === "monthly" ? l.effectiveMonthlyRate : l.effectiveWeeklyRate)} / ${l.billingFrequency === "monthly" ? "month" : "week"}</td>
              <td class="r">${currency.format(l.lineTotal)}</td>
            </tr>`).join("")
          : `<tr><td colspan="8" class="c">No items still on site for this batch.</td></tr>`;

        const returnedBlock = returnedLines.length > 0
          ? `
            <div style="margin-top:6px;page-break-inside:avoid;break-inside:avoid;">
              <div style="font-size:9px;font-weight:800;text-transform:uppercase;color:#7a2e2e;margin-bottom:2px;">
                Returned Equipment — Billed Up To Return Date
              </div>
              <table style="page-break-inside:avoid;break-inside:avoid;">
                <thead><tr>
                  <th>Part No</th><th>Description</th><th class="r">Qty Returned</th><th class="r">Return Date</th><th class="r">Period</th><th class="r">Selected Rate (KES)</th><th class="r">Discount</th><th class="r">Net Rate (KES)</th><th class="r">Amount (KES)</th>
                </tr></thead>
                <tbody>
                  ${returnedLines.map(l => `
                    <tr>
                      <td>${escapeHtml(l.partNumber)}</td>
                      <td>${escapeHtml(l.item)}</td>
                      <td class="r">${l.quantity}</td>
                      <td class="r">${escapeHtml(l.returnDate ? formatReportDate(l.returnDate) : "-")}</td>
                      <td class="r">${escapeHtml(l.billingFrequency === "monthly" ? l.monthlyUnitsLabel : l.weeksLabel)}</td>
                      <td class="r">${currency.format(l.billingFrequency === "monthly" ? l.monthlyRate : l.weeklyRate)} / ${l.billingFrequency === "monthly" ? "month" : "week"}</td>
                      <td class="r">${l.discountRate}%</td>
                      <td class="r">${currency.format(l.billingFrequency === "monthly" ? l.effectiveMonthlyRate : l.effectiveWeeklyRate)} / ${l.billingFrequency === "monthly" ? "month" : "week"}</td>
                      <td class="r">${currency.format(l.lineTotal)}</td>
                    </tr>`).join("")}
                </tbody>
                <tfoot>
                  <tr style="background:#fdf5f5;">
                    <td colspan="8" style="text-align:right;font-weight:700;font-size:8.5px;">Returned items subtotal (billed to return date)</td>
                    <td class="r" style="font-weight:700;">${currency.format(returnedLines.reduce((s, l) => s + l.lineTotal, 0))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>`
          : "";

        return `
          <div style="margin-bottom:10px;page-break-inside:avoid;break-inside:avoid;">
            <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:3px;page-break-after:avoid;break-after:avoid;">
              <span style="font-size:10px;font-weight:800;text-transform:uppercase;border-bottom:1px solid #ccc;padding-bottom:2px;flex:1;">
                Batch ${batch.batchNumber} — ${escapeHtml(batch.deliveryNoteNumber)}
              </span>
              <span style="font-size:8.5px;color:#555;">
                Dispatch: ${escapeHtml(formatReportDate(batch.dispatchDate))} &nbsp;|&nbsp; Period: ${escapeHtml(batch.hireWeeksLabel)} (${batch.hireDays} days)
              </span>
            </div>
            <div style="font-size:9px;font-weight:800;text-transform:uppercase;color:#166534;margin-bottom:2px;">
              Equipment On Hire — Currently Billing
            </div>
            <table style="page-break-inside:avoid;break-inside:avoid;">
              <thead><tr>
                <th>Part No</th><th>Description</th><th class="r">Qty</th><th class="r">Period</th><th class="r">Selected Rate (KES)</th><th class="r">Discount</th><th class="r">Net Rate (KES)</th><th class="r">Amount (KES)</th>
              </tr></thead>
              <tbody>${batchRows}</tbody>
              <tfoot>
                <tr style="background:#f9fafb;">
                  <td colspan="7" style="text-align:right;font-weight:700;font-size:8.5px;">Batch ${batch.batchNumber} Subtotal (on hire)</td>
                  <td class="r" style="font-weight:700;">${currency.format(onHireLines.reduce((s, l) => s + l.lineTotal, 0))}</td>
                </tr>
              </tfoot>
            </table>
            ${returnedBlock}
            <div style="margin-top:3px;padding:3px 6px;background:#f3f4f6;border:1px solid #ddd;display:flex;justify-content:space-between;font-size:8.5px;font-weight:800;">
              <span>Batch ${batch.batchNumber} Total</span>
              <span>${currency.format(batch.batchHireTotal)}</span>
            </div>
          </div>`;
      }).join("") +
      `<div style="margin-top:4px;padding:4px 8px;background:#f3f4f6;border:1px solid #ddd;border-radius:4px;display:flex;justify-content:space-between;font-size:9px;font-weight:800;">
        <span>Total Hire Charges (All Batches)</span>
        <span>${currency.format(invoice.hireTotal)}</span>
      </div>`
    : (invoice.hireBreakdown.length > 0
        ? `<table>
            <thead><tr>
              <th>Part No</th><th>Description</th><th class="r">Qty</th><th class="r">Period</th><th class="r">Selected Rate (KES)</th><th class="r">Discount</th><th class="r">Net Rate (KES)</th><th class="r">Amount (KES)</th>
            </tr></thead>
            <tbody>
              ${invoice.hireBreakdown.map(l => `
                <tr>
                  <td>${escapeHtml(l.partNumber)}</td>
                  <td>${escapeHtml(l.item)}</td>
                  <td class="r">${l.quantity}</td>
                  <td class="r">${escapeHtml(l.billingFrequency === "monthly" ? l.monthlyUnitsLabel : l.weeksLabel)}</td>
                  <td class="r">${currency.format(l.billingFrequency === "monthly" ? l.monthlyRate : l.weeklyRate)} / ${l.billingFrequency === "monthly" ? "month" : "week"}</td>
                  <td class="r">${l.discountRate}%</td>
                  <td class="r">${currency.format(l.billingFrequency === "monthly" ? l.effectiveMonthlyRate : l.effectiveWeeklyRate)} / ${l.billingFrequency === "monthly" ? "month" : "week"}</td>
                  <td class="r">${currency.format(l.lineTotal)}</td>
                </tr>`).join("")}
            </tbody>
          </table>`
        : `<table><thead><tr><th colspan="8">No hire items.</th></tr></thead></table>`);

  const policyRows = invoice.policyBreakdown.length > 0
    ? invoice.policyBreakdown.map(l => `
      <tr>
        <td>${escapeHtml(l.partNumber)}</td>
        <td>${escapeHtml(l.item)}</td>
        <td class="cap">${escapeHtml(l.condition)}</td>
        <td class="r">${l.quantity}</td>
        <td class="r">${currency.format(l.basePrice)}</td>
        <td>${escapeHtml(l.multiplierLabel)}</td>
        <td class="r">${currency.format(l.lineTotal)}</td>
      </tr>`).join("")
    : `<tr><td colspan="7" class="c">No return-policy charges.</td></tr>`;

  const vatRate = 0.16;
  const subtotalBeforeVat = invoice.grandTotal;
  const vatAmount = subtotalBeforeVat * vatRate;
  const totalWithVat = subtotalBeforeVat + vatAmount;

  const hireItemCount = hasBatches
    ? invoice.dispatchBatches.reduce((n, b) => n + b.lines.length, 0)
    : invoice.hireBreakdown.length;
  const isSinglePage = hireItemCount <= 6;

  const summaryAndPolicyBlock = `
        <div style="margin-top:12px;page-break-inside:avoid;break-inside:avoid;">
          <div class="sum">
            <div class="sum-row"><span>A. Hire Charges</span><strong>${currency.format(invoice.hireTotal)}</strong></div>
            <div class="sum-row"><span>B. Return Policy Charges</span><strong>${currency.format(invoice.policyTotal)}</strong></div>
            <div class="sum-row"><span>Subtotal</span><strong>${currency.format(subtotalBeforeVat)}</strong></div>
            <div class="sum-row"><span>VAT (16%)</span><strong>${currency.format(vatAmount)}</strong></div>
            <div class="sum-row total"><span>TOTAL DUE</span><span>${currency.format(totalWithVat)}</span></div>
          </div>

          <div class="policy-box">
            <h4>Return Condition Billing Policy</h4>
            <ul>
              <li><strong>Dirty Equipment:</strong> Charged at 2× the list hire price of the item.</li>
              <li><strong>Damaged Equipment:</strong> Charged at 4× the list hire price of the item.</li>
              <li><strong>Scrap Equipment:</strong> Charged at the selling price (unit price) of the item.</li>
            </ul>
          </div>

          <p class="ft">Invoice date: ${escapeHtml(billingDateStr)}. ${COMPANY_NAME}. All amounts in Kenya Shillings (KES).</p>
        </div>`;

  const returnConditionTable = `
        <h2>B. Return Condition Charges</h2>
        <table>
          <thead><tr>
            <th>Part No</th><th>Description</th><th>Condition</th><th class="r">Qty</th>
            <th class="r">Base Price</th><th>Policy</th><th class="r">Amount (KES)</th>
          </tr></thead>
          <tbody>${policyRows}</tbody>
        </table>`;

  const html = `<!doctype html><html><head>
    <title>Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
    <style>
      *{margin:0;padding:0;box-sizing:border-box;}
      body{font-family:Arial,sans-serif;color:#111;font-size:9.5px;line-height:1.3;padding:12px;}
      h1{margin:0 0 4px;font-size:32px;line-height:1.1}
      h2{margin:10px 0 5px;font-size:11px;border-bottom:1px solid #ccc;padding-bottom:3px;text-transform:uppercase;font-weight:800;}
      .header-grid{display:grid;grid-template-columns:1.1fr 1fr;gap:16px;align-items:start;margin-bottom:14px}
      .left-block{padding:8px 4px;display:grid;gap:10px}
      .right-block{display:grid;gap:8px}
      .brand-top{display:flex;align-items:center;gap:12px;margin-bottom:8px}
      .logo{width:176px;height:auto}
      .brand-title{font-size:18px;font-weight:800;line-height:1.15;color:#111827}
      .brand-subtitle{font-size:11px;color:#4b5563;margin-top:2px}
      .panel{border:1px solid #111827;border-radius:6px;padding:8px}
      .panel h3{margin:0 0 6px;font-size:12px;border-bottom:1px solid #e5e7eb;padding-bottom:4px;text-transform:uppercase}
      .client-panel h3{font-size:20px;border-bottom:none;padding-bottom:0;margin-bottom:8px}
      .client-address{white-space:pre-line;min-height:42px}
      .spacer{height:16px}
      .row{display:flex;align-items:flex-start;margin-bottom:3px}.lbl{width:112px;font-weight:700;color:#374151}.sep{width:10px;color:#6b7280}.val{flex:1}
      table{width:100%;border-collapse:collapse;}
      th,td{border:1px solid #ddd;padding:4px 6px;text-align:left;font-size:8.5px;vertical-align:top;}
      th{background:#f5f5f5;font-weight:800;text-transform:uppercase;letter-spacing:0.2px;}
      .r{text-align:right}.c{text-align:center}.cap{text-transform:capitalize}
      .sum{max-width:340px;margin:10px 0 0 auto;border:1px solid #ccc;border-radius:4px;padding:8px;}
      .sum-row{display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid #eee;font-size:9px;}
      .sum-row.total{font-weight:700;border-top:2px solid #333;border-bottom:none;margin-top:4px;padding-top:6px;font-size:11px;}
      .ft{margin-top:8px;font-size:9px;color:#555;}
      .policy-box{border:1px solid #333;border-radius:6px;padding:8px;margin-top:10px;background:#fcfcfc;}
      .policy-box h4{margin:0 0 5px;font-size:9px;text-transform:uppercase;font-weight:800;}
      .policy-box ul{margin:0;padding-left:14px;font-size:8.5px;}.policy-box li{margin-bottom:3px;}
      .print-bar{position:sticky;top:0;z-index:999;display:flex;justify-content:flex-end;padding:8px 12px;background:rgba(255,255,255,.96);border-bottom:1px solid #ddd;margin:-12px -12px 8px -12px;}
      .print-btn{border:1px solid #333;border-radius:6px;background:#111;color:#fff;padding:6px 12px;font-size:11px;font-weight:600;cursor:pointer;}
      /* Branded yellow footer */
      .branded-footer{margin-top:auto;}
      .footer-brand{background:#facc15;color:#1f2937;font-weight:700;display:flex;justify-content:space-between;align-items:center;padding:6px 10px;}
      .footer-legal{text-align:center;font-size:7.5px;color:#4b5563;padding:3px 8px 4px;border:1px solid #e5e7eb;border-top:none;}
      .footer-processed{display:flex;justify-content:space-between;font-size:7px;color:#6b7280;padding:4px 0 0;}
      /* Page wrappers */
      .page1-wrap{display:flex;flex-direction:column;min-height:100vh;}
      .page1-body{flex:1;}
      .page2-wrap{display:flex;flex-direction:column;min-height:100vh;}
      .page2-body{flex:1;}
      @media print{
        .print-bar{display:none;}
        body{padding:6px;font-size:8.5px;}
        .print-header{position:static;background:#fff;padding-top:8px;break-inside:avoid-page;}
        .print-content{margin-top:0;}
        .page1-wrap,.page2-wrap{min-height:calc(100vh - 12px);}
        .page2-wrap{page-break-before:always;break-before:page;}
        .branded-footer{page-break-inside:avoid;break-inside:avoid;}
      }
    </style></head><body>
    <div class="print-bar"><button class="print-btn" onclick="window.print()">Print Invoice</button></div>

    ${isSinglePage ? `
    <div class="page1-wrap">
      <div class="page1-body">
        ${renderTaxInvoiceHeader(invoice, billingDateStr)}
        <div class="print-content">
          <h2>A. Weekly Hire Charges</h2>
          ${hireSection}
          ${returnConditionTable}
          ${summaryAndPolicyBlock}
        </div>
      </div>
      <div class="branded-footer">
        <div class="footer-brand">
          <span>${COMPANY_NAME} — Your Trusted Scaffolding &amp; Access Partner.</span>
          <img src="${window.location.origin}/otn-logo-red.png" alt="OTN Logo" style="height:28px;width:auto;" />
        </div>
        <div class="footer-legal">
          All transactions are subject to our standard Terms of Trade which can be found at: otno.ke &nbsp;|&nbsp; Page 1 of 1
        </div>
        <div class="footer-processed">
          <span>Processed By: &nbsp;${escapeHtml(invoice.createdBy || "-")}</span>
          <span>Print date: ${formatReportDateTime(new Date())}</span>
        </div>
      </div>
    </div>
    ` : `
    <div class="page1-wrap">
      <div class="page1-body">
        ${renderTaxInvoiceHeader(invoice, billingDateStr)}
        <div class="print-content">
          <h2>A. Weekly Hire Charges</h2>
          ${hireSection}
        </div>
      </div>
      <div class="branded-footer">
        <div class="footer-brand">
          <span>${COMPANY_NAME} — Your Trusted Scaffolding &amp; Access Partner.</span>
          <img src="${window.location.origin}/otn-logo-red.png" alt="OTN Logo" style="height:28px;width:auto;" />
        </div>
        <div class="footer-legal">
          All transactions are subject to our standard Terms of Trade which can be found at: otno.ke &nbsp;|&nbsp; Page 1 of 2
        </div>
        <div class="footer-processed">
          <span>Processed By: &nbsp;${escapeHtml(invoice.createdBy || "-")}</span>
          <span>Print date: ${formatReportDateTime(new Date())}</span>
        </div>
      </div>
    </div>

    <div class="page2-wrap">
      <div class="page2-body">
        ${renderTaxInvoiceHeader(invoice, billingDateStr)}
        ${returnConditionTable}
        ${summaryAndPolicyBlock}
      </div>
      <div class="branded-footer">
        <div class="footer-brand">
          <span>${COMPANY_NAME} — Your Trusted Scaffolding &amp; Access Partner.</span>
          <img src="${window.location.origin}/otn-logo-red.png" alt="OTN Logo" style="height:28px;width:auto;" />
        </div>
        <div class="footer-legal">
          All transactions are subject to our standard Terms of Trade which can be found at: otno.ke &nbsp;|&nbsp; Page 2 of 2
        </div>
        <div class="footer-processed">
          <span>Processed By: &nbsp;${escapeHtml(invoice.createdBy || "-")}</span>
          <span>Print date: ${formatReportDateTime(new Date())}</span>
        </div>
      </div>
    </div>
    `}
  </body></html>`;

  win.document.write(html);
  win.document.close();
};

const openScrapReport = (invoice: ClientInvoice) => {
  const scrapItems = invoice.policyBreakdown.filter(l => l.condition === "scrap");
  if (!scrapItems.length) {
    alert("No scrap items found for this client.");
    return;
  }
  const win = window.open("", "_blank");
  if (!win) { alert("Please allow popups to print reports"); return; }

  const rows = scrapItems.map(l => `
    <tr>
      <td>${escapeHtml(l.partNumber)}</td>
      <td>${escapeHtml(l.item)}</td>
      <td class="r">${l.quantity}</td>
      <td class="r">${currency.format(l.basePrice)}</td>
      <td class="r">${currency.format(l.lineTotal)}</td>
    </tr>`).join("");

  const totalScrap = scrapItems.reduce((s, l) => s + l.lineTotal, 0);
  const vatAmount = totalScrap * 0.16;
  const totalWithVat = totalScrap + vatAmount;

  const html = `<!doctype html><html><head>
    <title>Scrap Report - ${escapeHtml(invoice.client)}</title>
    <style>
      body{font-family:Arial,sans-serif;margin:24px;color:#111;font-size:12px}
      h1{margin:0 0 4px;font-size:16px;line-height:1.2}
      h2{margin:18px 0 6px;font-size:13px;border-bottom:1px solid #ccc;padding-bottom:4px}
      .header-grid{display:grid;grid-template-columns:1.1fr 1fr;gap:16px;align-items:start;margin-bottom:14px}
      .left-block{padding:8px 4px;display:grid;gap:10px}
      .right-block{display:grid;gap:8px}
      .brand-top{display:flex;align-items:center;gap:12px;margin-bottom:8px}
      .logo{width:88px;height:auto}
      .brand-title{font-size:18px;font-weight:800;line-height:1.15;color:#111827}
      .brand-subtitle{font-size:11px;color:#4b5563;margin-top:2px}
      .brand-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px;color:#374151;font-size:11px}
      .panel{border:1px solid #111827;border-radius:6px;padding:8px}
      .panel h3{margin:0 0 6px;font-size:12px;border-bottom:1px solid #e5e7eb;padding-bottom:4px;text-transform:uppercase}
      .client-panel h3{font-size:20px;border-bottom:none;padding-bottom:0;margin-bottom:8px}
      .client-address{white-space:pre-line;min-height:42px}
      .spacer{height:16px}
      .row{display:flex;align-items:flex-start;margin-bottom:3px}.lbl{width:112px;font-weight:700;color:#374151}.sep{width:10px;color:#6b7280}.val{flex:1}
      table{width:100%;border-collapse:collapse;margin-top:8px}
      th,td{border:1px solid #ddd;padding:6px 8px;text-align:left}
      th{background:#f5f5f5;font-size:11px}
      .r{text-align:right}
      .sum{max-width:360px;margin:14px 0 0 auto}
      .sum-row{display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #eee}
      .sum-row.total{font-weight:700;border-top:2px solid #333;border-bottom:none;margin-top:6px;padding-top:8px;font-size:14px}
      .ft{margin-top:10px;font-size:11px;color:#555}
      .print-bar{position:sticky;top:0;z-index:999;display:flex;justify-content:flex-end;padding:10px 20px;background:rgba(255,255,255,.96);border-bottom:1px solid #ddd}
      .print-btn{border:1px solid #333;border-radius:6px;background:#111;color:#fff;padding:8px 14px;font-size:12px;font-weight:600;cursor:pointer}
      @media print{
        .print-bar{display:none}
        body{margin:0;padding:12px}
        .print-header{position:fixed;top:0;left:12px;right:12px;background:#fff;padding-top:8px}
        .print-content{margin-top:350px}
      }
    </style></head><body>
    <div class="print-bar"><button class="print-btn" onclick="window.print()">Print Scrap Report</button></div>
    ${renderAccountingReportHeader({
      documentTitle: "Scrap Items Report",
      documentNumber: invoice.quotationNumber,
      documentDate: invoice.createdDate,
      client: invoice.client,
      site: invoice.site,
      siteAddress: invoice.siteAddress || "-",
      contactName: invoice.contactName || "-",
      contactPhone: invoice.contactPhone || "-",
      createdBy: invoice.createdBy,
      extraRows: `<div class="row"><span class="lbl">Invoice No</span><span class="sep">:</span><span class="val">${escapeHtml(invoice.invoiceNumber)}</span></div>`,
    })}

    <div class="print-content">
      <h2>Scrap Items</h2>
      <table>
        <thead><tr>
          <th>Part No</th><th>Description</th><th class="r">Qty</th><th class="r">Unit Price (KES)</th><th class="r">Amount (KES)</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>

      <div class="sum">
        <div class="sum-row"><span>Scrap Total</span><strong>${currency.format(totalScrap)}</strong></div>
        <div class="sum-row"><span>VAT (16%)</span><strong>${currency.format(vatAmount)}</strong></div>
        <div class="sum-row total"><span>TOTAL DUE</span><span>${currency.format(totalWithVat)}</span></div>
      </div>

      <p class="ft">Scrap report for ${COMPANY_NAME}. All amounts in Kenya Shillings (KES).</p>
    </div>
  </body></html>`;

  win.document.write(html);
  win.document.close();
};

/**
 * Weekly Rate report — one page, items currently on hire ONLY.
 * Duration is exactly one week: Amount = Qty on hire x weekly rate.
 * Returned items are excluded entirely.
 */
const openWeeklyRateReport = (invoice: ClientInvoice) => {
  // Keep different selected rates for the same part number as separate report rows.
  const onHireMap = new Map<string, {
    partNumber: string;
    item: string;
    quantity: number;
    weeklyRate: number;
    discountRate: number;
    effectiveWeeklyRate: number;
  }>();
  const batches = invoice.dispatchBatches.length
    ? invoice.dispatchBatches
    : [{ lines: invoice.hireBreakdown } as DispatchBatch];

  batches.forEach((batch) => {
    batch.lines
      .filter((l) => !l.isReturned)
      .forEach((l) => {
        const key = JSON.stringify([l.partNumber || l.item, l.weeklyRate, l.discountRate]);
        const existing = onHireMap.get(key);
        if (existing) {
          existing.quantity += l.quantity;
        } else {
          onHireMap.set(key, {
            partNumber: l.partNumber,
            item: l.item,
            quantity: l.quantity,
            weeklyRate: l.weeklyRate,
            discountRate: l.discountRate,
            effectiveWeeklyRate: l.effectiveWeeklyRate,
          });
        }
      });
  });

  const lines = Array.from(onHireMap.values());
  if (!lines.length) {
    alert("No items currently on hire for this client.");
    return;
  }

  const win = window.open("", "_blank");
  if (!win) { alert("Please allow popups to print reports"); return; }

  const rows = lines.map((l, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>${escapeHtml(l.partNumber || "-")}</td>
      <td>${escapeHtml(l.item)}</td>
      <td class="r">${l.quantity}</td>
      <td class="r">${currency.format(l.weeklyRate)}</td>
      <td class="r">${l.discountRate}%</td>
      <td class="r">${currency.format(l.effectiveWeeklyRate)}</td>
      <td class="r">${currency.format(l.quantity * l.effectiveWeeklyRate)}</td>
    </tr>`).join("");

  const weeklyTotal = lines.reduce((s, l) => s + l.quantity * l.effectiveWeeklyRate, 0);
  const vatAmount = weeklyTotal * 0.16;
  const totalWithVat = weeklyTotal + vatAmount;

  const html = `<!doctype html><html><head>
    <title>Weekly Rate - ${escapeHtml(invoice.client)}</title>
    <style>
      body{font-family:Arial,sans-serif;margin:24px;color:#111;font-size:12px}
      h1{margin:0 0 4px;font-size:16px;line-height:1.2}
      h2{margin:18px 0 6px;font-size:13px;border-bottom:1px solid #ccc;padding-bottom:4px}
      .header-grid{display:grid;grid-template-columns:1.1fr 1fr;gap:16px;align-items:start;margin-bottom:14px}
      .left-block{padding:8px 4px;display:grid;gap:10px}
      .right-block{display:grid;gap:8px}
      .brand-top{display:flex;align-items:center;gap:12px;margin-bottom:8px}
      .logo{width:88px;height:auto}
      .brand-title{font-size:18px;font-weight:800;line-height:1.15;color:#111827}
      .brand-subtitle{font-size:11px;color:#4b5563;margin-top:2px}
      .panel{border:1px solid #111827;border-radius:6px;padding:8px}
      .panel h3{margin:0 0 6px;font-size:12px;border-bottom:1px solid #e5e7eb;padding-bottom:4px;text-transform:uppercase}
      .client-panel h3{font-size:20px;border-bottom:none;padding-bottom:0;margin-bottom:8px}
      .client-address{white-space:pre-line;min-height:42px}
      .spacer{height:16px}
      .row{display:flex;align-items:flex-start;margin-bottom:3px}.lbl{width:112px;font-weight:700;color:#374151}.sep{width:10px;color:#6b7280}.val{flex:1}
      table{width:100%;border-collapse:collapse;margin-top:8px}
      th,td{border:1px solid #ddd;padding:6px 8px;text-align:left}
      th{background:#f5f5f5;font-size:11px}
      .r{text-align:right}
      .sum{max-width:360px;margin:14px 0 0 auto}
      .sum-row{display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #eee}
      .sum-row.total{font-weight:700;border-top:2px solid #333;border-bottom:none;margin-top:6px;padding-top:8px;font-size:14px}
      .ft{margin-top:10px;font-size:11px;color:#555}
      .print-bar{position:sticky;top:0;z-index:999;display:flex;justify-content:flex-end;padding:10px 20px;background:rgba(255,255,255,.96);border-bottom:1px solid #ddd}
      .print-btn{border:1px solid #333;border-radius:6px;background:#111;color:#fff;padding:8px 14px;font-size:12px;font-weight:600;cursor:pointer}
      @media print{
        .print-bar{display:none}
        body{margin:0;padding:12px}
        @page{size:A4 portrait;margin:10mm}
      }
    </style></head><body>
    <div class="print-bar"><button class="print-btn" onclick="window.print()">Print Weekly Rate</button></div>
    ${renderAccountingReportHeader({
      documentTitle: "Weekly Rate",
      documentNumber: invoice.quotationNumber,
      documentDate: invoice.createdDate,
      client: invoice.client,
      site: invoice.site,
      siteAddress: invoice.siteAddress || "-",
      contactName: invoice.contactName || "-",
      contactPhone: invoice.contactPhone || "-",
      createdBy: invoice.createdBy,
      extraRows: `<div class="row"><span class="lbl">Invoice No</span><span class="sep">:</span><span class="val">${escapeHtml(invoice.invoiceNumber)}</span></div>
        <div class="row"><span class="lbl">Duration</span><span class="sep">:</span><span class="val">1 Week</span></div>`,
    })}

    <div class="print-content">
      <h2>Weekly Hire Charges — Items On Hire (1 Week)</h2>
      <table>
        <thead><tr>
          <th>#</th><th>Part No</th><th>Description</th><th class="r">Qty On Hire</th><th class="r">Selected Weekly Rate (KES)</th><th class="r">Discount</th><th class="r">Net Weekly Rate (KES)</th><th class="r">Weekly Amount (KES)</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>

      <div class="sum">
        <div class="sum-row"><span>Weekly Hire Total</span><strong>${currency.format(weeklyTotal)}</strong></div>
        <div class="sum-row"><span>VAT (16%)</span><strong>${currency.format(vatAmount)}</strong></div>
        <div class="sum-row total"><span>WEEKLY TOTAL</span><span>${currency.format(totalWithVat)}</span></div>
      </div>

      <p class="ft">Weekly rate report for ${COMPANY_NAME}. Covers items currently on hire only, billed for one (1) week. All amounts in Kenya Shillings (KES).</p>
    </div>
  </body></html>`;

  win.document.write(html);
  win.document.close();
};

const openCustomerStatement = (
  invoice: ClientInvoice,
  allInvoices: ClientInvoice[],
  billingDateStr: string,
) => {
  const customerInvoices = allInvoices
    .filter((entry) => entry.client === invoice.client)
    .sort((a, b) => {
      const byDispatch = a.dispatchDate.localeCompare(b.dispatchDate);
      if (byDispatch !== 0) return byDispatch;
      return a.invoiceNumber.localeCompare(b.invoiceNumber);
    });

  if (!customerInvoices.length) {
    alert("No customer statement entries found for this client.");
    return;
  }

  const billingDate = asDateOrToday(billingDateStr);
  let runningBalance = 0;
  const rows = customerInvoices.map((entry) => {
    runningBalance += entry.grandTotal;
    return {
      entry,
      runningBalance,
    };
  });

  const totalDue = rows[rows.length - 1]?.runningBalance ?? 0;
  const ageing = {
    current: 0,
    d30: 0,
    d60: 0,
    d90: 0,
    d120: 0,
    d150: 0,
    d180: 0,
  };

  rows.forEach(({ entry }) => {
    const ageDays = Math.max(differenceInCalendarDays(billingDate, asDateOrToday(entry.dispatchDate)), 0);
    if (ageDays <= 30) ageing.current += entry.grandTotal;
    else if (ageDays <= 60) ageing.d30 += entry.grandTotal;
    else if (ageDays <= 90) ageing.d60 += entry.grandTotal;
    else if (ageDays <= 120) ageing.d90 += entry.grandTotal;
    else if (ageDays <= 150) ageing.d120 += entry.grandTotal;
    else if (ageDays <= 180) ageing.d150 += entry.grandTotal;
    else ageing.d180 += entry.grandTotal;
  });

  const win = window.open("", "_blank");
  if (!win) {
    alert("Please allow popups to print customer statements");
    return;
  }

  const statementRows = rows
    .map(({ entry, runningBalance: rowBalance }, idx) => `
      <tr>
        <td>${escapeHtml(formatReportDate(entry.dispatchDate))}</td>
        <td>${escapeHtml(entry.invoiceNumber)}</td>
        <td>${escapeHtml(entry.site)}</td>
        <td>${escapeHtml(entry.quotationNumber)}</td>
        <td>${idx > 0 ? escapeHtml(rows[idx - 1].entry.invoiceNumber) : "-"}</td>
        <td class="r">${currency.format(entry.grandTotal)}</td>
        <td class="r">${currency.format(0)}</td>
        <td class="r">${currency.format(rowBalance)}</td>
      </tr>
    `)
    .join("");

  const html = `<!doctype html><html><head>
    <title>Customer Statement - ${escapeHtml(invoice.client)}</title>
    <style>
      body{font-family:Arial,sans-serif;margin:24px;color:#111;font-size:12px}
      h1{margin:0 0 4px;font-size:32px;line-height:1.1}
      .subtitle{font-size:12px;text-transform:uppercase;color:#4b5563;font-weight:700;letter-spacing:.04em}
      .header-grid{display:grid;grid-template-columns:1.1fr 1fr;gap:16px;align-items:start;margin-bottom:14px}
      .left-block{padding:8px 4px;display:grid;gap:10px}
      .right-block{display:grid;gap:8px}
      .brand-top{display:flex;align-items:center;gap:12px;margin-bottom:8px}
      .logo{width:88px;height:auto}
      .brand-title{font-size:18px;font-weight:800;line-height:1.15;color:#111827}
      .brand-subtitle{font-size:11px;color:#4b5563;margin-top:2px}
      .panel{border:1px solid #111827;border-radius:6px;padding:8px}
      .panel h3{margin:0 0 6px;font-size:12px;border-bottom:1px solid #e5e7eb;padding-bottom:4px;text-transform:uppercase}
      .client-panel h3{font-size:16px;border-bottom:none;padding-bottom:0;margin-bottom:8px}
      .client-address{white-space:pre-line;min-height:42px}
      .spacer{height:16px}
      .row{display:flex;align-items:flex-start;margin-bottom:3px}.lbl{width:112px;font-weight:700;color:#374151}.sep{width:10px;color:#6b7280}.val{flex:1}
      table{width:100%;border-collapse:collapse;margin-top:8px}
      th,td{border:1px solid #ddd;padding:6px 8px;text-align:left}
      th{background:#f5f5f5;font-size:11px}
      .r{text-align:right}
      .totals{display:grid;grid-template-columns:1fr auto;gap:8px;margin-top:10px}
      .total-due{font-size:13px;font-weight:700}
      .aging{margin-top:12px}
      .ft{margin-top:10px;font-size:11px;color:#555}
      .print-bar{position:sticky;top:0;z-index:999;display:flex;justify-content:flex-end;padding:10px 20px;background:rgba(255,255,255,.96);border-bottom:1px solid #ddd}
      .print-btn{border:1px solid #333;border-radius:6px;background:#111;color:#fff;padding:8px 14px;font-size:12px;font-weight:600;cursor:pointer}
      @media print{.print-bar{display:none} body{margin:0;padding:12px}}
    </style></head><body>
    <div class="print-bar"><button class="print-btn" onclick="window.print()">Print Customer Statement</button></div>
    <div class="header-grid">
      <div class="left-block">
        <div class="brand-top">
          <img src="${window.location.origin}/otn-logo.png" alt="Logo" class="logo"/>
          <div>
            <div class="brand-title">${COMPANY_NAME}</div>
            <div class="brand-subtitle">A Division of OTNO Access Group</div>
          </div>
        </div>
        <div class="panel client-panel">
          <h3>${escapeHtml(invoice.client)}</h3>
          <div class="client-address">${escapeHtml(invoice.siteAddress || "-")}</div>
          <div class="spacer"></div>
          <div class="row"><span class="lbl">Contact</span><span class="sep">:</span><span class="val">${escapeHtml(invoice.contactName || "-")}</span></div>
          <div class="row"><span class="lbl">Cell No</span><span class="sep">:</span><span class="val">${escapeHtml(invoice.contactPhone || "-")}</span></div>
        </div>
      </div>
      <div class="right-block">
        <h1>Customer Statement</h1>
        <div class="subtitle">(and settlement discount credit note)</div>
        <div class="panel">
          <h3>Company Details</h3>
          <div class="row"><span class="lbl">Company</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_NAME)}</span></div>
          <div class="row"><span class="lbl">Address</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_ADDRESS)}</span></div>
          <div class="row"><span class="lbl">Location</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_LOCATION)}</span></div>
          <div class="row"><span class="lbl">Website</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_WEBSITE)}</span></div>
          <div class="row"><span class="lbl">Email</span><span class="sep">:</span><span class="val">${escapeHtml(COMPANY_EMAIL)}</span></div>
        </div>
        <div class="panel">
          <div class="row"><span class="lbl">Customer No</span><span class="sep">:</span><span class="val">${escapeHtml(invoice.accountNumber || "-")}</span></div>
          <div class="row"><span class="lbl">Date</span><span class="sep">:</span><span class="val">${escapeHtml(billingDateStr)}</span></div>
          <div class="row"><span class="lbl">Terms</span><span class="sep">:</span><span class="val">Net 30 Days</span></div>
          <div class="row"><span class="lbl">Deposit Held</span><span class="sep">:</span><span class="val">${currency.format(0)}</span></div>
          <div class="row"><span class="lbl">Credit Limit</span><span class="sep">:</span><span class="val">-</span></div>
          <div class="row"><span class="lbl">VAT No</span><span class="sep">:</span><span class="val">-</span></div>
        </div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Date</th><th>Document No</th><th>Site No</th><th>Order No</th><th>Prev Doc No</th>
          <th class="r">Amount (KES)</th><th class="r">Paid (KES)</th><th class="r">Balance (KES)</th>
        </tr>
      </thead>
      <tbody>${statementRows}</tbody>
    </table>

    <div class="totals">
      <div>
        <div><strong>Payment Details:</strong></div>
        <div>Account Name: OTNO ACCESS SOLUTIONS LIMITED</div>
        <div>KES Account Number: 02107773676350</div>
        <div>Bank Name: I&amp;M BANK LIMITED</div>
        <div>Branch Name: Changamwe</div>
        <div>Bank Code: 57</div>
        <div>Branch Code: 021</div>
        <div>Swift Code: IMBLKENA</div>
        <div>Mpesa Paybill Code: 542542</div>
      </div>
      <div class="total-due">Total Due: ${currency.format(totalDue)}</div>
    </div>

    <div class="aging">
      <table>
        <thead>
          <tr>
            <th>180+ Days</th><th>150 Days</th><th>120 Days</th><th>90 Days</th><th>60 Days</th><th>30 Days</th><th>Current</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="r">${currency.format(ageing.d180)}</td>
            <td class="r">${currency.format(ageing.d150)}</td>
            <td class="r">${currency.format(ageing.d120)}</td>
            <td class="r">${currency.format(ageing.d90)}</td>
            <td class="r">${currency.format(ageing.d60)}</td>
            <td class="r">${currency.format(ageing.d30)}</td>
            <td class="r">${currency.format(ageing.current)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="ft">Customer statement generated for ${escapeHtml(invoice.client)} by ${escapeHtml(COMPANY_NAME)}. All amounts in Kenya Shillings (KES).</p>
  </body></html>`;

  win.document.write(html);
  win.document.close();
};

const Accounting = () => {
  const navigate = useNavigate();
  const { data: quotations = [], isLoading } = useHireQuotations();
  const { data: maintenanceLogs = [] } = useMaintenanceLogs();
  const { data: scaffolds = [] } = useScaffolds();
  const { data: siteNameByQuotationAndNumber = new Map<string, string>() } = useQuery({
    queryKey: ["accounting-client-sites-name-map"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_sites")
        .select("quotation_id, site_number, site_name");

      if (error) throw error;

      const map = new Map<string, string>();
      (data ?? []).forEach((site) => {
        if (!site.quotation_id || !site.site_number || !site.site_name) return;
        map.set(`${site.quotation_id}:${site.site_number}`, site.site_name);
      });

      return map;
    },
  });
  const [billingDate, setBillingDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [selectedClient, setSelectedClient] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Fetch profiles to resolve created_by UUIDs to names
  const { data: profilesMap = new Map<string, string>() } = useQuery({
    queryKey: ["profiles-name-map"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("user_id, full_name");
      const map = new Map<string, string>();
      (data ?? []).forEach((p) => map.set(p.user_id, p.full_name));
      return map;
    },
  });

  // Only quotations with dispatched items
  // Only quotations explicitly dispatched via Hire Delivery are eligible for billing
  const activeQuotations = useMemo(() => {
    return quotations.filter((q) => {
      const status = q.status?.toLowerCase() ?? "";
      return status === "dispatched" || status === "completed";
    });
  }, [quotations]);

  // Return policy surcharges from maintenance logs
  const surchargeMap = useMemo(() => {
    const scaffoldById = new Map(scaffolds.map((s) => [s.id, s]));
    const map = new Map<string, { total: number; entries: PolicyLineBreakdown[] }>();

    for (const log of maintenanceLogs) {
      const match = (log.issue_description ?? "").match(
        /Return condition:\s*(dirty|damaged|scrap)\.\s*Quantity:\s*(\d+(?:\.\d+)?)\.\s*Quotation:\s*([^.]+)\./i
      );
      if (!match) continue;

      const condition = match[1].toLowerCase() as "dirty" | "damaged" | "scrap";
      const quantity = Number.parseFloat(match[2]);
      const quotationNumber = match[3].trim();
      if (!quotationNumber || !Number.isFinite(quantity) || quantity <= 0) continue;

      const scaffold = scaffoldById.get(log.scaffold_id) as any;
      const partNumber = scaffold?.part_number || "-";
      const itemLabel = scaffold?.description || scaffold?.part_number || "Unknown item";
      const listHirePrice = scaffold?.weekly_rate ?? 0;
      const unitPrice = scaffold?.unit_price ?? 0;

      let charge = 0, basePrice = 0, multiplierLabel = "";
      if (condition === "dirty") {
        charge = quantity * listHirePrice * 2;
        basePrice = listHirePrice;
        multiplierLabel = "2× hire price";
      } else if (condition === "damaged") {
        charge = quantity * listHirePrice * 4;
        basePrice = listHirePrice;
        multiplierLabel = "4× hire price";
      } else if (condition === "scrap") {
        charge = quantity * unitPrice;
        basePrice = unitPrice;
        multiplierLabel = "Selling price";
      }

      if (charge > 0) {
        const existing = map.get(quotationNumber) ?? { total: 0, entries: [] };
        existing.total += charge;
        existing.entries.push({ partNumber, item: itemLabel, condition, quantity, basePrice, multiplierLabel, lineTotal: charge });
        map.set(quotationNumber, existing);
      }
    }
    return map;
  }, [maintenanceLogs, scaffolds]);

  // Build invoices
  const invoices = useMemo<ClientInvoice[]>(() => {
    const bd = asDateOrToday(billingDate);
    return activeQuotations.map((q, idx) => {
      const deliveryHistory = Array.isArray(q.delivery_history)
        ? (q.delivery_history as DeliveryHistorySiteRecord[])
        : [];
      const latestDeliveryWithSiteNumber = [...deliveryHistory]
        .reverse()
        .find((record) => typeof record.siteNumber === "string" && record.siteNumber.trim().length > 0);
      const siteNameFromSavedSite = latestDeliveryWithSiteNumber?.siteNumber
        ? siteNameByQuotationAndNumber.get(`${q.id}:${latestDeliveryWithSiteNumber.siteNumber}`)
        : undefined;

      const lineItems = q.line_items ?? [];

      // ── Resolve the earliest dispatch date (for table display) ──────────────
      const storedDispatchDate = q.dispatch_date;
      let dispatchDate: string;
      if (storedDispatchDate) {
        dispatchDate = toIsoDateOrToday(storedDispatchDate);
      } else {
        const historyDispatchDate = resolveDispatchDateFromHistory(q.delivery_history, q.id, q.quotation_number);
        if (historyDispatchDate) {
          dispatchDate = toIsoDateOrToday(historyDispatchDate);
        } else {
          const dispatchDates = lineItems
            .filter((li) => (li.delivered_quantity ?? 0) > 0)
            .map((li) => li.created_at ?? li.updated_at)
            .filter(Boolean)
            .sort();
          const dispatchDateRaw = dispatchDates[0] ?? q.created_at ?? q.updated_at;
          dispatchDate = toIsoDateOrToday(dispatchDateRaw);
        }
      }

      // ── Build weekly rate lookup from line items by part number ──────────────
      type LineItemMeta = { weeklyRate: number; monthlyRate: number; billingFrequency: "weekly" | "monthly"; rateTier: string | null; discountRate: number; effectiveWeeklyRate: number; effectiveMonthlyRate: number; partNumber: string; description: string };
      const lineItemMetaByPart = new Map<string, LineItemMeta>();
      for (const li of lineItems) {
        if (!li.part_number) continue;
        const weeklyRate = li.weekly_rate && li.weekly_rate > 0
          ? li.weekly_rate
          : getEquipmentTargetWeeklyRate(li.part_number) ?? 0;
        const billingFrequency = li.billing_frequency === "monthly" && (li.monthly_rate ?? 0) > 0 ? "monthly" : "weekly";
        const monthlyRate = billingFrequency === "monthly" ? li.monthly_rate ?? 0 : 0;
        const discountRate = Math.min(Math.max(li.hire_discount ?? 0, 0), 100);
        const effectiveWeeklyRate = Math.max(weeklyRate * (1 - discountRate / 100), 0);
        const effectiveMonthlyRate = Math.max(monthlyRate * (1 - discountRate / 100), 0);
        lineItemMetaByPart.set(li.part_number, {
          weeklyRate,
          monthlyRate,
          billingFrequency,
          rateTier: li.rate_tier ?? null,
          discountRate,
          effectiveWeeklyRate,
          effectiveMonthlyRate,
          partNumber: li.part_number,
          description: li.description || li.part_number || "Unnamed",
        });
      }

      // Fallback lookup: delivery notes sometimes store a base/variant code
      // (e.g. "1105076" vs line item "1105076A", or with/without leading zeros).
      const normalisePart = (p: string) => p.trim().toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^0+/, "").replace(/[A-Z]+$/, "");
      const lineItemMetaByNormalised = new Map<string, LineItemMeta>();
      for (const meta of lineItemMetaByPart.values()) {
        const key = normalisePart(meta.partNumber);
        if (key && !lineItemMetaByNormalised.has(key)) lineItemMetaByNormalised.set(key, meta);
      }
      const scaffoldMetaByNormalised = new Map<string, LineItemMeta>();
      for (const s of scaffolds as { part_number?: string | null; description?: string | null; weekly_rate?: number | null }[]) {
        if (!s.part_number) continue;
        const key = normalisePart(s.part_number);
        if (!key || scaffoldMetaByNormalised.has(key)) continue;
        const weeklyRate = s.weekly_rate ?? 0;
        scaffoldMetaByNormalised.set(key, {
          weeklyRate,
          monthlyRate: 0,
          billingFrequency: "weekly",
          rateTier: null,
          discountRate: 0,
          effectiveWeeklyRate: weeklyRate,
          effectiveMonthlyRate: 0,
          partNumber: s.part_number,
          description: s.description || s.part_number,
        });
      }
      const resolveLineItemMeta = (partNo: string): LineItemMeta | undefined => {
        const direct = lineItemMetaByPart.get(partNo);
        if (direct) return direct;
        return lineItemMetaByNormalised.get(normalisePart(partNo));
      };
      const resolveMeta = (partNo: string): LineItemMeta | undefined =>
        resolveLineItemMeta(partNo) ?? scaffoldMetaByNormalised.get(normalisePart(partNo));


      // ── Build per-batch billing from delivery history ────────────────────────
      type RawDeliveryRecord = {
        id?: string;
        deliveryNoteNumber?: string;
        deliveryDate?: string;
        status?: string;
        items?: {
          itemCode?: string;
          description?: string;
          quantityDelivered?: number;
          weeklyRate?: number;
          monthlyRate?: number;
          billingFrequency?: "weekly" | "monthly";
          rateTier?: string;
          hireDiscount?: number;
        }[];
      };

      const dispatchedBatches = (deliveryHistory as unknown as RawDeliveryRecord[])
        .filter((rec) => {
          const s = String(rec?.status ?? "").toLowerCase();
          return s === "dispatched" || s === "completed";
        })
        .sort((a, b) => {
          const da = a.deliveryDate ?? "";
          const db = b.deliveryDate ?? "";
          return da.localeCompare(db);
        });

      // ── Build returns lookup (FIFO by return date, per part number) ─────────
      type RawReturnRecord = {
        returnDate?: string;
        status?: string;
        items?: { itemCode?: string; totalReturned?: number; good?: number; dirty?: number; damaged?: number; scrap?: number }[];
      };
      const returnHistoryRaw = Array.isArray(q.return_history)
        ? (q.return_history as unknown as RawReturnRecord[])
        : [];
      // Map<partNumber, Array<{date, remainingQty}>> — FIFO queue of returns to be applied across batches
      const returnsByPart = new Map<string, { date: string; remaining: number }[]>();
      const sortedReturns = [...returnHistoryRaw]
        .filter((r) => r && Array.isArray(r.items))
        .sort((a, b) => (a.returnDate ?? "").localeCompare(b.returnDate ?? ""));
      for (const rec of sortedReturns) {
        for (const it of rec.items ?? []) {
          if (!it.itemCode) continue;
          const qty = it.totalReturned ?? ((it.good ?? 0) + (it.dirty ?? 0) + (it.damaged ?? 0) + (it.scrap ?? 0));
          if (qty <= 0) continue;
          const arr = returnsByPart.get(it.itemCode) ?? [];
          arr.push({ date: rec.returnDate ?? "", remaining: qty });
          returnsByPart.set(it.itemCode, arr);
        }
      }

      const batches: DispatchBatch[] = dispatchedBatches.map((rec, batchIdx) => {
        const batchDispatchDate = toIsoDateOrToday(rec.deliveryDate);
        const batchDays = calculateBillableDays(batchDispatchDate, bd);
        const batchWeeks = billableDaysToWeeks(batchDays);
        const batchWeeksLabel = formatWeeksDaysLabel(batchDays);

        const lines: HireLineBreakdown[] = [];
        for (const item of rec.items ?? []) {
          const partNo = item.itemCode || "-";
          const selectedMeta = resolveLineItemMeta(partNo);
          const meta = selectedMeta ?? resolveMeta(partNo);
          // Current Equipment selection is authoritative; the dispatch snapshot supports older quotes.
          const weeklyRate = selectedMeta?.weeklyRate ?? item.weeklyRate ?? meta?.weeklyRate ?? 0;
          const billingFrequency = selectedMeta?.billingFrequency ?? item.billingFrequency ?? meta?.billingFrequency ?? "weekly";
          const monthlyRate = selectedMeta?.monthlyRate || item.monthlyRate || meta?.monthlyRate || 0;
          const discountRate = selectedMeta?.discountRate ?? item.hireDiscount ?? meta?.discountRate ?? 0;
          const effectiveWeeklyRate = Math.max(
            weeklyRate * (1 - Math.min(Math.max(discountRate, 0), 100) / 100),
            0
          );
          const effectiveMonthlyRate = Math.max(
            monthlyRate * (1 - Math.min(Math.max(discountRate, 0), 100) / 100),
            0
          );
          let qty = item.quantityDelivered ?? 0;
          const description = item.description || meta?.description || partNo;

          // Apply FIFO returns: each returned qty bills only from dispatch up to return date
          const returnQueue = returnsByPart.get(partNo) ?? [];
          while (qty > 0 && returnQueue.length > 0 && returnQueue[0].remaining > 0) {
            const head = returnQueue[0];
            const applied = Math.min(qty, head.remaining);
            // Days from dispatch to return (clamped, capped at billing date)
            const returnDateForBilling = head.date && head.date < format(bd, "yyyy-MM-dd") ? head.date : format(bd, "yyyy-MM-dd");
            const retDays = Math.min(calculateBillableDays(batchDispatchDate, asDateOrToday(returnDateForBilling)), batchDays);
            const retWeeks = billableDaysToWeeks(retDays);
            const retLabel = formatWeeksDaysLabel(retDays);
            const retMonths = calculateMonthlyBillingUnits(batchDispatchDate, returnDateForBilling);
            const retTotal = applied * (billingFrequency === "monthly" ? effectiveMonthlyRate * retMonths : effectiveWeeklyRate * retWeeks);
            lines.push({
              partNumber: partNo,
              item: description,
              quantity: applied,
              weeklyRate,
              billingFrequency,
              monthlyRate,
              effectiveMonthlyRate,
              monthlyUnits: retMonths,
              monthlyUnitsLabel: formatMonthlyUnitsLabel(retMonths),
              discountRate,
              effectiveWeeklyRate,
              weeks: retWeeks,
              weeksLabel: retLabel,
              lineTotal: retTotal,
              isReturned: true,
              returnDate: head.date,
            });
            head.remaining -= applied;
            qty -= applied;
            if (head.remaining <= 0) returnQueue.shift();
          }
          returnsByPart.set(partNo, returnQueue);

          // Remaining qty still on hire — bill through current billing date
          if (qty > 0) {
            const batchMonths = calculateMonthlyBillingUnits(batchDispatchDate, bd);
            const lineTotal = qty * (billingFrequency === "monthly" ? effectiveMonthlyRate * batchMonths : effectiveWeeklyRate * batchWeeks);
            lines.push({
              partNumber: partNo,
              item: description,
              quantity: qty,
              weeklyRate,
              billingFrequency,
              monthlyRate,
              effectiveMonthlyRate,
              monthlyUnits: batchMonths,
              monthlyUnitsLabel: formatMonthlyUnitsLabel(batchMonths),
              discountRate,
              effectiveWeeklyRate,
              weeks: batchWeeks,
              weeksLabel: batchWeeksLabel,
              lineTotal,
            });
          }
        }

        // Returned quantities are billed up to their return date; on-hire items bill to the billing date.
        const batchHireTotal = lines.reduce((s, l) => s + l.lineTotal, 0);
        const batchReturnedReference = lines.filter((l) => l.isReturned).reduce((s, l) => s + l.lineTotal, 0);
        return {
          batchNumber: batchIdx + 1,
          deliveryNoteNumber: rec.deliveryNoteNumber || `Batch ${batchIdx + 1}`,
          dispatchDate: batchDispatchDate,
          hireDays: batchDays,
          hireWeeks: batchWeeks,
          hireWeeksLabel: batchWeeksLabel,
          lines,
          batchHireTotal,
          batchReturnedReference,
        };
      });

      // ── Fallback: if no dispatch batches found, build from line items (legacy) ──
      const hireDays = calculateBillableDays(dispatchDate, bd);
      const hireWeeks = billableDaysToWeeks(hireDays);
      const hireWeeksLabel = formatWeeksDaysLabel(hireDays);

      const deliveryHistoryQtyMap = new Map<string, number>();
      for (const rec of deliveryHistory) {
        if (!Array.isArray((rec as { items?: unknown }).items)) continue;
        for (const item of (rec as { items: { itemCode?: string; quantityDelivered?: number }[] }).items) {
          if (!item.itemCode) continue;
          const prev = deliveryHistoryQtyMap.get(item.itemCode) ?? 0;
          deliveryHistoryQtyMap.set(item.itemCode, prev + (item.quantityDelivered ?? 0));
        }
      }

      const hireBreakdown: HireLineBreakdown[] = lineItems.map((li) => {
        let qty = (li.delivered_quantity ?? 0) > 0 ? li.delivered_quantity : li.quantity ?? 0;
        if (qty === 0 && li.part_number) {
          qty = deliveryHistoryQtyMap.get(li.part_number) ?? 0;
        }
        const weeklyRate = li.weekly_rate && li.weekly_rate > 0
          ? li.weekly_rate
          : getEquipmentTargetWeeklyRate(li.part_number) ?? 0;
        const billingFrequency = li.billing_frequency === "monthly" && (li.monthly_rate ?? 0) > 0 ? "monthly" : "weekly";
        const monthlyRate = billingFrequency === "monthly" ? li.monthly_rate ?? 0 : 0;
        const discountRate = Math.min(Math.max(li.hire_discount ?? 0, 0), 100);
        const effectiveWeeklyRate = Math.max(weeklyRate * (1 - discountRate / 100), 0);
        const effectiveMonthlyRate = Math.max(monthlyRate * (1 - discountRate / 100), 0);
        const monthlyUnits = calculateMonthlyBillingUnits(dispatchDate, bd);
        const lineTotal = qty * (billingFrequency === "monthly" ? effectiveMonthlyRate * monthlyUnits : effectiveWeeklyRate * hireWeeks);
        return {
          partNumber: li.part_number || "-",
          item: li.description || li.part_number || "Unnamed",
          quantity: qty,
          weeklyRate,
          billingFrequency,
          monthlyRate,
          effectiveMonthlyRate,
          monthlyUnits,
          monthlyUnitsLabel: formatMonthlyUnitsLabel(monthlyUnits),
          discountRate,
          effectiveWeeklyRate,
          weeks: hireWeeks,
          weeksLabel: hireWeeksLabel,
          lineTotal,
        };
      });

      // hireTotal: sum batches if available, else legacy breakdown
      const hireTotal = batches.length > 0
        ? batches.reduce((s, b) => s + b.batchHireTotal, 0)
        : hireBreakdown.reduce((s, l) => s + l.lineTotal, 0);

      const qNum = q.quotation_number || "Draft";
      const surcharge = surchargeMap.get(qNum) ?? { total: 0, entries: [] };

      return {
        id: q.id,
        invoiceNumber: q.invoice_number || deriveInvoiceNumber(qNum, idx),
        quotationNumber: qNum,
        accountNumber: q.account_number || "-",
        client: q.company_name || q.site_manager_name || "Unnamed client",
        site: siteNameFromSavedSite || q.site_name || "-",
        siteAddress: q.site_address || "",
        contactName: q.site_manager_name || "",
        contactPhone: q.site_manager_phone || "",
        contactEmail: q.site_manager_email || "",
        dispatchDate,
        hireDays,
        hireWeeks,
        hireWeeksLabel,
        hireTotal,
        policyTotal: surcharge.total,
        grandTotal: hireTotal + surcharge.total,
        hireBreakdown,
        policyBreakdown: surcharge.entries,
        createdBy: profilesMap.get(q.created_by) || q.created_by || "-",
        createdDate: toIsoDateOrToday(q.created_at),
        workflowStatus: q.status?.toLowerCase() ?? "",
        dispatchBatches: batches,
      };
    });
  }, [activeQuotations, billingDate, surchargeMap, siteNameByQuotationAndNumber, profilesMap, scaffolds]);

  const uniqueClients = useMemo(
    () => Array.from(new Set(invoices.map((i) => i.client))).sort(),
    [invoices]
  );

  const filteredInvoices = useMemo(() => {
    let result = selectedClient === "all" ? invoices : invoices.filter((i) => i.client === selectedClient);
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter((i) =>
        i.client.toLowerCase().includes(q) ||
        i.site.toLowerCase().includes(q) ||
        i.quotationNumber.toLowerCase().includes(q) ||
        i.accountNumber.toLowerCase().includes(q) ||
        i.invoiceNumber.toLowerCase().includes(q)
      );
    }
    // Sort latest → earliest by dispatch date
    return [...result].sort((a, b) => b.dispatchDate.localeCompare(a.dispatchDate));
  }, [invoices, selectedClient, searchQuery]);

  const dispatchedInvoices = useMemo(
    () => filteredInvoices.filter((invoice) => invoice.workflowStatus === "dispatched"),
    [filteredInvoices]
  );

  const completedInvoices = useMemo(
    () => filteredInvoices.filter((invoice) => invoice.workflowStatus === "completed"),
    [filteredInvoices]
  );

  // Generate monthly invoices from dispatch date to billing date
  const generateMonthlyInvoices = (invoice: ClientInvoice) => {
    const dispatchDate = asDateOrToday(invoice.dispatchDate);
    const bd = asDateOrToday(billingDate);
    const months: { label: string; startDate: Date; endDate: Date }[] = [];
    let current = startOfMonth(dispatchDate);
    while (isBefore(current, bd) || format(current, "yyyy-MM") === format(bd, "yyyy-MM")) {
      const monthEnd = endOfMonth(current);
      // Always use the full end of month as the billing date for monthly invoices
      months.push({ label: format(current, "MMMM yyyy"), startDate: startOfMonth(current), endDate: monthEnd });
      current = addMonths(current, 1);
    }
    return months;
  };

  const openMonthlyInvoice = (invoice: ClientInvoice, monthStart: Date, monthEnd: Date, monthLabel: string) => {
    const monthBillingDate = format(monthEnd, "yyyy-MM-dd");
    const dispatchDate = asDateOrToday(invoice.dispatchDate);
    const isFirstBillingMonth = isSameMonth(monthStart, dispatchDate);

    // Billing start is the dispatch date itself for the first month, otherwise 1st of month
    const billingStartDate = isFirstBillingMonth ? dispatchDate : startOfMonth(monthStart);
    const billingStartIso = format(billingStartDate, "yyyy-MM-dd");
    const monthlyPeriodStartExclusive = isFirstBillingMonth
      ? invoice.dispatchDate
      : format(addDays(startOfMonth(monthStart), -1), "yyyy-MM-dd");
    const monthUnits = calculateMonthlyBillingUnits(monthlyPeriodStartExclusive, monthEnd);

    // Day-accurate: count days from dispatch date to end of month (dispatch day = day 0, next day = day 1)
    const monthDays = differenceInCalendarDays(monthEnd, billingStartDate);
    const monthWeeks = billableDaysToWeeks(monthDays);
    const monthWeeksLabel = formatWeeksDaysLabel(monthDays);
    const monthUnitsLabel = formatMonthlyUnitsLabel(monthUnits);

    // For multi-dispatch batches, recalculate each batch for this month window
    const monthlyBatches: DispatchBatch[] = invoice.dispatchBatches.map((batch) => {
      const batchDispatch = asDateOrToday(batch.dispatchDate);
      // Only bill this batch if it was dispatched before or during this month
      const batchInMonth = !isBefore(monthEnd, batchDispatch);
      if (!batchInMonth) {
        return {
          ...batch,
          hireDays: 0,
          hireWeeks: 0,
          hireWeeksLabel: "0 days",
          lines: [],
          batchHireTotal: 0,
          batchReturnedReference: 0,
        };
      }
      const batchBillingStart = isSameMonth(monthStart, batchDispatch) ? batchDispatch : startOfMonth(monthStart);
      const batchStartExclusive = isSameMonth(monthStart, batchDispatch)
        ? format(batchDispatch, "yyyy-MM-dd")
        : format(addDays(startOfMonth(monthStart), -1), "yyyy-MM-dd");
      const batchDays = differenceInCalendarDays(monthEnd, batchBillingStart);
      const batchWeeks = billableDaysToWeeks(batchDays);
      const batchWeeksLabel = formatWeeksDaysLabel(batchDays);
      const batchMonths = calculateMonthlyBillingUnits(batchStartExclusive, monthEnd);
      const batchMonthsLabel = formatMonthlyUnitsLabel(batchMonths);
      const monthStartIso = format(startOfMonth(monthStart), "yyyy-MM-dd");
      const lines = batch.lines
        // Returned items only belong to the month in which (or before which) they stopped billing.
        .filter((l) => {
          if (!l.isReturned) return true;
          const ret = l.returnDate ? asDateOrToday(l.returnDate) : null;
          if (!ret) return true;
          // Drop returns that ended in an earlier month — nothing to bill this month.
          return format(ret, "yyyy-MM-dd") >= monthStartIso;
        })
        .map((l) => {
          if (!l.isReturned) {
            return {
              ...l,
              weeks: batchWeeks,
              weeksLabel: batchWeeksLabel,
              monthlyUnits: batchMonths,
              monthlyUnitsLabel: batchMonthsLabel,
              lineTotal: l.quantity * (l.billingFrequency === "monthly" ? l.effectiveMonthlyRate * batchMonths : l.effectiveWeeklyRate * batchWeeks),
            };
          }
          // Bill returned items from this month's start (or dispatch) up to their return date.
          const ret = l.returnDate ? asDateOrToday(l.returnDate) : monthEnd;
          const endDate = isBefore(monthEnd, ret) ? monthEnd : ret;
          const days = Math.max(differenceInCalendarDays(endDate, batchBillingStart), 0);
          const weeks = billableDaysToWeeks(days);
          const months = calculateMonthlyBillingUnits(batchStartExclusive, endDate);
          return {
            ...l,
            weeks,
            weeksLabel: formatWeeksDaysLabel(days),
            monthlyUnits: months,
            monthlyUnitsLabel: formatMonthlyUnitsLabel(months),
            lineTotal: l.quantity * (l.billingFrequency === "monthly" ? l.effectiveMonthlyRate * months : l.effectiveWeeklyRate * weeks),
          };
        });
      return {
        ...batch,
        dispatchDate: format(batchBillingStart, "yyyy-MM-dd"),
        hireDays: batchDays,
        hireWeeks: batchWeeks,
        hireWeeksLabel: batchWeeksLabel,
        lines,
        batchHireTotal: lines.reduce((s, l) => s + l.lineTotal, 0),
        batchReturnedReference: lines.filter((l) => l.isReturned).reduce((s, l) => s + l.lineTotal, 0),
      };
    });

    const monthlyHireTotal = monthlyBatches.length > 0
      ? monthlyBatches.reduce((s, b) => s + b.batchHireTotal, 0)
      : invoice.hireBreakdown.reduce((s, l) => s + l.quantity * (l.billingFrequency === "monthly" ? l.effectiveMonthlyRate * monthUnits : l.effectiveWeeklyRate * monthWeeks), 0);

    const monthInvoice: ClientInvoice = {
      ...invoice,
      dispatchDate: billingStartIso,
      hireDays: monthDays,
      hireWeeks: monthWeeks,
      hireWeeksLabel: monthWeeksLabel,
      // No date suffix on invoice number
      invoiceNumber: invoice.invoiceNumber,
      dispatchBatches: monthlyBatches,
      hireBreakdown: invoice.hireBreakdown.map((l) => ({
        ...l,
        weeks: monthWeeks,
        weeksLabel: monthWeeksLabel,
        monthlyUnits: monthUnits,
        monthlyUnitsLabel: monthUnitsLabel,
        lineTotal: l.quantity * (l.billingFrequency === "monthly" ? l.effectiveMonthlyRate * monthUnits : l.effectiveWeeklyRate * monthWeeks),
      })),
      hireTotal: monthlyHireTotal,
      grandTotal: monthlyHireTotal + invoice.policyTotal,
    };
    openInvoicePrint(monthInvoice, monthBillingDate);
  };

  // Defer opening the report window until the Select dropdown has fully closed.
  // Opening a popup while the dropdown is still unmounting leaves the page's
  // overlay/pointer-events stuck, forcing a refresh before the next report opens.
  const handleReportAction = (inv: ClientInvoice, action: string) => {
    window.setTimeout(() => {
      if (action === "weekly-rate") {
        openWeeklyRateReport(inv);
        return;
      }

      if (action === "dds") {
        openInvoicePrint(inv, billingDate);
        return;
      }

      if (action === "scrap") {
        openScrapReport(inv);
        return;
      }

      if (action === "customer-statement") {
        openCustomerStatement(inv, invoices, billingDate);
        return;
      }

      if (action.startsWith("monthly:")) {
        const monthIdx = Number(action.replace("monthly:", ""));
        const months = generateMonthlyInvoices(inv);
        const m = months[monthIdx];
        if (m) openMonthlyInvoice(inv, m.startDate, m.endDate, m.label);
      }
    }, 0);
  };

  const handleSidebarItemClick = (item: string) => {
    const routes: Record<string, string> = {
      dashboard: "/",
      sites: "/sites",
      "previous-clients": "/previous-clients",
      maintenance: "/maintenance-logs",
      revenue: "/revenue",
      settings: "/settings",
      "site-master-plan": "/site-master-plan",
    };
    if (["inventory", "workforce"].includes(item)) {
      navigate("/", { state: { activeItem: item }, replace: true });
    } else if (routes[item]) {
      navigate(routes[item]);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Sidebar activeItem="accounting" onItemClick={handleSidebarItemClick} />

      <main className="ml-0 md:ml-64">
        <Header
          title="Accounting"
          subtitle="Billing starts automatically from dispatch date. Select a date to generate invoices."
        />

        <div className="space-y-6 p-6">
          {/* Controls */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="pt-6 space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <CalendarDays className="h-4 w-4" />
                  Billing Date
                </div>
                <Input
                  type="date"
                  value={billingDate}
                  onChange={(e) => setBillingDate(e.target.value)}
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6 space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Users className="h-4 w-4" />
                  Filter Client
                </div>
                <Select value={selectedClient} onValueChange={setSelectedClient}>
                  <SelectTrigger><SelectValue placeholder="All clients" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Clients</SelectItem>
                    {uniqueClients.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6 space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Search className="h-4 w-4" />
                  Search
                </div>
                <Input
                  type="text"
                  placeholder="Client, site, quotation no..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <DollarSign className="h-4 w-4" />
                  Total Billing (KES)
                </div>
                <p className="text-3xl font-bold">{currency.format(dispatchedInvoices.reduce((s, i) => s + i.grandTotal, 0))}</p>
                <p className="text-xs text-muted-foreground mt-1">{dispatchedInvoices.length} active client(s)</p>
              </CardContent>
            </Card>
          </div>

          {/* Client Invoices */}
          <Card>
            <CardHeader>
              <CardTitle>Client Billing</CardTitle>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <p className="text-sm text-muted-foreground">Loading...</p>
              ) : filteredInvoices.length ? (
                <div className="space-y-6">
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Dispatched Workflows</h3>
                    {dispatchedInvoices.length ? (
                      <div className="overflow-x-auto rounded-lg border border-border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Invoice</TableHead>
                              <TableHead>Client</TableHead>
                              <TableHead>Site</TableHead>
                              <TableHead>Dispatch Date</TableHead>
                              <TableHead className="text-right">Weeks</TableHead>
                              <TableHead className="text-right">Hire (KES)</TableHead>
                              <TableHead className="text-right">Policy (KES)</TableHead>
                              <TableHead className="text-right">Total (KES)</TableHead>
                              <TableHead className="text-center">Actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {dispatchedInvoices.map((inv) => (
                              <TableRow key={inv.id}>
                                <TableCell>
                                  <div className="font-medium">{inv.invoiceNumber}</div>
                                  <div className="text-xs text-muted-foreground">{inv.quotationNumber}</div>
                                </TableCell>
                                <TableCell className="font-medium">{inv.client}</TableCell>
                                <TableCell>{inv.site}</TableCell>
                                <TableCell>{formatReportDate(inv.dispatchDate)}</TableCell>
                                <TableCell className="text-right">{inv.hireWeeksLabel}</TableCell>
                                <TableCell className="text-right">{currency.format(inv.hireTotal)}</TableCell>
                                <TableCell className="text-right">
                                  {inv.policyTotal > 0 ? (
                                    <span className="text-destructive font-medium">{currency.format(inv.policyTotal)}</span>
                                  ) : (
                                    <span className="text-muted-foreground">-</span>
                                  )}
                                </TableCell>
                                <TableCell className="text-right font-bold">{currency.format(inv.grandTotal)}</TableCell>
                                <TableCell className="text-center">
                                  <div className="flex items-center justify-center">
                                    <Select
                                      onValueChange={(action) => handleReportAction(inv, action)}
                                    >
                                      <SelectTrigger className="h-8 w-[180px] text-xs">
                                        <SelectValue placeholder="Reports" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="weekly-rate">Weekly Rate</SelectItem>
                                        <SelectItem value="dds">Tax Invoice Copy</SelectItem>
                                        <SelectItem
                                          value="scrap"
                                          disabled={inv.policyBreakdown.filter((l) => l.condition === "scrap").length === 0}
                                        >
                                          Scrap Report
                                        </SelectItem>
                                        <SelectItem value="customer-statement">
                                          Customer Statement
                                        </SelectItem>
                                        {generateMonthlyInvoices(inv).map((m, idx) => (
                                          <SelectItem key={idx} value={`monthly:${idx}`}>
                                            Tax Invoice: {m.label}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                        No dispatched workflows match the current filters.
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Completed Workflows</h3>
                    {completedInvoices.length ? (
                      <div className="overflow-x-auto rounded-lg border border-border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Invoice</TableHead>
                              <TableHead>Client</TableHead>
                              <TableHead>Site</TableHead>
                              <TableHead>Dispatch Date</TableHead>
                              <TableHead className="text-right">Weeks</TableHead>
                              <TableHead className="text-right">Hire (KES)</TableHead>
                              <TableHead className="text-right">Policy (KES)</TableHead>
                              <TableHead className="text-right">Total (KES)</TableHead>
                              <TableHead className="text-center">Actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {completedInvoices.map((inv) => (
                              <TableRow key={inv.id}>
                                <TableCell>
                                  <div className="font-medium">{inv.invoiceNumber}</div>
                                  <div className="text-xs text-muted-foreground">{inv.quotationNumber}</div>
                                </TableCell>
                                <TableCell className="font-medium">{inv.client}</TableCell>
                                <TableCell>{inv.site}</TableCell>
                                <TableCell>{formatReportDate(inv.dispatchDate)}</TableCell>
                                <TableCell className="text-right">{inv.hireWeeksLabel}</TableCell>
                                <TableCell className="text-right">{currency.format(inv.hireTotal)}</TableCell>
                                <TableCell className="text-right">
                                  {inv.policyTotal > 0 ? (
                                    <span className="text-destructive font-medium">{currency.format(inv.policyTotal)}</span>
                                  ) : (
                                    <span className="text-muted-foreground">-</span>
                                  )}
                                </TableCell>
                                <TableCell className="text-right font-bold">{currency.format(inv.grandTotal)}</TableCell>
                                <TableCell className="text-center">
                                  <div className="flex items-center justify-center">
                                    <Select
                                      onValueChange={(action) => handleReportAction(inv, action)}
                                    >
                                      <SelectTrigger className="h-8 w-[180px] text-xs">
                                        <SelectValue placeholder="Reports" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="weekly-rate">Weekly Rate</SelectItem>
                                        <SelectItem value="dds">Tax Invoice Copy</SelectItem>
                                        <SelectItem
                                          value="scrap"
                                          disabled={inv.policyBreakdown.filter((l) => l.condition === "scrap").length === 0}
                                        >
                                          Scrap Report
                                        </SelectItem>
                                        <SelectItem value="customer-statement">
                                          Customer Statement
                                        </SelectItem>
                                        {generateMonthlyInvoices(inv).map((m, idx) => (
                                          <SelectItem key={idx} value={`monthly:${idx}`}>
                                            Tax Invoice: {m.label}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                        No completed workflows found yet. Completed workflows include returned goods.
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                  No dispatched quotations found. Billing appears here once goods are dispatched.
                </div>
              )}
            </CardContent>
          </Card>

          {/* Hire Quotations Section */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="h-5 w-5" />
                Hire Quotations
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <p className="text-sm text-muted-foreground">Loading...</p>
              ) : (() => {
                const allQuotations = quotations.filter((q) => {
                  if (searchQuery.trim()) {
                    const s = searchQuery.trim().toLowerCase();
                    return (
                      (q.company_name || "").toLowerCase().includes(s) ||
                      (q.site_name || "").toLowerCase().includes(s) ||
                      (q.quotation_number || "").toLowerCase().includes(s) ||
                      (q.site_manager_name || "").toLowerCase().includes(s)
                    );
                  }
                  if (selectedClient !== "all") {
                    return (q.company_name || q.site_manager_name || "Unnamed client") === selectedClient;
                  }
                  return true;
                // Sort latest → earliest by created_at
                }).sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
                return allQuotations.length ? (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Quotation No</TableHead>
                        <TableHead>Client</TableHead>
                        <TableHead>Site</TableHead>
                        <TableHead>Site Address</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Items</TableHead>
                        <TableHead className="text-center">Print</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {allQuotations.map((q) => {
                        const lineItems = q.line_items ?? [];
                        const client = q.company_name || q.site_manager_name || "Unnamed client";
                        return (
                          <TableRow key={q.id}>
                            <TableCell className="font-mono font-medium">{q.quotation_number || "Draft"}</TableCell>
                            <TableCell className="font-medium">{client}</TableCell>
                            <TableCell>{q.site_name || "-"}</TableCell>
                            <TableCell className="text-sm text-muted-foreground">{q.site_address || "-"}</TableCell>
                            <TableCell>
                              <Badge variant={q.status === "dispatched" || q.status === "completed" ? "default" : "secondary"} className="capitalize">
                                {q.status || "draft"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">{lineItems.length}</TableCell>
                            <TableCell className="text-center">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  const reportData: HireQuotationReportData = {
                                    companyName: client,
                                    contactName: q.site_manager_name || "",
                                    contactPhone: q.site_manager_phone || "",
                                    contactEmail: q.site_manager_email || "",
                                    officeTel: "",
                                    officeEmail: "",
                                    siteName: q.site_name || "",
                                    siteLocation: q.site_address || "",
                                    siteAddress: q.site_address || "",
                                    quotationNumber: q.quotation_number || "Draft",
                                    dateCreated: formatReportDate(q.created_at),
                                    createdBy: profilesMap.get(q.created_by) || q.created_by || "-",
                                    discountRate: 0,
                                    clientId: q.client_id || "",
                                    items: lineItems.map((li) => {
                                      const qty = (li.delivered_quantity ?? 0) > 0 ? li.delivered_quantity : li.quantity ?? 0;
                                      const rate = li.weekly_rate ?? 0;
                                      const disc = li.hire_discount ?? 0;
                                      const effectiveRate = rate * (1 - Math.min(Math.max(disc, 0), 100) / 100);
                                      return {
                                        partNumber: li.part_number || "-",
                                        description: li.description || "-",
                                        quantity: qty,
                                        warehouseAvailableQty: 0,
                                        massPerItem: li.mass_per_item ?? 0,
                                        weeklyRate: rate,
                                        weeklyTotal: effectiveRate * qty,
                                        discountRate: disc,
                                      };
                                    }),
                                  };
                                  generateHireQuotationReportPDF(reportData);
                                }}
                              >
                                <Printer className="h-3.5 w-3.5 mr-1" />
                                Print Quotation
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                  No quotations found.
                </div>
              );
              })()}
            </CardContent>
          </Card>

          {/* Policy reminder */}
          <div className="rounded-lg border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
            <strong>Billing Policy:</strong> Dirty equipment → 2× list hire price · Damaged equipment → 4× list hire price · Scrap equipment → selling price (unit price).
            <span className="ml-2">All invoices include 16% VAT.</span>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Accounting;
