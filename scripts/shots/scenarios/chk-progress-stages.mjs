/**
 * «Развитие» — рабочий период и завершённые этапы на разных вкладках.
 * PHASE=desk|tablet|phone node scripts/shots/shot.mjs scripts/shots/scenarios/chk-progress-stages.mjs
 */
import assert from "node:assert/strict";

const IPAD_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export async function run(page, ctx) {
  const phase = process.env.PHASE ?? "desk";
  if (phase === "tablet") await page.setUserAgent(IPAD_UA);
  if (phase === "phone") await page.setUserAgent(PHONE_UA);
  await page.setViewport(
    phase === "tablet"
      ? { width: 1180, height: 820, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
      : phase === "phone"
        ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
        : { width: 1440, height: 900, deviceScaleFactor: 1 },
  );
  await page.goto(ctx.base + "/", { waitUntil: "domcontentloaded" });
  await ctx.sleep(7000);
  await page.evaluate(() => {
    [...document.querySelectorAll("button")].find((b) => /Посмотрю позже|^Позже$/.test(b.textContent || ""))?.click();
  });
  await page.addStyleTag({
    content: "*,*::before,*::after{animation-duration:0s!important;transition-duration:0s!important}",
  });
  await ctx.gotoRoute("progress");
  const now = '[data-dev-tab="now"]';
  const done = '[data-dev-tab="done"]';
  const archive = 'section[aria-label="Завершённые этапы"]';
  const cards = '[id^="progress-item-"]';
  const toggle = async (selector, key = "Enter") => {
    await page.waitForSelector(selector, { visible: true });
    if (phase === "desk") {
      await page.focus(selector);
      await page.keyboard.press(key);
    } else {
      await page.tap(selector);
    }
    await ctx.sleep(400);
  };
  const screen = async name => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await ctx.sleep(500);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await ctx.shot("stages-" + name + "-" + phase, { jpeg: true });
  };

  await page.waitForSelector(now, { visible: true });
  if (await page.$(done + '[aria-selected="true"]')) await toggle(now);
  if (await page.$('[aria-label="Свежие правки"]')) {
    if (phase === "desk") await page.keyboard.press("Escape");
    else await toggle('[aria-label="Свежие правки"] button:last-child');
  }
  await page.waitForSelector("#progress-item-bug-38");
  const current = await page.$$eval(cards, els => els.map(el => [el.id, el.querySelector("button span").innerText]));
  assert.deepEqual(current.slice(0, 7), Array.from({ length: 7 }, (_, i) => ["progress-item-bug-" + (38 + i), String(i + 1)]));
  assert.equal(await page.$(archive), null);
  assert.match(await page.evaluate(() => document.body.innerText), /14 декабря 2026 — 14 марта 2027/);
  await screen("current");
  const first = "#progress-item-bug-38 button";
  await toggle(first);
  const loaded = '.dev-viewer[open] [data-ready="true"]';
  await page.waitForSelector(loaded);
  await toggle('.dev-cases button:nth-child(2)');
  await page.waitForSelector(loaded);
  assert.equal(await page.$(".demo-toolbar, .demo-slider, .demo-viewport img"), null);
  const scene = ".motion-studio[inert]";
  await page.waitForSelector(scene);
  await page.waitForSelector(scene + '[data-step="menu"]', { timeout: 8000 });
  assert.match(await page.$eval(".demo-caption", el => el.innerText), /На период/);
  const measure = () => page.$eval(".demo-viewport", el => {
    const clock = el.getAnimations().find(a => a.id === "crm-demo");
    return [clock.effect.getTiming().iterations === Infinity, clock.playState];
  });
  assert.deepEqual(await measure(), [true, "running"]);
  await toggle('[aria-label="Описание задачи"]');
  await page.waitForSelector('.dev-detail[open]');
  assert.deepEqual(await measure(), [true, "paused"]);
  await page.keyboard.press("Escape");
  await page.waitForSelector('.dev-detail[open]', { hidden: true });
  assert(await page.$(loaded), "Закрытие описания должно вернуть к показу");
  assert.deepEqual(await measure(), [true, "running"]);
  assert(await page.$eval(".demo-caption", el => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    return [r.top + 2, r.bottom - 2].every(y => el.contains(document.elementFromPoint(x, y)));
  }), "Подпись не должна уходить под нижнюю навигацию");
  await screen("demo");
  if (phase === "phone") await toggle('[aria-label="К списку задач"]');

  await toggle(done);
  await page.waitForSelector(archive);
  assert.equal(await page.$(cards), null);
  const completed = archive + " > section > button";
  const labels = await page.$$eval(completed, els => els.map(el => el.innerText.replace(/\s+/g, " ")));
  assert.match(labels[0], /13 октября — 13 декабря 2026 (?:· )?37 пунктов/);
  assert.match(labels[1], /24 августа — 24 сентября 2026 (?:· )?171 пункт/);
  assert((await page.evaluate(() => document.body.innerText)).includes("Выпуски CRM"));
  await screen("done");
  for (const [i, count] of [37, 171].entries()) {
    const button = archive + " > section:nth-of-type(" + (i + 1) + ") > button";
    await toggle(button);
    assert.equal((await page.$$(cards)).length, count);
    assert.equal(await page.$("#progress-item-bug-38"), null);
    if (!i) {
      await screen("expanded");
      await toggle("#progress-item-bug-1 button[aria-expanded]");
      await page.waitForFunction(() => document.querySelector("#progress-item-bug-1 img")?.naturalWidth > 0);
    }
    await toggle(button);
  }
  await toggle(now);
  assert.equal((await page.$$(cards)).length, current.length);
  assert.equal(await page.$('[aria-label="Свежие правки"]'), null);
  console.log(phase, "период, оба этапа, скриншоты и возврат проверены");
}
