import { StockDeletion } from "./StockDeletion";
import { deletionEvent } from "./stockDeletionLogic";
import { StockPartPhoto, type PhotoValue } from "./StockPartPhoto";
import { SupplierField, Suppliers } from "./Suppliers";
import type { Supplier } from "./supplierDirectory";
import { Search, ChevronDown, ChevronRight, History, Package, Pencil, Plus } from "lucide-react";
import { StockPanel } from "./StockPanel";
import { StockBoard, CategoryFilter } from "./StockBoard";
import { useWorkshop, useStockJobs } from "./Workshop";
import { StockScanner } from "./StockScanner";
import { useState, useRef } from "react";
import { useQuery, useInfiniteQuery } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { useMe, useLogout } from "@/lib/api/auth";

type Location = { avatar:number; workshop: boolean; id: number; name: string; color: string };
type Part = {
  category:string; shelf:string;
  id: number;
  name: string;
  sku: string;
  barcode?:string;
  codes?:string[];
  quantity: number;
  held: number;
  description?: string;
  has_photo?: boolean;
  detail_version?: number;
  supplier_ref?: string;
};
const labels = {
  transfer: "Переместить",
  create: "Добавить",
  receive: "Принять",
  issue: "Выдать",
  return: "Вернуть",
};
type Kind = keyof typeof labels;
type Move = Part & {
  kind: Exclude<Kind,"transfer"> | "transfer_in" | "transfer_out" | "workshop_in" | "workshop_out" | "doc_out" | "doc_in";
  action?:string; receiver?:string; document?:string; job?:string; memo?:string;
  other_location?: string;
  tested?: boolean;
  amount: number;
  balance: number;
  location: string;
  employee: string;
  created_at: string;
};
const btn =
  "shrink-0 whitespace-nowrap min-h-11 rounded-xl px-3 font-semibold disabled:opacity-50";
const primary = "hb-primary";
const field =
  "block w-full min-w-0 min-h-12 rounded-xl border border-current/20 bg-surface px-3 text-base";
const endpoint = "/api/stock";

function PartPhoto({part}:{part:Part}){
  const [failed,fail]=useState(false);
  const position=["Подвеска","Тормоза","Двигатель","Электрика","Кузов","Колёса"].indexOf(part.category);
  const root=import.meta.env.VITE_API_URL?.replace(/\/$/,"")??"http://localhost:4000";
  return <span className="hb-thumb">
    {part.has_photo&&!failed?<img crossOrigin="use-credentials" alt="" loading="lazy"
      src={root+endpoint+"/photo/"+part.id+"?v="+part.detail_version} onError={()=>fail(true)}/>:
      position>=0?<img alt="" className="hb-art" src={"./workshop/category"+position+".png"}/>:<Package size={22}/>}
  </span>;
}
const codes=(i:Part)=>[i.sku&&"Арт. "+i.sku,i.barcode&&"Штрихкод "+i.barcode].filter(Boolean).join(" · ");
function Movements({part,location}:{part?:number;location?:number}){
  const {data:me}=useMe();
  const [query,filter]=useState("");
  const path=endpoint+"/history?"+(part?"part="+part:"location="+location)+"&q="+encodeURIComponent(query.trim());
  const pages=useInfiniteQuery({
    queryKey:["hb-movements",me?.id,path],
    queryFn:({pageParam})=>api.get<{items:Move[];next:string|null}>(path+(pageParam?"&before="+pageParam:"")),
    initialPageParam:"",getNextPageParam:last=>last.next,retry:false,
    refetchInterval:query=>query.state.data?.pages.length===1?5000:false,
  });
  return <div className="hb-moves">
    {!part&&<label className="hb-search"><Search size={18}/><input aria-label="Поиск в журнале" type="search" placeholder="Деталь, код или сотрудник" maxLength={60} value={query} onChange={e=>filter(e.target.value)}/></label>}
    {pages.data?.pages.flatMap(p=>p.items).map(m=>{
      const deletion = deletionEvent(m.action);
      const out = deletion ? m.action === "delete_part" : ["doc_out","issue","transfer_out","workshop_out"].includes(m.kind);
      const what=deletion??{create:"Добавлено",receive:"Приём товара",transfer_in:"Перемещение",transfer_out:"Перемещение",
        doc_out:m.action==="repair_use"?"Установка":"Расход по документу",doc_in:"Приём по документу",
        workshop_in:"В мастерскую",workshop_out:"Из мастерской",issue:"Выдача",return:"Возврат"}[m.kind];
      const route=!m.other_location?m.location:out?m.location+" → "+m.other_location:m.other_location+" → "+m.location;
      return <article key={m.id}>
        <div><b>{part?what:m.name}</b>
          <small>{[!part&&codes(m),!part&&what,route,m.job&&"Ремонт №"+m.job,m.memo,m.document&&"№ "+m.document].filter(Boolean).join(" · ")}</small>
          <small>{m.employee}{m.receiver?" → "+m.receiver:""}{m.tested?" · тест":""} · {new Date(m.created_at).toLocaleString("ru-RU")}</small>
        </div>
        <div className="text-right">{(!deletion || m.amount>0)&&<b data-in={!out}>{out?"−":"+"}{m.amount} шт.</b>}<small>Остаток {m.balance}</small>{part&&<small>{m.location}</small>}</div>
      </article>
    })}
    {pages.isPending?<p className="hb-empty">Загружаем операции…</p>:pages.isError?<button className="hb-secondary" onClick={()=>pages.refetch()}>Повторить загрузку</button>:
      !pages.data.pages[0].items.length?<p className="hb-empty">{query?"Ничего не найдено":"Операций пока нет"}</p>:null}
    {pages.hasNextPage&&<button disabled={pages.isFetchingNextPage} className="hb-secondary" onClick={()=>pages.fetchNextPage()}>Ещё операции</button>}
  </div>
}
function Availability({id}:{id:number}){
  const [all,expand]=useState(false);
  const q=useQuery({queryKey:["hb-availability",id],queryFn:()=>api.get<{locations:Array<{id:number;name:string;quantity:number}>}>(endpoint+"/availability/"+id),retry:false,refetchInterval:2500});
  const list=q.data?.locations??[];
  const available=list.filter(l=>l.quantity>0);
  return <div><h3>Остатки по складам</h3>
    {q.isPending?<p>Получаем остатки…</p>:q.isError?<button className="hb-secondary" onClick={()=>q.refetch()}>Повторить загрузку</button>:<>
      {!available.length&&!all&&<p className="hb-muted">Запасов нет</p>}
      {(all?list:available).map(l=><div key={l.id} className="hb-amount"><span>{l.name}</span><b>{l.quantity} шт.</b></div>)}
      {list.length>available.length&&<button className="min-h-11 font-semibold text-blue" aria-expanded={all} onClick={()=>expand(!all)}>
        {all?"Скрыть пустые склады":"Показать все склады ("+list.length+")"}
      </button>}
    </>}
  </div>;
}

export function MechanicStock() {
  const logout = useLogout();
  return (
    <main className="min-h-dvh bg-surface-soft p-3 text-ink">
      <div className="mx-auto max-w-7xl">
        <header className="flex items-center justify-between">
          <h1 className="text-xl font-bold">Склад · Механик</h1>
          <button className={btn} onClick={() => logout.mutate()}>
            Выйти
          </button>
        </header>
        <Stock />
      </div>
    </main>
  );
}

export function Stock() {
  const { data: me } = useMe();
  const workshop=useWorkshop(),jobs=useStockJobs();
  const staff=me?.role==="admin"||me?.role==="director"||me?.role==="creator";
  const manager = me?.role === "director" || me?.role === "creator";
  const locationKey = "stock-location-" + me?.id;
  const [locationId, setLocation] = useState(() => {
    try { return Number(localStorage.getItem(locationKey)) || 1; }
    catch { return 1; }
  });
  const { data, isError, refetch, isLoading, isPaused } = useQuery({
    queryKey: ["stock", me?.id, me?.role, locationId],
    queryFn: () => api.get<{ shelfVersion?:number; groups?:string[]; items: Part[]; history: Move[]; locations: Location[]; origins: {part:number;origin:number;held:number}[]; suppliers: Supplier[] }>(
      endpoint + "?location=" + locationId,
    ),
    retry: false,
    refetchInterval: 2500,
    networkMode: "always",
  });
  const [history, showHistory] = useState(false);
  const [category,group] = useState("");
  const [present,onlyStock] = useState<boolean|undefined>();
  const [search, find] = useState("");
  const [photo, setPhoto] = useState<PhotoValue>({});
  const [detail,inspect]=useState<number>();
  const [originRect,anchor]=useState<DOMRect>();
  const [selected, select] = useState<number>();
  const [editing, edit] = useState<Part>();
  const [kind, choose] = useState<Kind>();
  const [amount, count] = useState("1");
  const [result, report] = useState("");
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const pending = useRef(false);
  const retry = useRef<{ body: string; token: string } | undefined>(undefined);
  const item = data?.items.find((i) => i.id === selected);
  const query = search.trim().toLowerCase();
  const inStock=present??!!data?.locations.find(l=>l.id===locationId)?.workshop;
  const [sort,arrange]=useState("latest");
  const supplierNames = new Map(data?.suppliers.map(s => [s.id,s.name]));
  const supplier=(i:Part)=>manager&&i.supplier_ref?supplierNames.get(i.supplier_ref):undefined;
  const items =
    data?.items.filter((i) =>
      (!category||i.category===category)&&(!inStock||i.quantity>0)&&[i.sku, i.name, i.barcode||"", i.category||"", supplier(i)||"", i.shelf||"", i.description || "", ...(i.codes || [])].some((v) => v.toLowerCase().includes(query)),
    ) ?? [];
  if(sort==="name")items.sort((a,b)=>a.name.localeCompare(b.name,"ru",{numeric:true}));
  if(sort==="few"||sort==="many")items.sort((a,b)=>(a.quantity-b.quantity)*(sort==="few"?1:-1));
  const offline = isError || isPaused;
  const place = data?.locations.find(l=>l.id===locationId);
  const fromWorkshop = !manager && !!place?.workshop && kind === "return";
  const [origin, setOrigin] = useState(0);
  const sources = data?.origins?.filter(r=>r.part===selected) ?? [];
  const source = sources.find(r=>r.origin===origin) ?? sources[0];
  const limit = fromWorkshop ? Math.min(source?.held ?? 0,item?.quantity ?? 0) :
    kind === "issue" || kind === "transfer" ? item?.quantity : kind === "return" ? item?.held : 100000;
  function open(action?: Kind, id?: number) {
    inspect(undefined);setOrigin(0);edit(undefined);setPhoto({});
    choose(action);
    select(id);
    count("1");
    warn("");
    report("");
  }
  function placement(values: FormData, before?: Part) {
    return {location: locationId, shelf: String(values.get("shelf") ?? "").trim(),
      category: String(values.get("category") ?? "Без группы"),
      ...(before ? {previous:{shelf:before.shelf,category:before.category}} : {})};
  }
  function addressFields(part?: Part) {
    if(!data?.shelfVersion) return null;
    return <>
      <label className="block">Группа
        <select name="category" className={field} defaultValue={part?.category || "Без группы"}>
          {[...new Set(["Без группы",...(data.groups??[]),part?.category].filter(Boolean))].map(group=>
            <option key={group} value={group}>{group}</option>)}
        </select>
      </label>
      <label className="block">Место хранения · {place?.name}
        <input name="shelf" maxLength={240} className={field} defaultValue={part?.shelf}
          placeholder="Стеллаж А · Полка 3 · Ячейка 12" />
      </label>
    </>;
  }
  async function savePlacement(form: HTMLFormElement, part: Part) {
    if(!manager||!data?.shelfVersion||pending.current||offline)return;
    const values=new FormData(form);
    pending.current=true;wait(true);warn("");
    try {
      await api.post(endpoint+"/edit",{part:part.id,name:part.name,sku:part.sku,
        previous:{name:part.name,sku:part.sku},extra:{supplier:values.get("supplier")||null,
          version:part.detail_version,description:part.description??"",placement:placement(values,part)}});
      open();find("");group("");report("Сохранено · "+part.name);await refetch();
    } catch (e) {
      warn(e instanceof ApiError ? e.message : "Нет ответа. Обновите карточку и проверьте адрес.");
      void refetch();
    } finally {pending.current=false;wait(false);}
  }
  async function submit(form: HTMLFormElement) {
    if (!kind || pending.current || offline || photo.busy || photo.error) return;
    const values = new FormData(form);
    const input = kind==="issue"?{
      location:locationId, lines:[{part:item?.id,amount:Number(amount)}],
      ...(values.get("job")?{job:Number(values.get("job"))}:{}),
    }:{
      kind,
      location: fromWorkshop ? source?.origin : locationId,
      ...(kind === "transfer" ? {to:Number(values.get("to"))} : {}),
      amount: Number(amount),
      ...(item
        ? { part: item.id }
        : {
            name: values.get("name"), sku: values.get("sku"), barcode: values.get("barcode"),
            extra: {
              description: String(values.get("description") ?? "").trim(),
              supplier: manager ? values.get("supplier") || null : null,
              ...(photo.jpeg ? {photo:photo.jpeg} : {}),
              ...(data?.shelfVersion ? {placement:placement(values)} : {}),
            },
          }),
    };
    const body = JSON.stringify(input);
    if (retry.current?.body !== body)
      retry.current = { body, token: crypto.randomUUID() };
    pending.current = true;
    wait(true);
    warn("");
    try {
      await api.post(kind==="issue"?endpoint+"/workshop/dispatch":endpoint, { ...input, token: retry.current.token });
      retry.current = undefined;
      const name = item?.name ?? String(values.get("name"));
      open();
      find("");
      report("Сохранено • " + name + " · " + amount + " шт.");
      await refetch();if(kind==="issue")await workshop.refetch();
    } catch (e) {
      warn(
        e instanceof ApiError
          ? e.message
          : "Нет ответа. Повторите с теми же данными — операция не задвоится.",
      );
      void refetch();
    } finally {
      wait(false);
      pending.current = false;
    }
  }
  const part=data?.items.find(i=>i.id===detail);
  const issue=staff?"Выдать в мастерскую":"Взять в мастерскую";
  const setPlace=(next:number)=>{
    if(!data)return;
    const workshop=!!data.locations.find(l=>l.id===next)?.workshop;
    setLocation(next);group("");onlyStock(workshop);find("");showHistory(false);open();
    try { localStorage.setItem(locationKey, String(next)); } catch {}
  };
  return (
    <section className="hb-stock hb-catalog" aria-label="Запчасти">
      {data&&<header className="hb-title">
        <div className="hb-warehouse">
          <img alt="" src={"./workshop/art"+(place?.avatar??3)+".webp"}/>
          <div>
            <label>
              <span>{place?.name||"Выберите склад"}</span><ChevronDown size={20}/>
              <select aria-label="Склад" disabled={busy||!!kind||!!editing} value={locationId} onChange={e=>setPlace(Number(e.target.value))}>
                {data.locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <span role="status">{history?staff?"Журнал склада":"Мои операции":"Позиций "+items.length+" · В наличии "+items.reduce((a,i)=>a+Number(i.quantity),0)+" шт."}</span>
          </div>
        </div>
        <div className="hb-main-actions">
          <button type="button" className="hb-default" onClick={()=>{showHistory(!history);report("")}}>
            {history?<Package size={17}/>:<History size={17}/>}{history?"К деталям":staff?"Журнал":"Мои операции"}
          </button>
          {manager&&<Suppliers suppliers={data.suppliers} items={data.items} offline={offline}/>}
          {staff&&<StockDeletion manager={manager} offline={offline}/>}
          {!history&&staff&&locationId===1&&<button className="hb-primary" disabled={offline} onClick={()=>open("create")}><Plus size={18}/>Добавить деталь</button>}
        </div>
      </header>}
      {data&&<StockBoard key={me?.id} manager={manager} staff={staff} locations={data.locations} reload={()=>void refetch()} select={setPlace}/>}
      {offline && (
        <div role="alert" className="text-red-600">
          Нет связи со складом. Остатки могут устареть.
          {locationId !== 1 && !kind && (
            <button className={btn} onClick={() => {
              setLocation(1);
              try { localStorage.removeItem(locationKey); } catch {}
            }}>Основной склад</button>
          )}
          <button className={btn} onClick={() => refetch()}>
            Повторить
          </button>
        </div>
      )}
      {isLoading && <p>Получаем остатки…</p>}
      {result && (
        <p role="status" className="font-bold">
          {result}
        </p>
      )}
      {editing ? <StockPanel title="Группа и ячейка" busy={busy} close={()=>open()}><form className="hb-form"
        onSubmit={e=>{e.preventDefault();void savePlacement(e.currentTarget,editing)}}>
        <h2 className="text-xl font-bold">{editing.name}</h2>
        {addressFields(editing)}
        <SupplierField suppliers={data?.suppliers??[]} current={editing.supplier_ref} offline={offline} field={field}/>
        {error && <p role="alert" className="text-red-600">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy||offline||!data?.shelfVersion}>Сохранить</button>
          <button className={btn} type="button" disabled={busy} onClick={()=>open()}>Отмена</button>
        </div>
      </form></StockPanel> : kind ? (
        <StockPanel title={kind==="issue"?issue:kind==="create"?"Добавить деталь":labels[kind]} busy={busy} close={()=>open()}>
        <form
          className="hb-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          {kind==="create"&&<StockPartPhoto value={photo} change={setPhoto} disabled={busy}/>}
          {item&&<div className="hb-note"><PartPhoto part={item}/><h3>{item.name}</h3></div>}
          {kind === "transfer" && (
            <label className="block">
              Откуда · {place?.name}
              <span className="block">Куда</span>
              <select name="to" required className={field} defaultValue="">
                <option value="">Выберите склад</option>
                {data?.locations.filter(l=>l.id!==locationId).map(l=>
                  <option value={l.id} key={l.id}>{l.name}</option>)}
              </select>
            </label>
          )}
          {kind === "issue" && <>
            <div className="hb-route">
              <span><img src={"./workshop/art"+(place?.avatar??3)+".webp"} alt=""/>{place?.name}</span>
              <span aria-label="в">→</span>
              <span><img src={"./workshop/art"+(data?.locations.find(l=>l.workshop)?.avatar??4)+".webp"} alt=""/>{data?.locations.find(l=>l.workshop)?.name||"Мастерская"}</span>
            </div>
            {!staff&&<label className="block">Ремонт
              <select name="job" className={field}>
                <option value="">Без привязки к ремонту</option>
                {jobs.data?.map(j=><option key={j.id} value={j.id}>Ремонт №{j.id} · {j.name} {j.model}</option>)}
              </select>
            </label>}
            <p className="hb-muted">После установки укажите расход в разделе «Выдачи и возврат».</p>
          </>}
          {fromWorkshop && (
            <label className="block">
              Вернуть из мастерской на склад
              <select className={field} required value={source?.origin ?? ""} onChange={e=>setOrigin(Number(e.target.value))}>
                {sources.map(r=><option key={r.origin} value={r.origin}>
                  {data?.locations.find(l=>l.id===r.origin)?.name} · у вас {r.held} шт.
                </option>)}
              </select>
            </label>
          )}
          {item ? (
            <p>
              {[codes(item),"В наличии "+item.quantity+" шт."].filter(Boolean).join(" · ")}{item.held>0&&" · прежняя выдача "+item.held}
            </p>
          ) : (
            <>
              <label className="block">
                Название
                <input
                  className={field}
                  name="name"
                  autoComplete="off"
                  required
                  maxLength={120}
                />
              </label>
              <label className="block">
                Артикул
                <input className={field} name="sku" maxLength={64} />
              </label>
              <label className="block">
                Штрихкод
                <input className={field} name="barcode" maxLength={64} />
                <small>Заполните артикул, штрихкод или оба поля.</small>
              </label>
                {addressFields()}
                <label className="block">
                  Описание
                  <textarea name="description" rows={2} maxLength={2000} className={field} />
                </label>
                {manager&&<SupplierField suppliers={data?.suppliers??[]} offline={offline} field={field}/>}
            </>
          )}
          <label className="block">
            Количество, шт.
            <input
              className={field}
              type="number"
              inputMode="numeric"
              min="1"
              max={Math.min(limit ?? 0, 100000)}
              required
              value={amount}
              onChange={(e) => count(e.target.value)}
            />
          </label>
          {item && +amount > 0 && +amount <= (limit ?? 0) && (
            <p>
              Остаток после операции —{" "}
              <b>
                {item.quantity + (kind === "issue" || kind === "transfer" || fromWorkshop ? -1 : 1) * Number(amount)}{" "}
                шт.
              </b>
            </p>
          )}
          {error && (
            <p role="alert" className="text-red-600">
              {error}
            </p>
          )}
          {Number(amount) > (limit ?? 0) && (
            <p role="alert">Доступно только {limit} шт.</p>
          )}
          <button
            className={primary + " w-full"}
            disabled={
              busy ||
              offline ||
              photo.busy || !!photo.error ||
              !Number.isInteger(+amount) ||
              +amount < 1 ||
              +amount > (limit ?? 0)
            }
          >
            {busy ? "Сохраняем…" : (!staff && kind==="issue"?"Взять в мастерскую":labels[kind]) + " " + amount + " шт."}
          </button>
        </form></StockPanel>
      ) : null}
      {part&&<StockPanel title="Карточка товара" origin={originRect} close={()=>inspect(undefined)}>
        <div className="hb-note"><PartPhoto part={part}/><div>
          <h3>{part.name}</h3>
          <p>{codes(part)}</p>
          <p>{part.category}</p>
          {manager&&!!data?.shelfVersion&&<button type="button" className="hb-part-supplier" disabled={offline}
            onClick={()=>{open();edit(part)}}>{supplier(part)?"Поставщик · "+supplier(part):"Указать поставщика"}<Pencil size={14}/></button>}
        </div></div>
        {part.description&&<p className="whitespace-pre-wrap">{part.description}</p>}
        <div>
          <h3>{place?.name} · {part.quantity} шт.</h3>
          <p className="hb-muted">{part.shelf||"Место хранения не указано"}</p>
        </div>
        <div className="hb-operations">
          {!place?.workshop&&<button className="hb-primary" disabled={offline||!part.quantity} onClick={()=>open("issue",part.id)}>{issue}</button>}
          {manager&&locationId===1&&<button className="hb-secondary" disabled={offline} onClick={()=>open("receive",part.id)}>Принять</button>}
          {manager&&<button className="hb-default" disabled={offline||!part.quantity} onClick={()=>open("transfer",part.id)}>Переместить</button>}
          {manager&&!!data?.shelfVersion&&<button className="hb-default" disabled={offline} onClick={()=>{open();edit(part)}}>Группа и ячейка</button>}
          {part.held>0&&<button className="hb-default" disabled={offline} onClick={()=>open("return",part.id)}>Вернуть прежнюю выдачу · {part.held} шт.</button>}
          {staff&&<StockDeletion manager={manager} offline={offline} part={part.id}
            finished={text=>{open();report(text)}}/>}
        </div>
        <Availability id={part.id}/>
        <div><h3>История детали</h3><Movements part={part.id}/></div>
      </StockPanel>}
      <div className="hb-list">
        {history?<Movements location={locationId}/>:<>
          <div className="hb-toolbar">
            <div className="hb-find">
              <CategoryFilter categories={[...new Set(data?.items.map(i=>i.category)||[])]} active={category} present={inStock} apply={(c,a)=>{group(c);onlyStock(a)}}/>
              <label className="hb-search"><Search size={18}/>
                <input type="search" aria-label="Поиск запчастей" placeholder="Товар, код, ячейка" value={search} onChange={e=>{find(e.target.value);report("")}} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur()}}/>
              </label>
              <StockScanner onCode={code=>{find(code);report("")}}/>
            </div>
            <select aria-label="Сортировка" className="hb-sort" value={sort} onChange={e=>arrange(e.target.value)}>
              <option value="latest">По умолчанию</option><option value="name">По названию</option>
              <option value="few">Сначала меньше</option><option value="many">Сначала больше</option>
            </select>
            {(category||inStock)&&<button className="hb-secondary" onClick={()=>{group("");onlyStock(false)}}>{[category,inStock?"В наличии":""].filter(Boolean).join(" · ")} ×</button>}
          </div>
          {data&&!items.length&&<p className="hb-empty">{query||category||inStock?"Ничего не найдено. Проверьте код или фильтры.":"Запчастей пока нет"}</p>}
          {!!items.length&&<div aria-hidden className="hb-part hb-caption"><span>Деталь</span><span>Группа</span><span>Место хранения</span><span>В наличии</span><span>Действия</span></div>}
          {items.map(i=><article key={i.id} className="hb-line hb-part">
            <button type="button" className="hb-key" onClick={e=>{anchor(e.currentTarget.getBoundingClientRect());inspect(i.id)}}>
              <PartPhoto part={i}/><span><b>{i.name}</b><small>{[codes(i),supplier(i)].filter(Boolean).join(" · ")}</small></span>
            </button>
            <span className="hb-group">{i.category||"Без группы"}</span>
            <span className="hb-shelf" data-empty={!i.shelf}>{i.shelf||"—"}</span>
            <span className="hb-n" data-state={i.quantity?"ok":"empty"}>{i.quantity} шт.{i.held>0&&<small>Выдано ранее · {i.held}</small>}</span>
            <div className="hb-actions">
              {!place?.workshop&&<button className="hb-secondary" disabled={offline||!i.quantity} onClick={()=>open("issue",i.id)}>{issue}</button>}
              {manager&&!!data?.shelfVersion&&<button className="hb-icon" title="Группа и ячейка" aria-label="Группа и ячейка" disabled={offline} onClick={()=>{open();edit(i)}}><Pencil size={16}/></button>}
              <button className="hb-icon" aria-label={"Открыть "+i.name} title="Все действия" onClick={e=>{anchor(e.currentTarget.getBoundingClientRect());inspect(i.id)}}><ChevronRight size={19}/></button>
            </div>
          </article>)}
        </>}
      </div>
    </section>
  );
}
