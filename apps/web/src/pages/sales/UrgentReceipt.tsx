import type {SaleDeal} from "@/lib/api/sales";
import {useSaleAccess, useSaleMasked} from "./SalesAccess";
import {costOf, money, signedMoney} from "./urgentModel";
import "./urgent.css";

export function UrgentReceipt({deal}:{deal:SaleDeal}) {
  const allowProfit = useSaleAccess("showProfit");
  const maskedProfit = useSaleMasked("showProfit");
  const allowCommission = useSaleAccess("showCommission");
  const maskedCommission = useSaleMasked("showCommission");
  return <ReceiptView deal={deal} profitVisible={allowProfit && !maskedProfit} commissionVisible={allowCommission && !maskedCommission}/>;
}

type ReceiptData = Pick<SaleDeal, "status" | "modelName" | "urgentCost" | "investments" | "price" |
  "managerCommission" | "managerCommissionPct" | "depositSpent" | "payCash" | "payTransfer" | "manualBuyer" | "clientName" |
  "clientPhone" | "managerName">;

export function ReceiptView({deal,profitVisible,commissionVisible}:{
  deal:ReceiptData; profitVisible:boolean; commissionVisible:boolean;
}) {
  const sold = deal.status==="signed";
  const profit = deal.price - costOf(deal);
  const reward = sold && commissionVisible ? deal.managerCommission : null;
  const net = reward==null ? null : profit - reward;
  return <section className="ur ur-receipt">
    <h2>{deal.modelName}</h2>
    <div className="ur-received">
      <span>{sold?"Получено от покупателя":deal.status==="cancelled"?"Сделка отменена":"Цена продажи"}</span>
      <strong>{deal.price?money(deal.price):"Не указана"}</strong>
      {sold && <div>
        {!!deal.depositSpent&&<span>Депозит <b>{money(deal.depositSpent)}</b></span>}
        {!!deal.payCash && <span>Наличные <b>{money(deal.payCash)}</b></span>}
        {!!deal.payTransfer && <span>Перевод <b>{money(deal.payTransfer)}</b></span>}
      </div>}
    </div>
    <dl>
      <dt>Закуп</dt><dd>{money(deal.urgentCost??0)}</dd>
      {deal.investments?.map((v,i)=><div key={i}><dt>{v.name}</dt><dd>{money(v.amount)}</dd></div>)}
      <div className="ur-subtotal"><dt>Себестоимость</dt><dd>{money(costOf(deal))}</dd></div>
      {sold && profitVisible && <div className={net==null?(profit<0?"ur-loss":"ur-gain"):""}>
        <dt>Прибыль до премии</dt><dd>{signedMoney(profit)}</dd>
      </div>}
      {reward!=null && <div>
        <dt>Премия · {deal.managerCommissionPct}% от прибыли</dt><dd>{money(reward)}</dd>
      </div>}
      {net!=null && profitVisible && <div className={"ur-subtotal "+(net<0?"ur-loss":"ur-gain")}>
        <dt>После премии</dt><dd>{signedMoney(net)}</dd>
      </div>}
    </dl>
    <dl>
      <dt>Покупатель</dt><dd>{deal.manualBuyer?"От руки в ДКП":deal.clientName??"Не указан"}</dd>
      {deal.clientPhone && <div><dt>Телефон</dt><dd>{deal.clientPhone}</dd></div>}
      <dt>Менеджер</dt><dd>{deal.managerName??"Не выбран"}</dd>
    </dl>
  </section>;
}
