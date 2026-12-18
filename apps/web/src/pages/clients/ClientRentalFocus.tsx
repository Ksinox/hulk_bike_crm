import { useEffect, useState, type ReactNode } from "react";
import { Bike, BriefcaseBusiness, ChevronRight, Hand, Link, Package, Shield, Smartphone, Umbrella, Warehouse } from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { ScooterNumberBadge, scooterModelName } from "@/components/ScooterName";
import { useApiEquipment } from "@/lib/api/equipment";
import { useApiScooterDocs } from "@/lib/api/documents";
import { useApiScootersWithArchive } from "@/lib/api/scooters";
import { useApiScooterModels, type ApiScooterModel } from "@/lib/api/scooter-models";
import type { useClientRentalHistory } from "@/lib/api/rentals";
import { useRentalParking } from "@/lib/api/parking";
import { fileUrl } from "@/lib/files";
import type { Rental } from "@/lib/mock/rentals";
import { useDashboardDrawer } from "@/pages/dashboard/DashboardDrawer";
import { lastReturn, moscowDay } from "./clientSummary";
import { rentalGear, rentalModel, rentalProgress } from "./clientRentalView";

const date = new Intl.DateTimeFormat("ru-RU", { day:"numeric", month:"short", timeZone:"Europe/Moscow" });
type Props = {
  active: Rental | null;
  history: ReturnType<typeof useClientRentalHistory>;
  rentals: Rental[];
};

function Thumbnail({ sources, fallback, name }:{ sources:(string | null | undefined)[];fallback:ReactNode;name:string }) {
  const [failed,setFailed] = useState<string[]>([]);
  const src = sources.find((s):s is string => !!s && !failed.includes(s));
  return src ? <img src={src} alt={name} onError={()=>setFailed(old=>[...old,src])}/> : <span role="img" aria-label={name}>{fallback}</span>;
}

const thumb = (k?:string|null) => fileUrl(k,{variant:"thumb"});
function ScooterImage({ id, model, name }:{id:number;model?:ApiScooterModel;name:string}) {
  const {data:docs} = useApiScooterDocs(id);
  const photo = docs?.find(d=>d.kind==="photo" && d.mimeType.startsWith("image/"));
  return <Thumbnail sources={[thumb(photo?.fileKey),thumb(model?.avatarThumbKey),thumb(model?.avatarKey)]} fallback={<Bike/>} name={name}/>;
}

function GearIcon({name}:{name:string}) {
  if (/шлем/i.test(name)) return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M4 20a18 18 0 0 1-2-8 10 10 0 0 1 19.8-2H12l-2 2 4 4 7 1v3H4Z"/><circle cx="7.5" cy="12" r="1"/></svg>;
  const Icon = /цепь|замок/i.test(name) ? Link : /держател|телефон/i.test(name) ? Smartphone
    : /багажник|кофр/i.test(name) ? BriefcaseBusiness : /муфт|перчат/i.test(name) ? Hand
    : /дождевик/i.test(name) ? Umbrella : /наколенн|защит/i.test(name) ? Shield
    : /чехол/i.test(name) ? Warehouse : Package;
  return <Icon size={17} strokeWidth={1.8}/>;
}

function GearStrip({rental}:{rental:Rental}) {
  const {data:catalog=[]} = useApiEquipment();
  const kit = rentalGear(rental,catalog);
  if (!kit.length) return <small className="cp-no-kit">Без экипировки</small>;
  return <span className="cp-kit" role="group" aria-label={"Выдано предметов "+kit.length}>
    {kit.map(({name,item},i)=><span className="cp-item" key={(item?.id??name)+"-"+i} title={name}>
      <Thumbnail name={name} sources={[thumb(item?.avatarKey),thumb(item?.avatarThumbKey)]} fallback={<GearIcon name={name}/>}/>
    </span>)}
  </span>;
}

export function RentalFocus({active,history,rentals}:Props) {
  const drawer = useDashboardDrawer();
  const {data:fleet} = useApiScootersWithArchive();
  const {data:models=[]} = useApiScooterModels();
  const {sessions} = useRentalParking(active?.id);
  const [now,setNow] = useState(Date.now);
  useEffect(()=>{
    if (!active) return;
    const t = window.setInterval(()=>setNow(Date.now()),30000);
    return ()=>window.clearInterval(t);
  },[active?.id]);
  const latest = active ? null : lastReturn(history.rows);
  const r = active ?? rentals.find(x=>x.id===latest?.id);
  if (!active&&!history.ready) return <p role="status" className="cp-empty">{history.failed?"История аренд недоступна":"Загружаем аренды…"}</p>;
  if (!r) return <p className="cp-empty">Новый клиент · без аренд</p>;
  const scooter = fleet?.find(s=>s.id===r.scooterId);
  const model = rentalModel(scooter,models);
  const name = scooterModelName(model?.name || scooter?.name || r.scooter);
  const raw = history.rows.find(x=>x.id===r.id);
  const timing = active && raw ? rentalProgress(raw.startAt,raw.endPlannedAt,now) : null;
  const day = moscowDay(now);
  const parked = active && sessions.find(x=>x.startDate<=day && x.endDate>=day && x.status==="active");
  const count = history.rows.filter(row=>row.status==="active").length;
  const status = parked ? "Паркинг до "+parked.endDate.slice(5).split("-").reverse().join(".") : active ? "В аренде" : "Аренда завершена";
  const label = active ? "Открыть аренду" : "Открыть последнюю аренду";
  return <button type="button" className="cp-rental" data-state={active ? timing?.state??"active" : "past"}
    title={label} onClick={()=>drawer.inDrawer?drawer.openRentalChain(r.id):navigate({route:"rentals",rentalId:r.id})}>
    <span className="cp-rental-top">
      <small>{status} · №{String(r.id).padStart(4,"0")}</small>
      <span>Открыть <ChevronRight className="cp-chevron" size={16}/></span>
    </span>
    <span className="cp-vehicle">
      <span className="cp-bike">{r.scooterId!=null?<ScooterImage key={r.scooterId} id={r.scooterId} model={model} name={name}/>:<Bike/>}</span>
      <span className="cp-bike-info">
        <strong>{name==="—"?"Скутер":name} {active && <ScooterNumberBadge number={scooter?.rentalSlot} electric={scooter?.slotPool==="electric"}/>}</strong>
        <GearStrip rental={r}/>
      </span>
    </span>
    {timing && raw ? <>
      <span className="cp-clock"><span>С {date.format(Date.parse(raw.startAt))}</span><b>{timing.label}</b></span>
      <span className="cp-track" aria-hidden="true">
        {Array.from({length:timing.segments},(_,i)=><span key={i}><i style={{width:100*Math.min(1,Math.max(0,timing.elapsed*timing.segments-i))+"%"}}/></span>)}
      </span>
      <span className="cp-clock"><small>{timing.due.overdue?"Срок возврата":"Возврат"}</small><b>{timing.state==="soon"?date.format(Date.parse(raw.endPlannedAt)):timing.due.when} · {timing.due.at}</b></span>
    </> : <span className="cp-clock"><small>{r.endActual?"Дата сдачи":"План возврата"}</small><b>{r.endActual||r.endPlanned}</b></span>}
    {count>1&&<small>Активных аренд {count}</small>}
  </button>;
}