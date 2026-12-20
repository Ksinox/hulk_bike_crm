import { expect, it } from "vitest";
import type { ApiActivityItem } from "@/lib/api/activity";
import { rentalBalance, withOpenFines } from "./rentalBalance";

it("включает продление рядом с просрочкой или паркингом, не дублирует штраф", () => {
  const debt = {manualBalance:0, overdueBalance:1800, pendingRent:1200};
  expect(rentalBalance({...debt,pendingSwap:450})).toBe(3450);
  expect(rentalBalance(debt)).toBe(3000);
  expect(rentalBalance({...debt, overdueBalance:1245, pendingRent:2500, parkingBalance:1500})).toBe(5245);
  expect(rentalBalance({...debt, overdueBalance:3575, pendingRent:0})).toBe(3575);
});
it("в истории показывает только непогашенный штраф нужной аренды и периода", () => {
  const item = {entity:"rental",entityId:153,meta:{paidPeriod:{endBefore:"2026-12-10",days:7}}} as ApiActivityItem;
  const row = {id:478, recorded:"2026-12-19", from:"2026-12-11",to:"2026-12-17",charge:1925,balance:925};
  const bill = {history:[row],end:"2026-12-17", days:2,daily:550,perDay:275,current:550,charge:550,carried:925,fine:1475,daysCharge:1100,total:2575};
  expect(withOpenFines([item],153,bill)[0]).toMatchObject({meta:{paidPeriod:{openFine:925}}});
  expect(withOpenFines([item],154,bill)[0]).toBe(item);
  for (const history of [[],[row,row],[{...row,to:"2026-12-18"}]]) {
    expect(withOpenFines([item],153,{...bill,history})[0]).toBe(item);
  }
  expect(item.meta).not.toHaveProperty("paidPeriod.openFine");
});
