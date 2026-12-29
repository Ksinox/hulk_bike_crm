import type { ApiActivityItem } from "@/lib/api/activity";
import { receiptDetails } from "../dashboard/journalLine";
import { dealPayment } from "../dashboard/dealJournalModel";

const labels = {cash:"Наличные", transfer:"Безнал", deposit:"Депозит"};
type Method = keyof typeof labels;
type Sources = { cash?: number; transfer?: number; depositSpent?: number };
type Payment = Sources & {
  method?: string; amount?: number; received?: number; split?: Sources;
  totalDelta?: number; cashAmount?: number; payNow?: boolean;
  parts?: {method: string; amount: number}[]; parking?: {amount?: number};
};
export type ClientPayment = {
  label: string;
  parts: {kind: Method; label: string; amount?: number}[];
  total?: number;
  initial?: boolean;
};
const unknown: ClientPayment = { label:"Способ не указан", parts:[] };
const valid = (value:number) => Number.isSafeInteger(value) && value >= 0;
const kindOf = (method?: string) => method === "card" ? "transfer" :
  method && Object.hasOwn(labels,method) ? method as Method : undefined;

function receipt(total:number|undefined, entries:{method:string;amount:number}[]): ClientPayment {
  const sums = {cash:0, transfer:0, deposit:0};
  for (const {method,amount} of entries) {
    const kind = kindOf(method);
    if (!kind || !valid(amount)) return unknown;
    sums[kind] += amount;
  }
  const sum = sums.cash + sums.transfer + sums.deposit;
  if (!sum || !valid(sum) || (total != null && total !== sum)) return unknown;
  const parts = (Object.keys(sums) as Method[]).filter(k=>sums[k]>0)
    .map(kind=>({kind,label:labels[kind],amount:sums[kind]}));
  return {parts, total:sum, label:parts.map(p=>p.label).join(" + ")};
}

// Подпись относится к конкретному событию. Способ из текущей аренды
// мог измениться и не описывает более ранние оплаты.
export function paymentInfo(item: ApiActivityItem): ClientPayment | undefined {
  const deal = dealPayment(item);
  if (deal) return {
    ...receipt(deal.amount,deal.parts.map(p=>({method:p.kind,amount:p.value}))),
    initial:deal.initial, total:deal.amount,
  };
  const debtor = item.entity === "debtor" && item.action === "payment_received";
  const service = item.entity === "service_order" &&
    ["service_order_created","service_order_advance","service_order_paid"].includes(item.action);
  const rental = item.entity === "rental" && ["created","payment","debt_payment","rental_extended",
    "parking_paid","damage_payment","security_topped_up","equipment_changed","deposit_withheld"].includes(item.action);
  if (!debtor && !service && !rental && !(item.entity === "damage_report" && item.action === "payment")) return;
  const m = (debtor ? receiptDetails(item) : item.meta ?? {}) as Payment;
  const wallet = m.depositSpent ?? 0;
  if (item.action === "equipment_changed" && m.payNow === false && !wallet) return;
  const amount = m.amount ?? m.parking?.amount ??
    (m.received != null ? m.received + wallet : m.payNow ? m.totalDelta : undefined);
  if (amount != null && amount <= 0) return;
  if (amount != null && !valid(amount)) return unknown;
  const missing = {...unknown, total:amount};
  const verified = (entries:{method:string;amount:number}[]) => {
    const result = receipt(amount,entries);
    return result.parts.length ? result : missing;
  };
  if (Array.isArray(m.parts) && m.parts.length) {
    if (amount == null || m.parts.some(p=>!p || !(p.amount > 0))) return missing;
    return verified(m.parts);
  }
  let cash = m.cash ?? m.split?.cash, transfer = m.transfer ?? m.split?.transfer;
  if (cash == null && transfer == null && m.method === "mixed" && m.cashAmount != null && amount != null) {
    cash = m.cashAmount;
    transfer = amount - wallet - cash;
  }
  if (cash != null || transfer != null) {
    return verified([
      {method:"cash",amount:cash ?? 0},{method:"transfer",amount:transfer ?? 0},
      {method:"deposit",amount:wallet},
    ]);
  }
  if (wallet && wallet === amount) return receipt(amount,[{method:"deposit",amount:wallet}]);
  const kind = kindOf(m.method);
  if (wallet && kind && kind !== "deposit" && amount != null) {
    return verified([{method:kind,amount:amount-wallet},{method:"deposit",amount:wallet}]);
  }
  if (m.method === "mixed" || (wallet && kind !== "deposit")) return {label:"Смешанная оплата",parts:[],total:amount};
  if (kind) return {label:labels[kind],parts:[{kind,label:labels[kind],amount}],total:amount};
  if (debtor || amount || ["payment","debt_payment","damage_payment","parking_paid","service_order_advance"].includes(item.action))
    return missing;
}

export function clientPayment(item: ApiActivityItem): string {
  return paymentInfo(item)?.label ?? "";
}
