import { useState } from "react";
import { Check, Copy, PenLine, RefreshCw, Search, UserPlus, Users, Smartphone } from "lucide-react";
import { useApplications, type ApiApplication, type ConvertApplicationInput } from "@/lib/api/clientApplications";
import { useAllClients } from "@/pages/clients/clientStore";
import { SendApplicationButton, copyToClipboard } from "@/pages/applications/SendApplicationButton";
import { toast } from "@/lib/toast";
import { saleFormUrl } from "./saleForm";

export type Buyer = {mode:"paper"} | {mode:"client";id?:number} | {mode:"application";form?:ApiApplication};
export function buyerFields(a:ApiApplication):ConvertApplicationInput {
  return {name:a.name!,phone:a.phone??"",source:a.source??"other",isForeigner:a.isForeigner,birthDate:a.birthDate,
    passportRaw:a.passportRaw,passportSeries:a.passportSeries,passportNumber:a.passportNumber,
    passportIssuedOn:a.passportIssuedOn,passportIssuer:a.passportIssuer,
    passportDivisionCode:a.passportDivisionCode,passportRegistration:a.passportRegistration};
}

const modes = [
  {mode:"application",label:"Анкета",icon:Smartphone},
  {mode:"client",label:"Из базы",icon:Users},
  {mode:"paper",label:"От руки",icon:PenLine}
] as const;

export function SaleBuyer({value,choose,add}:{value:Buyer;choose:(b:Buyer)=>void;add:()=>void}) {
  const clients=useAllClients();
  const [term,search]=useState("");
  const q=term.toLowerCase().trim(), digits=q.replace(/\D/g,"");
  const apps=useApplications({status:"active",enabled:value.mode==="application"});
  const forms=apps.data?.filter(a=>a.purpose==="sale" && !!a.name)??[];
  const selected=value.mode==="client" ? clients.find(c=>c.id===value.id):null;
  const matches=clients.filter(c=>c.name.toLowerCase().includes(q)||String(c.id)===q.replace(/^№/,"")||
    (digits.length>=3&&c.phone?.replace(/\D/g,"").includes(digits))).slice(0,20);
  return <>
    <div className="rs-modes" role="group" aria-label="Данные покупателя">
      {modes.map(({mode,label,icon:Icon})=><button key={mode} aria-pressed={mode===value.mode}
        onClick={()=>{if(mode!==value.mode)choose({mode})}}><Icon size={18}/>{label}</button>)}
    </div>
    {value.mode==="paper" && <div className="rs-paper">
      <PenLine size={26}/>
      <h3>Договор с пустыми полями</h3>
      <p>Покупатель впишет данные вручную. Карточка клиента не создаётся.</p>
    </div>}
    {value.mode==="application" && <>
      <div className="rs-inline">
        <SendApplicationButton formUrl={saleFormUrl()} label="Отправить анкету" className="min-h-12 flex-1 justify-center rounded-2xl"
          text="Здравствуйте! Для договора купли-продажи в Халк Байк заполните короткую анкету без фотографий: "/>
        <button className="rs-link" onClick={async()=>{if(await copyToClipboard(saleFormUrl()))toast.success("Ссылка скопирована");else toast.error("Скопируйте ссылку в окне отправки")}}><Copy size={17}/>Ссылка</button>
      </div>
      <div className="rs-line"><h3>Полученные анкеты</h3>
        <button aria-label="Обновить анкеты" className="rs-icon" onClick={()=>void apps.refetch()}><RefreshCw size={17} className={apps.isFetching?"animate-spin":""}/></button>
      </div>
      {apps.isError?<p role="alert">Не удалось загрузить анкеты. Обновите список.</p>:!forms.length?
        <p className="rs-note">{apps.isLoading?"Загрузка…":"Анкета появится здесь, когда покупатель её отправит."}</p>:
        <div className="rs-matches">{forms.map(a=>{
          const match=a.passportNumber && a.passportSeries && clients.find(c=>c.passportNumber===a.passportNumber && c.passportSeries===a.passportSeries);
          return <button key={a.id} aria-pressed={a.id===value.form?.id}
            onClick={()=>choose(match?{mode:"client",id:match.id}:{mode:"application",form:a})}>
            <span>{a.name}<small>Анкета №{a.id}{a.passportNumber && " · паспорт •• "+a.passportNumber.slice(-2)}{match && " · в базе №"+match.id}</small></span>
            {a.id===value.form?.id && <Check size={18}/>}
          </button>
        })}</div>}
      {value.form && <small>При продолжении создадим карточку покупателя.</small>}
    </>}
    {value.mode==="client" && (selected ? <>
      <div className="rs-line"><strong>{selected.name}</strong><button className="rs-link" onClick={()=>choose({mode:"client"})}>Заменить</button></div>
      <p className="rs-note">{selected.passportNumber?"Паспорт •• "+selected.passportNumber.slice(-2):selected.passportRaw?"Документ заполнен":"В карточке нет паспорта. Проверьте поля в договоре."}</p>
    </>:<>
      <div className="rs-inline">
        <label className="rs-find"><Search size={17}/><input aria-label="Найти покупателя" type="search" value={term} onChange={e=>search(e.target.value)} placeholder="ФИО, номер или телефон"/></label>
        <button className="rs-icon" aria-label="Создать клиента" onClick={add}><UserPlus size={20}/></button>
      </div>
      <div className="rs-matches">
        {matches.map(c=><button key={c.id} onClick={()=>choose({mode:"client",id:c.id})}>
          <span>{c.name}<small>№{c.id}{c.phone && " · "+c.phone}</small></span>
        </button>)}
        {!matches.length && <small>Совпадений нет. Проверьте номер или ФИО.</small>}
      </div>
    </>)}
  </>;
}
