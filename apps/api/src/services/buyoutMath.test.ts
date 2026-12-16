import { describe, expect, it } from "vitest";
import { computeTerms, buildSchedule, computeDiscipline, computeProgress, applyPayment } from "./buyoutMath.js";

describe("Аренда с выкупом", () => {
  const input = { scooterPrice:106000, termMonths:8, downPayment:10000, period:"month" as const, markups:{} };
  it("произвольная стоимость включает взнос, месяцы от 31-го не съезжают", () => {
    const terms = computeTerms(input);
    expect(terms).toMatchObject({total:106000, financed:96000, markup:0, paymentsCount:8, paymentAmount:12000});
    const rows = buildSchedule(terms, "2026-01-31");
    expect(rows.slice(0,3).map(r=>r.dueDate)).toEqual(["2026-01-31","2026-02-28","2026-03-31"]);
    expect(rows.at(-1)?.dueDate).toBe("2026-08-31");
    expect(rows.reduce((s,r)=>s+r.amount,0)).toBe(96000);
  });
  it("сумма и число платежей при округлениях", () => {
    for(const period of ["month","week"] as const) for(let m=1;m<=24;m++) for(const n of [100,1137,50123,83000,96000,117999]){
      const terms = computeTerms({...input,period, termMonths:m, scooterPrice:n+input.downPayment});
      const rows = buildSchedule(terms,"2028-01-31");
      expect(rows.length).toBe(m*(period==="week"?4:1));
      expect(rows.every(r=>r.amount>0 && Number.isInteger(r.amount))).toBe(true);
      expect(rows.reduce((s,r)=>s+r.amount,0)).toBe(n);
      expect(rows[0]?.amount).toBe(terms.paymentAmount);
    }
  });
  it("день закрывается по Москве, частичная оплата уменьшает только остаток", () => {
    const row={id:1,amount:12000,paidAmount:4000,dueDate:"2026-12-16"};
    const midnight=new Date("2026-12-16T21:00:00Z");
    expect(computeProgress({downPayment:10000,total:22000},[row],midnight)).toMatchObject({overdueAmount:8000,overdueDays:1,left:8000});
    expect(computeDiscipline([{...row,paidAmount:12000,paidAt:midnight}])).toMatchObject({late:1,avgLateDays:1});
    expect(applyPayment([row,{...row,paidAmount:0,id:2}],9000).updates.map(r=>r.paidAmount)).toEqual([12000,1000]);
  });
});
