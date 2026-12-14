import { expect, it } from "vitest";
import { emptyDraft, newRow, resolveRow } from "./addScooterDraft";

it("не переносит общий пробег из старого черновика партии на другую машину", () => {
  const common = { ...emptyDraft().common, mileage: "27160" };
  const row = { ...newRow(), slot: 44 };
  expect(resolveRow(row, common).mileage).toBe("");
  expect(resolveRow({ ...row, mileage: "0" }, common).mileage).toBe("0");
  expect(resolveRow({ ...row, mileage: "58100" }, common).mileage).toBe("58100");
});
