import { useRef, useState } from "react";
import { Check, ChevronRight, Pencil, Plus, Search, Truck } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Switch } from "@/components/ui/switch";
import { api, ApiError } from "@/lib/api";
import { StockPanel } from "./StockPanel";
import {
  matchesPart, supplierEdit, supplierName, supplierOptions, supplierRows,
  type Supplier, type SupplierPart,
} from "./supplierDirectory";

type Catalog = { suppliers: Supplier[]; offline: boolean };

function useSave() {
  const cache = useQueryClient();
  const lock = useRef(false);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  async function save<T>(operation: () => Promise<T>, done: (value: T) => void) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    warn("");
    try {
      const result = await operation();
      await cache.invalidateQueries({queryKey: ["stock"]});
      done(result);
    } catch (e) {
      warn(e instanceof ApiError ? e.message : "Нет ответа. Обновите список перед повтором.");
      if (e instanceof ApiError && e.status === 409) void cache.invalidateQueries({queryKey: ["stock"]});
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return {busy, error, save, reset: () => warn("")};
}

function SupplierEditor({initial, offline, close, done}: {
  initial?: Supplier;
  offline: boolean;
  close: () => void;
  done: (supplier: Supplier) => void;
}) {
  const [value, change] = useState(initial?.name ?? "");
  const [hidden, hide] = useState(initial?.hidden ?? false);
  const {busy, error, save} = useSave();
  const name = supplierName(value);
  const valid = !busy && !offline && !!name && name.length <= 120
    && (initial?.name !== name || initial.hidden !== hidden);
  return <StockPanel title={initial ? "Изменить поставщика" : "Новый поставщик"}
    busy={busy} close={close} back={close}>
    <form className="hb-form" onSubmit={event => {
      event.preventDefault();
      event.stopPropagation();
      if (!valid) return;
      const body = initial ? {id: initial.id, version: initial.version, name, hidden} : {name};
      void save(() => api.post<Supplier>("/api/stock/suppliers", body), done);
    }}>
      <label>Название поставщика
        <input required maxLength={120} value={value} onChange={event => change(event.target.value)}
          disabled={busy} className="min-h-12 px-3 text-base" placeholder="Например, Планета Мото"/>
      </label>
      {initial && <label className="hb-vendor-visibility">
        <span><b>Показывать при выборе</b><small>Если выключить, прежние связи с товарами сохранятся.</small></span>
        <Switch checked={!hidden} disabled={busy} onChange={visible => hide(!visible)} label="Показывать при выборе"/>
      </label>}
      {(error || offline) && <p role="alert" className="text-red-600">{error || "Нет связи со складом"}</p>}
      <button className="hb-primary" disabled={!valid}>
        {initial ? <Check size={18}/> : <Plus size={18}/>}
        {busy ? "Сохраняем…" : initial ? "Сохранить" : "Добавить поставщика"}
      </button>
    </form>
  </StockPanel>;
}

export function SupplierField({suppliers, current, offline, field}: Catalog & {
  current?: string | null;
  field: string;
}) {
  const [selected, select] = useState(current ?? "");
  const [creating, create] = useState(false);
  const choices = supplierOptions(suppliers, current);
  const missing = selected && !choices.some(s => s.id === selected);
  return <div>
    <div className="hb-vendor-field">
      <label className="min-w-0 flex-1">Поставщик
        <select name="supplier" className={field} value={selected} onChange={event => select(event.target.value)}>
          <option value="">Не выбран</option>
          {missing && <option value={selected}>Недоступен</option>}
          {choices.map(s => <option key={s.id} value={s.id}>{s.name}{s.hidden ? " · скрыт" : ""}</option>)}
        </select>
      </label>
      <button type="button" className="hb-secondary" disabled={offline} aria-label="Добавить поставщика"
        title="Добавить поставщика" onClick={() => create(true)}><Plus size={19}/></button>
    </div>
    {missing && <p role="alert">Поставщик недоступен. Проверьте выбор.</p>}
    {creating && <SupplierEditor offline={offline} close={() => create(false)}
      done={supplier => {select(supplier.id); create(false)}}/>}
  </div>;
}

function PartLine({part, supplier, onClick}: {
  part: SupplierPart; supplier?: string; onClick: () => void;
}) {
  return <button type="button" className="hb-request" onClick={onClick}>
    <span><b>{part.name}</b>
      <small>{[part.sku || part.barcode, supplier].filter(Boolean).join(" · ")}</small>
    </span>
    <ChevronRight size={18}/>
  </button>;
}

function SearchField({value, change, label}: {
  value: string; change: (value: string) => void; label: string;
}) {
  return <label className="hb-search hb-sticky"><Search size={18}/>
    <input type="search" aria-label={label} placeholder={label}
      value={value} onChange={event => change(event.target.value)}/>
  </label>;
}

export function Suppliers({suppliers, items, offline}: Catalog & {items: SupplierPart[]}) {
  const [screen, show] = useState<"closed" | "list" | "supplier" | "pick">("closed");
  const [editor, edit] = useState<{initial?: Supplier}>();
  const [id, choose] = useState<string>();
  const [query, search] = useState("");
  const [partQuery, filter] = useState("");
  const [hidden, hide] = useState(false);
  const [confirm, setConfirmation] = useState<{part: SupplierPart; unlink: boolean}>();
  const {busy, error, save, reset} = useSave();
  const [message, report] = useState("");

  function ask(value:typeof confirm){reset();setConfirmation(value)}

  function change(next: typeof screen) {
    show(next);
    filter("");
    report("");
  }

  function detail(s: Supplier) {
    choose(s.id);
    hide(s.hidden);
    change("supplier");
  }

  const selected = suppliers.find(s => s.id === id);
  const title = screen === "list" ? "Поставщики" : screen === "pick" ? "Привязать товар" : selected?.name ?? "Поставщик";
  const linked = items.filter(item => item.supplier_ref === id);
  const owner = (part: SupplierPart) => suppliers.find(s => s.id === part.supplier_ref)?.name;
  const rows = screen === "list" ? supplierRows(suppliers, items, hidden, query) : [];
  const matches = screen === "pick" ? items.filter(p => p.supplier_ref !== id && matchesPart(p, partQuery)) : [];
  const counts = [suppliers.filter(s => !s.hidden).length, suppliers.filter(s => s.hidden).length];
  return <>
    <button type="button" className="hb-default" onClick={() => {search("");hide(false);change("list")}}>
      <Truck size={18}/>Поставщики
    </button>
    {screen !== "closed" && <StockPanel title={title} busy={busy} close={() => change("closed")}
      back={screen === "list" ? undefined : () => change(screen === "pick" ? "supplier" : "list")}>
      {screen === "list" ? <>
        <div className="hb-tabs" data-parts={hidden}>
          {["Активные", "Скрытые"].map((name, i) => <button key={name} type="button"
            aria-pressed={hidden === !!i} onClick={() => hide(!!i)}>{name} · {counts[i]}</button>)}
        </div>
        <SearchField value={query} change={search} label="Поставщик, товар или код"/>
        <div>
          {rows.map(({supplier, items}) => <button type="button" key={supplier.id} className="hb-request"
            onClick={() => detail(supplier)}>
            <span><b>{supplier.name}</b>
              <small>{items.length ? "Товаров в каталоге · " + items.length : "Нет привязанных товаров"}</small>
            </span>
            <ChevronRight size={18}/>
          </button>)}
          {!rows.length && <p className="hb-muted text-center">{query ? "Совпадений нет" :
            hidden ? "Скрытых поставщиков нет" : "Добавьте первого поставщика"}</p>}
        </div>
        <button type="button" className="hb-primary hb-vendor-add" disabled={offline} onClick={() => edit({})}>
          <Plus size={18}/>Добавить поставщика
        </button>
      </> : !selected ? <p role="alert">Поставщик недоступен. Вернитесь к списку.</p> :
      screen === "supplier" ? <>
        <div className="hb-vendor-field">
          <button type="button" className="hb-default" disabled={offline}
            onClick={() => edit({initial: selected})}><Pencil size={16}/>Изменить</button>
          {!selected.hidden && <button className="hb-primary" type="button" disabled={offline} onClick={() => change("pick")}>
            <Plus size={17}/>Привязать товар
          </button>}
        </div>
        {selected.hidden && <p className="hb-muted">Поставщик скрыт. Чтобы привязать новый товар, включите показ при выборе.</p>}
        {message && <p role="status" className="hb-muted">{message}</p>}
        <div>
          <h3>Товары · {linked.length}</h3>
          {!linked.length && <p className="hb-muted mt-2">Нет привязанных товаров</p>}
          {linked.map(part => <div key={part.id} className="hb-vendor-link">
            <span><b>{part.name}</b><small>{part.sku || part.barcode}</small></span>
            <button type="button" className="hb-default" disabled={offline} onClick={() => ask({part, unlink: true})}>
              Отвязать
            </button>
          </div>)}
        </div>
      </> : <>
        <p className="hb-muted">Поставщик · {selected.name}</p>
        <SearchField value={partQuery} change={filter} label="Название, артикул или штрихкод"/>
        <div>
          {matches.map(part => <PartLine key={part.id} part={part}
            supplier={owner(part)} onClick={() => ask({part, unlink: false})}/>)}
          {!matches.length && <p className="hb-muted">{partQuery ? "Товар не найден" : "Все товары уже привязаны"}</p>}
        </div>
      </>}
      {offline && <p role="alert">Нет связи со складом</p>}
    </StockPanel>}
    {editor && <SupplierEditor initial={editor.initial} offline={offline} close={() => edit(undefined)}
      done={supplier => {edit(undefined);search("");detail(supplier)}}/>}
    {confirm && selected && <StockPanel title={confirm.unlink ? "Отвязать товар" :
        confirm.part.supplier_ref ? "Сменить поставщика" : "Привязать товар"}
      busy={busy} close={() => ask(undefined)}>
      <div>
        <h3>{confirm.part.name}</h3>
        <p className="hb-muted">{confirm.part.sku || confirm.part.barcode}</p>
      </div>
      <p>{confirm.unlink ? "У товара больше не будет поставщика «" + selected.name + "»." :
        confirm.part.supplier_ref ? "Поставщик «" + (owner(confirm.part) ?? "Недоступен") + "» сменится на «" + selected.name + "»." :
        "Поставщиком станет «" + selected.name + "»."} Изменение действует на всех складах.</p>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <button type="button" className="hb-primary" disabled={busy || offline || (!confirm.unlink && selected.hidden)}
        onClick={() => void save(() => api.post("/api/stock/edit",
          supplierEdit(confirm.part, confirm.unlink ? null : selected.id)), () => {
          ask(undefined);
          change("supplier");
          report(confirm.unlink ? "Товар отвязан" : "Товар привязан");
        })}>
        <Check size={18}/>{busy ? "Сохраняем…" : "Подтвердить"}
      </button>
    </StockPanel>}
  </>;
}
