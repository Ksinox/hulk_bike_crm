import { expect, it } from "vitest";
import type { DebtSummary } from "@/lib/api/debt";
import { overdueLines, pendingRentLines } from "./debtLines";
import { rentalBalance } from "./rentalBalance";

const bill = {
  end:"2026-12-18", days:2, daily:550, perDay:275, charge:550, current:550,
  carried:1925, fine:2475, daysCharge:1100, total:3575,
  history:[{id:1,recorded:"2026-12-20",from:"2026-12-12",to:"2026-12-18",charge:1925,balance:1925}],
};
const payment: DebtSummary["payments"][number] = {
  id:1714, type:"rent", paid:false, paidAt:null, amount:1200, method:"cash", damageReportId:null,
  createdAt:"2026-12-06T09:34:28+03:00",note:null,
  rollbackSnapshot:{kind:"extend",extraDays:2,endPlannedAt:"2026-12-04T10:06:00.000Z"},
};
it("сумма видимых строк равна чипсу, без повторного итога штрафов", () => {
  for (const [b,amounts] of [
    [bill,[1100,550,1925,1200]],
    [{...bill,daily:600,perDay:300,daysCharge:1200,charge:600,current:600,history:[],carried:0,fine:600,total:1800},[1200,600,1200]],
  ] satisfies Array<[typeof bill, number[]]>) {
    const rows = [...overdueLines(b), ...pendingRentLines({payments:[payment,{...payment,paid:true}],pendingRent:1200})];
    expect(rows.map(r=>r.amount)).toEqual(amounts);
    expect(rows.reduce((s,r)=>s+r.amount,0)).toEqual(rentalBalance({overdueBalance:b.total,pendingRent:1200,manualBalance:0}));
    expect(rows.at(-1)?.label).toBe("Продление · 04.12 → 06.12");
  }
});
it("оставляет частичный остаток и скрывает полностью погашенные суммы", () => {
  const b = {...bill,current:0,carried:925,daysCharge:900,dayCredit:200,history:[{...bill.history[0]!,balance:925}]};
  expect(overdueLines(b).map(r=>[r.label,r.amount])).toEqual([["Аренда · 19.12 – 20.12",900],["Штраф · 12.12 – 18.12",925]]);
  expect(overdueLines({...b,daysCharge:0,carried:0,history:[]})).toEqual([]);
  expect(overdueLines(b,1).map(r=>r.amount)).toEqual([350,925]);
});
it("не придумывает даты и не выводит частичную расшифровку при расхождении", () => {
  const p = {...payment, rollbackSnapshot:null, note:"продление на 2 дн (ожидает оплаты)"};
  expect(pendingRentLines({payments:[p],pendingRent:1200})[0]?.label).toBe("Продление аренды");
  expect(pendingRentLines({payments:[p],pendingRent:750})).toEqual([{key:"pending",label:"Аренда",amount:750}]);
  expect(pendingRentLines({payments:[p],pendingRent:0})).toEqual([]);
});

it("использует отдельно ставки текущего периода и переноса, не прибавляет подытог", () => {
  const b = {...bill, dayCredit:200, daysCharge:900, current:450, carried:1245,
    history:[{...bill.history[0]!, from:"2026-12-14", days:5, perDay:250, charge:1250, balance:1245}]};
  const rows = overdueLines(b);
  expect(rows.map(r => r.basis)).toEqual([
    {days:2,rate:550,deduction:200}, {days:2,rate:275,deduction:100}, {days:5,rate:250,deduction:5},
  ]);
  expect(rows.reduce((sum,r) => sum + r.amount, 0)).toBe(2595);
});
it("не подставляет текущую ставку вместо неизвестной исторической", () => {
  expect(overdueLines(bill).at(-1)?.basis).toBeUndefined();
  const old = {...bill.history[0]!, days:7, perDay:300};
  expect(overdueLines({...bill,history:[old]}).at(-1)?.basis).toBeUndefined();
});
it("расшифровывает один день и переход через новый год", () => {
  const rows = overdueLines({...bill,end:"2026-12-30"});
  expect(rows[0]?.label).toBe("Аренда · 31.12.2026 – 01.01.2027");
  expect(overdueLines(bill,1)[1]).toMatchObject({label:"Штраф · 19.12",basis:{days:1,rate:275,deduction:0}});
});
