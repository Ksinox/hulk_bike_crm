import {CompactChoice} from "@/components/CompactChoice";
import {useState,useMemo} from "react";
import {StaticDocPreview} from "@/components/StaticDocPreview";
import {buildInventorySheetHtml,type InventoryGroup} from "./inventorySheet";

export function InventoryPreview({groups,onClose}:{groups:InventoryGroup[];onClose:()=>void}){
  const [category,choose]=useState("");
  const name=category||"Весь парк";
  const list=useMemo(()=>category?groups.filter(g=>g.title===category):groups,[groups,category]);
  const html=useMemo(()=>buildInventorySheetHtml(list),[list]);
  const count=groups.reduce((sum,g)=>sum+g.rows.length,0);
  return <StaticDocPreview title="Ревизия парка" html={html}
    docFilename={`Ревизия_${name}_${new Date().toLocaleDateString("sv-SE")}.doc`} onClose={onClose}
    toolbar={<>
      <div className="flex bg-surface-soft px-4 pb-3 pt-1 sm:hidden">
        <CompactChoice label="Категория для печати" value={category} onChange={choose}
          options={[{id:"", label:"Весь парк", count},...groups.map(g=>({id:g.title,label:g.title,count:g.rows.length}))]} />
      </div>
      <div className="hidden shrink-0 gap-1 border-b border-border p-2 sm:flex sm:flex-wrap max-h-[34dvh] overflow-y-auto" role="group" aria-label="Что печатать">
      {[{title:"",n:count},...groups.map(g=>({title:g.title,n:g.rows.length}))].map(({title,n})=>
        <button type="button" key={title} aria-pressed={category===title} onClick={()=>choose(title)}
          className="min-h-11 rounded-xl px-2.5 text-[13px] focus-visible:outline-blue-500 font-semibold text-muted hover:bg-surface-soft aria-pressed:bg-blue-600 aria-pressed:text-white">
          {title||"Весь парк"} · {n}
        </button>)}
    </div></>}/>;
}
