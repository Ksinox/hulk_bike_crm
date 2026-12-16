import { describe, expect, it } from "vitest";
import { applyPayment, computeProgress } from "./buyoutMath.js";
import { agreedSettlement, payoffQuote, settlementChanges, moscowDay } from "./buyoutSettlement.js";

const deal = { startDate: "2026-11-16", scooterPrice: 80000, total: 100000, downPayment: 20000, markup: 20000 };
const rows = [
  { id: 8, amount: 40000, paidAmount: 12000, dueDate: "2026-12-16" },
  { id: 9, amount: 40000, paidAmount: 0, dueDate: "2027-01-16" },
];

describe("Досрочный выкуп", () => {
  it("убирает только неиспользованную часть за 31 из 61 дней", () => {
    const q = payoffQuote(deal, rows, "2026-12-16");
    expect(q).toMatchObject({ left: 68000, elapsed: 30, span: 61, reduction: 10164,
      finalTotal: 89836, payable: 57836, paid: 32000 });
    expect(q.paid + q.payable).toBe(q.finalTotal);
    const changes = settlementChanges(rows, q.reduction);
    expect(changes).toEqual([{id:9,original:40000,amount:29836}]);
    const net = rows.map(r => ({ ...r, amount: changes.find(c => c.id === r.id)?.amount ?? r.amount }));
    const result = applyPayment(net,q.payable);
    expect(result.rest).toBe(0);
    const paid = net.map((r,i) => ({...r,paidAmount:result.updates[i]!.paidAmount}));
    expect(computeProgress({...deal,earlySettlement:q},paid)).toMatchObject({paid:69836, left:0,percent:100});
  });
  it("без перерасчёта вся сумма проходит по исходному графику", () => {
    expect(settlementChanges(rows,0)).toEqual([]);
    expect(applyPayment(rows,68000).updates.map(r=>r.paidAmount)).toEqual([40000,40000]);
  });
  it("не уменьшает тело выкупа и не трогает оплаченные деньги", () => {
    const near = rows.map((r,i)=>({...r,paidAmount:i?40000:39000}));
    expect(payoffQuote(deal, near, "2026-11-16")).toMatchObject({ reduction:1000, payable:0, finalTotal:99000 });
    expect(settlementChanges(near,1000)).toEqual([{id:8,original:40000,amount:39000}]);
    expect(()=>settlementChanges(near,1001)).toThrow();
  });
  it.each(["2027-01-16","2027-02-01","2026-11-15"])("вне срока %s скидки нет",date=>{
    expect(payoffQuote(deal,rows,date).reduction).toBe(0);
  });
  it("не придумывает наценку для произвольного тарифа",()=>{
    expect(payoffQuote({...deal,markup:0},rows,"2026-12-01").reduction).toBe(0);
  });
  it("учитывает недельные взносы и округляет один раз",()=>{
    const r=rows.map((v,i)=>({...v,dueDate:i?"2026-11-30":"2026-11-23"}));
    expect(payoffQuote(deal,r,"2026-11-23").reduction).toBe(10000);
    expect(payoffQuote(deal,r,"2026-11-30").reduction).toBe(0);
  });
  it("учитывает подписание до первого и единственного взноса", () => {
    const terms = {...deal, signedAt: new Date("2026-11-16T12:00:00Z"), startDate:"2026-12-16"};
    const row = {...rows[0]!, amount:80000,paidAmount:0};
    expect(payoffQuote(terms,[row],"2026-12-01")).toMatchObject({span:30,elapsed:15,reduction:10000});
  });
  it("при оформлении задним числом учитывает первый платёж до подписания", () => {
    expect(payoffQuote({...deal,signedAt:new Date("2026-12-16T10:00:00Z")},rows,"2026-12-16").elapsed).toBe(30);
  });
  it("берёт дату поступления по Москве",()=>{
    expect(moscowDay(new Date("2026-12-15T21:15:00Z"))).toBe("2026-12-16");
  });
});

describe("Выкуп по договорённости", () => {
  const quote = payoffQuote(deal, rows, "2026-12-16");
  it("закрывает остаток 68 000 за 60 000, сохраняя первый взнос и частичную оплату", () => {
    const chosen = agreedSettlement(quote, rows, 60000, 8000, "  Досрочная оплата одним платежом  ")!;
    expect(chosen).toMatchObject({
      paid: 32000, originalTotal: 100000, payable: 60000, reduction: 8000, finalTotal: 92000,
      agreement: { reason: "Досрочная оплата одним платежом" },
      changes: [{id:9,original:40000,amount:32000}],
    });
    const updated = rows.map(r => ({...r,amount:chosen.changes.find(c=>c.id===r.id)?.amount??r.amount}));
    const payment = applyPayment(updated, chosen.payable);
    expect(payment.rest).toBe(0);
    const paid = updated.map((r,i) => ({...r,paidAmount:payment.updates[i]!.paidAmount}));
    const p = computeProgress({...deal,earlySettlement:chosen},paid);
    expect(p).toMatchObject({left:0,percent:100,paid:72000});
    expect(deal.downPayment + p.paid).toBe(chosen.finalTotal);
    expect(quote.payable).toBe(57836);
  });
  it.each([
    [0,68000,"причина"],[68000,0,"причина"],[69000,-1000,"причина"],
    [59999,8000,"причина"],[60000,8000,"  "],[60000,8000,"я".repeat(241)],[60000.5,7999.5,"причина"],
  ] as const)("не принимает платёж %s со скидкой %s при неверных условиях", (sum, reduction, reason) => {
    expect(agreedSettlement(quote,rows,sum,reduction,reason)).toBeNull();
  });
  it("уменьшает только неоплаченные части, даже если скидка больше последнего взноса", () => {
    const result = agreedSettlement(quote,rows,25000,43000,"Согласовано с директором")!;
    expect(result.changes).toEqual([{id:9,original:40000,amount:0},{id:8,original:40000,amount:37000}]);
    expect(result.finalTotal).toBe(57000);
  });
});
