import { Bike, BookOpen, Check, ClipboardCheck, FileText, Gauge, Inbox, KeyRound, Phone, Plus, Wallet, Wrench } from "lucide-react";
import { ScooterNumberBadge } from "@/components/ScooterName";
import { RentalContactLinks } from "@/public/RentalContactsBlock";
import { EquipmentCardView } from "../fleet/EquipmentCatalog";
import { ReturnItemCard } from "../rentals/returnIntake";
import { ParkingChangeForm } from "../rentals/rental-card/ParkingActions";
import { MileageFields } from "../fleet/MileageReview";
import { RuleSwitch } from "../dashboard/DirectorRules";
import { ParkGroup } from "../rentals/SwapScooterDialog";
import { EarlyReturnQuote } from "../rentals/PaymentAcceptDialog";
import { RentalDraftNotice } from "../clients/ClientCard";
import { Action, Amount, ignore, Input, Line, Sheet, Toggle } from "./SceneUI";

const kit = ["Шлем", "Держатель телефона", "Цепь", "Багажник", "Муфты"];
const contact = { phone: "+7 995 899-58-29", message: "Сохраните номер и обращайтесь по любым вопросам.",
  chatUrl:"https://chat.whatsapp.com/" };
const jog = <>Yamaha Jog <ScooterNumberBadge number={44}/></>;
const id = "ID 182 · Yamaha Jog";
const name = "Максим Соколов";
const doc = (equipment: boolean, act: boolean) => <Sheet title={act ? "Акт возврата" : "Договор аренды"} sub="Аренда №0068 · Yamaha Jog">
  <article className="space-y-4 rounded-lg border border-border p-5 font-serif text-[17px] leading-snug">
    <strong className="block text-center">{act ? "Акт возврата скутера" : "Договор аренды №68"}</strong>
    <p>{act ? "19" : "12"} декабря 2026 г.</p>
    <p>Скутер Yamaha Jog. {act ? "Пробег при возврате 5 935 км." : "Пробег при выдаче 5 910 км."}</p>
    <p data-cue="kit"><b>Комплектация</b><br/>{equipment ? kit.join(", ") : "Дополнительное оборудование не выдавалось."}</p>
  </article>
  {!act && <Action muted cue="act"><FileText size={17}/>Акт возврата</Action>}
</Sheet>;

function stock(name:string, stockTotal:number|null, issued:number) {
  return <Sheet title="Склад" sub="Экипировка">
    <Action cue="add"><Plus size={16}/>Добавить модель</Action>
    <div className="rounded-2xl bg-surface-soft p-2">
      <EquipmentCardView item={{name,stockTotal,issued,avatarKey:null,quickPick:false,price:0,isFree:true,note:null}}
        onEdit={ignore} onDelete={ignore}/>
    </div>
  </Sheet>;
}
const form = (name:string, total:string, revision=false) => <Sheet title={revision ? "Провести ревизию" : "Добавить модель"}>
  <Input label="Название" cue="name" value={name} placeholder="Шлем, цепь, термокороб…"/>
  <Input label="Всего предметов, включая выданные" cue="total" value={total} placeholder="По результатам пересчёта"/>
  <div className="text-muted">Выдано {revision ? 1 : 0} шт.</div>
  <Toggle>Бесплатно</Toggle><Action cue="save">Сохранить</Action>
</Sheet>;
function refund(days:number) {
  return <Sheet title="Расчёт при возврате" sub="Досрочный возврат · Yamaha Jog">
    <div data-cue="dates">
      <Line value="13.12.2026">Сдача</Line>
      <EarlyReturnQuote quote={{planned:days===5?"2026-12-18":"2026-12-19",paid:days===5?10500:3500,days}}
        sum={days===5?10500:3500} earlyCredit={days*500}/>
      {days === 5 && <Line value="0 ₽">Паркинг 7–10 декабря</Line>}
    </div>
    <Amount cue="sum" label="На депозит клиента" tone="good">{days===5 ? "+2 500" : "+3 000"} ₽</Amount>
    <Action><Check size={17}/>Завершить аренду</Action>
  </Sheet>;
}
const model = <Line icon={Gauge} value={<span className="text-orange-ink">Указать пробег</span>} sub="ID 182" cue="open" go>{jog}</Line>;
const bikeList = (filtered:boolean) => <Sheet title="Скутеры" sub="Парк аренды">
  <Action cue="filter" muted><Gauge size={17}/>{filtered ? "Сбросить" : "Сверить пробег"} · 1</Action>
  <div>{!filtered && <Line icon={Bike} sub="ID 176" value="10 230 км">Yamaha Gear</Line>}{model}
    {!filtered && <Line icon={Bike} sub="ID 183" value="6 510 км">Honda Dio</Line>}</div>
</Sheet>;
const profile = <Sheet title="Профиль директора"><div>
  <Line cue="contacts" go icon={Phone} sub="Общий чат и телефон администратора">Анкета аренды</Line>
  <Line cue="access" go icon={Wallet}>Продажи · доступ администратора</Line>
  <Line cue="key" go icon={KeyRound}>Ключ директора</Line>
</div></Sheet>;
const policy = (title:string, cue:string, actions:string[]) => <Sheet title="Ключ директора" sub={title}>
  <div data-cue={cue}>{actions.map(text=><RuleSwitch key={text} rule={{label:text,required:true}} pending={false} onClick={ignore}/>)}</div>
</Sheet>;

export const rental = {
  returned: <Sheet title="Возврат · №0068" sub="1 из 3 · Yamaha Jog">
    <div className="grid grid-cols-2 gap-2"><Input label="Дата возврата" value="13.12.2026"/>
      <Input cue="km" label="Пробег, км" value="5 935"/></div>
    <div className="text-muted">Было 5 910 км</div>
    <b>Причина возврата</b><div className="flex flex-wrap gap-2">
      {["Не сезон","Другая работа","Свой вариант"].map((r,i)=><span key={r} className={"rounded-full px-3 py-2 text-xs font-semibold "+(!i?"bg-blue-600 text-white":"bg-surface-soft")}>{r}</span>)}
    </div><Action cue="go">К осмотру</Action>
  </Sheet>,
  inspect: <Sheet title="Осмотр · №0068" sub="2 из 3 · Скутер и экипировка">
    <Action cue="ok" muted><ClipboardCheck size={17}/>Всё без ущерба</Action>
    <div>{["Yamaha Jog",...kit].map((title,i)=><ReturnItemCard key={title} title={title}
      fallbackIcon={i ? "equipment" : "scooter"} onSetOk={ignore} onSetProblem={ignore}/>)}</div>
  </Sheet>,
  summary: refund(6), credit: refund(5),
  waive: <ParkingChangeForm rental={{id:411,scooter:"Yamaha Jog"}} session={{
    id:0,rentalId:411, startDate:"2026-12-07",endDate:"2026-12-10",days:4,paidAmount:0,status:"active",
    ratePerDay:250,freeFirstDay:true,prepaid:true,waiver:null,amount:750,createdAt:"2026-12-07",createdByName:null,endedAt:null,
  }} action="forgive" onClose={ignore} today="2026-12-13" resume="2026-12-13" setResume={ignore}
    reason="" setReason={ignore} mode="full" setMode={ignore} busy={false} error="" plan="2026-12-18" submit={ignore} inline/>,
  fleet:bikeList(false), missing:bikeList(true),
  km:<Sheet title={jog} sub={id}><div className="rounded-xl bg-orange-soft/50 p-3 text-[13px]">
    <MileageFields scooter={{id:182,mileage:0,uid:"182"}} value="58100" valid pending={false} setValue={ignore}/>
    </div></Sheet>,
  verified:<Sheet title={jog} sub={id}><Amount cue="sum" label="Пробег" tone="good">58 100 км</Amount></Sheet>,
  application:<Sheet title="Анкета аренды"><RentalContactLinks contacts={contact}/><Action cue="send">Отправить анкету</Action></Sheet>,
  sent:<Sheet title="Анкета отправлена"><div data-cue="contacts"><RentalContactLinks contacts={contact}/></div></Sheet>,
  profile,
  contacts:<Sheet title="Анкета аренды" sub="Контакты администратора">
    <Input label="Ссылка на общий чат" value={contact.chatUrl}/><Input label="Номер телефона" value={contact.phone}/>
    <div data-cue="contacts"><RentalContactLinks contacts={contact}/></div>
  </Sheet>,
  contract:doc(true,false), act:doc(true,true), empty:doc(false,false), noact:doc(false,true),
  draft:<Sheet title={name} sub="Клиент №0071"><div data-draft="">
    <RentalDraftNotice rentalDraftApp={{requestedModelName:"Yamaha Jog",requestedModel:null,requestedDays:7,
      requestedEquipmentIds:[1,2,3,4,5],requestedStartDate:"2026-12-12"}} resume={ignore} removeRentalDraft={ignore}/>
    </div></Sheet>,
  continue:<Sheet title="Новая аренда" sub={name}>
    <Line cue="model" icon={Bike} sub="12–19 декабря · 7 дней" value="3 500 ₽">Yamaha Jog</Line>
    <Line sub={kit.join(", ")}>Экипировка</Line><Action cue="issue">Выдать скутер</Action>
  </Sheet>,
  issued:<Sheet title={name} sub="Клиент №0071"><Line icon={Inbox}>Через заявку №93</Line>
    <Line cue="sum" selected icon={BookOpen} sub="№0068 · Yamaha Jog · до 19 декабря">Активная аренда</Line></Sheet>,
  issuedStock:stock("Наколенники",null,1), warehouse:stock("Наколенники",1,0), fill:form("Мотобахилы",""),quantity:form("Мотобахилы","3"),
  added:stock("Мотобахилы",3,0),revision:form("Наколенники","1",true),counted:stock("Наколенники",1,1),helmets:stock("Шлем",null,6),
  swap:<Sheet title="Замена скутера" sub="Снимаем с аренды"><Line icon={Bike} sub="Было 5 910 км">{jog}</Line>
    <Input label="Пробег сейчас, км" value="5 935" cue="km"/></Sheet>,
  replacement:<Sheet title="Куда отправить скутер?" sub={id}><div><Line icon={Bike}>Готов к аренде</Line>
    <Line cue="repair" icon={Wrench}>На ремонте</Line></div></Sheet>,
  chosen:<Sheet title="Выберите замену"><Line icon={Wrench} sub="На ремонте">{jog}</Line>
    <div data-cue="choose">
      <ParkGroup title="Yamaha Gear" big selectedId={36} onPick={ignore} items={[11,15,28,36].map(n=>({
        id:n,rentalSlot:n,name:"Yamaha Gear",baseStatus:n===15?"repair":"ready"
      }))}/>
    </div>
    <Action>Заменить скутер</Action></Sheet>,
  policy:policy("Паркинг","parking",["Поставить на паркинг","Завершить досрочно","Сделать паркинг бесплатным","Отменить паркинг"]),
  debtPolicy:policy("Долги и штрафы","fine debts",["Списать только штраф","Списать долг за аренду с его штрафом","Закрыть дело без полной оплаты"]),
  moneyPolicy:policy("Финансы","finance remove",["Изменить приход или расход","Удалить одну или несколько операций"]),
};
