import { describe, expect, it } from "vitest";
import { matchesPart, supplierEdit, supplierName, supplierOptions, supplierRows } from "./supplierDirectory";

const suppliers = [
  {id: "a", name: "Планета Мото", version: 3, hidden: false},
  {id: "b", name: "Мото Север", version: 4, hidden: true},
];

const part = {
  id: 21, sku: "PAD-01", name: "Колодки", supplier_ref: "a", detail_version: 12,
  description: "Дисковые", codes: ["0001", "0002"], barcode: "0001",
};

describe("Справочник поставщиков", () => {
  it("нормализует пробелы в названии", () => {
    expect(supplierName("  Планета \tМото   ")).toBe("Планета Мото");
    expect(supplierName("   ")).toBe("");
  });

  it("находит поставщика по названию, связанному товару, артикулу и дополнительному штрихкоду", () => {
    for (const q of [" ПЛАНЕТА   мото", "КолоДКИ", "pad-01", "0002"]) {
      expect(supplierRows(suppliers, [part], false, q)).toEqual([{supplier: suppliers[0], items: [part]}]);
    }
    expect(matchesPart(part, "0003")).toBe(false);
  });

  it("не удаляет привязки скрытого поставщика и не предлагает его новым товарам", () => {
    const linked = {...part, supplier_ref: "b"};
    expect(supplierRows(suppliers, [linked], false, "0001")).toHaveLength(0);
    expect(supplierRows(suppliers, [linked], true, "0001")[0].items).toEqual([linked]);
    expect(supplierOptions(suppliers)).toEqual([suppliers[0]]);
    expect(supplierOptions(suppliers, "b")).toEqual(suppliers);
  });

  it("не перезаписывает фото, адрес и штрихкоды, сохраняет версию и описание", () => {
    for (const supplier of ["b", null]) {
      expect(supplierEdit(part, supplier)).toEqual({
        part: 21, name: "Колодки", sku: "PAD-01", previous: {name: "Колодки", sku: "PAD-01"},
        extra: {description: "Дисковые", version: 12, supplier},
      });
    }
    expect(() => supplierEdit({...part, detail_version: undefined}, null)).toThrow();
  });
});
