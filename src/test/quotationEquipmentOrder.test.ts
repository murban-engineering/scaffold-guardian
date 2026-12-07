import { describe, expect, it } from "vitest";
import { sortQuotationEquipmentItems } from "@/lib/quotationEquipmentOrder";

describe("quotation equipment display order", () => {
  it("reopens equipment in the order entered, from base jacks upward", () => {
    const savedItems = [
      { id: "connector", display_order: 2, description: "connectors" },
      { id: "standard", display_order: 1, description: "standards" },
      { id: "base-jack", display_order: 0, description: "base jacks" },
    ];

    expect(sortQuotationEquipmentItems(savedItems).map((item) => item.description)).toEqual([
      "base jacks",
      "standards",
      "connectors",
    ]);
  });
});