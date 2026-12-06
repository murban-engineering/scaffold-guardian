ALTER TABLE public.quotation_line_items
  ADD COLUMN IF NOT EXISTS sort_order integer;

WITH ranked_line_items AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY quotation_id
      ORDER BY created_at ASC, id ASC
    ) - 1 AS item_order
  FROM public.quotation_line_items
)
UPDATE public.quotation_line_items AS line_item
SET sort_order = ranked_line_items.item_order
FROM ranked_line_items
WHERE line_item.id = ranked_line_items.id
  AND line_item.sort_order IS NULL;

CREATE INDEX IF NOT EXISTS idx_quotation_line_items_quotation_sort_order
  ON public.quotation_line_items (quotation_id, sort_order);
