import { ChartNoAxesColumn,ChevronRight } from "lucide-react";
import {useState} from "react";
import type {Rental} from "@/lib/mock/rentals";
import {ClientSheet} from "../clients/ClientSheet";
import "../clients/clientOverview.css";
import {returnSummary} from "./returnSummary";

export function ReturnStats({rows,partner,names,today,error,pending}:{rows:Rental[];partner:boolean;names:Set<string>;today:string;error:boolean;pending:boolean}){
  const [show,setShow]=useState(false);
  const [period,choose]=useState(30);
  const stats=returnSummary(rows,today,period,r=>names.has(r.scooter)===partner);
  return <>
    <button type="button" aria-label="Причины возврата" className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-blue-50 px-3 text-[13px] font-semibold text-blue-700 hover:bg-blue-100 focus-visible:ring-2" onClick={()=>setShow(true)}>
      <ChartNoAxesColumn size={17}/><span className="max-[359px]:hidden">Причины возврата</span><span className="min-[360px]:hidden">Причины</span>
      <span className="rounded-full bg-white px-2 text-xs">{error?"!":pending?"…":stats.total}</span>
      <ChevronRight size={14}/>
    </button>
    {show&&<ClientSheet title="Причины возврата" close={()=>setShow(false)}>
      <p className="mb-4 text-[13px] text-muted">{partner?"Партнёрская техника":"Бензиновые скутеры"} · по дате сдачи</p>
      <div className="grid grid-cols-4 rounded-xl bg-surface-soft p-1">
        {[1,7,30,0].map((n,i)=><button type="button" key={n} aria-pressed={period===n} onClick={()=>choose(n)}
          className={"min-h-10 rounded-[10px] text-[13px] font-semibold "+(period===n?"bg-white text-blue-600 shadow-sm":"text-muted")}>{["Сегодня","7 дней","30 дней","Всё время"][i]}</button>)}
      </div>
      <div aria-live="polite" className="py-4 text-sm">
        {error?"Не удалось загрузить возвраты":pending?"Загружаем возвраты…":!stats.total?"За этот период возвратов нет":<>
          <div className="flex items-center justify-between"><b>Всего возвратов</b><strong className="text-xl">{stats.total}</strong></div>
          {stats.items.map(({name,count},i)=>{
            const pct=count/stats.total*100;
            return <div key={i} className="mt-4">
              <div className="mb-2 flex items-baseline gap-2"><span className="min-w-0 flex-1 break-words">{name}</span><b>{count}</b><span className="w-16 text-right text-muted">{pct.toLocaleString("ru",{maximumFractionDigits:1})}%</span></div>
              <div className="h-1.5 rounded-full bg-surface-soft"><div className={"h-full rounded-full "+(stats.missing&&i===stats.items.length-1?"bg-slate-400":"bg-blue-600")} style={{width:pct+"%"}}/></div>
            </div>
          })}
        </>}
      </div>
    </ClientSheet>}
  </>;
}
