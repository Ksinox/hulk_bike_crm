import type { DebtSummary } from "@/lib/api/debt";

const day = 86_400_000;
const moscowDate = new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Moscow", year:"numeric", month:"2-digit", day:"2-digit"});
const plus = (iso: string, n: number) => new Date(Date.parse(iso) + n * day).toISOString().slice(0, 10);
const short = (iso: string, year = false) => iso.slice(year ? 0 : 5, 10).split("-").reverse().join(".");
function period(from: string, to: string, separator = " – ") {
  const withYear = from.slice(0,4) !== to.slice(0,4);
  return from === to ? short(to) : short(from, withYear) + separator + short(to, withYear);
}

type Item = { key: string; label: string; amount: number };
type Bill = NonNullable<DebtSummary["fineDetail"]>;

// В составе долга выводим только открытые суммы. Дата в форме оплаты
// может отличаться от сегодняшней, поэтому для неё сохраняем отдельный расчёт.
export function overdueLines(bill: Bill, days = bill.days): Item[] {
  const rows: Item[] = [];
  if (days > 0) {
    const dates = period(plus(bill.end,1), plus(bill.end,days));
    const rent = days === bill.days ? bill.daysCharge : days * bill.daily - (bill.dayCredit ?? 0);
    const fine = days === bill.days ? bill.current : days * bill.perDay - (bill.charge - bill.current);
    if (rent > 0) rows.push({key:"rent", label:"Аренда · " + dates, amount:rent});
    if (fine > 0) rows.push({key:"fine", label:"Штраф · " + dates, amount:fine});
  }
  const history = bill.history.filter(p => p.balance > 0);
  if (history.reduce((s,p) => s + p.balance,0) === bill.carried) {
    for (const p of history) {
      rows.push({key:"carry-" + p.id, amount:p.balance, label:p.from && p.to
        ? "Штраф · " + period(p.from,p.to) : "Штраф от " + short(p.recorded,true)});
    }
  } else if (bill.carried > 0) {
    rows.push({key:"carry", label:"Штраф за прошлые дни", amount:bill.carried});
  }
  return rows;
}

// Берём срок из исходного продления. Дата создания платежа не определяет
// период аренды, в том числе при оплате задним числом.
export function pendingRentLines(data: Pick<DebtSummary,"pendingRent" | "payments">): Item[] {
  const total = data.pendingRent ?? 0;
  if (!total) return [];
  const open = (data.payments ?? []).filter(p => !p.paid && p.type === "rent" && p.amount > 0);
  if (open.reduce((s,p) => s+p.amount,0) !== total) return [{key:"pending",label:"Аренда",amount:total}];
  return open.map(p => {
    const snap = p.rollbackSnapshot;
    const days = snap?.extraDays;
    const before = Date.parse(snap?.endPlannedAt ?? "");
    let label = "Аренда";
    if (snap?.kind === "extend" && days && Number.isSafeInteger(days) && days > 0 &&
        Number.isFinite(before) && Number.isFinite(new Date(before+days*day).getTime())) {
      const start = moscowDate.format(before);
      label = "Продление · " + period(start, plus(start,days), " → ");
    } else if (snap?.kind === "extend" || /^продление/i.test(p.note ?? "")) {
      label = "Продление аренды";
    }
    return {key:"pending-" + p.id, label, amount:p.amount};
  });
}
