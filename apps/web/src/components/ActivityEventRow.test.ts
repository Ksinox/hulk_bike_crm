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
