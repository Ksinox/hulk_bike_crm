import type { ApiActivityItem } from "@/lib/api/activity";
import { receiptDetails } from "../dashboard/journalLine";
import { dealPayment } from "../dashboard/dealJournalModel";

const labels = {cash:"Наличные", transfer:"Безнал", card:"Безнал", deposit:"Депозит"};
type Method = keyof typeof labels;
type Sources = { cash?: number; transfer?: number; depositSpent?: number };
type Payment = Sources & {
  method?: string; amount?: number; received?: number; split?: Sources;
  parts?: {method: string; amount: number}[]; parking?: {amount?: number};
};
const label = (method?: string) => method && Object.hasOwn(labels,method) ? labels[method as Method] : "";
const joined = (parts: string[]) => [...new Set(parts.filter(Boolean))].join(" + ");

// Подпись относится к конкретному событию. Способ из текущей аренды
// мог измениться и не описывает более ранние оплаты.
export function clientPayment(item: ApiActivityItem): string {
  const deal = dealPayment(item);
  if (deal) return joined(deal.parts.map(p=>label(p.kind))) || "Способ не указан";
  const debtor = item.entity === "debtor" && item.action === "payment_received";
  const service = item.entity === "service_order" &&
    ["service_order_created","service_order_advance","service_order_paid"].includes(item.action);
  const rental = item.entity === "rental" && ["created","payment","debt_payment","rental_extended",
    "parking_paid","damage_payment","security_topped_up","equipment_changed","deposit_withheld"].includes(item.action);
  if (!debtor && !service && !rental && !(item.entity === "damage_report" && item.action === "payment")) return "";
  const m = (debtor ? receiptDetails(item) : item.meta ?? {}) as Payment;
  const amount=m.amount ?? m.parking?.amount;
  if (amount != null && amount <= 0) return "";
  if (Array.isArray(m.parts) && m.parts.length) {
    if (m.parts.some(p=>!label(p.method) || !(p.amount > 0)) ||
        amount !== m.parts.reduce((n,p)=>n+p.amount,0)) return "Способ не указан";
    return joined(m.parts.map(p=>label(p.method)));
  }
  const wallet=m.depositSpent ?? 0;
  if (wallet && (wallet===amount || m.received===0)) return labels.deposit;
  const cash=m.cash ?? m.split?.cash, transfer=m.transfer ?? m.split?.transfer;
  if (cash != null || transfer != null) {
    const total=(cash ?? 0)+(transfer ?? 0)+wallet;
    if (amount != null && total !== amount) return "Способ не указан";
    return joined([cash ? labels.cash : "",transfer ? labels.transfer : "",wallet ? labels.deposit : ""]);
  }
  if (m.method==="mixed") return wallet ? "Смешанная оплата с депозитом" : joined([labels.cash,labels.transfer]);
  if (label(m.method)) return joined([label(m.method),wallet ? labels.deposit : ""]);
  if (debtor || amount || ["payment","debt_payment","damage_payment","parking_paid","service_order_advance"].includes(item.action))
    return "Способ не указан";
  return "";
}
