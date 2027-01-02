// The disposable hb17 fixture must have service rate «Замена фильтра 17» at 500 ₽,
// director, admin and mechanic accounts (stock consumption policy: own).
// Run Vite on 127.0.0.1:5182 against a local test API. Requires playwright + Chromium.
// STOCK_QA_ACCOUNTS: path to {pass,users:[{name,role}]} for the local fixture only.
// Optional STOCK_QA_CHROMIUM and STOCK_QA_SHOTS. Creates sample stock and an order.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const fixture = JSON.parse(fs.readFileSync(process.env.STOCK_QA_ACCOUNTS, "utf8"));
const shots = process.env.STOCK_QA_SHOTS;
const failures = [];
const dialog = page => page.getByRole("dialog").last();
const button = (page, name) => dialog(page).getByRole("button", { name, exact: true });
const select = (page, name) => button(page, name).click();
const open = (page, name) => page.locator(".hb-tabs-ops button").filter({ hasText: name }).click();
const row = (page, text) => dialog(page).locator(".hb-request").filter({ hasText: text }).first().click();
const close = page => select(page, "Закрыть");
const input = page => dialog(page).getByRole("spinbutton");
const repair = page => page.locator(".hb-repair");

async function account(browser, role, width = 1366) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 600 });
  const user = fixture.users.find(u => u.role === role);
  assert(user, role);
  page.setDefaultTimeout(25000);
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1" || url.protocol !== "http:") return route.abort();
    return route.continue();
  });
  page.on("pageerror", e => failures.push(e.message));
  page.on("response", r => {
    const { pathname } = new URL(r.url());
    if (r.status() >= 400 && pathname.startsWith("/api/stock")) failures.push([r.status(), pathname]);
  });
  await page.goto("http://127.0.0.1:5182/#/stock", { waitUntil: "domcontentloaded" });
  await page.getByText(user.name, { exact: true }).first().click();
  const field = page.locator("input[type=password]").first();
  await field.fill(fixture.pass);
  await field.press("Enter");
  await page.getByText("Текущие ремонты", { exact: true }).waitFor();
  return page;
}

async function checkLayout(page, label) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1)
      .map(a => a.finished.catch(() => {})));
  });
  const overflow = await page.evaluate(() => [
    document.documentElement, ...document.querySelectorAll("dialog[open],.hb-panel-body"),
  ].some(el => el.scrollWidth > el.clientWidth + 1));
  assert.equal(overflow, false, label);
  if (shots) await page.screenshot({ path: path.join(shots, label + ".png") });
}
async function run(browser) {
  const tag = Date.now().toString().slice(-8);
  const sku = "FILTER-" + tag;
  const item = "Фильтр масляный " + tag;
  const vehicle = "Yamaha Gear · " + tag;
  const director = await account(browser, "director");
  const admin = await account(browser, "admin");
  const mechanic = await account(browser, "mechanic", 390);
  const stock = director.locator("article.hb-part").filter({ hasText: sku }).locator(".hb-n");
  const section = name => repair(mechanic).locator("section").filter({ has: mechanic.getByRole("heading", { name, exact: true }) });
  async function current(page) {
    await open(page, "Текущие ремонты");
    await row(page, vehicle);
    await repair(page).waitFor();
  }
  async function request() {
    await select(mechanic, "Запросить со склада");
    await dialog(mechanic).getByLabel("Поиск детали").fill(sku);
    await row(mechanic, item);
    await input(mechanic).fill("11");
    assert(await button(mechanic, "Отправить запрос").isDisabled());
    await input(mechanic).fill("8");
    await checkLayout(mechanic, "51-request");
    await select(mechanic, "Отправить запрос");
    await repair(mechanic).getByText(/Ожидает выдачи/).waitFor();
  }
  async function install(amount) {
    await select(mechanic, "Выбрать деталь в мастерской");
    await dialog(mechanic).getByLabel("Поиск детали").fill(sku);
    await row(mechanic, "Для этого ремонта");
    await input(mechanic).fill(String(amount));
    await select(mechanic, "Подтвердить установку");
    await mechanic.locator(".hb-repair-confirm").waitFor({ state: "hidden" });
  }

  await director.getByRole("button", { name: "Добавить деталь", exact: true }).click();
  await dialog(director).locator("input[name=name]").fill(item);
  await dialog(director).locator("input[name=sku]").fill(sku);
  await input(director).fill("10");
  await select(director, "Добавить 10 шт.");
  await director.getByLabel("Поиск запчастей").fill(sku);
  await stock.filter({ hasText: "10 шт." }).waitFor();

  await open(director, "Создать заявку");
  await select(director, "Сторонний");
  await dialog(director).locator("input[name=person]").fill("Александр");
  await dialog(director).locator("input[name=vehicle]").fill(vehicle);
  await dialog(director).locator("textarea").fill("Плановое обслуживание");
  await select(director, "Создать заявку");
  await row(director, vehicle);
  await repair(director).waitFor();
  assert.equal(await button(director, "Взять в работу").count(), 0);
  assert.equal(await button(director, "Выбрать деталь в мастерской").count(), 0);
  await select(director, "Добавить из прайса");
  await row(director, "Замена фильтра 17");
  await director.keyboard.press("Escape");
  await dialog(director).getByLabel("Поиск работы").waitFor();
  await director.keyboard.press("Escape");
  await repair(director).waitFor();
  await select(director, "Добавить из прайса");
  await row(director, "Замена фильтра 17");
  await select(director, "Увеличить количество");
  await select(director, "Добавить в заказ");
  await repair(director).locator(".hb-repair-bill").getByText(/1\s*000 ₽/).waitFor();
  await checkLayout(director, "50-before");
  assert.equal(await stock.innerText(), "10 шт.");

  await open(mechanic, "Заявки");
  await row(mechanic, vehicle);
  await repair(mechanic).waitFor();
  assert.equal(await button(mechanic, "Добавить из прайса").count(), 0);
  assert.equal(await button(mechanic, "Запросить со склада").count(), 0);
  await select(mechanic, "Взять в работу");
  await row(mechanic, vehicle);
  await repair(mechanic).waitFor();
  await dialog(director).getByText(/В работе ·/).waitFor();
  await close(director);
  await close(mechanic);
  await current(mechanic);
  await request();
  await select(mechanic, "Запросить со склада");
  await dialog(mechanic).getByLabel("Поиск детали").fill(sku);
  await dialog(mechanic).getByText("Уже запрошено").waitFor();
  await close(mechanic);
  await director.locator(".hb-needs-issue").waitFor();
  await checkLayout(director, "52-notice");
  await open(director, "На выдачу");
  await row(director, item);
  await select(director, "Отклонить");
  await dialog(director).getByText(/Запрос отклонён/).waitFor();
  await close(director);
  await repair(mechanic).getByText(/Последний запрос · отклонено/).waitFor();
  assert.equal(await stock.innerText(), "10 шт.");

  await request();
  await open(admin, "На выдачу");
  await row(admin, item);
  await checkLayout(admin, "53-approve");
  await select(admin, "Выдать 8 шт.");
  await dialog(admin).getByText(/Выдано в мастерскую/).waitFor();
  await close(admin);
  await stock.filter({ hasText: "2 шт." }).waitFor();
  await repair(mechanic).getByText(/Последний запрос · выдано/).waitFor();
  await section("В мастерской").locator(":scope > .hb-repair-line").getByText("8 шт.", { exact: true }).waitFor();
  await section("Установлено").getByText(/Расход ещё не подтверждён/).waitFor();
  await checkLayout(mechanic, "54-issued");
  await install(2);
  await section("В мастерской").locator(":scope > .hb-repair-line").getByText("6 шт.", { exact: true }).waitFor();
  await section("Установлено").getByText("2 шт.", { exact: true }).waitFor();
  await checkLayout(mechanic, "55-partial");
  await install(1);
  await section("Установлено").getByText("3 шт.", { exact: true }).waitFor();
  await close(mechanic);

  await open(director, "Выдачи и возврат");
  await dialog(director).getByLabel("Поиск по выдачам").fill(item);
  const line = dialog(director).locator("article").filter({ hasText: item }).first();
  await line.getByText("Свободно в мастерской · 5 шт.").waitFor();
  await line.locator("summary").click();
  await line.getByRole("spinbutton").fill("5");
  director.once("dialog", d => d.accept());
  await line.getByRole("button", { name: "Вернуть на Основной склад" }).click();
  await line.locator("dd").nth(2).filter({ hasText: "5" }).waitFor();
  await close(director);
  await stock.filter({ hasText: "7 шт." }).waitFor();
  await current(director);
  await repair(director).getByText("3 шт.", { exact: true }).waitFor();
  await repair(director).getByText(/Нет деталей, ожидающих установки/).waitFor();
  assert.match(await repair(director).locator(".hb-repair-bill").innerText(), /1\s*000 ₽/);
  await checkLayout(director, "56-done");
  await current(mechanic);
  assert.doesNotMatch(await repair(mechanic).innerText(), /₽/);
  await checkLayout(mechanic, "57-mobile");
  assert.deepEqual(failures, []);
  console.log("OK", sku, "warehouse 7, workshop 0, installed 3, total 1000");
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.STOCK_QA_CHROMIUM || undefined });
  try { await run(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
