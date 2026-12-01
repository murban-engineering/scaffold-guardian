ALTER TABLE public.quotation_line_items
  DROP CONSTRAINT IF EXISTS quotation_line_items_rate_tier_check;

ALTER TABLE public.quotation_line_items
  ADD CONSTRAINT quotation_line_items_rate_tier_check
    CHECK (rate_tier IS NULL OR rate_tier IN ('minimum', 'target', 'premium', 'custom'));