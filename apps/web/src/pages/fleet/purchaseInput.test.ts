import { describe, expect, it } from "vitest";
import { parsePurchaseInput } from "./purchaseInput";

describe("Цена при приёмке техники", () => {
  it.each([["", null], ["0", 0], ["85 000", 85000], ["85\u202f000", 85000], ["100000000", 100000000]] as const)(
    "читает %s без изменения суммы", (raw, value) => {
      expect(parsePurchaseInput(raw)).toEqual({ value, error: null });
    },
  );
  it.each(["-120", "12,34", "12.34", "1e3", "1 00", "100000001", "1000000000", "85О00"])(
    "не превращает %s в другую цену", raw => {
      expect(parsePurchaseInput(raw)).toEqual({ value: null, error: expect.any(String) });
    },
  );
});
