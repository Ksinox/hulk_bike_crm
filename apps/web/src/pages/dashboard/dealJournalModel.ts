import type { ApiActivityItem, ActivityFilters } from "@/lib/api/activity";
import { journalNumber } from "./journalSearch";

export type Section = NonNullable<ActivityFilters["section"]>;
export type DealInfo = {
  id: number;
  scooterName: string | null;
  modelName: string | null;
  vin: string | null;
  clientName: string | null;
  clientId: number | null;
  urgent?: boolean;
};
export function dealIdOf(item: ApiActivityItem, section: Section) {
  return section === "sales"
    ? item.links?.dealId ?? (item.entity === "sale_deal" ? item.entityId : undefined)
    : item.links?.buyoutId ?? (item.entity === "buyout" ? item.entityId : undefined);
}

export const vehicle = (d?: DealInfo) => d?.scooterName || d?.modelName || "";
export const dealLabel = (section: Section, id: number) =>
  (section === "sales" ? "Продажа " : "Выкуп ") + journalNumber(id);

export function dealOption(section: Section, id: number, d?: DealInfo) {
  const title = dealLabel(section, id);
  return {
    kind: "deal" as const, id, title: [title, vehicle(d)].filter(Boolean).join(" · "),
    label: [title, vehicle(d)].filter(Boolean).join(" · "),
    hint: [d?.urgent ? "Срочный выкуп" : "", d?.clientName, d?.vin].filter(Boolean).join(" · ") || "История по номеру сделки",
  };
}

const normalize = (s: string) => s.trim().toLowerCase().replace(/ё/g,"е");
export function matchDeals(section: Section, raw: string, deals: DealInfo[], clientIds: Set<number>) {
  const term = normalize(raw);
  if (!term) return [];
  const number = /^(?:(?:продажа|выкуп|сделка)\s*)?[№#]?\s*0*([1-9]\d{0,8})$/.exec(term);
  const id = Number(number?.[1]);
  const exact = deals.find((d) => d.id === id);
  const words = term.split(/\s+/);
  const hits = deals.filter((d) => {
    if (d.id === id) return false;
    if (d.clientId && clientIds.has(d.clientId)) return true;
    const label = normalize([d.scooterName, d.modelName, d.vin, d.clientName].join(" "));
    return words.every(w => label.includes(w));
  }).map((d) => dealOption(section, d.id, d));
  // Оставляем поиск удалённого договора по явному номеру. Цифры телефона
  // не должны отправлять пользователя в историю несуществующей сделки.
  if (id && (exact || !clientIds.size || /[№#]|^продажа|^выкуп|^сделка/.test(term)))
    hits.unshift(dealOption(section, id, exact));
  return hits;
}

export type DealPayment = {
  amount: number;
  initial: boolean;
  parts: {label: string; value: number; kind: string}[];
  unknown: boolean;
};
type PaymentMeta = {
  price?: number; downPayment?: number; amount?: number;
  cash?: number; transfer?: number; cashPart?: number; transferPart?: number;
  depositSpent?: number; method?: string;
};
const valid = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
export function dealPayment(item: ApiActivityItem): DealPayment | undefined {
  const sale = item.entity === "sale_deal" && item.action === "signed";
  const initial = item.entity === "buyout" && item.action === "signed";
  if (!sale && !initial && !(item.entity === "buyout" && ["payment","closed"].includes(item.action))) return;
  const m = (item.meta ?? {}) as PaymentMeta;
  const entry = item.links?.initialPayment;
  // До появления поля downPayment сохранялась сумма взноса в тексте.
  const recorded = initial && item.summary.match(/ · взнос ([\d\s]+) ₽/u);
  const amount = sale ? m.price : initial ? m.downPayment ??
    (recorded ? Number(recorded[1].replace(/\s/g,"")) : entry?.amount) : m.amount;
  if (!valid(amount) || !amount) return;
  const p = initial && entry?.amount === amount && m.cash == null && m.transfer == null ? entry : undefined;
  const deposit = m.depositSpent ?? p?.depositSpent ?? (m.method === "deposit" ? amount : 0);
  const cash = m.cash ?? m.cashPart ?? p?.cash ?? (m.method === "cash" ? amount - deposit : 0);
  const transfer = m.transfer ?? m.transferPart ?? p?.transfer ?? (m.method === "transfer" ? amount - deposit : 0);
  const unknown = ![cash,transfer,deposit].every(valid) || cash + transfer + deposit !== amount;
  const parts = unknown ? [] : [
    {label:"Наличными", value:cash, kind:"cash"},
    {label:"Переводом", value:transfer, kind:"transfer"},
    {label:"С депозита", value:deposit, kind:"deposit"},
  ].filter((p) => p.value > 0);
  return {amount, initial, parts, unknown};
}
