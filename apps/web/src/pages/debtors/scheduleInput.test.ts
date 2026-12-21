import { describe, expect, it } from "vitest";
import { scheduleInput } from "./scheduleInput";

describe("Проверка взноса до расчёта графика", () => {
  const amount = (text: string, remaining = 7000) => scheduleInput("by_amount", text, remaining);
  it.each(["52000", "52 000 ₽", "7001", "0", "58", "-500", "1,50", "5.5", "1e3", "50 00", "5 000 и 100", "9".repeat(400)])("не подменяет ошибочный ввод %s", raw => {
    expect(amount(raw).value).toBeNull();
    expect(amount(raw).error).toBeTruthy();
  });
  it("допускает только взносы в пределах актуального остатка", () => {
    expect(amount("").value).toBeNull();
    expect(amount("59").value).toBe(59);
    expect(amount("7\u00a0000 ₽").value).toBe(7000);
    expect(amount("7000", 6999).value).toBeNull();
    expect(amount("1", 1).value).toBe(1);
    expect(amount("1", 0).value).toBeNull();
  });
  it("учитывает лимит количества и минимум в один рубль", () => {
    for (const raw of ["0", "61", "-3", "1.5", ""]) expect(scheduleInput("by_count", raw, 7000).value).toBeNull();
    expect(scheduleInput("by_count", "60", 7000).value).toBe(60);
    expect(scheduleInput("by_count", "3", 2).value).toBeNull();
    expect(scheduleInput("by_count", "2", 2).value).toBe(2);
  });
});

it("на границе 120 взносов не меняет сумму и не создаёт лишний взнос", () => {
  expect(scheduleInput("by_amount", "100", 12000).value).toBe(100);
  expect(scheduleInput("by_amount", "100", 12001).value).toBeNull();
  expect(scheduleInput("by_amount", "100", 11901).value).toBe(100);
});
