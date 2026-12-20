import { ListFilter, X } from "lucide-react";
import { useState } from "react";
import type { Rules, Column } from "./urgentFilters";

export function UrgentColumns({rules,change,sold,profit,stock,count}:{
  rules:Rules;change:(v:Rules)=>void;sold:boolean;profit:boolean;stock:boolean;count:number
}){
  const [col,open]=useState<Column>();
  const names={model:"Техника",date:"Добавлено",cost:"Закуп",parts:"Вложения",total:sold?"Продажа":"Себест.",result:sold&&profit?"Прибыль":"Статус"};
  const rule=col&&rules[col]||{from:"",to:""};
  function update(patch:Partial<typeof rule>){
    if(!col)return;
    const value={...rule,...patch};
    const next={...rules,[col]:value};
    if(!value.from&&!value.to)delete next[col];
    change(next);
  }
  const active=Object.keys(rules).length>0;
  return <div onKeyDown={e=>{if(e.key==="Escape"&&col){
    e.stopPropagation();
    e.currentTarget.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();open(undefined);
  }}}>
    <div className="ur-columns">
      {(Object.keys(names) as Column[]).map(k=>k==="result"&&!stock&&!(sold&&profit)?<span key={k}>{names[k]}</span>:
        <button key={k} type="button" aria-expanded={col===k} data-active={!!rules[k]} title={k==="total"&&!sold?"Себестоимость":names[k]}
          onClick={()=>open(col===k?undefined:k)}>{names[k]}<ListFilter size={14}/></button>)}
    </div>
    {(col||active)&&<div className="ur-criteria">
      {col&&<div key={col} className="ur-range">
        {col==="model"?<input autoFocus aria-label="Техника" placeholder="Модель, VIN или номер" type="search" value={rule.from} onChange={e=>update({from:e.target.value})}/>:
        col==="result"&&stock?["В продаже","К оплате"].map(t=><button key={t} aria-pressed={rule.from===t} onClick={()=>update({from:rule.from===t?"":t})}>{t}</button>):
        (["from","to"] as const).map((field,i)=><input key={field} autoFocus={!i} aria-label={names[col]+(i?" до":" от")} type={col==="date"?"date":"number"} placeholder={i?"До, ₽":"От, ₽"} value={rule[field]} onChange={e=>update({[field]:e.target.value})}/>)}
        <button aria-label="Закрыть фильтр" onClick={()=>open(undefined)}><X size={16}/></button>
      </div>}
      <span role="status">Найдено · {count}</span>
      {(Object.keys(rules) as Column[]).map(k=><button key={k} onClick={()=>{const next={...rules};delete next[k];change(next)}}>{names[k]} <X size={13}/></button>)}
    </div>}
  </div>;
}
