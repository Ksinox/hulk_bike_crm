import { describe, expect, it } from "vitest";
import { mayManageResidence, residenceInput } from "./clientResidence.js";

describe("адрес проживания", () => {
  it("различает пропуск, сброс и уточнение", () => {
    expect(residenceInput.parse(undefined)).toBeUndefined();
    expect(residenceInput.parse(null)).toBeNull();
    expect(residenceInput.parse("  ул. Садовая, 7  ")).toBe("ул. Садовая, 7");
    for (const input of [" ", "—", "Я".repeat(501)]) expect(residenceInput.safeParse(input).success).toBe(false);
  });
  it("показывает адрес только сотрудникам, работающим с клиентами", () => {
    for (const role of ["creator", "director", "admin"]) expect(mayManageResidence(role)).toBe(true);
    for (const role of ["accountant", "mechanic", ""]) expect(mayManageResidence(role)).toBe(false);
  });
});
