import { Switch } from "@/components/ui/switch";
import { StockPanel } from "./StockPanel";
import { Workshop } from "./Workshop";
import { useState, useRef, useEffect } from "react";
import { SlidersHorizontal, Pencil, Plus, Warehouse, ArrowRightLeft, Search, ChevronRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useMe } from "@/lib/api/auth";
import { api } from "@/lib/api";

type Place={id:number;name:string;avatar:number;workshop:boolean};
type Task={id:string;number:string;vehicle:string;description:string|null;source:"fleet"|"service"|"rental";customerName:string|null;onRent?:boolean;opened:string;reportedAt:string|null;receivedAt:string|null;slot:number|null;requestId:string|null;rentalId:string|null;assignee:string|null;employee:string|null;installed:number|null};
type Props={manager:boolean;staff:boolean;locations:Place[];reload:()=>void;select:(id:number)=>void};
type Client={id:number;name:string;phone:string};
type Price={id:number;name:string;priceA:number|null};
type Order={customerName:string;totals:{left:number};items:{name:string;qty:number;price:number}[]};
const plain="min-h-11 rounded-xl bg-surface-soft px-3 font-semibold transition-colors hover:text-blue motion-reduce:transition-none";
const save="hb-primary";
const field="mt-1 block w-full min-h-12 min-w-0 rounded-xl bg-surface-soft px-3 text-base";
const art=(id:number)=><img src={"./workshop/art"+id+".webp"} alt="" className="size-16 object-contain"/>;
export function CategoryFilter({categories,active,present,apply}:{categories:string[];active:string;present:boolean;apply:(c:string,a:boolean)=>void}){
  const [shown,toggle]=useState(false);
  const [cat,pick]=useState(active),[stock,set]=useState(present);
  return <><button type="button" aria-label="Фильтры" className={plain} onClick={()=>{pick(active);set(present);toggle(true)}}><SlidersHorizontal size={20}/></button>
    {shown&&<StockPanel title="Фильтры" close={()=>toggle(false)}>
      <h3>Категория</h3>
      <div className="grid grid-cols-3 gap-2 p-1">{["",...categories.filter(Boolean)].map(c=>{
        const i=["Подвеска","Тормоза","Двигатель","Электрика","Кузов","Колёса"].indexOf(c);
        return <button key={c} aria-pressed={cat===c} className={plain+" flex flex-col items-center justify-center py-2 text-xs "+(cat===c?"ring-2 ring-blue text-blue":"")} onClick={()=>pick(c)}>
         {c&&<img alt="" className="size-12 object-contain" src={i<0?"./workshop/art0.webp":"./workshop/category"+i+".png"}/>}{c||"Все"}</button>})}</div>
      <label className="flex min-h-12 items-center gap-2"><Switch checked={stock} onChange={set} label="Только в наличии"/>Только в наличии</label>
      <button className={save+" w-full"} onClick={()=>{apply(cat,stock);toggle(false)}}>Показать товары</button>
    </StockPanel>}</>
}
type Rental={id:string;scooterId:string;slot:number|null;vehicle:string;started:string;requestId:string|null};
// Fleet API joins a display name and the model enum, sometimes already in the name.
function vehicleName(t:{source?:string;vehicle:string}){
  if(t.source==="service")return t.vehicle;
  const words=t.vehicle.trim().split(/\s+/);
  const model=words[words.length-1];
  if(words.length>1&&["jog","gear","honda","tank"].includes(model)){
    words.pop();
    if(!words.some(word=>word.toLowerCase()===model))words.push(model[0].toUpperCase()+model.slice(1));
  }
  return words.join(" ");
}
const dateTime=(when:string)=>new Date(when).toLocaleString("ru-RU",{dateStyle:"short",timeStyle:"short"});
function requestTitle(t:Task){
  return [t.source==="fleet"?"Ремонт №"+t.number:t.source==="service"?"Обслуживание №"+t.number:"Заявка №"+t.number,
    t.rentalId&&"Аренда №"+t.rentalId, t.customerName].filter(Boolean).join(" · ");
}
function NewTask({busy,submit,warn}:{busy:boolean;submit:(action:()=>Promise<unknown>,next:string)=>Promise<void>;warn:(s:string)=>void}){
  const [external,change]=useState(false);
  const [client,choose]=useState(0);
  const [vehicle,pick]=useState<string>();
  const [complaint,describe]=useState("");
  const clients=useQuery({queryKey:["stock-client-list"],enabled:!external,queryFn:()=>api.get<{clients:Client[]}>("/api/service-orders/clients")});
  const rentals=useQuery({queryKey:["stock-rentals",client],enabled:!!client&&!external,retry:false,
    queryFn:()=>api.get<{rentals:Rental[]}>("/api/stock/tasks/rentals/"+client)});
  const owned=rentals.data?.rentals??[];
  const identity=(r:Rental)=>r.id+"-"+r.scooterId;
  const [initial,chooseInitial]=useState<string>();
  const selection=vehicle??initial;
  useEffect(()=>{
    if(!rentals.isSuccess||external||!client||initial!==undefined||rentals.isFetching)return;
    chooseInitial(owned.length===1?identity(owned[0]):owned.length?"":"own");
  },[rentals.isSuccess,rentals.isFetching,owned,external,client,initial]);
  const active=!external&&owned.find(r=>identity(r)===selection);
  const manual=external||selection==="own";
  const token=useRef<{payload:string;value:string}|undefined>(undefined);
  const valid=manual?(external||!!client):!!active&&!active.requestId&&!!complaint.trim();
  return <form className="hb-task-form" onSubmit={e=>{
    e.preventDefault();if(!valid||busy||(!external&&(rentals.isError||rentals.isFetching)))return;
    const values=new FormData(e.currentTarget);
    const c=external?undefined:clients.data?.clients.find(u=>u.id===client);
    if(!external&&!c){warn("Выберите клиента");return}
    if(active){
      const params={client,rental:Number(active.id),scooter:Number(active.scooterId),complaint:complaint.trim()};
      const payload=JSON.stringify(params);
      if(token.current?.payload!==payload) token.current={payload,value:crypto.randomUUID()};
      const key=token.current.value;
      void submit(()=>api.post("/api/stock/tasks/rental",{...params,token:key}),"queue");
    }else{
      void submit(()=>api.post("/api/service-orders",{customerName:c?.name??values.get("person"),clientId:c?.id,customerPhone:c?.phone,vehicle:values.get("vehicle"),complaint:complaint.trim()||null}),"queue");
    }
  }}>
    <div className="hb-tabs" data-parts={external}>
      {["Клиент из CRM","Сторонний"].map((n,i)=><button type="button" key={n} aria-pressed={external===!!i} onClick={()=>{change(!!i);warn("")}}>{n}</button>)}
    </div>
    {!external?<label>Клиент<select className={field} required value={client||""} onChange={e=>{choose(Number(e.target.value));chooseInitial(undefined);pick(undefined);warn("")}}>
      <option value="">Выберите клиента</option>
      {clients.data?.clients.map(c=><option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}
    </select></label>:<label>Имя<input required name="person" maxLength={200} className={field}/></label>}
    {!external&&clients.isError&&<p role="alert">Не удалось загрузить клиентов</p>}
    {!external&&!!client&&(rentals.isError?<p role="alert">Не удалось проверить аренду. <button type="button" className={plain} onClick={()=>rentals.refetch()}>Повторить</button></p>:rentals.isPending?<p>Проверяем аренды…</p>:
      owned.length?<label>Техника<select value={selection??""} required className={field} onChange={e=>pick(e.target.value)}>
        <option value="">Выберите технику</option>
        {owned.map(r=><option key={identity(r)} value={identity(r)}>{vehicleName(r)}{r.slot?" №"+r.slot:""} · аренда №{r.id}</option>)}
        <option value="own">Личная техника клиента</option>
      </select></label>:<p className="hb-muted">Нет действующих аренд. Можно принять личную технику.</p>)}
    {!!active&&<div className="hb-note">{art(1)}<div><b>{vehicleName(active)}{active.slot?" №"+active.slot:""}</b>
      <p>Аренда №{active.id} с {dateTime(active.started)}</p>
      <p>{active.requestId?"Уже есть заявка №"+active.requestId:"Аренда продолжится до возврата или замены."}</p></div></div>}
    {!external&&!manual&&!!selection&&!active&&!rentals.isPending&&<p role="alert">Аренда изменилась. Выберите технику заново.</p>}
    {manual&&<label>Название техники<input name="vehicle" placeholder="Например, Honda Dio" required maxLength={200} className={field}/></label>}
    <label>Проблема<textarea required={!manual} maxLength={2000} className={field} rows={3} value={complaint} onChange={e=>describe(e.target.value)} placeholder="Что произошло с техникой?"/></label>
    <button className="hb-primary" disabled={busy||!valid||(!external&&(rentals.isError||rentals.isFetching))}><Plus size={18}/>{busy?"Сохраняем…":"Создать заявку"}</button>
  </form>;
}
export function StockBoard({staff,manager,locations,select,reload}:Props){
  const [panel,show]=useState(""),[busy,setBusy]=useState(false),[error,warn]=useState(""),[selectedTask,open]=useState<Task>();
  const [location,edit]=useState<Place>(),[avatar,pick]=useState(3),[rate,price]=useState(0);
  const [search,find]=useState("");
  const lock=useRef(false);
  const {data:me}=useMe();
  const tasks=useQuery({queryKey:["stock-tasks",me?.id,me?.role],queryFn:()=>api.get<{tasks:Task[]}>("/api/stock/tasks"),refetchInterval:3500,retry:false});
  const task=tasks.data?.tasks.find(t=>(t.source===selectedTask?.source&&t.id===selectedTask.id)||(selectedTask?.source==="rental"&&t.source==="fleet"&&t.requestId===selectedTask.id));
  const order=useQuery({queryKey:["stock-bill",task?.id],enabled:staff&&task?.source==="service"&&panel==="detail",queryFn:()=>api.get<{order:Order}>("/api/service-orders/"+task!.id),refetchInterval:4000});
  const prices=useQuery({queryKey:["stock-work-rates"],enabled:staff&&panel==="detail"&&task?.source==="service",queryFn:()=>api.get<{groups:{name:string;items:Price[]}[]}>("/api/price-list?kind=service")});
  const shop=locations.find(l=>l.workshop);
  const list=tasks.data?.tasks||[];
  const active=list.filter(t=>t.employee),waiting=list.filter(t=>!t.employee);
  function stage(name:string){if(lock.current)return;warn("");find("");price(0);show(name)}
  async function submit(action:()=>Promise<unknown>,next:string){
    if(lock.current)return;
    warn("");lock.current=true;setBusy(true);
    try{await action();await tasks.refetch();reload();if(next==="detail")await order.refetch();show(next);find("");price(0)}
    catch(e){warn(e instanceof Error?e.message:"Не удалось сохранить")}
    finally{lock.current=false;setBusy(false)}
  }
  function place(p?:Place){edit(p);pick(p?.avatar||3);stage("edit")}
  const categories=panel==="queue"?waiting:active;
  const matches=categories.filter(t=>[t.vehicle,t.slot,t.number,t.rentalId,t.description,t.customerName,t.assignee].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const title=({stores:"Склады",edit:location?"Изменить склад":"Новый склад",queue:"Ожидают механика",current:"Текущие ремонты",detail:task?vehicleName(task):"Заявка",create:"Новая заявка",workshop:"Выдачи, расход и возврат"} as Record<string,string>)[panel];
  return <div className="hb-board">
    <div className="hb-tabs-ops" aria-label="Мастерская">
      {shop&&<button type="button" disabled={busy} onClick={()=>{select(shop.id);stage("")}}>{art(0)}<span>Склад мастерской</span></button>}
      <button type="button" disabled={busy} onClick={()=>stage("current")}>{art(1)}<span>Текущие ремонты</span><strong>{tasks.data?active.length:"…"}</strong></button>
      <button type="button" disabled={busy} onClick={()=>stage("queue")}>{art(2)}<span>Заявки</span><strong>{tasks.data?waiting.length:"…"}</strong></button>
      <button type="button" disabled={busy} onClick={()=>stage("workshop")}><ArrowRightLeft size={18}/><span>Выдачи и возврат</span></button>
      {manager&&<button type="button" disabled={busy} onClick={()=>stage("stores")}><Warehouse size={18}/><span>Склады</span></button>}
      {staff&&<button type="button" disabled={busy} className="hb-secondary" onClick={()=>stage("create")}><Plus size={17}/>Создать заявку</button>}
    </div>
    {tasks.isError&&<p role="alert">Не удалось обновить очередь. <button className={plain} onClick={()=>tasks.refetch()}>Повторить</button></p>}
    {panel&&<StockPanel title={title} busy={busy} close={()=>stage("")} large={panel==="workshop"}
      back={panel==="detail"?()=>show(task?.employee?"current":"queue"):panel==="edit"?()=>stage("stores"):undefined}>
      {panel==="workshop"&&<Workshop expanded/>}
      {manager&&panel==="stores"&&<><button className={save} onClick={()=>place()}><Plus size={18}/>Добавить склад</button>
        <div className="hb-locations">{locations.map(p=><button key={p.id} className="hb-request" onClick={()=>place(p)}>{art(p.avatar)}<span><b>{p.name}</b><small>{p.workshop?"Ремонт техники":p.id===1?"Приём товара":"Хранение деталей"}</small></span><Pencil size={16}/></button>)}</div></>}
      {manager&&panel==="edit"&&<form className="max-w-md space-y-3" onSubmit={e=>{e.preventDefault();const name=new FormData(e.currentTarget).get("name");void submit(()=>location?
        api.post("/api/stock/locations/edit",{id:location.id,original:location.name,previous:location.avatar,name,avatar}):api.post("/api/stock/locations",{name,avatar,color:"#2156e5"}),"stores")}}>
        <label>Название<input className={field} name="name" required maxLength={90} defaultValue={location?.name}/></label>
        <div className="grid grid-cols-3 gap-3">{[3,4,5].map(a=><button key={a} type="button" aria-label={"Изображение "+a} aria-pressed={a===avatar} className={plain+" grid place-items-center py-2 "+(a===avatar?"ring-2 ring-blue":"")} onClick={()=>pick(a)}>{art(a)}</button>)}</div>
        <button className={save} disabled={busy}>Сохранить склад</button></form>}
      {(panel==="current"||panel==="queue")&&<>
        <label className="hb-search hb-sticky"><Search size={18}/><input type="search" aria-label="Поиск заявок" placeholder="Техника, номер или механик" value={search} onChange={e=>find(e.target.value)}/></label>
        <div className="hb-requests">
          {matches.map(t=><button key={t.source+t.id} className="hb-request" onClick={()=>{open(t);show("detail");warn("");price(0)}}>
            {art(t.source==="fleet"||t.employee?1:2)}
            <span><b>{vehicleName(t)}{t.slot?" №"+t.slot:""}</b>
              <small>{requestTitle(t)}{t.source==="rental"&&t.onRent===false?" · Техника сдана":""}</small>
              {t.description&&<span className="line-clamp-2">{t.description}</span>}
              {t.assignee&&<small>{t.assignee}{t.installed!=null?" · Установлено "+t.installed+" шт.":""}</small>}
            </span>
            <ChevronRight size={17}/>
          </button>)}
          {!matches.length&&<p className="hb-empty">{search?"Ничего не найдено":"Пока нет заданий"}</p>}
        </div>
        {staff&&panel==="queue"&&<button className="hb-secondary" onClick={()=>stage("create")}><Plus size={18}/>Создать заявку</button>}
      </>}
      {panel==="create"&&staff&&<NewTask busy={busy} submit={submit} warn={warn}/>}
      {panel==="detail"&&!task&&<p role="status">Заявка уже закрыта или передана другому механику.</p>}
      {panel==="detail"&&task&&<>
        <div className="hb-note">
          {art(task.source==="fleet"||task.employee?1:2)}
          <div><b>{requestTitle(task)}</b><p>{task.assignee?"В работе · "+task.assignee:"Ожидает механика"}</p>
            {task.slot&&<p>Номер в парке · {task.slot}</p>}
          </div>
        </div>
        {task.description&&<p className="whitespace-pre-wrap text-base">{task.description}</p>}
        {task.source==="rental"&&<p className="hb-muted">{task.onRent===false?"Техника сдана.":"Ожидает приёмки."} Расход деталей будет доступен после перевода техники в ремонт.</p>}
        {task.source==="fleet"&&task.requestId&&<p>Заявка №{task.requestId}</p>}
        <p className="hb-muted">{task.reportedAt?"Заявка от ":"Открыто "}{dateTime(task.reportedAt||task.opened)}
          {task.receivedAt&&<><br/>Принято в ремонт {dateTime(task.receivedAt)}</>}</p>
        {task.source==="fleet"&&<Workshop job={Number(task.id)}/>}
        {!staff&&!task.employee&&<button disabled={busy} className={save} onClick={()=>submit(()=>api.post("/api/stock/tasks/take",{id:Number(task.id),source:task.source}),"current")}>Взять в работу</button>}
        {staff&&task.source==="service"&&order.data&&<><b>{order.data.order.customerName} · Осталось оплатить {order.data.order.totals.left} ₽</b>
          {order.data.order.items.map((line,i)=><p key={i}>{line.name} · {line.qty} × {line.price} ₽</p>)}
          <form className="flex max-w-lg flex-wrap items-end gap-3" onSubmit={e=>{
            e.preventDefault();const qty=Number(new FormData(e.currentTarget).get("qty"));
            const work=prices.data?.groups.flatMap(g=>g.items).find(i=>i.id===rate);if(!work)return;
            void submit(()=>api.post("/api/service-orders/"+task.id+"/items",{kind:"work",priceItemId:work.id,name:work.name,qty}),"detail")}}>
            <label className="min-w-0 flex-1">Работы из прайса<select required className={field} value={rate} onChange={e=>price(Number(e.target.value))}><option value={0}>Выберите работу</option>
            {prices.data?.groups.map(g=><optgroup key={g.name} label={g.name}>{g.items.filter(i=>i.priceA!=null).map(i=><option key={i.id} value={i.id}>{i.name} · {i.priceA} ₽</option>)}</optgroup>)}</select></label>
            <label>Количество<input name="qty" type="number" defaultValue={1} required min={1} max={999} className={field+" !w-24"}/></label>
            <button disabled={busy||!rate} className={save}>Добавить в заказ</button>
          </form></>}
        {task.source==="service"&&staff&&(prices.isError||order.isError)&&<p role="alert">Не удалось получить заказ или прайс.</p>}
      </>}
      {error&&<p role="alert" className="text-red-600">{error}</p>}
    </StockPanel>}
  </div>
}
