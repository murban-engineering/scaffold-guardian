ALTER TABLE public.quotation_line_items ADD COLUMN display_order integer;

WITH ordered_items AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY quotation_id ORDER BY created_at ASC, id ASC) - 1 AS display_order
  FROM public.quotation_line_items
)
UPDATE public.quotation_line_items AS line_item
SET display_order = ordered_items.display_order
FROM ordered_items
WHERE line_item.id = ordered_items.id;

CREATE INDEX IF NOT EXISTS quotation_line_items_quotation_display_order_idx
  ON public.quotation_line_items (quotation_id, display_order);

COMMENT ON COLUMN public.quotation_line_items.display_order IS 'Preserves the equipment order entered on the quotation.';