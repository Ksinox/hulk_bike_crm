import { ChevronRight } from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { TYPE_LABEL } from "@/lib/debtors/types";
import { useDebtAggregate, type AggregateDebtItem } from "@/lib/api/debt";
import type { Client } from "@/lib/mock/clients";
import { useDashboardDrawer } from "@/pages/dashboard/DashboardDrawer";
import { money, num } from "../debtors/account";
import { clientDebtParts,remainingCase } from "./clientDebt";

function rentalDetails(row:AggregateDebtItem,amount:number){
  const fees:[string,number][]=[
    ["Дни",row.overdueDaysBalance],["Штраф",row.overdueFineBalance],
    ["Паркинг",row.parkingBalance??0],["Прокат",row.pendingRent],["Замена",row.pendingSwap??0],["Начисления",row.manualBalance],
  ];
  const due=fees.filter(([,n])=>n>0);
  return due.length>1&&due.reduce((sum,[,n])=>sum+n,0)===amount
    ? due.map(([name,n])=>name+" "+money(n)).join(" · ") : "Открыть расчёт аренды";
}

export function DebtBrief({client}:{client:Client}) {
  const aggregate=useDebtAggregate();
  const drawer=useDashboardDrawer();
  const rows=(aggregate.data??[]).filter(r=>r.clientId===client.id);
  const {balances,items,unassigned}=clientDebtParts(client.debtorCases??[],rows,client.unpaidDamageDebt??0);
  const total=client.allDebt??(client.debt+(client.unpaidDamageDebt??0));
  const openRent=(id:number)=>drawer.inDrawer?drawer.openRentalChain(id):navigate({route:"rentals",rentalId:id,openTab:"debt"});
  return <section className="cp-balance" aria-label="Состав долга">
    <header><h3>{total>0?"Общий долг":"Долгов нет"}</h3>{total>0&&<strong>{money(total)}</strong>}</header>
    {balances.map(({row,amount})=>
      <button key={row.rentalId} type="button" onClick={()=>openRent(row.rentalId)}>
        <span><b>Аренда {num(row.rentalId)}</b><small>{rentalDetails(row,amount)}</small></span>
        <span><b>{money(amount)}</b><small>Записать оплату</small></span><ChevronRight size={16}/>
      </button>)}
    {client.debt>0&&!balances.length&&<p role="status">{aggregate.isPending?"Загружаем аренды…":"Не удалось сверить долг с арендой"}</p>}
    {items.map(c=><button key={c.id} type="button" onClick={()=>navigate({route:"debtors",debtorId:c.id})}>
      <span><b>{c.damageReportId?"Ущерб · акт "+num(c.damageReportId):TYPE_LABEL[c.type]}</b>
        <small>{c.paid>0?"Внесено "+money(c.paid)+" из "+money(c.totalAmount):c.relatedRentalId?"Аренда "+num(c.relatedRentalId):c.caseNumber}</small></span>
      <span><b>{money(remainingCase(c))}</b><small>Открыть дело</small></span><ChevronRight size={16}/>
    </button>)}
    {unassigned>0&&<button type="button" onClick={()=>navigate({route:"debtors"})}>
      <span><b>Ущерб по актам</b><small>Без открытого дела</small></span><b>{money(unassigned)}</b><ChevronRight size={16}/>
    </button>}
  </section>;
}
