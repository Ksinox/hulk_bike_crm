import { useEffect, useState } from "react";
import { Ban, Check, ChevronRight, Copy, FileText, Pencil, Phone, PhoneOff } from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { useApiScootersWithArchive } from "@/lib/api/scooters";
import { scooterModelName } from "@/components/ScooterName";
import { MessengerButtons } from "@/components/MessengerButtons";
import type { ApiApplication } from "@/lib/api/clientApplications";
import type { useClientRentalHistory } from "@/lib/api/rentals";
import { useRentalParking } from "@/lib/api/parking";
import { SOURCE_LABEL, type Client } from "@/lib/mock/clients";
import type { Rental } from "@/lib/mock/rentals";
import { useClientStats } from "@/lib/useClientStats";
import { toast } from "@/lib/toast";
import { useDashboardDrawer } from "@/pages/dashboard/DashboardDrawer";
import { ClientTurnoverDetails } from "./ClientTurnoverDetails";
import { CreateDealMenu } from "./CreateDealMenu";
import { ClientPhoto } from "./ClientPhoto";
import { clientStore, useClientUnreachable, useClientExtraPhone } from "./clientStore";
import { lastReturn, moscowDay, returnInfo } from "./clientSummary";
import "./clientOverview.css";

const rub = (n:number) => n.toLocaleString("ru-RU")+" ₽";
const num = (id:number) => "№"+String(id).padStart(4,"0");

type Props = {
  client: Client;
  active: Rental | null;
  rentals: Rental[];
  history: ReturnType<typeof useClientRentalHistory>;
  application: ApiApplication | null;
  openApplication: ()=>void;
  edit?: ()=>void;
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

function PhoneLine({phone,extra=false}:{phone:string;extra?:boolean}) {
  const [copied,setCopied] = useState(false);
  return <div className="cp-phone">
    <a href={"tel:"+phone.replace(/\s/g,"")} aria-label={"Позвонить "+phone} title="Позвонить">
      <Phone size={16}/>{phone}{extra && <small>доп.</small>}
    </a>
    <button type="button" className="cp-copy" title="Скопировать номер" onClick={async()=>{
      if (!await copyText(phone)) {toast.error("Не удалось скопировать номер");return}
      setCopied(true);window.setTimeout(()=>setCopied(false),1600);
    }}>
      {copied ? <><Check size={18}/><span role="status" className="sr-only">Скопировано</span></> : <Copy size={16}/>}
    </button>
    <MessengerButtons size="lg" phone={phone} className="cp-messengers"/>
  </div>;
}

export function ClientStatement({id,compact=false}:{id:number;compact?:boolean}) {
  const base=import.meta.env.VITE_API_URL?.replace(/\/$/,"") ?? "http://localhost:4000";
  return <a className="cp-statement" href={base+"/api/clients/"+id+"/statement?format=html"} target="_blank"
    rel="noopener" title="Финансовая выписка" aria-label="Финансовая выписка">
    <FileText size={compact?19:16}/>{!compact&&"Выписка"}
  </a>;
}

function RentalFocus({active,history,rentals}:Pick<Props,"active"|"history"|"rentals">) {
  const drawer=useDashboardDrawer();
  const {data:fleet}=useApiScootersWithArchive();
  const { sessions }=useRentalParking(active?.id);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(!active)return;
    const t=window.setInterval(()=>setNow(Date.now()),30000);
    return ()=>window.clearInterval(t);
  },[active?.id]);
  const latest=active?null:lastReturn(history.rows);
  const r=active??rentals.find(x=>x.id===latest?.id);
  if(!active&&!history.ready) return <p role="status" className="cp-empty">{history.failed?"История аренд недоступна":"Загружаем аренды…"}</p>;
  if(!r) return <p className="cp-empty">Новый клиент · без аренд</p>;
  const scooter=fleet?.find(s=>s.id===r.scooterId);
  const name=scooter?.name??r.scooter;
  const raw=history.rows.find(x=>x.id===r.id);
  const due=active&&raw?returnInfo(raw.endPlannedAt,now):null;
  const day=moscowDay(now);
  const parked=sessions.find(x=>x.startDate<=day&&x.endDate>=day&&x.status==="active");
  const count=history.rows.filter(row=>row.status==="active").length;
  const status=due?.overdue?"Возврат просрочен":parked?"На паркинге до "+parked.endDate.slice(5).split("-").reverse().join("."):active?"В аренде":"Аренда завершена";
  const label=active?"Открыть аренду":"Открыть последнюю аренду";
  return <button type="button" className="cp-rental" data-state={due?.overdue?"late":active?"active":"past"}
    title={label} onClick={()=>drawer.inDrawer?drawer.openRentalChain(r.id):navigate({route:"rentals",rentalId:r.id})}>
    <span>
      <small>{status}{name!=="—"&&" · "+num(r.id)}</small>
      <strong>{name==="—"?"Аренда "+num(r.id):scooterModelName(name)}{active&&scooter?.rentalSlot!=null?" №"+scooter.rentalSlot:""}</strong>
      {count>1&&<span>Активных аренд {count}</span>}
    </span>
    <span className="cp-deadline">
      <small>{active?"Возврат":r.endActual?"Дата сдачи":"План возврата"}</small>
      <strong>{due?.when??(r.endActual||r.endPlanned)}{due&&" · "+due.at}</strong>
    </span>
    <ChevronRight className="cp-chevron" size={20} aria-hidden="true"/>
  </button>;
}

export function ClientOverview({client,active,history,rentals,application,openApplication,edit}:Props) {
  const unreachable=useClientUnreachable(client.id);
  const extra=useClientExtraPhone(client.id) || client.extraPhone;
  const number=client.phone?.replace(/\D/g,"").length>=5?client.phone:null;
  const stats=useClientStats(client.id);
  const debtor=client.debtorCases?.find(c=>c.active);
  const debt=client.allDebt??((client.debt??0)+(client.unpaidDamageDebt??0));
  const deposit=client.depositBalance??0;
  return <section className="cp" aria-label="Обзор клиента">
    <div className="cp-photo"><ClientPhoto client={client} size={edit?"xl":"lg"}/></div>
      <div className="cp-name">
        <h2>{client.name}</h2>
        <div className="cp-meta">
          <span>{num(client.id)}</span><span>с {client.added}</span><span>{SOURCE_LABEL[client.source]}</span>
          {application && <button type="button" onClick={openApplication} title="Открыть исходную заявку клиента">Заявка №{application.id}</button>}
        </div>
      </div>
      <RentalFocus active={active} rentals={rentals} history={history}/>
      <div className="cp-contacts">
        {number?<PhoneLine phone={number}/>:!extra&&<span className="text-sm text-muted">Телефон не указан</span>}
        {extra && extra!==number && <PhoneLine phone={extra} extra={!!number}/>}
      </div>
      <div className="cp-tools">
        {edit&&<><button type="button" onClick={edit}><Pencil size={15}/>Изменить</button><ClientStatement id={client.id}/></>}
        <button type="button" aria-pressed={unreachable} className="cp-unreachable"
          title={unreachable?"Снять отметку":"Отметить, что клиент не выходит на связь"}
          onClick={()=>clientStore.setUnreachable(client.id,!unreachable)}><PhoneOff size={16}/>{unreachable?"Снять отметку":"Не на связи"}</button>
        <CreateDealMenu client={client}/>
      </div>
      {(client.blacklisted||unreachable||debtor?.problem) && <div className="cp-flags">
        {client.blacklisted&&<span><Ban size={14}/>Чёрный список</span>}
        {unreachable&&<span><PhoneOff size={14}/>Не выходит на связь</span>}
        {debtor?.problem&&<button type="button" onClick={()=>navigate({route:"debtors",debtorId:debtor.id})}>Проблемный должник<ChevronRight size={14}/></button>}
      </div>}
      <dl className="cp-funds">
        <div className={stats.totalPaid>0?"bg-green-soft":"bg-surface-soft"}>
          <dt>Оборот</dt><dd>{stats.ready?rub(stats.totalPaid):stats.pendingLabel}</dd><small>За всё время</small>
        </div>
        <div className={active?"bg-blue-50":"bg-surface-soft"}>
          <dt>{active?.rateUnit==="week"?"Оплата в неделю":"Оплата в день"}</dt><dd>{active?rub(active.rate):"—"}</dd>
          <small>{active?"Текущий тариф":"Нет активной аренды"}</small>
        </div>
        <div className={debt>0?"bg-red-soft cp-minus":"bg-surface-soft"}>
          <dt>Общий долг</dt>
          <dd>{debtor?<button type="button" title="Открыть дело" onClick={()=>navigate({route:"debtors",debtorId:debtor.id})}>
            {rub(debt)}<ChevronRight size={16}/>
          </button>:rub(debt)}</dd>
          <small>{debt>0?"Состав долга ниже":"Долгов нет"}</small>
        </div>
        <div className={stats.totalDays>0?"bg-blue-50":"bg-surface-soft"}>
          <dt>Дней в аренде</dt><dd>{stats.ready?stats.totalDays:stats.pendingLabel}</dd><small>За все аренды</small>
        </div>
        <div className={deposit>0?"bg-green-soft":"bg-surface-soft"}>
          <dt>Депозит</dt><dd>{rub(deposit)}</dd><small>{deposit>0?"На балансе клиента":"Нет остатка"}</small>
        </div>
      </dl>
    <ClientTurnoverDetails stats={stats}/>
  </section>;
}
