import { periodFor, toISODate, type BillingAnchorRow } from "./billingPeriod.js";

export function reservedIncomeName(name: string) {
  return ["продажа техники","погашение долгов","аренда с выкупом"].includes(name.trim().replace(/\s+/g, " ").toLowerCase());
}

type SaleReceipt = {
  id: number;
  price: number;
  urgent: boolean;
  scooterName: string | null;
  modelName: string | null;
  payCash: number;
  payTransfer: number;
  at: string;
};

// Отдельное пространство id для вычисленных движений. Положительные id — finance_entries.
// Даже при смешанной оплате сумма одна. Доли оплаты нужны только для расшифровки.
export function saleIncome(d: SaleReceipt, categoryId: number, anchors: BillingAnchorRow[]) {
  const [year, month, day] = d.at.split("-").map(Number);
  const date = new Date(year!, month! - 1, day!);
  const splitKnown = d.payCash >= 0 && d.payTransfer >= 0 && d.payCash + d.payTransfer === d.price;
  const name = d.scooterName?.trim() || d.modelName?.trim() || "Продажа техники";
  return {
    id: -d.id,
    kind: "income" as const,
    categoryId,
    name: `${name} · №${String(d.id).padStart(4, "0")}`,
    at: d.at,
    periodKey: toISODate(periodFor(date, anchors).start),
    amount: d.price,
    source: "sale" as const,
    sale: {
      id: d.id,
      urgent: d.urgent,
      cash: splitKnown ? d.payCash : null,
      transfer: splitKnown ? d.payTransfer : null,
    },
    recurringId: null,
    note: null,
  };
}
