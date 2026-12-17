import { describe, it, expect } from "vitest";
import { currentProgressItems } from "../../data/progress";
import { camera, duration, frames, locate } from "./demoModel";
import { demos } from "./demos";
import { order, parkingStories } from "./parkingStories";

describe("Развитие · презентация", () => {
  it("охватывает все выпущенные пункты текущего этапа и задания заказчика", () => {
    const ids = currentProgressItems.filter(i => i.status === "live").map(i => i.id);
    expect(Object.keys(demos).sort()).toEqual(ids.sort());
    const requests = new Set(Object.values(demos).flatMap(d => d.requests));
    // Сбор отзывов (4) заказчик отложил.
    expect([...requests].sort((a,b) => a-b)).toEqual(Array.from({ length: 28 }, (_, i) => i + 1).filter(n => n !== 4));
  });
  it("каждая ситуация содержит самостоятельные шаги и цели в кадре", () => {
    const used = new Set<string>();
    for (const { variants } of Object.values(demos)) {
      expect(new Set(variants.map(v => v.label)).size).toBe(variants.length);
      expect(variants.length).toBeGreaterThan(0);
      for (const scenario of variants) {
        const { steps } = scenario;
        expect(steps.length).toBeGreaterThanOrEqual(2);
        if ("story" in scenario) {
          expect(scenario.steps.at(-1)?.target).toBeUndefined();
          expect(scenario.steps.every(s => s.ms >= 2200 && s.caption.length > 10 && s.area)).toBe(true);
          continue;
        }
        for (const { frame, x, y, focus: [cx, cy, w, h] } of scenario.steps) {
          expect(frames[frame]).toBeTruthy();
          used.add(frame);
          expect(Math.abs(cx - x), frame).toBeLessThan(w / 2);
          expect(Math.abs(cy - y), frame).toBeLessThan(h / 2);
        }
      }
    }
    expect([...used].sort()).toEqual(Object.keys(frames).sort());
  });
  it("различает начало, границу и конец при перемотке", () => {
    const { steps } = demos["bug-38"].variants[0];
    const end = steps.reduce((sum, s) => sum + duration(s), 0);
    expect(locate(steps, -1)).toMatchObject({index: 0, fraction: 0});
    expect(locate(steps, duration(steps[0]))).toMatchObject({index: 1, fraction: 0});
    expect(locate(steps, end)).toMatchObject({index: steps.length - 1, fraction: 1});
  });
  it("не смешивает начисления, фактическую оплату и новый срок в учебных примерах", () => {
    expect(order("later")).toMatchObject({ days: 3, amount: 500, paid: 0, next: "2026-12-22" });
    expect(order("now")).toMatchObject({ days: 3, amount: 500, paid: 500, next: "2026-12-22" });
    expect(order("free")).toMatchObject({ days: 3, amount: 0, paid: 0, next: "2026-12-22" });
    expect(order("retro")).toMatchObject({ days: 5, amount: 1000, paid: 0, next: "2026-12-20" });
  });
  it("показывает календарь, расчёт, решение директора и итог до повторного запуска", () => {
    for (const { steps } of parkingStories.payment) {
      expect(steps.slice(0, 5).map(s => s.panel)).toEqual(["home", "menu", "dates", "range", "order"]);
      expect(steps.slice(-2).map(s => s.panel)).toEqual(["director", "result"]);
      const length = steps.reduce((sum, s) => sum + duration(s), 0);
      expect(locate(steps, (length - 1) % length).index).toBe(steps.length - 1);
      expect(locate(steps, (length + 1) % length).index).toBe(0);
    }
  });
  it("оставляет область у края кадра видимой и центрирует узкую картинку", () => {
    expect(camera([95, 10, 10, 20], 1000, 1000, 100, 200)).toEqual({ scale: 1, left: -900, top: 0 });
    expect(camera([50, 50, 100, 100], 300, 600, 800, 600)).toEqual({ scale: 1, left: 250, top: 0 });
  });
});
