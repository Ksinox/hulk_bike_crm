import { CalendarDays, Phone, ReceiptText } from "lucide-react";
import { PayMethodPicker } from "@/components/PayMethodPicker";
import { OperationBrief } from "@/components/OperationBrief";
import { RentalDebtDocuments } from "../debtors/RentalDebtDocuments";
import { PromiseStatus } from "../debtors/PromiseStatus";
import { PaymentTimeline } from "../debtors/PaymentChart";
import { missedLabel } from "../debtors/account";
import type { ChartPoint } from "../debtors/paymentTimeline";
import { Action, Amount, ignore, Input, Line, Sheet } from "./SceneUI";
import "../debtors/account.css";
import "../debtors/morning.css";

const name = "Максим Соколов", source = "Аренда №0066 · D-024";
function basis(claim:boolean) {
  return <Sheet title={claim?"Досудебная претензия":"Расписка о задолженности"} sub={source}>
    <article data-cue="sum" className="space-y-4 rounded-lg border border-border p-5 font-serif text-[17px] leading-snug">
      <b>Договор аренды №66</b><p>Дата возврата скутера 12.12.2026.</p>
      <p>Начислено 2 000 ₽. Получено 450 ₽.</p>
      <p>{claim ? "К погашению" : "Признаю задолженность в размере"} <b>1 550 ₽</b> (одна тысяча пятьсот пятьдесят рублей).</p>
    </article>
    <Action muted>Печать</Action>
  </Sheet>;
}
function point(day:number,paid:number,left:number,status:ChartPoint["status"]):ChartPoint {
  const date="2026-12-"+day;
  return {date,key:date,status,paid,left,due:true,open:[],credits:[],amended:false,total:paid+left,
    latest:paid ? "2026-12-"+(left?15:19)+"T10:00:00+03:00" : "",lateDays:day===15?(left?1:4):0};
}
function timeline(done:boolean, due=false) {
  const points=[done?point(15,3000,0,"late"):point(15,1000,2000,"overdue"),
    point(22,0,3000,due?"today":"future"),point(29,0,2000,"future")];
  return <Sheet title={name} sub={(due?"22":done?"19":"16")+" декабря · D-025"} className="db-ui">
    <div data-cue="plan">
      <Amount label={done?"Остаток долга":"Просрочено"} tone={done?undefined:"late"}>{done?"5 000 ₽":"2 000 ₽"}</Amount>
      <PaymentTimeline points={points} open={ignore} history={ignore}/>
    </div>
    {!done && <Action cue="pay">Принять платёж</Action>}
  </Sheet>;
}
const payment = (first:boolean) => <Sheet title="Принять платёж" sub={name+" · "+(first?"15":"19")+" декабря"}>
  <Input label="Сумма, ₽" value={first?"1 000":"2 000"}/>
  <PayMethodPicker total={first?1000:2000} cash={0} method="transfer" onCash={ignore} onMethod={ignore} touch/>
  <Action cue="pay confirm">Принять {first?"1 000":"2 000"} ₽</Action>
</Sheet>;
function call(again=false) {
  return <Sheet title="Итог звонка" sub={name+" · "+(again?"16":"15")+" декабря"}>
    <Line selected icon={Phone}>Обещал оплатить</Line>
    <Input label="Сумма, ₽" cue="promise" value={again?"2 000":"3 000"}/>
    <Input label="Внести до" cue="date" value={again?"19.12.2026":"15.12.2026"}/>
    <Action cue="save">Сохранить</Action>
  </Sheet>;
}
const pending=<PromiseStatus promise={{date:"2026-12-15",paid:1000,original:3000,amount:2000,missed:true}}/>;
export const debt = {
  debt:<Sheet title={name} sub={source}><Amount label="Общий долг">1 550 ₽</Amount>
    <Line cue="parts" icon={ReceiptText} go>Состав долга</Line></Sheet>,
  parts:<Sheet title="Состав долга" sub={name}><div data-cue="sum">
    <Line value="2 000 ₽" sub="Возврат 12 декабря">Аренда №0066</Line>
    <Line value="450 ₽">Внесено</Line>
    <Line value="1 550 ₽" go cue="open">Дело D-024</Line></div></Sheet>,
  debtCase:<Sheet title="Дело D-024" sub="Аренда №0066 · закрыта 12 декабря">
    <Amount label="Остаток по аренде" cue="sum">1 550 ₽</Amount>
    <div data-docs=""><RentalDebtDocuments caseId={24} rentalId={66} remaining={1550}/></div>
    <Action muted cue="write">Списать</Action>
  </Sheet>,
  write:<Sheet title="Закрыть без оплаты"><div data-cue="sum">
    <OperationBrief title="Списание" summary={source} facts={[{label:"Остаток",from:"1 550 ₽",to:"0 ₽"},
      {label:"Поступления",value:"0 ₽"}]} warn="Дело будет закрыто без поступления денег."/></div>
    <Action>Запросить подтверждение</Action></Sheet>,
  claim:basis(true),receipt:basis(false),
  call:call(),promise:payment(true),
  tomorrow:<Sheet title="План на 16 декабря" sub={name} className="db-ui">
    <div data-cue="sum"><Amount tone="late" label="Просрочено">2 000 ₽</Amount>
    <div className="mt-3">{pending}</div></div><Action cue="call"><Phone size={16}/>Итог звонка</Action></Sheet>,
  reschedule:call(true),
  history:<Sheet title="История обещаний" sub={name} className="db-ui">
    <div data-cue="sum">
      <Line icon={CalendarDays} value="2 000 ₽" sub="Новое обещание">К 19 декабря</Line>
      <Line sub={pending}><span className="text-red-ink">{missedLabel(1)}</span></Line>
    </div><Amount label="Просрочено" tone="late">2 000 ₽</Amount></Sheet>,
  late:timeline(false),repay:payment(false),total:timeline(true),after:timeline(true,true),
};
