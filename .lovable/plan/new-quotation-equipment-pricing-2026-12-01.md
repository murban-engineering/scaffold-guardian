# New quotation equipment pricing

## What will change
- Update the equipment price selector to choose weekly or monthly billing and Minimum, Target, or Premium rates from the approved rate sheet.
- Match BOMI and OTNO part numbers even when the BOMI code has leading zeroes.
- Save the selected billing period and rate on quotation line items so Accounting uses the chosen price.
- Prorate new monthly-rate charges by billable calendar days, including when items are returned.
- Keep existing quotations on their current weekly billing calculations; do not change dispatch, returns, or inventory rules.

## Technical details
- Add nullable billing-period, rate-tier, and monthly-rate fields to `quotation_line_items`; existing rows remain unmarked and continue through the legacy weekly path.
- Extend the rate-card lookup to derive monthly Premium as weekly Premium × 4.33 and normalize numeric BOMI codes.
- Add tested helpers for rate bounds/lookup and calendar-day monthly proration; update Accounting's line totals and tax invoice details to use saved new-quote prices.
- Run focused tests and typecheck, then verify the equipment selection and resulting accounting values in the preview.