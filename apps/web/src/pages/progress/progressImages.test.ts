import { existsSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { progressItems } from "../../data/progress";

describe("Иллюстрации раздела Развитие", () => {
  it("каждый снимок в задаче и каждом шаге доступен в публичной сборке", () => {
    const missing: string[] = [];
    for (const item of progressItems) {
      const paths = [
        ...(item.shots ?? []).flatMap(pair => [pair.before, pair.after]),
        ...(item.story ?? []).flatMap(step => step.imgs?.map(img => img.src) ?? []),
      ];
      for (const src of paths) {
        if (!src?.startsWith("/")) continue;
        const file = new URL("../../../public" + src, import.meta.url);
        if (!existsSync(file) || !statSync(file).size) missing.push(item.id + " " + src);
      }
    }
    expect(missing).toEqual([]);
  });
});
