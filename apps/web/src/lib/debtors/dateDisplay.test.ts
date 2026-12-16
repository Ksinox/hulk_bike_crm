import { expect, test } from "vitest";
import { ruDate } from "./types";

test("ночной платёж виден в день зачисления по Москве, дата графика без времени сохраняется", ()=>{
  expect(ruDate("2026-12-14T21:15:00.000Z")).toBe("15.12.2026");
  expect(ruDate("2026-12-14")).toBe("14.12.2026");
});
