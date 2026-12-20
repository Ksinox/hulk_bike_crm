import { expect, it } from "vitest";
import type { ApiActivityItem } from "@/lib/api/activity";
import { formatActivitySummary } from "./ActivityEventRow";

function summary(action:string, meta:unknown) {
  return formatActivitySummary({entity:"rental",action,meta,summary:""} as ApiActivityItem);
}
it("прощены только два штрафа, без обнуления остальной суммы", () => {
  const view = summary("debt_overdue_fine_forgiven",{diff:{fine:{from:2200,to:1650}},asOf:"2026-12-19"});
  expect(view.headline?.text).toContain("550");
  expect(view.change?.to?.replace(/\s/g,"")).toBe("1650₽");
  expect(view.extras[0]).toContain("19.12.2026");
});
it("в первом частично оплаченном дне прощает остаток и штраф", () => {
  const view=summary("debt_overdue_days_forgiven",{daysToShift:1,diff:{debt:{from:4750,to:4400},fine:{from:2475,to:2200}}});
  expect(view.headline?.text).toContain("625");
  expect(view.extras[0]).toMatch(/350.*275/);
});
it("раскладывает платёж на продление, дни, штраф и способы оплаты", () => {
  const view=summary("rental_extended",{paidOn:"2026-12-20",daysDebt:1100,fine:400,amount:3000,extraDays:3,extra:1500,cash:1000,transfer:2000,
    paidPeriod:{endBefore:"2026-12-18",days:2,paidOn:"2026-12-20",amount:1100,finePaid:400}});
  expect(view.extras.join(" ").replace(/\s/g,"")).toMatch(/1100.*19.12.2026.*20.12.2026.*400.*1500.*1000.*2000/);
});

it("показывает снижение ущерба отдельно от поступления денег", () => {
  const view=formatActivitySummary({entity:"damage_report",entityId:25,action:"damage_settlement",meta:{
    settlement:{previousTotal:12500,amount:2500,remaining:1500,reason:"Согласован ремонт",approvedBy:"Директор"}
  },summary:""} as unknown as ApiActivityItem);
  expect(view.title).toContain("№25");
  expect(view.headline).toBeUndefined();
  expect(view.extras.join(" ").replace(/\s/g,"")).toContain("10000₽·коплате1500₽");
  expect(view.extras.join(" ")).toContain("Директор");
});

it("отдельно показывает дату поступления, пересчитанный и оплаченный штраф", () => {
  const view=summary("rental_extended",{backdate:{enteredOn:"2026-12-19",paidOn:"2026-12-15",
    before:{days:4,rent:2400,fine:1200},after:{days:1,rent:600,fine:300},
    rentPaid:1800,finePaid:0,recalculatedFine:900,reconstructed:true}});
  expect(view.title).toContain("Задним числом");
  expect(view.extras.join(" ").replace(/\s/g,"")).toMatch(/900₽.*15.12.2026.*19.12.2026.*1800₽.*наштраф0₽.*3600₽.*900₽/);
});
it("не придумывает штраф по неполному архиву", () => {
  const view=summary("rental_extended",{backdate:{enteredOn:"2026-12-19",paidOn:"2026-12-15",reconstructed:true}});
  expect(view.extras.join(" ")).not.toMatch(/уменьшился|0 ₽|NaN/);
});
it("исправление суммы не является поступлением", () => {
  const view=formatActivitySummary({entity:"damage_report",entityId:25,action:"damage_payment_corrected",
    meta:{previousAmount:4000,actualAmount:2500,reason:"Возврата не было."}} as unknown as ApiActivityItem);
  expect(view.change?.tone).toBe("blue");
  expect(view.headline).toBeFalsy();
  expect(view.extras).toContain("Возврата не было.");
});

it("отличает возобновление из меню от отката директора и показывает автора исходного действия",()=>{
  const meta={original:{userName:"Менеджер",createdAt:"2026-12-19T06:48:00Z"},refunds:[{amount:2000}]};
  const resume=summary("revert_completion",{...meta,source:"resume_rental"});
  expect(resume.title).toBe("Аренда возвращена в активные");
  expect(resume.extras.join(" ")).toMatch(/Менеджер.*09:48.*залога/);
  expect(summary("revert_completion",{...meta,source:"history_rollback"}).title).toBe("Откат завершения аренды");
  expect(summary("payment_rolled_back",{...meta,kind:"extend",paymentId:97}).extras[0]).toContain("Платёж №97 · Менеджер");
});
