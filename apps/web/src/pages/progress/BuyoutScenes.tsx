import { KeyRound, ShieldCheck } from "lucide-react";
import { OperationBrief } from "@/components/OperationBrief";
import { AgreementForm, PayoffChoices } from "../buyout/PaymentDialog";
import { TariffSwitch } from "../buyout/NewBuyoutWizard";
import { ProgressView } from "../buyout/Recovery";
import { money } from "../sales/urgentModel";
import { Sheet, Line, Amount, Action, Input, ignore } from "./SceneUI";
import "../buyout/buyout.css";
import "../buyout/buyoutCard.css";

const price=106000, initial=10000, installment=(price-initial)/8;
function schedule(custom=false) {
  return <div data-cue="dates">
    <Line value={money(installment-(custom?1000:0))}>31 января</Line>
    <Line value={money(installment+(custom?1000:0))}>28 февраля</Line>
    <Line value={money(installment*6)}>Март — август · 6 взносов</Line>
  </div>;
}
const tariff = (custom=false) => <Sheet title="Условия выкупа" sub="Yamaha Gear · 8 месяцев">
  <TariffSwitch customTariff pick={ignore}/>
  <div className="grid grid-cols-2 gap-3">
    <Input label="Цена, ₽" value="106 000" cue="price"/><Input label="Первый взнос, ₽" value="10 000"/>
  </div>
  <div>
    <Line cue="sum" value={money(price-initial)}>{custom ? "По графику" : "8 × "+money(installment)}</Line>
    <div className="mt-2 flex gap-2"><Action muted={custom}>По месяцам</Action>
      <Action cue="schedule" muted={!custom}>Свой график</Action></div>
    {schedule(custom)}
  </div>
</Sheet>;

function progress(paid:number) {
  const values = [42000,13000,13000].slice(0, 1 + (paid-42000)/13000);
  return <Sheet title="Аренда с выкупом" sub="Yamaha Gear · №0019">
    <div className="bo" data-cue="scale">
      <section className="bo-hero">
        <div className="bo-number"><span>Остаток по договору</span><strong>{money(price-paid)}</strong></div>
        <ProgressView deal={{total:price,downPayment:initial,purchasePrice:55000,status:"active",signedAt:"2026-11-12",
          progress:{paid:paid-initial,percent:Math.round(100*paid/price),left:price-paid}}}
          payments={values.map((amount,i)=>({id:i,kind:"regular",amount,paidAt:"2026-12-"+(10+i*3)+"T12:00:00+03:00"}))}
          access={{allowed:true,visible:true,showPoint:true,control:null}}/>
      </section>
    </div>
    <Line value="55 000 ₽">Цена закупки</Line>
    <Line value={"+"+money(values.at(-1)!)}>Последний взнос</Line>
  </Sheet>;
}
const original=100000, paid=32000, left=original-paid;
const reduction=20000-Math.round(20000*30/61), negotiated=60000, discount=left-negotiated;
const sub="Выкуп №0013 · Yamaha Gear";
function settle(recalc:boolean) {
  return <Sheet title="Закрыть выкуп" sub={sub}>
    <Line value="32 000 ₽ из 100 000 ₽">Внесено</Line>
    <div data-cue="sum">
      {recalc && <Line value="30 из 61 дня" sub="Наценка 20 000 ₽">Использовано</Line>}
      <Line value={money(recalc?reduction:0)}>Скидка</Line>
      <Line value={money(original-(recalc?reduction:0))}>Итоговая стоимость</Line>
      <Amount label="Принять сейчас">{money(left-(recalc?reduction:0))}</Amount>
    </div>
  </Sheet>;
}
const reason="Оплата одним взносом";
export const buyout = {
  tariff:<Sheet title="Условия выкупа" sub="Yamaha Gear"><TariffSwitch customTariff={false} pick={ignore}/></Sheet>,
  terms:tariff(), monthly:tariff(), custom:tariff(true),
  below:progress(42000), point:progress(55000), above:progress(68000),
  options:<Sheet title="Закрыть выкуп" sub={sub}>
    <Line cue="sum" value={money(left)}>Остаток по договору</Line>
    <div data-options="" className="space-y-2"><PayoffChoices q={{reduction,elapsed:30,span:61,payable:left-reduction,left,agreementKey:true}}
      reduce={false} balance={left} choose={ignore}/></div>
  </Sheet>,
  settle:settle(false),discount:settle(true),
  close:<Sheet title="Закрыть выкуп" sub={sub}>
    <AgreementForm agreedAmount={String(negotiated)} reason={reason} amountError="" originalTotal={original} discount={discount}
      left={left} price={80000} onAmount={ignore} onReason={ignore} onBack={ignore}/>
    <Action cue="send"><KeyRound size={16}/>Запросить подтверждение</Action>
  </Sheet>,
  approve:<Sheet title="Запрос директору">
    <OperationBrief title="По договорённости" summary={sub} facts={[
      {label:"Остаток",from:money(left),to:money(negotiated)}, {label:"Скидка",value:money(discount)},
      {label:"Наличными",value:"10 000 ₽"},{label:"Переводом",value:"50 000 ₽"},{label:"Причина",value:reason}]}/>
    <Action cue="approve"><ShieldCheck size={18}/>Подтвердить</Action></Sheet>,
  paidOff:<Sheet title="Выкуп закрыт" sub={sub}>
    <Amount label="Выплачено полностью" tone="good">{money(paid+negotiated)}</Amount>
    <div data-cue="sum"><Line value="0 ₽">Остаток</Line><Line value={money(discount)}>Снижение цены</Line>
      <Line value={money(negotiated)} sub="Наличные и перевод">Последний платёж</Line></div></Sheet>,
};
