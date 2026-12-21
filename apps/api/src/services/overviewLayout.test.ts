import { describe, expect, it } from "vitest";
import { overviewLayout, readOverviewLayout } from "./overviewLayout.js";

describe("Личный вид обзора финансов", () => {
  const prefs = { income:true, expense:false, budgets:false, journal:true };
  it("выбирает три карточки только менеджеру", () => {
    expect(readOverviewLayout(undefined, "admin").view).toBe("classic");
    for (const role of ["director", "creator", "accountant"]) {
      expect(readOverviewLayout(undefined, role).view).toBe("summary");
    }
  });
  it("соблюдает явный выбор в обоих направлениях", () => {
    for (const role of ["admin", "director"]) for (const view of ["summary", "classic"]) {
      const value = {...prefs, view};
      expect(readOverviewLayout(JSON.stringify(value),role)).toEqual(value);
    }
  });
  it("сохраняет состав обзора при замене старого вида, отклоняет его при записи", () => {
    for (const view of ["compact","trend","flow","scale","rings","receipt"]) {
      const old = {...prefs,view};
      expect(readOverviewLayout(JSON.stringify(old),"admin")).toEqual({...prefs,view:"classic"});
      expect(readOverviewLayout(JSON.stringify(old),"director")).toEqual({...prefs,view:"summary"});
      expect(overviewLayout.safeParse(old).success).toBe(false);
    }
    expect(overviewLayout.safeParse({...prefs,view:"classic",userId:1}).success).toBe(false);
    expect(readOverviewLayout("{","admin")).toEqual({view:"classic",income:true,expense:true,budgets:true,journal:true});
  });
});
