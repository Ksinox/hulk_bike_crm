type BuyoutReceipt = {
  id: number;
  buyoutDealId: number;
  paidAt: Date;
  amount: number;
  method: string;
  cash: number;
  depositSpent: number;
  direct: boolean;
};

type CaseReceipt = {
  buyoutDealId: number | null;
  paidAt: Date | null;
  amount: number | null;
  debtorId: number;
  debtorReceiptId: string | null;
};

// В выкупе есть все фактические поступления, в том числе принятые через дело.
// Старые прямые платежи тоже имеют direct_receipt=false. Этот флаг не
// определяет, поступили ли деньги. Сумму берём только из buyout_payments.
export function buyoutRevenue<T extends BuyoutReceipt, C extends CaseReceipt>(
  payments: T[], cases: C[],
) {
  const standalone: Omit<C, "buyoutDealId">[] = [];
  const links = new Map<string, CaseReceipt | null>();
  const key = (dealId: number, at: Date, amount: number) => [dealId, at.getTime(), amount].join(":");
  for (const { buyoutDealId, ...row } of cases) {
    if (buyoutDealId == null) {
      standalone.push(row);
      continue;
    }
    // Обе записи созданы в одной транзакции с одним моментом оплаты.
    // Связь нужна лишь для группировки частей общей квитанции по нескольким делам.
    if (!row.paidAt || !row.amount || !row.debtorReceiptId) continue;
    const k = key(buyoutDealId, row.paidAt, row.amount);
    links.set(k, links.has(k) ? null : { ...row, buyoutDealId });
  }

  const buyouts = payments.flatMap(({ direct, method, ...p }) => {
    const money = method === "deposit" ? 0 : p.amount - p.depositSpent;
    if (money <= 0) return [];
    // В ранних платежах обе колонки разбивки равны нулю, но способ оплаты известен.
    const cash = method === "cash" ? money : Math.min(money, Math.max(0, p.cash));
    const k = key(p.buyoutDealId, p.paidAt, p.amount);
    const link = direct ? null : links.get(k);
    if (link) links.delete(k);
    return [cash, money - cash].flatMap((amount, i) => amount > 0 ? [{
      ...p, amount, cash, id: -20_000_000_000 - p.id * 2 - i,
      type: "buyout", buyoutReceiptId: link?.debtorReceiptId ?? "buyout-" + p.id,
      ...(link && { debtorReceiptId: link.debtorReceiptId, debtorId: link.debtorId }),
      createdAt: p.paidAt, rentalId: null, paid: true,
      method: i ? "transfer" : "cash", excludedFromRevenue: false,
    }] : []);
  });
  return { buyouts, standalone };
}
