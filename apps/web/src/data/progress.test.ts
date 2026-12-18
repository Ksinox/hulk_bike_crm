import { describe, expect, it } from "vitest";
import {
  completedStages, currentProgressItems, currentStage, progressItems, PROGRESS_STAGES,
  progressSummary, stageItems, stageOf,
} from "./progress";

describe("Развитие по периодам", () => {
  it("оставляет один рабочий период с плановой датой окончания", () => {
    expect(PROGRESS_STAGES.filter(stage => !stage.closed)).toEqual([currentStage]);
    expect(currentStage).toMatchObject({ from: "2026-12-14", to: "2027-03-14" });
    expect(completedStages.map(stage => [stage.from, stage.to])).toEqual([
      ["2026-10-13", "2026-12-13"], ["2026-08-24", "2026-09-24"],
    ]);
  });

  it("переносит семь изменений без потери отметок и материалов", () => {
    const moved = currentProgressItems.slice(0, 7);
    expect(moved.map(item => item.id)).toEqual(["bug-38", "bug-39", "bug-40", "bug-41", "bug-42", "bug-43", "bug-44"]);
    expect(moved.map(item => item.num)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    expect(moved.every(item => item.updatedAt === "2026-12-14" && item.shots?.[0]?.after)).toBe(true);
    expect(progressSummary(moved)).toMatchObject({ total: 7, live: 7, percent: 100 });
  });

  it("продолжает нумерацию задач декабрьского этапа", () => {
    expect(currentProgressItems.map(v => v.num)).toEqual(currentProgressItems.map((_, i) => String(i + 1)));
    expect(currentProgressItems.slice(7).every(item=>item.group.endsWith("-december"))).toBe(true);
  });

  it("различает выпуск и проверку без отметки заказчика", () => {
    expect(currentProgressItems.slice(7,37).every(item=>item.status==="live")).toBe(true);
    const journal = currentProgressItems[36];
    expect(journal).toMatchObject({ id: "dec-37", num: "37", status: "live" });
    for (const item of [...currentProgressItems.slice(17, 19), journal]) {
      expect(item.updatedAt).toBe("2026-12-17");
      expect(item.story?.[0]?.imgs?.map(img=>img.label)).toEqual(["На компьютере", "На телефоне"]);
    }
  });

  it("не теряет пункты и не дублирует их между вкладками", () => {
    const all = PROGRESS_STAGES.flatMap(stage => stageItems(stage));
    expect(new Set(all.map(item => item.id)).size).toBe(progressItems.length);
    expect(all.length).toBe(progressItems.length);
    expect(currentProgressItems.every(item => stageOf(item) === currentStage)).toBe(true);
    expect(completedStages.map(stage => stageItems(stage).length)).toEqual([37, 171]);
    expect(completedStages.every(stage => stageItems(stage).every(item => item.status === "live"))).toBe(true);
  });
});
