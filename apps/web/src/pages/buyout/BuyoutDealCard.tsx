import {ViewButton,useBuyoutView} from "./BuyoutView";
import { CorrectSchedule } from "./CorrectSchedule";
import { SectionLoader } from "@/components/SectionLoader";
import { scheduleView } from "./scheduleView";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Ban,
  Check,
  ChevronRight,
  FileText,
  Printer,
  Trash2,
  CalendarRange, Ellipsis, UserRound, Bike, History, Phone, ChevronLeft, ArrowDownLeft, Clock3, Minus,
} from "lucide-react";
import "./buyoutCard.css";
import { DealProgress } from "./Recovery";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { fileUrl } from "@/lib/files";
import { toast, confirmDialog, promptDialog } from "@/lib/toast";
import { PaymentDialog } from "./PaymentDialog";
import { useMe } from "@/lib/api/auth";
import {
  buyoutContractUrl,
  useBuyoutPayments,
  useBuyoutToDebtors,
  useCancelBuyoutDeal,
  useDeleteBuyoutDeal,
  BUYOUT_STATUS_LABEL,
  type BuyoutDeal,
} from "@/lib/api/buyout";
import { fmt } from "@/pages/sales/salesUtils";
import { BuyoutContractPreview } from "./BuyoutContractPreview";
import { navigate } from "@/app/navigationStore";

export function BuyoutDealCard({
  deal,
  onClose,
  onContinue,
  onOpenScooter,
}: {
  deal: BuyoutDeal;
  onClose: () => void;
  onContinue: (id: number) => void;
  onOpenScooter: (scooterId: number) => void;
}) {
  const { data: me } = useMe();
  const isDirector = me?.role === "director";
  const detail = useBuyoutPayments(deal.id);
  const cancel = useCancelBuyoutDeal();
  const del = useDeleteBuyoutDeal();
  const [correcting,setCorrecting]=useState(false);
  const [payOpen, setPayOpen] = useState<"regular" | "close" | null>(null);
  const settlement = deal.earlySettlement;
  // 23.10: «Передать в «Должники»» — окно с обязательным комментарием.
  const toDebtors = useBuyoutToDebtors();
  const [debtorsOpen, setDebtorsOpen] = useState(false);
  const [debtorsComment, setDebtorsComment] = useState("");
  /** Договор в окне CRM (06.09, п.12). */
  const [contractOpen, setContractOpen] = useState(false);

  const p = deal.progress;
  const unfinished = deal.status === "draft" || deal.status === "contract";
  const active = deal.status === "active";

  const [tab, setTab] = useState<"plan" | "receipts" | "contract">(unfinished ? "contract" : "plan");
  const {layout}=useBuyoutView();
  const priority=layout.priority;
  const scrollRef=useRef<HTMLDivElement>(null);
  const panelRef=useRef<HTMLDivElement>(null);
  const offsets=useRef({plan:0,receipts:0,contract:0});
  const restore=useRef<number|null>(null);
  function openTab(next:typeof tab, fromLink=false){
    const scroller=scrollRef.current;
    const panel=panelRef.current;
    if(!scroller || !panel || (tab===next&&!fromLink))return;
    const top=scroller.scrollTop;
    // Координата, в которой вкладки закрепляются под шапкой карточки.
    const pin=top+panel.getBoundingClientRect().top-scroller.getBoundingClientRect().top
      -(panel.previousElementSibling?.clientHeight??0);
    offsets.current[tab]=Math.max(0,top-pin);
    const target=fromLink?pin:top<pin-1?top:pin+offsets.current[next];
    if(next===tab){scroller.scrollTop=target;return}
    restore.current=target;
    setTab(next);
  }
  useLayoutEffect(()=>{
    if(restore.current!==null&&scrollRef.current)scrollRef.current.scrollTop=restore.current;
    restore.current=null;
  },[tab]);
  useEffect(()=>{
    if(active)setTab(priority==="history"?"receipts":"plan");
  },[priority,active]);
  const [more,setMore] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const owner = useRef<HTMLButtonElement>(null);
  const today = new Date().toLocaleDateString("sv-SE", {timeZone:"Europe/Moscow"});
  const finished = deal.status === "closed";
  const late = active && p.overdueAmount > 0;
  const rows = deal.schedule;
  const nearest=layout.scheduleOrder!=="chronological";
  const {plan,past}=scheduleView(rows,nearest);
  const future = rows.filter(r=>r.paidAmount < r.amount);
  const end = rows.at(-1)?.dueDate;
  const due = future[0]?.dueDate;
  const target = due ? future.filter(r=>r.dueDate === due).reduce((s,r)=>s+r.amount-r.paidAmount,0) : 0;
  const price = settlement?.finalTotal ?? deal.total;
  const amount = unfinished || finished ? price : !active ? p.left : late ? p.overdueAmount : target;
  const label = unfinished ? "Стоимость по договору" : finished ? "Выкуп завершён" :
    !active ? BUYOUT_STATUS_LABEL[deal.status] : late ? "Просрочено · " + p.overdueDays + " дн." :
    due === today ? "К оплате сегодня" : due ? "Ближайший платёж" : "Остаток к оплате";
  const payments = [...(detail.data?.payments ?? [])].sort((a,b)=>Date.parse(b.paidAt)-Date.parse(a.paidAt)||b.id-a.id);
  const discipline = detail.data?.discipline;
  const initial = payments.find(x=>x.kind === "down_payment");
  const tone = finished ? "done" : late || deal.status === "defaulted" ? "late" :
    deal.status === "cancelled" ? "inactive" : "normal";
  const { data: scooters = [] } = useApiScooters();
  const { data: models = [] } = useApiScooterModels();
  const sc = scooters.find(v=>v.id===deal.scooterId);
  const model = models.find(m=>sc?.modelId ? m.id===sc.modelId : m.name===deal.modelName);
  const art = fileUrl(model?.avatarKey, {variant:"thumb"});
  const modelLabel = deal.scooterName || deal.modelName || "Скутер";
  const [failed,setFailed] = useState(false);
  const num = String(deal.id).padStart(4,"0");
  const canCancel = (active && isDirector) || unfinished;
  const showActions = canCancel || isDirector || !!deal.clientId;
  useEffect(()=>{
    if (!more) return;
    const outside = (e:PointerEvent) => {if(!moreRef.current?.contains(e.target as Node)) setMore(false)};
    document.addEventListener("pointerdown",outside);
    return ()=>document.removeEventListener("pointerdown",outside);
  },[more]);
  const tabs = [["plan","График"],["receipts","Поступления"],["contract","Договор"]] as const;
  const lastReceipt=payments[0];
  const byHistory=active&&priority==="history"&&!!lastReceipt;
  const byBalance=active&&priority==="balance";
  const mainValue=byBalance?p.left:byHistory?lastReceipt!.amount:amount;
  const first = deal.downPayment>0 && <Milestone state="paid" date={initial?.paidAt || deal.signedAt || deal.startDate}
                  title="Первый взнос" note="Внесён" amount={deal.downPayment}/>;
  function renderRow(r:typeof rows[number]){
    const full=r.paidAmount>=r.amount;
    const original=settlement?.changes.find(c=>c.id===r.id)?.original;
    const missed=!full && r.dueDate<today;
    const current=r.id===future[0]?.id;
    const state=full?(r.amount?"paid":"waived"):missed?"late":current?"now":"later";
    const title=full ? r.amount ? "Оплачено" : "Взнос снят" : missed ? "Просрочено" :
      r.dueDate===today ? "Сегодня" : current ? "Ближайший взнос" : "По графику";
    const charges=deal.charges?.filter(c=>c.amount>0&&c.dueDate===r.dueDate)
      .map(c=>(c.kind==="fine"?"Штраф":"Ущерб")+" №"+c.id+" · "+cash(c.amount));
    const note=original ? "Снижено на "+cash(original-r.amount) :
      full ? (r.paidAt ? "Внесено "+shortDate(r.paidAt) : "Досрочно") :
      r.paidAmount ? "Внесено "+fmt(r.paidAmount)+" из "+cash(r.amount) : "Взнос "+r.seq+" из "+rows.length;
    return <Milestone key={r.id} state={state} date={r.dueDate} title={title} note={[note,...charges??[]].join(" · ")}
      amount={full?r.amount:r.amount-r.paidAmount}
      fraction={!full&&r.paidAmount ? r.paidAmount/r.amount : undefined} />;
  }
  const when = finished ? deal.closedAt : active ? due : end;

  return (
    <div className="bo" data-tone={tone} onKeyDown={e=>{
      if(e.key!=="Escape" || e.defaultPrevented || correcting || payOpen || contractOpen) return;
      if(more){e.stopPropagation();setMore(false);owner.current?.focus()}
      else if(debtorsOpen) setDebtorsOpen(false);
      else onClose();
    }}>
      <header className="bo-head">
        <button type="button" className="bo-tool" aria-label="Закрыть карточку" onClick={onClose}><ChevronLeft size={23}/></button>
        <div className="bo-name"><small>Выкуп №{num}</small>
          <h2 title={deal.clientName ?? undefined}>{deal.clientName || "Клиент не указан"}</h2>
        </div>
        <ViewButton compact/>
        {deal.clientPhone && <a className="bo-tool bo-phone" href={"tel:"+deal.clientPhone.replace(/[^\d+]/g,"")}
          aria-label={"Позвонить "+deal.clientPhone} title={deal.clientPhone}><Phone size={18}/></a>}
        {showActions && <div ref={moreRef} className="relative">
          <button type="button" ref={owner} className="bo-tool" aria-expanded={more} aria-label="Действия по сделке" onClick={()=>setMore(!more)}><Ellipsis size={22}/></button>
          {more && <div className="bo-menu" onClick={()=>setMore(false)} onBlur={e=>{if(e.relatedTarget && !moreRef.current?.contains(e.relatedTarget as Node)) setMore(false)}}>
            {!unfinished && isDirector && rows.length>0 && <button type="button" onClick={()=>setCorrecting(true)}><CalendarRange size={17}/>{active?"Изменения и ущерб":"История изменений"}</button>}
            {deal.clientId && <button type="button" onClick={()=>navigate({route:"clients",clientId:deal.clientId!})}><UserRound size={17}/>Карточка клиента</button>}
            {deal.clientPhone && <a href={"tel:"+deal.clientPhone.replace(/[^\d+]/g,"")}><Phone size={17}/>{deal.clientPhone}</a>}
                    {canCancel && (
          <button
            type="button"
            onClick={async () => {
              const ok = await confirmDialog({
                title: active ? "Прервать аренду с выкупом?" : "Отменить сделку?",
                message: active
                  ? "Сделка будет помечена сорванной, техника вернётся в парк. График останется в истории."
                  : "Сделка будет отменена. Технику это не затронет.",
                confirmText: active ? "Прервать аренду с выкупом" : "Отменить сделку",
                danger: true,
              });
              if (!ok) return;
              const reason=active?(await promptDialog({title:"Почему выкуп прерван?",placeholder:"Причина для журнала",confirmText:"Прервать выкуп"}))?.trim():undefined;
              if(active&&!reason){toast.error("Без причины договор не изменён");return}
              try {
                await cancel.mutateAsync({
                  id: deal.id,
                  reason,
                  status: active ? "defaulted" : "cancelled",
                });
                toast.success(active ? "Аренда с выкупом прервана" : "Сделка отменена");
                onClose();
              } catch {
                toast.error("Не удалось выполнить");
              }
            }}

          >
            <Ban size={14} /> {active ? "Прервать сделку" : "Отменить"}
          </button>
        )}
        {isDirector && unfinished && (
          <button
            type="button"
            onClick={async () => {
              const ok = await confirmDialog({
                title: `Удалить аренду с выкупом #${String(deal.id).padStart(4, "0")}?`,
                message:
                  "Сделка, график и платежи будут удалены навсегда. В журнале останется запись с полными данными.",
                confirmText: "Удалить навсегда",
                danger: true,
              });
              if (!ok) return;
              try {
                await del.mutateAsync(deal.id);
                toast.success("Сделка удалена");
                onClose();
              } catch {
                toast.error("Не удалось удалить");
              }
            }}

            title="Удалить сделку"
          >
            <Trash2 size={16}/>Удалить сделку
          </button>
        )}

          </div>}
        </div>}
      </header>
      <div className="bo-scroll" ref={scrollRef}>
        <div className="bo-inner">
          <section className="bo-hero" data-balance={byBalance} aria-label="Состояние выкупа">
            <div className="bo-glint" aria-hidden="true"/>
            <button type="button" className="bo-bike" onClick={()=>deal.scooterId && onOpenScooter(deal.scooterId)}
              disabled={!deal.scooterId} aria-label={"Открыть технику · "+modelLabel}>
              {art && !failed ? <img src={art} alt="" onError={()=>setFailed(true)} /> : <Bike size={62} strokeWidth={1.2}/>}
            </button>
            <div className="bo-number">
              <span>{byBalance?"Осталось выплатить":byHistory?"Последний платёж":label}</span>
              <strong className={mainValue>999999 ? "long" : ""}>{byHistory?"+":""}{cash(mainValue)}</strong>
              <div>{byBalance?("Из "+cash(price)):byHistory?dayName(lastReceipt!.paidAt):when && !unfinished && <span>{late ? "Срок " : ""}{dayName(when)}</span>}
                {unfinished && <span>{BUYOUT_STATUS_LABEL[deal.status]}</span>}
              </div>
            </div>
            {!unfinished && <DealProgress deal={deal} payments={detail.data?.payments}/>}
          </section>
          {(byHistory||byBalance)&&<button type="button" className="bv-due" data-late={late} onClick={()=>openTab("plan",true)}>
            <span>{label}{due&&!late?" · "+shortDate(due):""}</span><b>{cash(amount)}</b><ChevronRight size={16}/>
          </button>}
          <button className="bo-model" type="button" disabled={!deal.scooterId} onClick={()=>deal.scooterId && onOpenScooter(deal.scooterId)}>
            <span>{modelLabel}</span>
            {end && <small>{finished ? "Закрыт" : "До "+shortDate(end)}</small>}
            {deal.scooterId && <ChevronRight size={16}/>}
          </button>
          {isDirector&&active&&rows.length>0&&<button type="button" className="bv-manage" onClick={()=>setCorrecting(true)}>
            <CalendarRange size={17}/>Условия, вложения и ущерб<ChevronRight size={16}/>
          </button>}
          {deal.cancelReason && <p className="bo-message">{deal.cancelReason}</p>}
                  {deal.debtorCase ? (
          <button
            type="button"
            onClick={() => navigate({ route: "debtors", debtorId: deal.debtorCase!.id })}
            className="bo-debt"
          >
            В «Должниках» · дело {deal.debtorCase.caseNumber}
            <ChevronRight size={14} />
          </button>
        ) : (active && p.overdueAmount > 0) || deal.status === "defaulted" ? (
          <button
            type="button"
            data-to-debtors
            onClick={() => setDebtorsOpen(true)}
            className="bo-debt"
          >
            Передать в «Должники»
          </button>
        ) : null}

          <div className="bo-tabs" role="tablist" aria-label="Разделы выкупа" onKeyDown={e=>{
            if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
            e.preventDefault();
            const index=tabs.findIndex(([id])=>id===tab);
            const next=e.key==="Home"?0:e.key==="End"?2:(index+(e.key==="ArrowRight"?1:2))%3;
            openTab(tabs[next]![0]); e.currentTarget.querySelectorAll("button")[next]!.focus({preventScroll:true});
          }}>
            {tabs.map(([id,text])=><button type="button" key={id} role="tab" aria-selected={tab===id}
              tabIndex={tab===id?0:-1} onClick={()=>openTab(id)}>{text}</button>)}
          </div>
          <div className="bo-panel" ref={panelRef} role="tabpanel" aria-label={tabs.find(([id])=>id===tab)?.[1]}>
            {tab==="plan" && <>
              {unfinished && <p className="bo-empty">График появится после подписания договора.</p>}
              {!unfinished && <>
                {(plan.length>0 || (!nearest&&first)) && <ol className="bo-list">
                  {!nearest&&first}
                  {plan.map(renderRow)}
                </ol>}
                {nearest&&(past.length>0||first)&&<>
                  <h3 className="bo-archive">Прошлые взносы</h3>
                  <ol className="bo-list">{past.map(renderRow)}{first}</ol>
                </>}
              </>}
              {!!payments.length && <button className="bo-last" type="button" onClick={()=>openTab("receipts",true)}>
                <History size={17}/> Последний платёж <strong>+{cash(payments[0]!.amount)}</strong><ChevronRight size={16}/>
              </button>}
            </>}
            {tab==="receipts" && <>
              {detail.isLoading ? <SectionLoader compact label="Загружаем платежи…"/> : detail.isError ?
                <button className="bo-last" onClick={()=>detail.refetch()}>Загрузить платежи повторно</button> :
                !payments.length && <p className="bo-empty">Платежей пока нет</p>}
              {payments.map(pay=><div className="bo-in" key={pay.id}>
                <span><ArrowDownLeft size={18}/></span>
                <div><b>{pay.kind==="down_payment"?"Первый взнос":pay.kind==="early_full"?(settlement?.agreement?"По договорённости":"Закрытие выкупа"):pay.kind==="early_partial"?"Досрочный платёж":"Платёж"}</b>
                  <small>{shortDate(pay.paidAt)} · {pay.depositSpent?(pay.depositSpent===pay.amount?"С депозита":"С доплатой"):pay.method==="mixed"?"Смешанная оплата":pay.method==="cash"?"Наличными":"Переводом"}</small>
                </div>
                <strong>+{cash(pay.amount)}</strong>
                {pay.depositSpent ? <p>{["С депозита "+cash(pay.depositSpent),pay.cashAmount?cash(pay.cashAmount)+" наличными":"",pay.transferAmount?cash(pay.transferAmount)+" переводом":""].filter(Boolean).join(" · ")}</p> : pay.method==="mixed" && <p>{cash(pay.cashAmount)} наличными · {cash(pay.transferAmount)} переводом</p>}
                {pay.note && pay.kind!=="down_payment" && <p>{pay.note}</p>}
              </div>)}
              {discipline && discipline.onTime+discipline.late>0 && <div className="bo-footnote">
                <b>Платёжная дисциплина · {discipline.score} из 100</b>
                <span>В срок {discipline.onTime} · с опозданием {discipline.late}{discipline.late ? ", в среднем на "+discipline.avgLateDays+" дн." : ""}</span>
              </div>}
            </>}
            {tab==="contract" && <>
              <div className="bo-docs">
                <button onClick={()=>setContractOpen(true)} type="button"><Printer size={17}/>Печать</button>
                <button onClick={()=>window.open(buyoutContractUrl(deal.id,"docx"),"_blank")} type="button"><FileText size={17}/>Word</button>
              </div>
              {isDirector && !unfinished && rows.length>0 && <button className="bc-launch" onClick={()=>setCorrecting(true)} type="button"><CalendarRange size={17}/>{active?"Условия, вложения и ущерб":"История изменений"}</button>}
              <dl className="bo-info">
                {deal.charges?.filter(c=>c.amount>0).map(c=><Field key={c.id} name={(c.kind==="fine"?"Штраф":"Ущерб · акт")+" №"+c.id+" · "+dayName(c.dueDate)} value={cash(c.amount)}/>)}
                {deal.customTariff?<Field name="Тариф" value={"Произвольный · "+deal.termMonths+" мес."}/>:<>
                  <Field name="Цена техники" value={cash(deal.scooterPrice)}/>
                  <Field name={"Наценка за "+deal.termMonths+" мес."} value={cash(deal.markup)}/>
                </>}
                <Field name="По договору" value={cash(deal.total)}/>
                {settlement && <>
                  <Field name={settlement.agreement ? "Скидка по договорённости" : "Перерасчёт за "+settlement.elapsed+" дн."} value={"−"+cash(settlement.reduction)}/>
                  {settlement.agreement && <Field name="Согласование" value={settlement.agreement.approval?.name ?? "По договорённости"}/>}
                  <Field name="Итого выплачено" value={cash(settlement.finalTotal)}/>
                </>}
                <Field name="Первый взнос" value={cash(deal.downPayment)}/>
                <Field name="График" value={deal.customSchedule?.length ? "Индивидуальный" : deal.period==="week"?"Еженедельно":"Ежемесячно"}/>
                {end && <Field name="Последний срок" value={dayName(end)}/>}
                {deal.vin && <Field name="VIN" value={deal.vin}/>}
                {deal.engineNo && <Field name="Двигатель" value={deal.engineNo}/>}
                <Field name="Метка на технике" value={deal.airtagConfirmed ? "Установлена":"Не подтверждена"}/>
              </dl>
            </>}
          </div>
        </div>
      </div>
      {(active || unfinished) && <footer className="bo-footer">
        {unfinished ? <button onClick={()=>onContinue(deal.id)} type="button">Продолжить оформление</button> :
          <><button type="button" onClick={()=>setPayOpen("regular")} disabled={!p.left}>Принять платёж</button>
          <button type="button" onClick={()=>setPayOpen("close")} disabled={!p.left}>Закрыть выкуп</button></>}
      </footer>}
      {contractOpen && <BuyoutContractPreview dealId={deal.id} onClose={()=>setContractOpen(false)}/>}
      {correcting && <CorrectSchedule deal={deal} payments={payments} close={()=>{setCorrecting(false);owner.current?.focus()}}/>}
      {payOpen && (
        <PaymentDialog deal={deal} closeInitially={payOpen === "close"} onClose={() => setPayOpen(null)} />
      )}
      {debtorsOpen && (
        <div className="fixed inset-0 z-[120] flex items-end justify-center bg-ink/45 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-[460px] rounded-t-2xl bg-surface p-5 shadow-card-lg sm:rounded-2xl">
            <div className="text-[18px] font-bold text-ink">Передать в «Должники»</div>
            <div className="bi-handover"><span>{deal.clientName} · №{num}</span><b>{cash(deal.status==="defaulted"?p.left:p.overdueAmount)}</b></div>
            <div className="mt-1 text-[13px] leading-snug text-muted">
              {deal.status === "defaulted"
                ? "В дело войдёт весь остаток сорванного договора."
                : `В дело войдут просроченные взносы (${p.overdueCount}). После их погашения дело закроется автоматически.`}
            </div>
            <label htmlFor="bo-handover" className="block mt-4 font-semibold">Причина передачи</label>
            <textarea id="bo-handover"
              autoFocus
              rows={3}
              value={debtorsComment}
              onChange={(e) => setDebtorsComment(e.target.value)}
              placeholder="Что случилось и о чём договорились (обязательно)"
              className="mt-3 w-full resize-none rounded-[10px] border border-border bg-white p-3 text-[13px] text-ink outline-none focus:border-ink"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDebtorsOpen(false)}
                className="h-11 rounded-full px-4 text-[13px] font-semibold text-muted hover:text-ink"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={debtorsComment.trim().length < 3 || toDebtors.isPending}
                onClick={async () => {
                  try {
                    const r = await toDebtors.mutateAsync({
                      id: deal.id,
                      comment: debtorsComment.trim(),
                    });
                    toast.success(
                      r.existed ? "Дело уже есть" : "Передано в «Должники»",
                      `Дело ${r.debtor.caseNumber}`,
                    );
                    setDebtorsOpen(false);
                    navigate({ route: "debtors", debtorId: r.debtor.id });
                  } catch (e) {
                    toast.error("Не удалось", (e as Error).message);
                  }
                }}
                className="h-11 rounded-full bg-ink px-5 text-[13px] font-bold text-white disabled:opacity-40"
              >
                Передать
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const cash = (value:number) => fmt(value)+" ₽";
const dateOf = (s:string) => new Date(s.length===10 ? s+"T12:00:00+03:00" : s);
const dayName = (s:string) => dateOf(s).toLocaleDateString("ru-RU",{day:"numeric",month:"long",year:"numeric",timeZone:"Europe/Moscow"}).replace(/\s*г\.$/,"");
const shortDate = (s:string) => dateOf(s).toLocaleDateString("ru-RU",{day:"numeric",month:"short",timeZone:"Europe/Moscow"}).replace(/\.$/,"");
function Field({name,value}:{name:string;value:string}){
  return <div><dt>{name}</dt><dd>{value}</dd></div>
}

function Milestone({state,date,title,note,amount,fraction}:{
  state:"paid"|"now"|"later"|"late"|"waived";date:string|null;title:string;note:string;amount:number;fraction?:number;
}){
  const [day,month] = date ? shortDate(date).split(/\s+/) : ["–",""];
  return <li className="bo-step" data-state={state}>
    <time dateTime={date??undefined} title={date ? dayName(date):undefined}><b>{day}</b>{month}</time>
    <div className="bo-point" aria-hidden="true"><i>
      {state==="paid"?<Check size={14} strokeWidth={3}/>:state==="late"?<Clock3 size={15}/>:state==="waived"?<Minus size={13}/>:null}
    </i></div>
    <div className="bo-caption"><b>{title}</b><small>{note}</small>
      {fraction!=null && <div className="bo-part"><i style={{width:100*fraction+"%"}}/></div>}
    </div>
    <strong>{cash(amount)}</strong>
  </li>
}
