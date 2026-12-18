import { Bike, Check, FileText, LockKeyhole, PenLine, Plus, Printer, ReceiptText, ShieldCheck, Wallet } from "lucide-react";
import { PayMethodPicker } from "@/components/PayMethodPicker";
import { ExNumberTag } from "@/components/ScooterName";
import { BuyerChoices } from "@/public/ApplicationForm";
import { ReceiptView } from "../sales/UrgentReceipt";
import { CostBar } from "../sales/UrgentSales";
import { costOf, investment, money } from "../sales/urgentModel";
import { VisibilityRows } from "../sales/SalesAccess";
import { MotivationLevel } from "../sales/ManagerMotivation";
import { StockFilters } from "../sales/SalesStock";
import { ManagerAvatar } from "../sales/SalesUI";
import { Action, Amount, ignore, Input, Line, Sheet } from "./SceneUI";

const buyer = "Алексей Волков", gear = "Yamaha Gear";
const purchase = { urgentCost:42000, investments:[{name:"Ремень вариатора",amount:3000},{name:"Замена шин",amount:5000}] };
const price = 68000, bonus = (price - costOf(purchase)) * .05;
const manager = <div className="flex items-center gap-2"><ManagerAvatar name="Артём" color="blue"/>Артём</div>;
const paper = <Line cue="paper" icon={PenLine} go>От руки в ДКП</Line>;
function stock(filter:"all"|"rented"|"model"|"number") {
  return <Sheet title="В продаже" sub={filter === "all" ? "2 скутера" : "1 скутер"}>
    <div className="rs-stock">
      <StockFilters q={filter==="number"||filter==="model"?"36":""} model={filter==="number"||filter==="model"?"gear":""}
        rented={filter==="rented"?"yes":""} setQ={ignore} setRented={ignore} setModel={ignore}
        modelOptions={[["gear","Gear"],["dio","Dio"]]}/>
    </div>
    <div><Line icon={Bike} sub="11 430 км" cue="unit" value="85 000 ₽">{gear} <ExNumberTag number={36}/></Line>
      {filter==="all" && <Line icon={Bike} sub="3 890 км" value="68 000 ₽">Honda Dio</Line>}
    </div>
  </Sheet>;
}
function payment(urgent:boolean) {
  const total = urgent ? price : 85000;
  return <Sheet title={urgent ? "Оплата продажи" : "Оплата · №0033"} sub={gear}>
    <Amount label="К оплате">{money(total)}</Amount>
    <div className="flex gap-2" data-cue="print"><Action muted><Printer size={16}/>Печать</Action><Action muted>Скачать</Action></div>
    <PayMethodPicker total={total} method="mixed" cash={total-50000} onMethod={ignore} onCash={ignore} touch/>
    <Action cue="pay"><Check size={16}/>Принять {money(total)}</Action>
  </Sheet>;
}
function rates(revenue:boolean) {
  return <Sheet title="Настроить ставки" sub="Мотивация · декабрь">
    <strong>База для обычных продаж</strong>
    <div className="flex gap-2"><Action muted={revenue}>Маржа</Action><Action cue="base" muted={!revenue}>Выручка</Action></div>
    <div data-cue="mode"><strong>Как применять повышение</strong><div className="mt-2 flex gap-1">
      <Action>За весь месяц</Action><Action muted>С этой продажи</Action></div></div>
    <div data-cue="level"><Line value="20%">С 1-й продажи</Line><Line value="25%">С 5-й продажи</Line></div>
    <Action>Сохранить</Action>
  </Sheet>;
}
export const sales = {
  choice:<Sheet title="Как заполнить договор?"><div data-choice=""><BuyerChoices mode="choose" choose={ignore}/></div></Sheet>,
  person:<Sheet title="Анкета покупателя"><Input label="Фамилия и имя" cue="name" value={buyer}/>
    <Input label="Дата рождения" value="12.05.1998"/><Action cue="next">Далее</Action></Sheet>,
  passport:<Sheet title="Данные паспорта"><Input label="Серия и номер" value="•••• ••••••"/>
    <Input label="Дата выдачи" value="01.06.2018"/><Input label="Кем выдан" value="УМВД России"/>
    <Line icon={ShieldCheck}>Политика обработки персональных данных</Line><Action cue="submit">Отправить анкету</Action>
  </Sheet>,
  online:<Sheet title="Заявки" sub="Покупка скутера"><Line icon={FileText} sub="Анкета покупателя · №104">{buyer}</Line>
    <Action cue="create">Оформить продажу</Action></Sheet>,
  buyer:<Sheet title="Новая продажа" sub={gear}><Line icon={FileText} cue="buyer" selected sub="Заявка №104">{buyer}</Line>
    {paper}<Action>Сформировать договор</Action></Sheet>,
  hand:<Sheet title="Заполнение от руки"><div data-cue="confirm"><BuyerChoices mode="paper" choose={ignore}/></div></Sheet>,
  paper:<Sheet title="Покупатель" sub={gear}><Line cue="buyer" selected icon={PenLine}>От руки в ДКП</Line>
    <Action>Сформировать договор</Action></Sheet>,
  stock:stock("all"), rented:stock("rented"), byNumber:stock("model"), matched:stock("number"),
  access:<Sheet title="Продажи" sub="Доступ администратора"><div data-visibility="">
    <VisibilityRows data={{showCost:true,showProfit:false,showCommission:false}} pending={false} update={ignore}/>
  </div></Sheet>,
  locked:<Sheet title={manager} sub="Менеджер продаж"><Line value="2">Продано</Line>
    <Line cue="pay" value={<LockKeyhole size={18}/>}>Вознаграждение</Line></Sheet>,
  sales:<Sheet title="Продажи"><div>
    <Line icon={Wallet} go>Обзор</Line><Line icon={ReceiptText} go>Сделки</Line>
    <Line cue="urgent" icon={Bike} go>Срочный выкуп</Line><Line go>В продаже</Line>
  </div></Sheet>,
  urgent:<Sheet title="Срочный выкуп" className="ur">
    <div className="ur-filters"><button aria-pressed>В наличии <span>1</span></button><button data-cue="sold">Продано <span>1</span></button></div>
    <Line icon={Bike} value="36 000 ₽" sub="Себестоимость">Honda Dio</Line>
    <button className="ur-action" data-cue="add"><Plus size={18}/>Новый выкуп</button>
  </Sheet>,
  quick:<Sheet title="Новый выкуп"><Input label="Модель" value={gear}/><Input label="Закуп, ₽" value="42 000" cue="cost"/>
    <Action cue="save">Сохранить</Action></Sheet>,
  purchased:<Sheet title="В наличии" sub="Срочный выкуп">
    <Line cue="sum" icon={Bike} value="42 000 ₽" sub="Закуп">{gear}</Line>
    <Line icon={Bike} value="36 000 ₽" sub="Закуп">Honda Dio</Line></Sheet>,
  invest:<Sheet title={gear} sub="Срочный выкуп" className="ur">
    <div data-cue="cost"><Line value={money(purchase.urgentCost)}>Закуп</Line>
      {purchase.investments.map(v=><Line value={money(v.amount)} key={v.name}>{v.name}</Line>)}</div>
    <CostBar purchase={purchase.urgentCost} repairs={investment(purchase)}/>
    <Amount cue="sum" label="Себестоимость">{money(costOf(purchase))}</Amount>
    <Action cue="sell">Продать</Action></Sheet>,
  sold:<ReceiptView deal={{...purchase,price,modelName:gear,status:"signed",managerCommission:bonus,managerCommissionPct:5,
    payCash:18000,payTransfer:50000,manualBuyer:true,managerName:"Артём",clientName:null,clientPhone:null}} profitVisible commissionVisible/>,
  sell:<Sheet title="Продать · Yamaha Gear"><Line value={manager}>Менеджер</Line>
    <Input label="Цена продажи, ₽" value="68 000" cue="price"/>{paper}<Action>Сформировать договор</Action></Sheet>,
  split:payment(true), mixed:payment(true), pay:payment(false),
  deal:<Sheet title="Продажа №0033" sub={gear}><div data-cue="sum">
    <Line value="35 000 ₽">Наличные</Line><Line value="50 000 ₽">Перевод</Line>
    <Amount tone="good" label="Оплачено">85 000 ₽</Amount></div></Sheet>,
  rates:rates(false), commission:rates(true),
  man:<Sheet title={manager} sub="Мотивация · декабрь"><div className="space-y-3" data-level="">
    <MotivationLevel config={{base:"revenue",mode:"month",tiers:[{from:1,pct:20},{from:5,pct:25}]}} count={2}/>
  </div><Action cue="rates" muted>Настроить ставки</Action></Sheet>,
};
