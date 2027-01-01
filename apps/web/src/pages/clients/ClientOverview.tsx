import { DepositButton } from "./DepositBreakdown";
import { usePatchClient } from "@/lib/api/clients";
import { ResidenceButton } from "./ClientResidence";
import { useState, type ReactNode } from "react";
import { Ban, CalendarDays, ChartNoAxesColumn, CircleDollarSign, Clock3, Wallet, ChevronRight, Copy, FileText, Pencil, Phone, PhoneOff } from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { usePhoneAvailability } from "@/lib/api/phoneAvailability";
import { ChannelMarks, lookupResult } from "@/communications/Availability";
import { Source } from "@/communications/data";
import { telegramLink, whatsappLink } from "@/lib/messengers";
import { openMaxChat, openMessengerTab, MessengerButtons } from "@/components/MessengerButtons";
import type { ApiApplication } from "@/lib/api/clientApplications";
import type { useClientRentalHistory } from "@/lib/api/rentals";
import { SOURCE_LABEL, type Client } from "@/lib/mock/clients";
import type { Rental } from "@/lib/mock/rentals";
import { useClientStats } from "@/lib/useClientStats";
import { toast } from "@/lib/toast";
import { CreateDealMenu } from "./CreateDealMenu";
import { ClientSheet } from "./ClientSheet";
import { ClientPhoto } from "./ClientPhoto";
import { clientStore, useClientUnreachable, useClientExtraPhone } from "./clientStore";
import { RentalFocus } from "./ClientRentalFocus";
import { useClientBoard } from "./ClientStickerBoard";
import "./clientOverview.css";

const rub = (n:number) => n.toLocaleString("ru-RU")+" ₽";
const num = (id:number) => "№"+String(id).padStart(4,"0");

type Props = {
  client: Client;
  now: number;
  active: Rental | null;
  rentals: Rental[];
  history: ReturnType<typeof useClientRentalHistory>;
  application: ApiApplication | null;
  openApplication: ()=>void;
  openDebts: ()=>void;
  edit: ()=>void;
  mobile?: boolean;
  children?: ReactNode;
  panelActions?: ReactNode;
};

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fallthrough */
    }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function PhoneLine({phone,extra=false,check}:{phone:string;extra?:boolean;check:ReturnType<typeof usePhoneAvailability>}) {
  const states=lookupResult(check.data,phone,check.isFetching,check.isError);
  const test=states.some(s=>s.test);
  const summary=check.enabled?", "+states.map(s=>s.name+" "+s.text+(s.test?" (тест)":"")).join(", "):"";
  const [open,setOpen]=useState(false);
  const digits=phone.replace(/[^\d+]/g,"");
  const number=/^\+?7\d{10}$/.test(digits)?digits.replace(/^\+?7(\d{3})(\d{3})(\d{2})(\d{2})$/, "+7 $1 $2-$3-$4"):phone;
  const title=extra?"Дополнительный номер":"Основной номер";
  return <>
    <button type="button" className="cp-phone" aria-label={title+" "+number+summary} aria-haspopup="dialog"
      aria-expanded={open} onClick={()=>setOpen(true)}>
      <span className="cp-number"><Phone size={15}/><span>{number}</span><ChevronRight size={14}/></span>
      {check.enabled&&<ChannelMarks states={states}/>}
    </button>
    {open&&<ClientSheet title={title} close={()=>setOpen(false)} variant="cp-call">
      <strong>{number}</strong>
      <a href={"tel:"+digits} onClick={()=>setOpen(false)}><Phone size={18}/>Позвонить</a>
      {check.enabled?<div className="cp-channels cp-reach">
        {states.map(({provider,name,status,text})=><button type="button" key={provider}
          disabled={status==="invalid"||status==="unavailable"}
          onClick={()=>{
            if(provider==="max") void openMaxChat(phone)
            else openMessengerTab(provider==="telegram"?telegramLink(phone):whatsappLink(phone),provider)
            setOpen(false)
          }}>
          <Source provider={provider}/><span>{name}</span><small data-status={status}>{text}</small>
        </button>)}
        <button type="button" className="cp-refresh" disabled={check.isFetching} onClick={()=>void check.refetch()}>
          {test?"Стенд · ":""}{check.isFetching?"Проверяем…":"Проверить ещё раз"}
        </button>
      </div>:<div onClick={e=>{if((e.target as Element).closest("button"))setOpen(false)}}>
        <MessengerButtons named size="lg" phone={phone} className="cp-channels"/>
      </div>}
      <button type="button" className="cp-copy" onClick={async()=>{
        if(!await copyText(phone)){toast.error("Не удалось скопировать номер");return}
        setOpen(false);toast.success("Номер скопирован");
      }}><Copy size={18}/>Скопировать номер</button>
    </ClientSheet>}
  </>;
}

export function ClientStatement({id,compact=false}:{id:number;compact?:boolean}) {
  const base=import.meta.env.VITE_API_URL?.replace(/\/$/,"") ?? "http://localhost:4000";
  return <a className="cp-statement" href={base+"/api/clients/"+id+"/statement?format=html"} target="_blank"
    rel="noopener" title="Финансовая выписка" aria-label="Финансовая выписка">
    <FileText size={compact?19:16}/>{!compact&&"Выписка"}
  </a>;
}

export function ClientContactStatus({id}:{id:number}) {
  const off=useClientUnreachable(id);
  return <button type="button" aria-pressed={off} className="cp-unreachable"
    title={off?"Снять отметку":"Отметить, что клиент не выходит на связь"}
    onClick={()=>clientStore.setUnreachable(id,!off)}>
    <PhoneOff size={16}/><span>{off?"Снять отметку":"Не на связи"}</span>
  </button>;
}

export function ClientOverview({client,now,active,history,rentals,application,openApplication,openDebts,edit,mobile=false,children,panelActions}:Props) {
  const board=useClientBoard();
  const unreachable=useClientUnreachable(client.id);
  const localExtra=useClientExtraPhone(client.id);
  const extra=client.extraPhone===undefined?localExtra:client.extraPhone;
  const number=client.phone?.replace(/\D/g,"").length>=5?client.phone:null;
  const check=usePhoneAvailability(client.id,number,extra);
  const stats=useClientStats(client.id);
  const debtor=client.debtorCases?.find(c=>c.active);
  const debt=client.allDebt??((client.debt??0)+(client.unpaidDamageDebt??0));
  const deposit=client.depositBalance??0;
  const days=stats.ready?stats.totalDays:stats.pendingLabel;
  const rate=active?rub(active.rate):"—";
  return <section className={mobile?"cp":"cp cp-desktop"} aria-label="Карточка клиента"><div className="cp-grid" ref={board.bind}>
    <div className="cp-head">
    <div className="cp-profile">
      <div className="cp-photo"><ClientPhoto client={client} size={mobile?"lg":"xl"}/></div>
      <div className="cp-name">
        <div className="cp-title">
          <h2>{client.name}</h2>
          <button type="button" className="cp-edit" onClick={edit} title="Редактировать клиента" aria-label="Редактировать клиента"><Pencil size={16}/></button>
          {panelActions}
        </div>
        <div className="cp-meta">
          <span>{num(client.id)}</span><span>с {client.added}</span><span className="cp-source">{SOURCE_LABEL[client.source]}</span>
          <span className="cp-total-days"><CalendarDays size={13}/>{days} дн. в аренде</span>
          <ResidenceButton id={client.id}/>
          <ClientBlacklist key={client.id} client={client}/>
          {application && <button type="button" onClick={openApplication} title="Открыть исходную заявку клиента">Заявка №{application.id}</button>}
        </div>
      </div>

      <div className="cp-contacts">
        {number?<PhoneLine check={check} key={number} phone={number}/>:!extra&&<span className="text-sm text-muted">Телефон не указан</span>}
        {extra && extra.replace(/\D/g,"")!==number?.replace(/\D/g,"") && <PhoneLine check={check} key={extra} phone={extra} extra={!!number}/>}
      </div>
      {!mobile&&<div className="cp-tools">
        <CreateDealMenu client={client}/>
        <ClientContactStatus id={client.id}/>
      </div>}
    </div>
    <div className="cp-summary">
        <RentalFocus rate={rate} now={now} active={active} rentals={rentals} history={history}/>
    </div>
        <dl className="cp-funds">
          <div>
            <dt><ChartNoAxesColumn/>Оборот</dt><dd>{stats.ready?rub(stats.totalPaid):stats.pendingLabel}</dd><small>За всё время</small>
          </div>
          <div>
            <dt><Clock3/>{active?.rateUnit==="week"?"За неделю":"За сутки"}</dt><dd>{rate}</dd>
            <small>{active?"Текущий тариф":"Нет активной аренды"}</small>
          </div>
          <div className={debt>0?"cp-minus":undefined}>
            <dt><CircleDollarSign/>Долг</dt>
            <dd>{debt>0?<button type="button" aria-label={"Состав долга "+rub(debt)} onClick={e=>{
              const history=e.currentTarget.closest(".cp-grid")?.querySelector(".cp-history");
              openDebts();
              if(history&&history.getBoundingClientRect().top>window.innerHeight-275){
                history.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
              }
            }}>{rub(debt)}<ChevronRight size={16}/></button>:rub(debt)}</dd>
          </div>
          <div>
            <dt><CalendarDays/>Дней в аренде</dt><dd>{days}</dd><small>За все аренды</small>
          </div>
          <div className={deposit>0?"cp-plus":undefined}>
            <dt><Wallet/>Депозит</dt><dd>{deposit>0?<DepositButton key={client.id} id={client.id} balance={deposit} mode="metric"/>:rub(0)}</dd><small>{deposit>0?"На балансе клиента":"Нет остатка"}</small>
          </div>
        </dl>
      {(unreachable||debtor?.problem) && <div className="cp-flags">

        {unreachable&&<span><PhoneOff size={14}/>Не выходит на связь</span>}
        {debtor?.problem&&<button type="button" onClick={()=>navigate({route:"debtors",debtorId:debtor.id})}>Проблемный должник<ChevronRight size={14}/></button>}
      </div>}
    {!mobile&&<div className="cp-actions">
      <ClientStatement id={client.id}/>
      {board.launch}
    </div>}
    </div>
    {board.shelf}
    {children}
  </div></section>;
}

function ClientBlacklist({client}:{client:Client}){
  const [open,setOpen]=useState(false);
  const [reason,setReason]=useState("");
  const patch=usePatchClient();
  const blocked=!!client.blacklisted;
  const title=blocked?"Убрать из чёрного списка":"Добавить в чёрный список";
  return <>
    <button type="button" className="inline-flex items-center gap-1 rounded-lg px-1 hover:bg-red-soft" aria-label={title} title={title}
      onClick={()=>{patch.reset();setReason("");setOpen(true)}}><Ban size={13}/>{blocked?"Убрать из ЧС":"Добавить в ЧС"}</button>
    {open&&<ClientSheet title={title} close={()=>{if(!patch.isPending)setOpen(false)}}>
      <form className="mt-3 space-y-4 text-sm" onSubmit={e=>{
        e.preventDefault();
        if(patch.isPending||!blocked&&!reason.trim())return;
        patch.mutate({id:client.id,patch:{blacklisted:!blocked,blacklistReason:blocked?null:reason.trim()}},{
          onSuccess:()=>{setOpen(false);toast.success(blocked?"Клиент удалён из чёрного списка":"Клиент добавлен в чёрный список")}
        });
      }}>
        <strong className="block break-words">{client.name}</strong>
        <p className="text-muted">{blocked?"Клиент снова появится в списке для выдачи техники.":"Клиента нельзя будет выбрать для новой аренды. Текущие договоры сохранятся."}</p>
        {!blocked&&<label className="block font-semibold">Причина
          <textarea required maxLength={500} rows={3} value={reason} onChange={e=>setReason(e.target.value)}
            className="mt-2 block w-full resize-none rounded-xl bg-surface-soft p-3 text-base font-normal" placeholder="Укажите причину ограничения"/>
        </label>}
        {patch.isError&&<p role="alert" className="text-red-ink">Не удалось сохранить. Проверьте права и повторите.</p>}
        <button type="submit" disabled={patch.isPending||!blocked&&!reason.trim()} className={"min-h-11 w-full rounded-xl font-semibold text-white disabled:opacity-50 "+(blocked?"bg-blue-600":"bg-red-600")}>{patch.isPending?"Сохраняем…":title}</button>
      </form>
    </ClientSheet>}
  </>;
}
