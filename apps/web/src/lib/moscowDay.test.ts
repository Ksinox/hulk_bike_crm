import { expect, it } from "vitest";
import { moscowDay } from "./moscowDay";

it("возврат в полночь по Москве относится к наступившему дню", () => {
  expect(moscowDay("2026-12-18T20:59:59Z")).toBe("2026-12-18");
  expect(moscowDay("2026-12-18T21:00:00Z")).toBe("2026-12-19");
  expect(moscowDay("2026-12-19T00:00:00+03:00")).toBe("2026-12-19");
  expect(moscowDay(new Date("2026-12-31T21:00:00Z"))).toBe("2027-01-01");
});
