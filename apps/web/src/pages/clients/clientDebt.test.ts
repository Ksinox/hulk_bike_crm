import { expect,it } from "vitest";
import { clientDebtParts,remainingCase,separateCases } from "./clientDebt";

const debt={active:true,type:"damage" as const,relatedRentalId:29,totalAmount:19501,paid:12000};
const rent={rentalId:29,totalDebt:95251,damageBalance:7501};
it("считает один раз ущерб из акта и просрочку из аренды",()=>{
  const cases=[debt,{...debt,active:false},{...debt,type:"rental_overdue" as const,totalAmount:87750,paid:0}];
  const parts=clientDebtParts(cases,[rent],7501);
  expect(parts.items).toEqual([debt]);
  expect(parts.balances[0]?.amount).toBe(87750);
  expect(remainingCase(debt)+parts.balances[0]!.amount).toBe(95251);
  expect(parts.unassigned).toBe(0);
  expect(separateCases(cases,[rent])).toEqual([]);
});
it("оставляет непереданный в дело ущерб и долг по закрытой аренде",()=>{
  const other={...debt,type:"rental_overdue" as const,relatedRentalId:15};
  const parts=clientDebtParts([debt,other],[rent],8501);
  expect(parts.unassigned).toBe(1000);
  expect(parts.items).toEqual([debt,other]);
});
it("не включает погашенные дела и аренду с одним ущербом в остаток проката",()=>{
  const parts=clientDebtParts([{...debt,paid:19501}],[{...rent,totalDebt:7501}],0);
  expect(parts.balances).toEqual([]);
  expect(parts.items).toEqual([]);
});
