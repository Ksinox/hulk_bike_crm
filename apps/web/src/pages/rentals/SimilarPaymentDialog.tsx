import { useEffect, useRef, useState } from "react";
import { CopyCheck, ReceiptText } from "lucide-react";
import { formatRub } from "@/lib/utils";
import { api } from "@/lib/api";

type Match = {id:number; amount:number; sameAmount:boolean; days:number; start?:string; end?:string;
  operator:string|null; createdAt:string; method:string};
type Check = {paidOn:string; amount:number; days:number; extensionAmount:number};
type Review = Check & {matches:Match[]; resolve:(result:number[]|null)=>void};
const method:Record<string,string>={transfer:"Перевод",cash:"Наличными",mixed:"Смешанная оплата",deposit:"Из депозита"};
const shortDate=(iso:string)=>iso.slice(5).split("-").reverse().join(".");
const recorded=new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Moscow"});

export function useSimilarPayment(rentalId:number) {
  const [review,setReview]=useState<Review|null>(null);
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    if(!review)return;
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[review]);
  async function check(input:Check){
    const {matches}=await api.post<{matches:Match[]}>("/api/rentals/"+rentalId+"/check-receipt",input);
    if(!matches.length)return [];
    return new Promise<number[]|null>(resolve=>setReview({...input,matches,resolve}));
  }
  function finish(ok:boolean){
    if (!review)return;
    setReview(null);
    review.resolve(ok?review.matches.map(m=>m.id):null);
  }
  const dialog=review && <dialog ref={ref} aria-labelledby="similar-payment-heading"
    data-payment-review="" onCancel={e=>{e.preventDefault();finish(false)}}
    onClick={e=>{if(e.target===e.currentTarget)finish(false)}}
    className="fixed inset-0 m-auto w-[min(460px,calc(100%-24px))] max-w-none rounded-[22px] bg-surface p-0 text-ink shadow-xl backdrop:bg-slate-950/40 backdrop:backdrop-blur-sm">
    <div className="flex max-h-[85dvh] flex-col">
      <div className="overflow-y-auto px-5 pt-5 text-sm">
        <div className="flex items-center gap-2 font-semibold text-amber-800">
          <ReceiptText size={18}/>Аренда №{String(rentalId).padStart(4,"0")} · {review.paidOn.split("-").reverse().join(".")}
        </div>
        <h3 id="similar-payment-heading" className="mt-2 text-xl font-bold">
          {review.matches.some(m=>m.sameAmount)?"Такая сумма уже принята":"Похожее продление уже есть"}
        </h3>
        {review.matches.map(m=><div key={m.id} className="mt-3 rounded-2xl bg-surface-soft p-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-1">
            <span className="font-semibold">Платёж №{m.id}</span>
            <b className="text-lg tabular-nums">{formatRub(m.amount)}</b>
          </div>
          <div>{method[m.method] ?? "Оплата"}{m.days>0 && <> · {m.days} дн.</>}
            {m.start && m.end && <> · {shortDate(m.start)} – {shortDate(m.end)}</>}</div>
          <div className="mt-1 break-words text-[13px] text-muted">{m.operator ?? "Записано"} · {recorded.format(new Date(m.createdAt))}</div>
        </div>)}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-1 rounded-2xl bg-blue-50 p-3.5 font-semibold text-blue-800">
          Новый платёж <strong className="text-lg tabular-nums">{formatRub(review.amount)}</strong>
        </div>
        <p className="mt-3 leading-relaxed">Сверьте поступления. Продолжайте, только если клиент заплатил ещё раз.</p>
      </div>
      <div className="grid gap-2 p-4 sm:grid-cols-[auto_1fr]">
        <button type="button" autoFocus onClick={()=>finish(false)}
          className="min-h-11 rounded-xl bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-300 focus-visible:outline-none">Отмена</button>
        <button type="button" onClick={()=>finish(true)}
          className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-surface-soft px-3 text-sm font-semibold hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-300 focus-visible:outline-none">
          <CopyCheck size={17}/>Это другой платёж
        </button>
      </div>
    </div>
  </dialog>;
  return {check,dialog};
}
