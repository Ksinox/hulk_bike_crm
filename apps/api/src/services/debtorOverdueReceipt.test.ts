import { describe, it, expect } from "vitest";
import { planOverdueReceipt, isRentDebtPayment } from "./debtorOverdueReceipt.js";
import { overdueBill } from "./overdueBill.js";

const at = (day: number) => new Date(Date.UTC(2026, 11, day, 9));
const lease = { status:"active", endPlannedAt:at(15), rate:600, rateUnit:"day", equipmentJson:[] };
const transfer = (amount: number) => ({ transfer:amount, cash:0, deposit:0 });
type Entries = Parameters<typeof overdueBill>[1];
type Plan = ReturnType<typeof planOverdueReceipt>;

function post(plan: Plan, before: Entries = []) {
  const events = [...before];
  const add = (kind: string, amount: number, fineBasis: Entries[number]["fineBasis"]) => {
    if (!amount) return;
    events.push({ id: events.length + 1, kind, amount, fineBasis, createdAt: at(20),
      appliedToEndPlanned: kind !== "overdue_fine_payment" });
  };
  add("overdue_days_payment", plan.rent, {dayDelta:plan.dayDelta});
  add("overdue_fine_carry", plan.carry, plan.fineBasis);
  add("overdue_fine_payment", plan.fine, {asOf:plan.paidOn});
  return events;
}

describe("Приём денег по открытой аренде в «Должниках»", () => {
  it.each([1, 200, 599, 600, 2405, 2999, 3000, 3400, 4499, 4500])("долг уменьшается ровно на %i ₽", amount => {
    const plan = planOverdueReceipt(lease, [], at(20), transfer(amount));
    expect(plan.remainder).toEqual([]);
    expect(plan.payments.reduce((s,p)=>s + p.amount, 0)).toEqual(amount);
    const after = overdueBill({ ...lease, endPlannedAt:plan.endPlannedAt }, post(plan), "2026-12-20");
    expect(after.total).toBe(4500 - amount);
    expect(after.days).toBe(5 - Math.min(5, Math.floor(amount / 600)));
    expect(after.dayCredit).toBe(amount < 3000 ? amount % 600 : 0);
  });
  it("доплата за часть суток переносит один штраф, без списания штрафа или пополнения депозита", () => {
    const first = planOverdueReceipt(lease, [], at(20), transfer(200));
    const prior = post(first);
    const second = planOverdueReceipt(lease, prior, at(20), {cash:100,deposit:200,transfer:100});
    expect(second.paidPeriod).toMatchObject({days:1,partial:0,amount:400});
    expect(second.payments.map(p=>[p.method,p.amount])).toEqual([["deposit",200],["cash",100],["transfer",100]]);
    const after = overdueBill({...lease,endPlannedAt:second.endPlannedAt},post(second,prior),"2026-12-20");
    expect(after).toMatchObject({total:3900,carried:300,current:1200});
  });
  it("закрывает дни и штраф на дату поступления, оставшиеся средства требуют отдельного основания", () => {
    const plan = planOverdueReceipt(lease, [], at(16), {deposit:200,cash:500,transfer:400});
    expect(plan.remainder).toEqual([{amount:200,method:"transfer"}]);
    expect(plan.payments.map(p=>[p.type,p.method,p.amount])).toEqual([
      ["rent","deposit",200],["rent","cash",400],["fine","cash",100],["fine","transfer",200],
    ]);
    expect(overdueBill({...lease,endPlannedAt:plan.endPlannedAt},post(plan),"2026-12-20"))
      .toMatchObject({total:3600,carried:0,current:1200});
  });
  it("не возвращает прощённый штраф при переносе", () => {
    const prior: Entries = [{id:1,kind:"overdue_fine_forgive",amount:300,createdAt:at(18),appliedToEndPlanned:false}];
    const plan = planOverdueReceipt(lease, prior, at(20), transfer(600));
    expect(overdueBill({...lease,endPlannedAt:plan.endPlannedAt},post(plan,prior),"2026-12-20"))
      .toMatchObject({total:3600,carried:0,current:1200});
  });
  it("в архиве платежи доступны для ручных начислений и паркинга без нового штрафа", () => {
    const plan = planOverdueReceipt({...lease,status:"completed"}, [], at(20), transfer(800));
    expect(plan.payments).toEqual([]);
    expect(plan.remainder).toEqual([{method:"transfer",amount:800}]);
  });
});

describe("Сверка с историей дела", () => {
  const payment = { type: "rent", note: "Оплата дней просрочки", debtorReceiptId: null,
    rollbackSnapshot: null, paidAt: at(16), createdAt: at(20) };
  it("долг в карточке уменьшен после заведения дела, но фактическое поступление раньше", () => {
    expect(isRentDebtPayment(payment, at(19))).toBe(true);
    expect(isRentDebtPayment(payment, at(21))).toBe(false);
  });
  it("новая операция после закрытия не меняет ни историю, ни график старого дела", () => {
    expect(isRentDebtPayment(payment, at(15), at(19))).toBe(false);
    expect(isRentDebtPayment(payment, at(15), at(20))).toBe(true);
    expect(isRentDebtPayment({...payment, type:"equipment_fee", note:"Доплата за экипировку"},at(15))).toBe(false);
    expect(isRentDebtPayment({...payment, type:"parking", note:"Оплата паркинга"},at(17))).toBe(true);
  });
  it("квитанция и её проводки не учитываются дважды", () => {
    expect(isRentDebtPayment({...payment,debtorReceiptId:"receipt-1"}, at(15))).toBe(false);
  });
  it("продление не считается погашением графика даже при разбивке на несколько частей", () => {
    for (const days of [1, 2, 3, 7]) {
      expect(isRentDebtPayment({...payment, note:`продление на ${days} дн (ожидает оплаты)`},at(15))).toBe(false);
    }
    expect(isRentDebtPayment({...payment, note:"Продление на 5 дн."},at(15))).toBe(false);
    expect(isRentDebtPayment({...payment, note:null, rollbackSnapshot:{kind:"extend"}},at(15))).toBe(false);
    expect(isRentDebtPayment({...payment, note:"Оплата 4 дн просрочки (продление endPlanned)", rollbackSnapshot:{kind:"extend"}},at(15))).toBe(true);
  });
});
