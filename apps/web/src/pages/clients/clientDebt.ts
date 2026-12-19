import type { AggregateDebtItem } from "@/lib/api/debt";
import type { DebtorCaseSummary } from "@/lib/debtors/types";

type DebtCase=Pick<DebtorCaseSummary,"active"|"type"|"relatedRentalId"|"totalAmount"|"paid">;
type RentalBalance=Pick<AggregateDebtItem,"rentalId"|"totalDebt"|"damageBalance">;

export const remainingCase=(c:DebtCase)=>Math.max(0,c.totalAmount-c.paid);

// В сумме ущерба API уже учтены активные дела, в балансе действующих аренд — просрочки.
export function separateCases<T extends DebtCase>(cases:T[],rentals:Pick<RentalBalance,"rentalId">[]){
  return cases.filter(c=>c.active&&c.type!=="damage"&&
    !(c.type==="rental_overdue"&&c.relatedRentalId&&rentals.some(r=>r.rentalId===c.relatedRentalId)));
}

export function clientDebtParts<T extends DebtCase,R extends RentalBalance>(cases:T[],rentals:R[],damage:number){
  const reports=cases.filter(c=>c.active&&c.type==="damage");
  const extra=separateCases(cases,rentals);
  const balances=rentals.map(row=>({row,amount:row.totalDebt-(row.damageBalance??0)})).filter(b=>b.amount>0);
  const unassigned=Math.max(0,damage-reports.reduce((sum,c)=>sum+remainingCase(c),0));
  return {balances,items:[...reports,...extra].filter(c=>remainingCase(c)>0),unassigned};
}
