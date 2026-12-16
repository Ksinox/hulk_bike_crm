import type {SaleDeal} from "@/lib/api/sales";
import {useSaleAccess, useSaleMasked} from "./SalesAccess";
import {costOf, money, signedMoney} from "./urgentModel";
import "./urgent.css";

export function UrgentReceipt({deal}:{deal:SaleDeal}) {
  const sold = deal.status==="signed";
  const profit = deal.price - costOf(deal);
  const allowProfit = useSaleAccess("showProfit");
  const maskedProfit = useSaleMasked("showProfit");
  const allowCommission = useSaleAccess("showCommission");
  const maskedCommission = useSaleMasked("showCommission");
  const reward = sold && allowCommission && !maskedCommission ? deal.managerCommission : null;
  const net = reward==null ? null : profit - reward;
  return <section className="ur ur-receipt">
    <h2>{deal.modelName}</h2>
    <div className="ur-received">
      <span>{sold?"Получено от покупателя":deal.status==="cancelled"?"Сделка отменена":"Цена продажи"}</span>
      <strong>{deal.price?money(deal.price):"Не указана"}</strong>
      {sold && <div>
        {!!deal.payCash && <span>Наличные <b>{money(deal.payCash)}</b></span>}
        {!!deal.payTransfer && <span>Перевод <b>{money(deal.payTransfer)}</b></span>}
      </div>}
    </div>
    <dl>
      <dt>Закуп</dt><dd>{money(deal.urgentCost??0)}</dd>
      {deal.investments?.map((v,i)=><div key={i}><dt>{v.name}</dt><dd>{money(v.amount)}</dd></div>)}
      <div className="ur-subtotal"><dt>Себестоимость</dt><dd>{money(costOf(deal))}</dd></div>
      {sold && allowProfit && !maskedProfit && <div className={net==null?(profit<0?"ur-loss":"ur-gain"):""}>
        <dt>Прибыль до премии</dt><dd>{signedMoney(profit)}</dd>
      </div>}
      {reward!=null && <div>
        <dt>Премия · {deal.managerCommissionPct}% от прибыли</dt><dd>{money(reward)}</dd>
      </div>}
      {net!=null && allowProfit && !maskedProfit && <div className={"ur-subtotal "+(net<0?"ur-loss":"ur-gain")}>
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
