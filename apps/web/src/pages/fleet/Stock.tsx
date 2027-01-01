import { StockBoard, CategoryFilter } from "./StockBoard";
import { Workshop, useWorkshop, useStockJobs } from "./Workshop";
import { StockScanner } from "./StockScanner";
import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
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
const primary = btn + " bg-blue text-white";
const field =
  "block w-full min-w-0 min-h-12 rounded-xl border border-current/20 bg-surface px-3 text-base";
const endpoint = "/api/stock";

export function MechanicStock() {
  const logout = useLogout();
  return (
    <main className="min-h-dvh bg-surface-soft p-3 text-ink">
      <div className="mx-auto max-w-2xl">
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
    queryFn: () => api.get<{ shelfVersion?:number; groups?:string[]; items: Part[]; history: Move[]; locations: Location[]; origins: {part:number;origin:number;held:number}[]; suppliers: {id:string; name:string; hidden:boolean}[] }>(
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
  const items =
    data?.items.filter((i) =>
      (!category||i.category===category)&&(!inStock||i.quantity>0)&&[i.sku, i.name, i.shelf||"", i.description || "", ...(i.codes || [])].some((v) => v.toLowerCase().includes(query)),
    ) ?? [];
  const offline = isError || isPaused;
  const place = data?.locations.find(l=>l.id===locationId);
  const fromWorkshop = !manager && !!place?.workshop && kind === "return";
  const [origin, setOrigin] = useState(0);
  const sources = data?.origins?.filter(r=>r.part===selected) ?? [];
  const source = sources.find(r=>r.origin===origin) ?? sources[0];
  const limit = fromWorkshop ? Math.min(source?.held ?? 0,item?.quantity ?? 0) :
    kind === "issue" || kind === "transfer" ? item?.quantity : kind === "return" ? item?.held : 100000;
  function open(action?: Kind, id?: number) {
    setOrigin(0);edit(undefined);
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
      await api.post(endpoint+"/edit",{part:part.id,name:part.name,sku:part.sku,barcode:part.barcode,
        previous:{name:part.name,sku:part.sku},extra:{supplier:part.supplier_ref??null,
          version:part.detail_version,description:part.description??"",placement:placement(values,part)}});
      open();find("");group("");report("Сохранено · "+part.name);await refetch();
    } catch (e) {
      warn(e instanceof ApiError ? e.message : "Нет ответа. Обновите карточку и проверьте адрес.");
      void refetch();
    } finally {pending.current=false;wait(false);}
  }
  async function submit(form: HTMLFormElement) {
    if (!kind || pending.current || offline) return;
    const values = new FormData(form);
    const input = kind==="issue"?{
      location:locationId, lines:[{part:item?.id,amount:Number(amount)}],
      ...(values.get("recipient")?{recipient:Number(values.get("recipient"))}:{}),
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
              supplier: values.get("supplier") || null,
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
  return (
    <section className="space-y-2 py-2 text-sm [overflow-wrap:anywhere]">
      {!kind && !editing && data && <StockBoard key={me?.id} manager={manager} staff={staff} locations={data.locations} reload={()=>void refetch()} select={id=>{
        group("");onlyStock(true);find("");showHistory(false);setLocation(id);
        try{localStorage.setItem(locationKey,String(id))}catch{}
      }}/>}
      {data?.locations && (
        <label className="block max-w-lg font-semibold">
          Склад
          <select
            className={field}
            disabled={busy || !!kind || !!editing}
            value={locationId}
            onChange={(event) => {
              const next = Number(event.target.value);
              setLocation(next);group("");onlyStock(!!data.locations.find(l=>l.id===next)?.workshop);
              try { localStorage.setItem(locationKey, String(next)); } catch {}
              open();
            }}
          >
            {data.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      )}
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
      {!kind && !editing && <Workshop/>}
      {editing ? <form className="max-w-lg space-y-3 rounded-2xl bg-surface p-4 shadow-card-sm"
        onSubmit={e=>{e.preventDefault();void savePlacement(e.currentTarget,editing)}}>
        <h2 className="text-xl font-bold">{editing.name}</h2>
        {addressFields(editing)}
        {error && <p role="alert" className="text-red-600">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy||offline||!data?.shelfVersion}>Сохранить</button>
          <button className={btn} type="button" disabled={busy} onClick={()=>open()}>Отмена</button>
        </div>
      </form> : kind ? (
        <form
          className="max-w-lg space-y-3 rounded-2xl bg-surface p-4 shadow-card-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">
              {item?.name ?? "Новая деталь"}
            </h2>
            <button
              type="button"
              className={btn}
              disabled={busy}
              onClick={() => open()}
            >
              Отмена
            </button>
          </div>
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
            <p>{place?.name} → Мастерская</p>
            {staff&&<label className="block">Получатель
              <select name="recipient" className={field}>
                <option value="">Самостоятельно · {me?.name}</option>
                {workshop.data?.staff.map(p=><option key={p.id} value={p.id}>{p.name} · №{p.id}</option>)}
              </select>
            </label>}
            <label className="block">Назначение
              <select name="job" className={field}>
                <option value="">Без привязки к ремонту</option>
                {jobs.data?.map(j=><option key={j.id} value={j.id}>Ремонт №{j.id} · {j.name} {j.model}</option>)}
              </select>
            </label>
            <p className="text-sm">Фактический расход укажите в разделе «Мастерская и ремонты» после установки.</p>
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
              {[item.sku && "Арт. " + item.sku, item.barcode && "Штрихкод " + item.barcode].filter(Boolean).join(" · ")} · В наличии {item.quantity}{item.held>0&&" · прежняя выдача "+item.held}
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
                <label className="block">
                  Поставщик
                  <select name="supplier" className={field} defaultValue="">
                    <option value="">Не выбран</option>
                    {data?.suppliers?.filter(s => !s.hidden).map(s =>
                      <option key={s.id} value={s.id}>{s.name}</option>
                    )}
                  </select>
                </label>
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
              !Number.isInteger(+amount) ||
              +amount < 1 ||
              +amount > (limit ?? 0)
            }
          >
            {busy ? "Сохраняем…" : (!staff && kind==="issue"?"Взять в мастерскую":labels[kind]) + " " + amount + " шт."}
          </button>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h2
              className={
                manager && !history ? "sr-only" : "text-base font-bold"
              }
            >
              {history
                ? manager
                  ? "Журнал склада"
                  : "Мои операции"
                : "Запчасти"}
            </h2>
            <button
              className={btn + " text-blue"}
              onClick={() => {
                showHistory(!history);
                report("");
              }}
            >
              {history ? "К деталям" : manager ? "Журнал" : "Мои операции"}
            </button>
            {manager && ["localhost","crm-preview.104-128-128-96.sslip.io"].includes(window.location.hostname) &&
              <a className={btn+" inline-flex items-center text-blue"} href={"/stock-terminal/index.html?store="+locationId+"#desk"} target="_blank" rel="noopener noreferrer">Все разделы склада</a>}
            {!history && manager && locationId===1 && (
              <button
                className={primary}
                disabled={!data || offline}
                onClick={() => open("create")}
              >
                Добавить деталь
              </button>
            )}
          </div>
          {history ? (
            <div>
              {data?.history.map((m) => (
                <article key={m.id} className="border-b border-current/10 py-3">
                  <b>
                    {m.name} · {[m.sku && "Арт. " + m.sku, m.barcode && "Штрихкод " + m.barcode].filter(Boolean).join(" · ")} · {!m.other_location ? m.location :
                      ["doc_out","issue","transfer_out","workshop_out"].includes(m.kind)
                        ? m.location+" → "+m.other_location : m.other_location+" → "+m.location}
                  </b>
                  <p>
                    {
                      {
                        create: "Добавлено",
                        receive: "Приход",
                        transfer_in: "Перемещение на склад +",
                        doc_out:m.action==="repair_use"?"Установлено на скутер −":"Расход по документу −",doc_in:"Приход по документу +",
                        transfer_out: "Перемещение со склада −",
                        workshop_in: "В мастерскую +",
                        workshop_out: "Из мастерской −",
                        issue: "Выдача −",
                        return: "Возврат",
                      }[m.kind]
                    }{" "}
                    {m.amount} шт. · Остаток {m.balance}
                  </p>
                  <p className="text-muted">
                    {m.job && "Ремонт №"+m.job+" · "}{m.memo && m.memo+" · "}{m.document && "№ "+m.document+" · "}{m.employee}{m.receiver?" → "+m.receiver:""}{m.tested?" · тест":""} ·{" "}
                    {new Date(m.created_at).toLocaleString("ru-RU")}
                  </p>
                </article>
              ))}
              {!data?.history.length
                ? "Операций пока нет"
                : "Последние 100 операций"}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2"><CategoryFilter categories={[...new Set(data?.items.map(i=>i.category)||[])]} active={category} present={inStock} apply={(c,a)=>{group(c);onlyStock(a)}}/>
              <input
                type="search"
                aria-label="Поиск запчастей"
                placeholder="Товар, код, ячейка"
                className={field}
                value={search}
                onChange={(e) => {
                  find(e.target.value);
                  report("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
              <StockScanner
                onCode={(code) => {
                  find(code);
                  report("");
                }}
              />
              </div>
              {(category||inStock)&&<button className={btn+" bg-surface-soft text-blue"} onClick={()=>{group("");onlyStock(false)}}>{[category,inStock?"В наличии":""].filter(Boolean).join(" · ")} ×</button>}
              {data && !items.length && (
                <p>
                  {query||category||inStock
                    ? "Ничего не найдено. Проверьте код."
                    : "Запчастей пока нет"}
                </p>
              )}
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {items.map((i) => (
                  <article
                    key={i.id}
                    className="min-w-0 rounded-2xl bg-surface p-4 shadow-card-sm"
                  >
                    <h3 className="text-base font-bold">{i.name}</h3>
                    <p className="text-muted">{[i.sku && "Арт. " + i.sku, i.barcode && "Штрихкод " + i.barcode].filter(Boolean).join(" · ")}</p>
                    {i.has_photo && (
                      <img crossOrigin="use-credentials" alt="Фото товара" loading="lazy" className="my-2 max-h-44 w-full rounded-lg object-contain"
                        src={(import.meta.env.VITE_API_URL?.replace(/\/$/, "") ?? "http://localhost:4000") +
                          endpoint + "/photo/" + i.id + "?v=" + i.detail_version} />
                    )}
                    {i.shelf && <p className="my-1 break-words text-sm font-medium text-blue">{i.shelf}</p>}
                    {i.description && <p className="whitespace-pre-wrap">{i.description}</p>}
                    {manager && i.supplier_ref && <p>Поставщик · {data?.suppliers?.find(s => s.id === i.supplier_ref)?.name}</p>}
                    <p className="my-2">
                      В наличии <b>{i.quantity} шт.</b>{i.held>0&&" · прежняя выдача "+i.held}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {manager && <button className={btn+" text-blue"} disabled={offline || !i.quantity}
                        onClick={()=>open("transfer",i.id)}>Переместить</button>}
                      {!place?.workshop && <button
                        className={primary}
                        disabled={offline || !i.quantity}
                        onClick={() => open("issue", i.id)}
                      >
                        {staff?"Выдать в мастерскую":"Взять в мастерскую"}
                      </button>}
                      {i.held>0&&<button
                        className={btn + " text-blue"}
                        disabled={offline || !i.held}
                        onClick={() => open("return", i.id)}
                      >
                        Вернуть прежнюю выдачу
                      </button>}
                      {manager && !!data?.shelfVersion && <button className={btn} disabled={offline}
                        onClick={()=>{open();edit(i);window.scrollTo(0,0)}}>Группа и ячейка</button>}
                      {manager && locationId===1 && (
                        <button
                          className={btn}
                          disabled={offline}
                          onClick={() => open("receive", i.id)}
                        >
                          Принять
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
