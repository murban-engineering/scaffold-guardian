export interface QuotationEquipmentOrderEntry {
  display_order?: number | null;
  created_at?: string | null;
  id?: string | null;
}

const compareFallbackOrder = (left: QuotationEquipmentOrderEntry, right: QuotationEquipmentOrderEntry) =>
  (left.created_at ?? "").localeCompare(right.created_at ?? "") ||
  (left.id ?? "").localeCompare(right.id ?? "");

export const sortQuotationEquipmentItems = <T extends QuotationEquipmentOrderEntry>(items: readonly T[]): T[] =>
  [...items].sort((left, right) => {
    const leftOrder = left.display_order;
    const rightOrder = right.display_order;

    if (leftOrder != null && rightOrder != null) {
      return leftOrder - rightOrder || compareFallbackOrder(left, right);
    }
    if (leftOrder != null) return -1;
    if (rightOrder != null) return 1;
    return compareFallbackOrder(left, right);
  });