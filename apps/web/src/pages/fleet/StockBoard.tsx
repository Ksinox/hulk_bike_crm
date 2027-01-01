import { Workshop } from "./Workshop";
import { useState, useRef } from "react";
import { SlidersHorizontal, Pencil, Plus, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

type Place={id:number;name:string;avatar:number;workshop:boolean};
type Task={id:string;number:string;vehicle:string;description:string|null;source:"fleet"|"service";assignee:string|null;employee:string|null;installed:number|null};
type Props={manager:boolean;staff:boolean;locations:Place[];reload:()=>void;select:(id:number)=>void};
type Client={id:number;name:string;phone:string};
type Price={id:number;name:string;priceA:number|null};
type Order={customerName:string;totals:{left:number};items:{name:string;qty:number;price:number}[]};
const plain="min-h-11 rounded-xl bg-surface-soft px-3 font-semibold transition-colors hover:text-blue motion-reduce:transition-none";
const save="min-h-11 rounded-xl bg-blue px-4 font-bold text-white disabled:opacity-50";
const field="mt-1 block w-full min-h-12 min-w-0 rounded-xl bg-surface-soft px-3 text-base";
const art=(id:number)=><img src={"./workshop/art"+id+".webp"} alt="" className="size-16 object-contain"/>;
export function CategoryFilter({categories,active,present,apply}:{categories:string[];active:string;present:boolean;apply:(c:string,a:boolean)=>void}){
  const sheet=useRef<HTMLDialogElement>(null);
  const [cat,pick]=useState(active),[stock,set]=useState(present);
  return <><button type="button" aria-label="Фильтры" className={plain} onClick={()=>{pick(active);set(present);sheet.current?.showModal()}}><SlidersHorizontal size={20}/></button>
    <dialog ref={sheet} className="m-auto w-[min(94vw,440px)] rounded-3xl bg-surface p-4 text-ink backdrop:bg-black/40">
      <div className="flex items-center justify-between"><b className="text-xl">Фильтры</b><button aria-label="Закрыть" className={plain} onClick={()=>sheet.current?.close()}><X size={18}/></button></div>
      <h3 className="my-3 font-semibold">Категория</h3>
      <div className="grid max-h-[45dvh] grid-cols-3 gap-2 overflow-auto p-1">{["",...categories.filter(Boolean)].map(c=>{
        const i=["Подвеска","Тормоза","Двигатель","Электрика","Кузов","Колёса"].indexOf(c);
        return <button key={c} aria-pressed={cat===c} className={plain+" flex flex-col items-center justify-center py-2 text-xs "+(cat===c?"ring-2 ring-blue text-blue":"")} onClick={()=>pick(c)}>
         {c&&<img alt="" className="size-12 object-contain" src={i<0?"./workshop/art0.webp":"./workshop/category"+i+".png"}/>}{c||"Все"}</button>})}</div>
      <label className="flex min-h-12 items-center gap-2"><input type="checkbox" checked={stock} onChange={e=>set(e.target.checked)}/>Только в наличии</label>
      <button className={save+" w-full"} onClick={()=>{apply(cat,stock);sheet.current?.close()}}>Показать товары</button>
    </dialog></>
}
export function StockBoard({staff,manager,locations,select,reload}:Props){
  const [panel,show]=useState(""),[busy,setBusy]=useState(false),[error,warn]=useState(""),[task,open]=useState<Task>();
  const [location,edit]=useState<Place>(),[avatar,pick]=useState(3),[client,choose]=useState(0),[rate,price]=useState(0);
  const [search,find]=useState("");
  const lock=useRef(false);
  const tasks=useQuery({queryKey:["stock-tasks",staff],queryFn:()=>api.get<{tasks:Task[]}>("/api/stock/tasks"),refetchInterval:3500,retry:false});
  const clients=useQuery({queryKey:["stock-client-list"],enabled:staff&&panel==="create",queryFn:()=>api.get<{clients:Client[]}>("/api/service-orders/clients")});
  const order=useQuery({queryKey:["stock-bill",task?.id],enabled:staff&&task?.source==="service"&&panel==="detail",queryFn:()=>api.get<{order:Order}>("/api/service-orders/"+task!.id),refetchInterval:4000});
  const prices=useQuery({queryKey:["stock-work-rates"],enabled:staff&&panel==="detail"&&task?.source==="service",queryFn:()=>api.get<{groups:{name:string;items:Price[]}[]}>("/api/price-list?kind=service")});
  const shop=locations.find(l=>l.workshop);
  const list=tasks.data?.tasks||[];
  const active=list.filter(t=>t.employee),waiting=list.filter(t=>!t.employee);
  function stage(name:string){if(lock.current)return;warn("");find("");price(0);choose(0);show(name)}
  async function submit(action:()=>Promise<unknown>,next:string){
    if(lock.current)return;
    warn("");lock.current=true;setBusy(true);
    try{await action();await tasks.refetch();reload();if(next==="detail")await order.refetch();show(next);find("");price(0)}
    catch(e){warn(e instanceof Error?e.message:"Не удалось сохранить")}
    finally{lock.current=false;setBusy(false)}
  }
  function place(p?:Place){edit(p);pick(p?.avatar||3);stage("edit")}
  const board=(a:string,i:number,label:string,hint:string,click:()=>void)=><button type="button" disabled={busy} aria-pressed={panel===a} className={plain+" flex min-w-0 items-center gap-3 !rounded-2xl py-2 text-left "+(panel===a?"ring-2 ring-blue":"")} onClick={click}>{art(i)}<span><b className="block text-base">{label}</b><span className="font-normal text-muted">{hint}</span></span></button>;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold">Мастерская</h2>
      <div className="flex flex-wrap gap-2">{manager&&<button className={plain} onClick={()=>stage("stores")}>Склады</button>}
      {staff&&<button className={save+" flex items-center gap-1"} onClick={()=>stage("create")}><Plus size={17}/>Создать заявку</button>}</div>
    </div>
    <div className="grid gap-2 md:grid-cols-3">
      {board("stock",0,"Склад",shop?.name||"Мастерская",()=>{if(shop){select(shop.id);stage("stock")}})}
      {board("current",1,"Текущие ремонты",tasks.data?"В работе · "+active.length:"…",()=>stage("current"))}
      {board("queue",2,"Заявки",tasks.data?"Ожидают механика · "+waiting.length:"…",()=>stage("queue"))}
    </div>
    {tasks.isError&&<p role="alert">Не удалось обновить очередь. <button className={plain} onClick={()=>tasks.refetch()}>Повторить</button></p>}
    {panel&&panel!=="stock"&&<section key={panel} className="space-y-3 rounded-2xl bg-surface p-3 shadow-card-sm">
      <div className="flex items-center justify-between gap-2"><h3 className="text-lg font-bold">{({stores:"Склады",edit:location?"Изменить склад":"Новый склад",queue:"Ожидают механика",current:"В работе",detail:task?.vehicle,create:"Новая заявка"} as Record<string,string>)[panel]}</h3>
      <button className={plain} aria-label="Закрыть" onClick={()=>stage("")}><X size={18}/></button></div>
      {manager&&panel==="stores"&&<><button className={save} onClick={()=>place()}>Добавить склад</button>
        <div className="grid gap-2 md:grid-cols-2">{locations.map(p=><button key={p.id} className={plain+" flex items-center gap-2 text-left"} onClick={()=>place(p)}>{art(p.avatar)}<span className="flex-1">{p.name}</span><Pencil size={16}/></button>)}</div></>}
      {manager&&panel==="edit"&&<form className="max-w-md space-y-3" onSubmit={e=>{e.preventDefault();const name=new FormData(e.currentTarget).get("name");void submit(()=>location?
        api.post("/api/stock/locations/edit",{id:location.id,original:location.name,previous:location.avatar,name,avatar}):api.post("/api/stock/locations",{name,avatar,color:"#2156e5"}),"stores")}}>
        <label>Название<input className={field} name="name" required maxLength={90} defaultValue={location?.name}/></label>
        <div className="grid grid-cols-3 gap-3">{[3,4,5].map(a=><button key={a} type="button" aria-label={"Изображение "+a} aria-pressed={a===avatar} className={plain+" grid place-items-center py-2 "+(a===avatar?"ring-2 ring-blue":"")} onClick={()=>pick(a)}>{art(a)}</button>)}</div>
        <button className={save} disabled={busy}>Сохранить склад</button></form>}
      {(panel==="current"||panel==="queue")&&<>
        <input type="search" placeholder="Техника, номер или механик" className={field} value={search} onChange={e=>find(e.target.value)}/>
        <div className="grid max-h-[55dvh] gap-2 overflow-auto md:grid-cols-2">
        {(panel==="current"?active:waiting).filter(t=>[t.vehicle,t.number,t.assignee].join(" ").toLowerCase().includes(search.toLowerCase())).map(t=>
          <button key={t.source+t.id} className={plain+" flex items-center gap-3 text-left"} onClick={()=>{open(t);stage("detail")}}>
            {art(t.employee?1:2)}<span><b className="block text-base">{t.vehicle}</b>
            <span className="font-normal">{t.source==="fleet"?"Парк":"Обслуживание"} №{t.number} · {t.assignee||"Ожидает"}{t.installed!=null?" · Установлено "+t.installed+" шт.":""}</span></span></button>)}
        </div>{!(panel==="current"?active:waiting).length&&<p>Пока нет заданий</p>}</>}
      {panel==="create"&&staff&&<form className="max-w-lg space-y-3" onSubmit={e=>{
        e.preventDefault();const values=new FormData(e.currentTarget),c=clients.data?.clients.find(u=>u.id===client);
        if(client&&!c){warn("Выберите клиента");return}
        void submit(()=>api.post("/api/service-orders",{customerName:c?.name??values.get("person"),clientId:c?.id,customerPhone:c?.phone,vehicle:values.get("vehicle")}),"queue")}}>
        <label>Клиент<select className={field} value={client} onChange={e=>choose(Number(e.target.value))}><option value={0}>Сторонний ремонт</option>{clients.data?.clients.map(c=><option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select></label>
        {clients.isError&&<p>Не удалось загрузить клиентов</p>}
        {!client&&<label>Имя<input required name="person" maxLength={200} className={field}/></label>}
        <label>Название техники<input name="vehicle" required maxLength={200} className={field}/></label>
        <button disabled={busy} className={save}>Создать заказ</button></form>}
      {panel==="detail"&&task&&<>
        <p>{task.source==="fleet"?"Парк":"Обслуживание"} №{task.number} · {task.assignee||"Ожидает механика"}</p><p>{task.description}</p>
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
        {(prices.isError||order.isError)&&<p role="alert">Не удалось получить заказ или прайс.</p>}
      </>}
      {error&&<p role="alert" className="text-red-600">{error}</p>}
    </section>}
  </div>
}
