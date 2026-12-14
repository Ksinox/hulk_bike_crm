import { LANDLORD } from "./landlord.js";

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const date = (d: Date | null) => d?.toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" }) ?? "____________";

export function rentalDebtDocument(kind: "claim" | "receipt", name: string,
  r: { id: number; startAt: Date; endActualAt: Date | null }, amount: number) {
  const title = kind === "claim" ? "Досудебная претензия" : "Расписка о задолженности";
  const sum = amount.toLocaleString("ru-RU") + " руб.";
  const tenant = escape(name);
  const owner = escape(LANDLORD.fullName);
  const contract = "по договору проката № " + r.id + " от " + date(r.startAt);
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${title}</title>
  <style>@page{size:A4;margin:22mm}body{max-width:170mm;margin:0 auto;font:14pt/1.5 "Times New Roman",serif;color:#111}
  h1{text-align:center;font-size:18pt;margin:30pt 0 20pt}p{margin:14pt 0}.sign{margin-top:42pt}
  @media screen{body{padding:24px}}</style></head><body>
  <p>Арендодатель · ${owner}<br>Арендатор · ${tenant}</p>
  <h1>${title}</h1>
  <p>Дата составления ${date(new Date())} &nbsp; Место ________________________</p>
  ${kind === "claim" ? `<p>${tenant}, прошу погасить задолженность ${contract}. Транспортное средство возвращено ${date(r.endActualAt)}.</p>
    <p>Остаток к оплате на дату составления претензии составляет <b>${sum}</b>.</p>
    <p>Срок оплаты до __________________. Способ оплаты ________________________________.</p>
    <p class="sign">Арендодатель __________________ / ${owner}</p>
    <p class="sign">Претензию получил(а) __________________ / ${tenant}</p>` :
    `<p>Я, ${tenant}, паспорт ____________________________, подтверждаю задолженность перед ${owner} ${contract} в размере <b>${sum}</b>.</p>
    <p>Транспортное средство возвращено ${date(r.endActualAt)}. Обязуюсь погасить задолженность до ________________________.</p>
    <p>Порядок погашения ___________________________________________________________</p>
    <p class="sign">Подпись арендатора __________________ / ${tenant}</p>`}
  </body></html>`;
}
