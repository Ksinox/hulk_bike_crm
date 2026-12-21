import { expect, it } from "vitest";
import { defaultLayout, views } from "./overviewLayout";

it("оставляет два варианта и сбрасывает вид по роли", () => {
  expect(Object.keys(views)).toEqual(["summary", "classic"]);
  expect(defaultLayout("admin").view).toBe("classic");
  expect(defaultLayout("director")).toEqual({...defaultLayout("admin"), view:"summary"});
});
