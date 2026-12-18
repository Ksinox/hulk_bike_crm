import assert from "node:assert/strict";

// Запускать с SHOT_ANIM=1. Только навигация, без отправки форм.
export async function run(page, ctx) {
  const phase = process.env.PHASE ?? "desk";
  const [width, height] = phase === "phone" ? [390, 844] : phase === "tablet" ? [1180, 820] : [1440, 940];
  const touch = phase !== "desk";
  await page.setViewport({ width, height, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  const requests = [];
  const monitor = req => {
    const url = new URL(req.url());
    if (url.pathname.startsWith("/api/") && req.method() === "GET") requests.push(url);
  };
  const button = async label => {
    const handle = await page.evaluateHandle(s => [...document.querySelectorAll("button")]
      .find(b => b.offsetWidth && b.innerText.trim().startsWith(s)), label);
    assert(handle.asElement(), label);
    if (touch) await handle.asElement().tap();
    else {
      await handle.asElement().focus();
      await page.keyboard.press("Enter");
    }
    await handle.dispose();
  };
  const waitRoute = async route => {
    await ctx.gotoRoute(route);
    await ctx.sleep(450);
    await page.waitForFunction(() => !document.querySelector(".hb-loading:not(.hb-short)"));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), route);
  };
  const count = path => requests.filter(u => u.pathname === path);
  await page.evaluate(() => localStorage.setItem("hulk-route", "progress"));
  await page.reload({waitUntil:"domcontentloaded"});
  await page.waitForSelector("[data-dev-tab]");
  page.on("request", monitor);
  try {
    await waitRoute("dashboard");
    await ctx.sleep(900);
    const cases = count("/api/debtors");
    assert.equal(cases.length, 1, "Главная должна запрашивать дела один раз");
    assert.equal(cases[0].searchParams.get("closed"), "1");
    await waitRoute("service");
    const jobs = () => count("/api/repair-jobs").map(u => u.searchParams.get("status"));
    assert(!jobs().includes("completed"), "Журнал загружается до открытия раздела");
    await button("Наша техника");
    await ctx.sleep(480);
    await button(touch ? "Завершённые" : "Журнал");
    await ctx.sleep(550);
    assert(jobs().includes("completed"));
    await button("В работе");
    for (const route of ["clients","rentals","finance","debtors","rassrochki","finance"]) {
      await waitRoute(route);
    }
    assert(count("/api/client-documents").length < 5, "Документы не должны запрашиваться для каждой строки");
    const notes = count("/api/stickers").filter(u => u.searchParams.has("entityId"));
    assert(notes.every(u => u.searchParams.has("includeDismissed")), "Повторная загрузка закреплённых заметок");
    console.log(phase, "проверены переходы, дела, фильтры ремонтов и заметки", {
      cases: cases.length, documents: count("/api/client-documents").length, notes: notes.length,
    });
  } finally {
    page.off("request", monitor);
  }
}
