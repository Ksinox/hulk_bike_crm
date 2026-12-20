import { revenueFromPayments } from "./revenue";
import { expect, it } from "vitest";
import { clientTurnover, rentalDays } from "./clientTurnover";
import { rentalHistory } from "./clientRentalHistory";
import type { ApiRental } from "./api/types";
import type { ApiPayment } from "./api/payments";

const old = { id:1, clientId:7, startAt:"2026-09-11T04:00Z", endActualAt:"2026-09-14T09:00Z",
  endPlannedAt:"2026-09-18T04:00Z", days:7, status:"completed", archivedBy:null } as ApiRental;
const pay = (amount:number, type="rent", method="transfer", rentalId=1) =>
  ({amount,type,method,rentalId,paid:true}) as ApiPayment;

it("считает дату возврата по Москве, не прибавляя день утренней выдачи", () => {
  expect(rentalDays(old, Date.now())).toBe(3);
  expect(rentalDays({...old,endActualAt:null},Date.now())).toBe(7);
  expect(rentalDays({...old,endActualAt:old.startAt},Date.now())).toBe(1);
});
it("дни и деньги остаются в автоархиве, без удалённых и повторных строк", () => {
  const rows = rentalHistory([old],[old,{...old,id:2,archivedBy:"Менеджер"},{...old,id:3}]);
  const totals = clientTurnover(rows,[pay(900),pay(600,"fine","cash",3),pay(200,"rent","cash",2)]);
  expect(totals).toMatchObject({totalDays:6,totalPaid:1500});
});
it("показывает зачёт отдельно и не задваивает возвратный залог, исключённые и ожидающие платежи", () => {
  const totals = clientTurnover([old],[pay(2500,"rent","deposit"),pay(1000),pay(2000,"deposit"),
    pay(1000,"refund"),pay(1000,"deposit_forfeit","deposit"),{...pay(750),paid:false},
    {...pay(900),excludedFromRevenue:true}]);
  expect(totals.totalPaid).toBe(2000);
  expect(totals.periods[0]?.fromDeposit).toBe(2500);
});

it("оборот клиента и выручка вычитают возврат в день выдачи, без повторного зачёта залога и служебного списания", () => {
  const today = "2026-12-20T05:10:00Z";
  const items = [
    { ...pay(5000), paidAt: "2026-12-18T05:10:00Z" },
    { ...pay(700,"refund","cash"), paidAt: today, note:"Возврат за неиспользованные дни аренды" },
    { ...pay(2000,"refund","cash"), paidAt: today, note:"Залог возвращён клиенту при сдаче" },
    { ...pay(900,"swap_fee","deposit"), paidAt:null, note:"Списано: ошибочный долг по замене (исправлено пересчётом v1.0.1)" },
    { ...pay(1000,"deposit_forfeit","deposit"), paidAt: today },
    { ...pay(1000,"damage","deposit"), paidAt: today, note:"Оплата по акту" },
  ];
  const stats = clientTurnover([old],items);
  expect(stats.totalPaid).toBe(5300);
  expect(stats.periods[0]).toMatchObject({fromDeposit:0, fromSecurity:1000, refunded:700});
  expect(revenueFromPayments(items)).toBe(stats.totalPaid);
  expect(revenueFromPayments(items,new Date("2026-12-19T21:00:00Z"))).toBe(300);
  expect(revenueFromPayments(items,undefined,new Date("2026-12-19T21:00:00Z"))).toBe(5000);
});
