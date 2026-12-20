import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, ChevronRight, Wallet } from "lucide-react";
import { api } from "@/lib/api";
import { clientsKeys } from "@/lib/api/clients";
import { depositExpiry } from "./depositExpiry";
import { ClientSheet } from "./ClientSheet";
import "./clientOverview.css";

type Credit={id:number;source:string;amount:number;remaining:number;rentalId:number|null;creditedAt:string;expiresAt:string};
type WalletInfo={available:number;permanent:number;balance:number;asOf:string;lots:Credit[]};
const names:Record<string,string>={surplus:"Остаток платежа",period:"Изменение срока",swap:"Замена скутера",
  early:"Досрочная сдача",parking:"Возврат за паркинг",prepayment:"Пополнение вручную"};
const money=(n:number)=>n.toLocaleString("ru-RU")+" ₽";
const date=new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Moscow"});
const when=(iso:string)=>date.format(new Date(iso)).replace(" г.","");

export function useDepositDetails(id:number|null,enabled:boolean){
  return useQuery({
    queryKey:[...clientsKeys.byId(id??0),"deposit"],
    queryFn:()=>api.get<WalletInfo>("/api/clients/"+id+"/deposit"),
    enabled:!!id&&enabled, staleTime:0, refetchOnWindowFocus:true,
    refetchInterval:query=>{
      const wallet=query.state.data;
      if(!wallet)return false;
      if(wallet.balance!==wallet.available)return 4000;
      const next=wallet.lots[0];
      return next?Math.max(1000,Math.min(30000,Date.parse(next.expiresAt)-Date.parse(wallet.asOf)+100)):30000;
    }
  });
}

export function DepositBreakdown({clientId,compact=false}:{clientId:number;compact?:boolean}){
  const q=useDepositDetails(clientId,true);
  if(q.isError)return <button type="button" className="min-h-11 text-sm text-blue-700" onClick={()=>q.refetch()}>Не удалось загрузить депозит. Повторить</button>;
  if(!q.data)return <div role="status" className="py-3 text-sm text-muted">Проверяем остатки…</div>;
  const {available,permanent,lots,asOf}=q.data;
  const now=Date.parse(asOf);
  return <section data-deposit-detail="" className="text-left tabular-nums text-ink">
    <div className={"flex items-center justify-between gap-2 rounded-2xl bg-emerald-50 text-emerald-900 "+(compact?"p-3":"mt-3 p-4")}>
      <span className="flex items-center gap-2 text-[14px] font-semibold"><Wallet size={19} className="shrink-0"/>Доступно</span>
      <strong className={compact?"text-[19px]":"text-2xl"}>{money(available)}</strong>
    </div>
    {lots.length>0&&<p className="mt-3 px-1 text-[13px] leading-relaxed text-muted">Сначала спишется сумма, которая сгорит раньше. Время московское.</p>}
    <ul className="divide-y divide-border">
      {lots.map((lot,i)=><li className="py-3" key={lot.id}>
        <div className="flex items-baseline justify-between gap-2 text-[14px]">
          <span className="font-semibold">{names[lot.source]??"Зачисление"}</span>
          <strong className="whitespace-nowrap text-[16px]">{money(lot.remaining)}</strong>
        </div>
        <div className={"mt-1.5 flex items-center gap-1.5 text-[14px] font-semibold "+(i===0?"text-amber-800":"text-ink-2")}>
          <CalendarClock className="shrink-0" size={16} aria-hidden="true"/>
          {depositExpiry(Date.parse(lot.expiresAt)-now)}
        </div>
        <div className="mt-1 text-[13px] leading-relaxed text-muted">
          <div>До <time dateTime={lot.expiresAt}>{when(lot.expiresAt)}</time></div>
          <div>Зачислено {when(lot.creditedAt)}{lot.rentalId?" · №"+String(lot.rentalId).padStart(4,"0"):""}</div>
        </div>
        {lot.remaining<lot.amount&&<div className="mt-1 text-[13px] text-muted">Внесено {money(lot.amount)} · использовано {money(lot.amount-lot.remaining)}</div>}
      </li>)}
      {permanent>0&&<li className="flex items-center justify-between py-3 text-sm">Без срока действия <b>{money(permanent)}</b></li>}
    </ul>
  </section>;
}

export function DepositButton({id,balance,mode}:{id:number;balance:number;mode:"metric"|"rental"|"payment"}){
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" aria-label="Состав депозита и сроки" aria-haspopup="dialog" onClick={()=>setOpen(true)}
      className={mode==="metric"?"inline-flex items-center gap-1":mode==="payment"?"inline-flex min-h-10 items-center text-[13px] font-semibold text-blue-700":"inline-flex min-h-11 items-center gap-1 rounded-xl bg-emerald-50 px-3 text-sm font-bold text-emerald-900"}>
      {mode==="rental"&&<Wallet size={16}/>}{mode==="payment"?"Состав и сроки":money(balance)}<ChevronRight size={15}/>
    </button>
    {open&&<ClientSheet title="Депозит клиента" close={()=>setOpen(false)}><DepositBreakdown clientId={id}/></ClientSheet>}
  </>;
}
