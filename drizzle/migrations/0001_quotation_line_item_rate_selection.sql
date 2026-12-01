ALTER TABLE public.quotation_line_items
  ADD COLUMN IF NOT EXISTS billing_frequency text,
  ADD COLUMN IF NOT EXISTS rate_tier text,
  ADD COLUMN IF NOT EXISTS monthly_rate numeric;

ALTER TABLE public.quotation_line_items
  ADD CONSTRAINT quotation_line_items_billing_frequency_check
    CHECK (billing_frequency IS NULL OR billing_frequency IN ('weekly', 'monthly')),
  ADD CONSTRAINT quotation_line_items_rate_tier_check
    CHECK (rate_tier IS NULL OR rate_tier IN ('minimum', 'target', 'premium')),
  ADD CONSTRAINT quotation_line_items_monthly_rate_check
    CHECK (monthly_rate IS NULL OR monthly_rate >= 0);

COMMENT ON COLUMN public.quotation_line_items.billing_frequency IS 'New rate-card quotations only; NULL preserves legacy weekly billing.';
COMMENT ON COLUMN public.quotation_line_items.rate_tier IS 'Selected rate-card tier for new quotations; NULL preserves legacy pricing.';
COMMENT ON COLUMN public.quotation_line_items.monthly_rate IS 'Selected per-item monthly rate for monthly-billed new quotations.';