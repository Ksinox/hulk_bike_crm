import {useState} from "react";
import {ArrowRight,Check,ChevronDown,Camera,X} from "lucide-react";
import {applyPayment} from "../../../../api/src/services/buyoutMath";
import type {BuyoutScheduleRow} from "@/lib/api/buyout";
import {date,rub} from "./BuyoutRecords";

type Row=Pick<BuyoutScheduleRow,"id"|"amount"|"paidAmount"|"dueDate">;

export function PaymentImpact({rows,sum}:{rows:Row[];sum:number}){
  const [more,setMore]=useState(false);
  const {updates,rest}=applyPayment(rows,sum);
  if(!sum||rest||!updates.length)return null;
  const byId=new Map(rows.map(r=>[r.id,r]));
  return <section className="bi-impact" aria-live="polite">
    <strong>Куда пойдут деньги</strong>
    {(more?updates:updates.slice(0,3)).map(u=>{
      const r=byId.get(u.id)!;
      return <div key={u.id}><span>{date(r.dueDate)}</span>
        <b>{rub(u.paidAmount-r.paidAmount)}</b>
        {u.closed?<em><Check size={14}/> Закрыт</em>:<span>Останется {rub(r.amount-u.paidAmount)}</span>}
      </div>
    })}
    {updates.length>3&&<button type="button" onClick={()=>setMore(!more)} aria-expanded={more}>{more?"Свернуть":"Все взносы · "+updates.length}<ChevronDown size={16}/></button>}
  </section>;
}

export function ScheduleChanges({before,after}:{before:Row[];after:Row[]}){
  const [all,setAll]=useState(false);
  const rows=(list:Row[])=>new Map(list.map(r=>[r.dueDate,r]));
  const a=rows(before),b=rows(after);
  const dates=[...new Set([...a.keys(),...b.keys()])].sort();
  const changed=dates.filter(k=>a.get(k)?.amount!==b.get(k)?.amount||a.get(k)?.paidAmount!==b.get(k)?.paidAmount);
  if(!changed.length)return null;
  const left=(r?:Row)=>r?rub(r.amount-r.paidAmount):"—";
  return <section className="bi-impact">
    <strong>Изменения в графике</strong>
    <small>Остаток к выплате по датам</small>
    {(all?changed:changed.slice(0,4)).map(k=><div key={k}>
      <span>{date(k)}</span><span>{left(a.get(k))}</span><ArrowRight size={14}/><b>{left(b.get(k))}</b>
    </div>)}
    {changed.length>4&&<button type="button" onClick={()=>setAll(!all)} aria-expanded={all}>{all?"Свернуть":"Все изменения · "+changed.length}<ChevronDown size={16}/></button>}
  </section>;
}

async function compress(file:File){
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>15000000)throw Error();
  const image=await createImageBitmap(file);
  try{
    const canvas=document.createElement("canvas");
    for(const max of [1600,1200,900]){
      const factor=Math.min(1,max/Math.max(image.width,image.height));
      canvas.width=Math.max(1,Math.round(image.width*factor));
      canvas.height=Math.max(1,Math.round(image.height*factor));
      const ctx=canvas.getContext("2d")!;
      ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const url=canvas.toDataURL("image/jpeg",.84);
      if(url.length<800000&&url.startsWith("data:image/jpeg;base64,"))return url;
    }
    throw Error();
  }finally{image.close()}
}
export function PhotoPicker({photos,setPhotos,reading,setReading}:{photos:string[];setPhotos:(v:string[])=>void;reading:boolean;setReading:(v:boolean)=>void}){
  const [message,setMessage]=useState("");
  return <div className="bi-photos">
    {photos.map((p,i)=><div key={i}><img src={p} alt={"Повреждение "+(i+1)}/><button type="button" disabled={reading} aria-label={"Убрать фото "+(i+1)} onClick={()=>{setPhotos(photos.filter((_,idx)=>i!==idx));setMessage("")}}><X size={15}/></button></div>)}
    {photos.length<4&&<label><Camera size={18}/>{reading?"Подготовка…":"Фото · "+photos.length+" из 4"}
      <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={reading} aria-label="Фото повреждения" onChange={async e=>{
        const files=Array.from(e.target.files??[]);e.target.value="";
        if(!files.length)return;
        if(files.length+photos.length>4){setMessage("В акт можно добавить до четырёх фото.");return}
        setReading(true);setMessage("");
        try{
          const next=[...photos];
          for(const f of files)next.push(await compress(f));
          setPhotos(next);
        }catch{setMessage("Выберите фото JPG, PNG или WebP до 15 МБ.")}
        finally{setReading(false)}
      }}/>
    </label>}
    {message&&<span role="alert">{message}</span>}
  </div>;
}