/**
 * OTNO Access Solutions hire rate card (March 2026), transcribed from
 * FINAL SALES RATES.pdf. Prices are KES, exclusive of VAT.
 * Inventory part numbers use BOMI codes.
 */
export type EquipmentRateTier = "minimum" | "target" | "premium";
export type EquipmentRateSelection =
  | "minimum_weekly"
  | "target_weekly"
  | "premium_weekly"
  | "minimum_monthly"
  | "target_monthly";

export interface EquipmentRateOptions {
  minimum: { weekly: number; monthly: number };
  target: { weekly: number; monthly: number };
  premium: { weekly: number; monthly: null };
}

type RateRow = [bomiPartNumber: string, options: EquipmentRateOptions];

const rateRows: RateRow[] = [
  ["140335", { minimum: { weekly: 40, monthly: 60 }, target: { weekly: 100, monthly: 150 }, premium: { weekly: 120, monthly: null } }],
  ["1105005", { minimum: { weekly: 80, monthly: 140 }, target: { weekly: 200, monthly: 350 }, premium: { weekly: 250, monthly: null } }],
  ["1105004", { minimum: { weekly: 72, monthly: 120 }, target: { weekly: 180, monthly: 300 }, premium: { weekly: 220, monthly: null } }],
  ["1105003", { minimum: { weekly: 60, monthly: 100 }, target: { weekly: 150, monthly: 250 }, premium: { weekly: 200, monthly: null } }],
  ["1105002", { minimum: { weekly: 48, monthly: 60 }, target: { weekly: 120, monthly: 150 }, premium: { weekly: 150, monthly: null } }],
  ["1105001", { minimum: { weekly: 40, monthly: 60 }, target: { weekly: 100, monthly: 150 }, premium: { weekly: 150, monthly: null } }],
  ["1105021", { minimum: { weekly: 60, monthly: 100 }, target: { weekly: 150, monthly: 250 }, premium: { weekly: 200, monthly: null } }],
  ["1105022", { minimum: { weekly: 48, monthly: 80 }, target: { weekly: 120, monthly: 200 }, premium: { weekly: 180, monthly: null } }],
  ["1105018", { minimum: { weekly: 48, monthly: 80 }, target: { weekly: 120, monthly: 200 }, premium: { weekly: 180, monthly: null } }],
  ["1105023", { minimum: { weekly: 48, monthly: 80 }, target: { weekly: 120, monthly: 200 }, premium: { weekly: 150, monthly: null } }],
  ["1105024", { minimum: { weekly: 40, monthly: 60 }, target: { weekly: 100, monthly: 150 }, premium: { weekly: 130, monthly: null } }],
  ["1105025", { minimum: { weekly: 40, monthly: 60 }, target: { weekly: 100, monthly: 150 }, premium: { weekly: 130, monthly: null } }],
  ["1105027", { minimum: { weekly: 40, monthly: 60 }, target: { weekly: 100, monthly: 150 }, premium: { weekly: 130, monthly: null } }],
  ["1105029", { minimum: { weekly: 36, monthly: 52 }, target: { weekly: 90, monthly: 130 }, premium: { weekly: 120, monthly: null } }],
  ["1105032", { minimum: { weekly: 32, monthly: 40 }, target: { weekly: 80, monthly: 100 }, premium: { weekly: 100, monthly: null } }],
  ["1105040", { minimum: { weekly: 60, monthly: 100 }, target: { weekly: 150, monthly: 250 }, premium: { weekly: 200, monthly: null } }],
  ["1105076", { minimum: { weekly: 80, monthly: 140 }, target: { weekly: 200, monthly: 350 }, premium: { weekly: 250, monthly: null } }],
  ["1105076A", { minimum: { weekly: 80, monthly: 140 }, target: { weekly: 200, monthly: 350 }, premium: { weekly: 250, monthly: null } }],
  ["1105077", { minimum: { weekly: 64, monthly: 120 }, target: { weekly: 160, monthly: 300 }, premium: { weekly: 220, monthly: null } }],
  ["1105085A", { minimum: { weekly: 60, monthly: 100 }, target: { weekly: 150, monthly: 250 }, premium: { weekly: 200, monthly: null } }],
  ["1105085", { minimum: { weekly: 60, monthly: 100 }, target: { weekly: 150, monthly: 250 }, premium: { weekly: 200, monthly: null } }],
  ["1105070", { minimum: { weekly: 52, monthly: 88 }, target: { weekly: 130, monthly: 220 }, premium: { weekly: 180, monthly: null } }],
  ["1105085B", { minimum: { weekly: 48, monthly: 80 }, target: { weekly: 120, monthly: 200 }, premium: { weekly: 160, monthly: null } }],
  ["1105120", { minimum: { weekly: 60, monthly: 100 }, target: { weekly: 150, monthly: 250 }, premium: { weekly: 200, monthly: null } }],
  ["1105119", { minimum: { weekly: 48, monthly: 80 }, target: { weekly: 120, monthly: 200 }, premium: { weekly: 160, monthly: null } }],
  ["1105118", { minimum: { weekly: 36, monthly: 60 }, target: { weekly: 90, monthly: 150 }, premium: { weekly: 130, monthly: null } }],
  ["1105151", { minimum: { weekly: 20, monthly: 32 }, target: { weekly: 50, monthly: 80 }, premium: { weekly: 80, monthly: null } }],
  ["1105121", { minimum: { weekly: 20, monthly: 32 }, target: { weekly: 50, monthly: 80 }, premium: { weekly: 80, monthly: null } }],
  ["1105500", { minimum: { weekly: 600, monthly: 800 }, target: { weekly: 1500, monthly: 2000 }, premium: { weekly: 2000, monthly: null } }],
  ["1105511", { minimum: { weekly: 160, monthly: 240 }, target: { weekly: 400, monthly: 600 }, premium: { weekly: 600, monthly: null } }],
  ["1105504", { minimum: { weekly: 60, monthly: 80 }, target: { weekly: 150, monthly: 201 }, premium: { weekly: 200, monthly: null } }],
  ["1105512", { minimum: { weekly: 40, monthly: 60 }, target: { weekly: 100, monthly: 150 }, premium: { weekly: 150, monthly: null } }],
  ["1105111", { minimum: { weekly: 80, monthly: 172 }, target: { weekly: 200, monthly: 431 }, premium: { weekly: 350, monthly: null } }],
  ["1105112", { minimum: { weekly: 80, monthly: 134 }, target: { weekly: 200, monthly: 334 }, premium: { weekly: 300, monthly: null } }],
  ["1105016", { minimum: { weekly: 12, monthly: 18 }, target: { weekly: 30, monthly: 45 }, premium: { weekly: 40, monthly: null } }],
  ["1105059", { minimum: { weekly: 12, monthly: 18 }, target: { weekly: 30, monthly: 45 }, premium: { weekly: 40, monthly: null } }],
  ["145341", { minimum: { weekly: 8, monthly: 14 }, target: { weekly: 20, monthly: 35 }, premium: { weekly: 35, monthly: null } }],
  ["2710684", { minimum: { weekly: 10, monthly: 17 }, target: { weekly: 25, monthly: 43 }, premium: { weekly: 40, monthly: null } }],
  ["1905151", { minimum: { weekly: 120, monthly: 160 }, target: { weekly: 300, monthly: 400 }, premium: { weekly: 400, monthly: null } }],
  ["1905097", { minimum: { weekly: 80, monthly: 140 }, target: { weekly: 200, monthly: 350 }, premium: { weekly: 300, monthly: null } }],
  ["1905096", { minimum: { weekly: 72, monthly: 120 }, target: { weekly: 180, monthly: 300 }, premium: { weekly: 260, monthly: null } }],
  ["1905095", { minimum: { weekly: 64, monthly: 108 }, target: { weekly: 160, monthly: 270 }, premium: { weekly: 230, monthly: null } }],
  ["1905094", { minimum: { weekly: 56, monthly: 96 }, target: { weekly: 140, monthly: 240 }, premium: { weekly: 200, monthly: null } }],
  ["1905093", { minimum: { weekly: 52, monthly: 84 }, target: { weekly: 130, monthly: 210 }, premium: { weekly: 150, monthly: null } }],
  ["1905092", { minimum: { weekly: 44, monthly: 72 }, target: { weekly: 110, monthly: 180 }, premium: { weekly: 140, monthly: null } }],
  ["1905091", { minimum: { weekly: 40, monthly: 68 }, target: { weekly: 100, monthly: 170 }, premium: { weekly: 120, monthly: null } }],
  ["1905089", { minimum: { weekly: 32, monthly: 52 }, target: { weekly: 80, monthly: 130 }, premium: { weekly: 100, monthly: null } }],
  ["1905087", { minimum: { weekly: 20, monthly: 36 }, target: { weekly: 50, monthly: 90 }, premium: { weekly: 80, monthly: null } }],
  ["425112", { minimum: { weekly: 120, monthly: 200 }, target: { weekly: 300, monthly: 500 }, premium: { weekly: 500, monthly: null } }],
  ["425113", { minimum: { weekly: 100, monthly: 160 }, target: { weekly: 250, monthly: 400 }, premium: { weekly: 400, monthly: null } }],
];

const normalizeBomiPartNumber = (partNumber: string | null | undefined) => {
  const key = (partNumber ?? "").trim().toUpperCase();
  return /^\d+$/.test(key) ? key.replace(/^0+(?=\d)/, "") : key;
};

const ratesByPartNumber = new Map<string, EquipmentRateOptions>();
for (const [bomi, options] of rateRows) {
  const bomiKey = bomi.toUpperCase();
  const normalizedBomiKey = normalizeBomiPartNumber(bomiKey);
  ratesByPartNumber.set(bomiKey, options);
  ratesByPartNumber.set(normalizedBomiKey, options);
}

// Older inventory rows contain these BOMI code transcription variants. Keep
// them as aliases so quotations and accounting resolve to the rate-card code.
const partNumberAliases: Record<string, string> = {
  "1005511": "1105511", // Staircase Centre Handrail
  "1905016": "1105016", // Coupler 90 Deg 50x50mm galv
  "1905059": "1105059", // Coupler Swivel 50x50mm galv
  "2710604": "2710684", // Sleeve Coupler
  "1105077A": "1105077", // Estimate: same 2000mm non-tilt board rate as listed base code
  "1105016A": "1105016", // Estimate: same 90-degree coupler rate as listed base code
  "1105076B": "1105076A", // Estimate: same 2500mm board rates as adjacent listed variants
  "0145341A": "145341", // Estimate: same Kwikstage connector rates as listed base code
};

// Some legacy inventory rows reused a valid part number for a different item.
// Use the description to distinguish those rows when it is available.
const descriptionRateAliases: Record<string, string> = {
  "KWIKSTAGE STANDARD 1000": "1105001",
  "HOOK ON BOARD 1500 TWO HOOKS": "1105085A",
  "HOOK ON BOARD 900 NON TILT": "1105085B",
  "HOOK ON BOARD 900 NON TILT STEEL": "1105085B",
};

const normalizeEquipmentDescription = (description: string | null | undefined) =>
  (description ?? "")
    .toUpperCase()
    .replace(/\bMM\b/g, "")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

export const getEquipmentRateOptions = (
  partNumber: string | null | undefined,
  description?: string | null
) => {
  const descriptionRateCode = descriptionRateAliases[normalizeEquipmentDescription(description)];
  if (descriptionRateCode) return ratesByPartNumber.get(descriptionRateCode);

  const key = (partNumber ?? "").trim().toUpperCase();
  if (!key) return undefined;

  const normalizedKey = normalizeBomiPartNumber(key);
  const aliasedKey = partNumberAliases[key] ?? partNumberAliases[normalizedKey] ?? key;
  return ratesByPartNumber.get(aliasedKey) ?? ratesByPartNumber.get(normalizeBomiPartNumber(aliasedKey));
};

export const getEquipmentTargetWeeklyRate = (
  partNumber: string | null | undefined,
  description?: string | null
) => getEquipmentRateOptions(partNumber, description)?.target.weekly;

export const getEquipmentRateTierForWeeklyRate = (
  partNumber: string | null | undefined,
  weeklyRate: number,
  description?: string | null
): EquipmentRateTier | "custom" => {
  const options = getEquipmentRateOptions(partNumber, description);
  if (!options) return "custom";

  const matchingTier = (["minimum", "target", "premium"] as const).find(
    (tier) => options[tier].weekly === weeklyRate
  );

  return matchingTier ?? "custom";
};
