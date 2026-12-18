// Проверка каждого варианта «Развития» в реальном браузере.
// PHASE=desk|tablet|phone node scripts/shots/shot.mjs scripts/shots/scenarios/chk-progress-scenes.mjs
import assert from "node:assert/strict";

export async function run(page, ctx) {
  const phase = process.env.PHASE ?? "desk";
  const [width, height] = phase === "phone" ? [390, 844] : phase === "tablet" ? [1180, 820] : [1440, 940];
  const touch = phase !== "desk";
  await page.setViewport({ width, height, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  await ctx.gotoRoute("progress");
  await page.waitForSelector('[data-dev-tab="now"]');
  if (await page.$('[data-dev-tab="done"][aria-selected="true"]')) await page.click('[data-dev-tab="now"]');
  const tasks = ".dev-browser li";
  await page.waitForSelector(tasks);
  const ids = await page.$$eval(tasks, els => els.map(el => el.id));
  const forbidden = [];
  const monitor = req => {
    const path = new URL(req.url()).pathname;
    if (/\/progress\//.test(path) && req.resourceType() === "image" ||
        path.startsWith("/api/") && !["GET","OPTIONS","HEAD"].includes(req.method())) forbidden.push(path);
  };
  page.on("request", monitor);
  let count = 0;
  try {
    for (const id of ids) {
      await page.$eval("#" + id + " button", button => button.click());
      const controls = ".dev-cases button";
      await page.waitForSelector(".dev-viewer[open] [data-ready]");
      const cases = Math.max(1, (await page.$$(controls)).length);
      for (let i = 0; i < cases; i++) {
        if (cases > 1) await page.$eval(controls + ":nth-child(" + (i + 1) + ")", btn => btn.click());
        await page.waitForSelector(".dev-viewer[open] [data-ready]");
        const error = await page.$eval(".demo-film", async film => {
          const wait = () => new Promise(resolve => requestAnimationFrame(resolve));
          const cases = film.closest("dialog").querySelector(".dev-cases");
          if (cases && cases.scrollWidth > cases.clientWidth + 1) return "Не все варианты умещаются";
          const stage = film.querySelector(".demo-viewport");
          const root = stage.querySelector(".motion-studio[inert]");
          if (!root || stage.querySelector("img, video, canvas, iframe")) return "Нужны живые компоненты";
          const clock = stage.getAnimations().find(a => a.id === "crm-demo");
          if (clock?.effect.getTiming().iterations !== Infinity) return "Нет повтора";
          clock.pause();
          await clock.ready;
          const lengths = film.dataset.timing.split(",").map(Number);
          const rect = el => el.getBoundingClientRect();
          let ms = 0;
          for (const [j, len] of lengths.entries()) {
            clock.currentTime = ms + .93 * len;
            await wait();
            await wait();
            ms += len;
            const field = root.querySelector("[data-aim]");
            const v = rect(stage);
            if (field) {
              const b = rect(field);
              if (!b.width || !b.height || b.x < v.x-2 || b.y < v.y-2 || b.right > v.right+2 || b.bottom > v.bottom+2)
                return "Цель за кадром на шаге " + (j + 1);
              const input = field.matches("input") ? field : field.querySelector("input");
              if (input?.defaultValue && input.value !== input.defaultValue) return "Ввод не завершён";
            }
            if (j === lengths.length - 1) {
              const last = rect(root.querySelector('[data-scene="' + root.dataset.step + '"]'));
              if (last.x < v.x-2 || last.right > v.right+2 || last.y < v.y-2 || last.bottom > v.bottom+2)
                return "Итог не помещается";
            }
          }
          if (rect(film.querySelector(".demo-caption")).bottom > innerHeight + 1) return "Подпись за кадром";
          return "";
        });
        assert(!error, id + " / " + (i + 1) + " · " + error);
        count++;
      }
      if (width < 980) await page.keyboard.press("Escape");
    }
  } finally {
    page.off("request", monitor);
  }
  assert.deepEqual(forbidden, []);
  assert(ids.length && count >= ids.length);
  console.log(phase, ids.length, "задач,", count, "вариантов");
}
