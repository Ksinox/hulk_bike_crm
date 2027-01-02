import { useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Minus, PackageOpen, Plus, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { guessPartModel } from "../service/partModels";
import { StockPriceList, type Rate, type RateKind, type RateFilter } from "./StockPriceList";
import type { ApiPriceGroup } from "@/lib/api/price-list";
import { StockPanel } from "./StockPanel";
import { RequestHistory, usePartRequests } from "./PartRequests";
import "./repairDetail.css";

type Repair = {
  source: "fleet" | "service";
  id: string;
  number: string;
  vehicle: string;
  employee: string | null;
};
type Supply = { id: number; name: string; sku: string; quantity: number; codes: string[]; shelf: string };
type Work = { id: string; name: string; qty: number; price: number | null };
type Part = { part: number; name: string; amount: number };
type Issue = { movement: string; revision: string };
type Pending = Issue & Part;
type Choice = Issue & {
  part: number;
  name: string;
  sku: string | null;
  quantity: number;
  free: number;
  origin: string;
  assigned: boolean;
};
type Details = {
  works: Work[];
  pending: Pending[];
  installed: Part[];
  waiting: Part[];
  choices: Choice[];
  mode: "own" | "staff" | "approval";
  canUse: boolean;
  canPrice: boolean;
};
type Bill = {
  items: (Work & { kind: "part" | "work" })[];
  totals: { parts: number; discount: number; paid: number; left: number; overpaid: number };
};
type Picker =
  | { kind: "supply"; supply?: Supply }
  | { kind: "rates"; rate?: Rate }
  | { kind: "part"; choice?: Choice; mode: Details["mode"] }
  | { kind: "approve" | "reject"; line: Pending };

const rub = (value: number) => value.toLocaleString("ru-RU") + " ₽";
const count = (value: number) => value.toLocaleString("ru-RU") + " шт.";
const sameIssue = (a: Issue, b: Issue) => a.movement === b.movement && a.revision === b.revision;

function Lines({ rows }: { rows: Work[] }) {
  return rows.map(line => <div className="hb-repair-line" key={line.id}>
    <div>{line.name}
      {line.price != null && line.qty > 1 && <small>{line.qty} × {rub(line.price)}</small>}
    </div>
    <strong>{line.price == null ? "× " + line.qty : rub(line.price * line.qty)}</strong>
  </div>);
}

function Parts({ rows, empty }: { rows: Part[]; empty: string }) {
  if (!rows.length) return <p className="hb-muted">{empty}</p>;
  return rows.map(item => <div className="hb-repair-line" key={item.part}>
    <span>{item.name}</span><strong>{count(item.amount)}</strong>
  </div>);
}

function BillSummary({ bill }: { bill: Bill }) {
  const { totals } = bill;
  const items = bill.items.filter(i => i.kind === "part");
  return <div className="hb-repair-bill">
    {items.length > 0 && <div className="hb-invoice-parts">
      <b>Запчасти в счёте</b>
      <Lines rows={items}/>
    </div>}
    {totals.discount > 0 && <div className="hb-repair-line">Скидка<span>−{rub(totals.discount)}</span></div>}
    {totals.paid > 0 && <div className="hb-repair-line">Оплачено<span>{rub(totals.paid)}</span></div>}
    <div className="hb-repair-line">
      {totals.overpaid > 0 ? "Переплата" : "Осталось оплатить"}
      <strong>{rub(totals.overpaid || totals.left)}</strong>
    </div>
  </div>;
}

function Amount({ value, max, change }: { value: string; max: number; change: (n: string) => void }) {
  const qty = Number(value);
  return <div className="hb-repair-amount">
    <span>Количество</span>
    <div>
      <button className="hb-icon" type="button" aria-label="Уменьшить количество"
        disabled={qty <= 1} onClick={() => change(String(Math.max(1, Math.ceil(qty) - 1)))}><Minus size={17}/></button>
      <input type="number" aria-label="Количество" min={1} max={max} required inputMode="numeric"
        value={value} onChange={e => change(e.target.value)}/>
      <button className="hb-icon" type="button" aria-label="Увеличить количество"
        disabled={qty >= max} onClick={() => change(String(Math.min(max, Math.floor(qty) + 1)))}><Plus size={17}/></button>
    </div>
  </div>;
}

export function RepairDetail({ source, id, number, vehicle, employee }: Repair) {
  const me = useMe().data;
  const client = useQueryClient();
  const director = me?.role === "director" || me?.role === "creator";
  const mechanic = me?.role === "mechanic";
  const assigned = !!employee;
  const canRequest = mechanic && assigned && Number(employee) === Number(me?.id);
  const service = source === "service";
  const taskUrl = "/api/stock/tasks/" + source + "/" + id;
  const orderUrl = "/api/service-orders/" + id;
  const [picker, setPicker] = useState<Picker>();
  const [search, find] = useState("");
  const [amount, change] = useState("1");
  const [origin, from] = useState<DOMRect>();
  const results = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ top: number; row: string } | null>(null);
  const scope = [me?.id, me?.role];
  const requesting = picker?.kind === "supply";
  const stock = useQuery({
    queryKey: ["stock", ...scope, 1],
    queryFn: () => api.get<{ items: Supply[] }>("/api/stock?location=1"),
    enabled: canRequest && requesting, retry: false, refetchInterval: 2500,
  });
  const requests = usePartRequests(assigned);
  const related = requests.data?.items.filter(item => item.source === source && String(item.task) === String(id)) ?? [];
  const waiting = new Set(related.filter(r => r.status === "waiting").map(r => Number(r.part)));
  const detail = useQuery({
    queryKey: ["stock-repair", ...scope, source, id, assigned],
    queryFn: () => api.get<Details>(taskUrl + "/detail"), refetchInterval: 2500, refetchOnMount: 'always', retry: false,
  });
  const data = detail.data;
  const order = useQuery({
    queryKey: ["stock-bill", ...scope, id],
    enabled: service && !!data?.canPrice,
    queryFn: () => api.get<{ order: Bill }>(orderUrl), refetchInterval: 2500, refetchOnMount: 'always', retry: false,
  });
  const [priceKind, switchPrice] = useState<RateKind>("work");
  const [filters, setFilters] = useState<Record<RateKind, RateFilter>>({
    work: { query: "", zone: null }, part: { query: "", zone: null, model: guessPartModel(vehicle) },
  });
  const billedPart = service && priceKind === "part";
  const priceSource = billedPart ? "part" : "service";
  const prices = useQuery({
    queryKey: ["stock-work-rates", ...scope, priceSource],
    enabled: !!data?.canPrice && picker?.kind === "rates",
    queryFn: () => api.get<{ groups: ApiPriceGroup[] }>("/api/price-list?kind=" + priceSource),
    retry: false,
  });
  const saving = useRef(false);
  const mutation = useMutation({
    mutationFn: (post: () => Promise<unknown>) => post(),
    retry: false,
    onSettled: async (_, error) => {
      await Promise.all(["stock-requests", "stock-repair", "stock-bill", "stock-workshop", "stock-tasks", "stock", "hb-movements", "hb-availability"]
        .map(key => client.invalidateQueries({ queryKey: [key] })));
      saving.current = false;
      if (!error) setPicker(undefined);
    },
  });
  const busy = mutation.isPending;
  const rate = picker?.kind === "rates" ? picker.rate : undefined;
  const choice = picker?.kind === "part" ? picker.choice : undefined;
  const decision = picker && "line" in picker ? picker.line : undefined;
  const supply = picker?.kind === "supply" ? picker.supply : undefined;
  const selected = choice ?? rate ?? decision ?? supply;
  const approval = mechanic && data?.mode === "approval";
  const qty = Number(amount);
  const issued = supply ?? choice;
  const max = issued ? Math.min(issued.quantity, 100000) : (service ? 999 : 99);
  const valid = Number.isInteger(qty) && qty > 0 && qty <= max;
  const query = search.trim().toLowerCase();
  const supplies = requesting ? stock.data?.items.filter(s => s.quantity > 0 &&
    [s.name, s.sku, s.shelf, ...(s.codes ?? [])].join(" ").toLowerCase().includes(query)) ?? [] : [];
  const parts = data?.choices.filter(c => [c.name, c.sku, c.origin].join(" ").toLowerCase().includes(query)) ?? [];
  // A refresh may reassign an issue while the user is deciding. Never substitute another issue or a newer revision.
  const outdated = detail.isError
    || (requesting && (!canRequest || stock.isError || requests.isError))
    || (supply && (waiting.has(Number(supply.id)) || !stock.data?.items.some(i => i.id === supply.id && i.quantity === supply.quantity)))
    || (picker?.kind === "part" && (!data?.canUse || data.mode !== picker.mode))
    || (picker?.kind === "rates" && (!data?.canPrice || prices.isError))
    || (choice && !data?.choices.some(c => sameIssue(c, choice) && c.quantity === choice.quantity && c.free === choice.free && c.assigned === choice.assigned))
    || (rate && !prices.data?.groups.some(group => group.items.some(r => r.id === rate.id && r.name === rate.name && r.priceA === rate.priceA)))
    || (decision && !data?.pending.some(c => sameIssue(c, decision)));
  useLayoutEffect(() => {
    const saved = anchor.current;
    const body = results.current?.closest(".hb-panel-body");
    if (selected || !saved || !body) return;
    body.scrollTop = saved.top;
    results.current?.querySelector<HTMLButtonElement>('[data-row="' + saved.row + '"]')?.focus({ preventScroll: true });
    anchor.current = null;
  }, [selected]);

  function start(next: Picker, button: HTMLButtonElement) {
    mutation.reset();
    anchor.current = null;
    if (next.kind === "rates") {
      switchPrice("work");
      setFilters({ work: { query: "", zone: null }, part: { query: "", zone: null, model: guessPartModel(vehicle) } });
    }
    from(button.getBoundingClientRect());
    find("");
    setPicker(next);
  }
  function select(next: Picker, button: HTMLButtonElement) {
    anchor.current = { top: button.closest(".hb-panel-body")?.scrollTop ?? 0, row: button.dataset.row! };
    change("1");
    setPicker(next);
  }
  function save() {
    if (!picker || !selected || saving.current || outdated || (!decision && !valid)) return;
    const token = crypto.randomUUID();
    saving.current = true;
    if (supply) {
      mutation.mutate(() => api.post("/api/stock/part-requests", {
        source, task: Number(id), part: Number(supply.id), amount: qty, token,
      }));
    } else if (rate) {
      mutation.mutate(() => service
        ? api.post(orderUrl + "/items", { kind: billedPart ? "part" : "work", priceItemId: rate.id, name: rate.name, qty })
        : api.post(taskUrl + "/work", { token, priceId: rate.id, qty }));
    } else if (choice || decision) {
      const { movement, revision } = (choice ?? decision)!;
      mutation.mutate(() => api.post("/api/stock/workshop/action", {
        token, movement, revision, amount: decision?.amount ?? qty,
        action: decision ? picker.kind : "use",
        ...(decision ? {} : service ? { service: Number(id) } : { job: Number(id) }),
      }));
    }
  }

  if (!data || !detail.isFetchedAfterMount) return detail.isError ? <div role="alert">Не удалось загрузить ремонт. <button className="hb-default"
    onClick={() => detail.refetch()}>Повторить</button></div> : <p role="status">Загружаем ремонт…</p>;
  const pricing = picker?.kind === "rates";
  const rejecting = picker?.kind === "reject";
  const title = requesting ? (supply ? "Запрос детали" : "Запрос со склада") : decision ? (rejecting ? "Отклонить расход?" : "Подтвердить расход?") :
    selected ? (pricing ? (billedPart ? "Запчасть в счёт" : "Добавить работу") : "Установка детали") :
    pricing ? (service ? "Добавить из прайса" : "Работы из прайса") : "Детали в мастерской";
  const submit = requesting ? "Отправить запрос" : decision ? (rejecting ? "Отклонить" : "Подтвердить расход") :
    pricing ? (service ? "Добавить в заказ" : "Добавить работу") : approval ? "Отправить на согласование" : "Подтвердить установку";
  return <div className="hb-repair">
    {detail.isError && <p role="alert">Данные могли измениться. <button className="hb-default"
      onClick={() => detail.refetch()}>Обновить ремонт</button></p>}
    <section>
      <div className="hb-repair-bar">
        <h3>Работы</h3>
        {data.canPrice && <button className="hb-repair-add" disabled={busy || detail.isError}
          onClick={e => start({ kind: "rates" }, e.currentTarget)}><Plus size={17}/>Добавить из прайса</button>}
      </div>
      {!data.works.length && <p className="hb-muted">Работы ещё не добавлены.</p>}
      <Lines rows={data.works}/>
      {service && data.canPrice && (order.isError ? <p role="alert">Не удалось обновить счёт. <button
        className="hb-default" onClick={() => order.refetch()}>Повторить</button></p> :
        order.data && order.isFetchedAfterMount && <BillSummary bill={order.data.order}/>)}
    </section>
    <section>
      <div className="hb-repair-bar">
        <h3>В мастерской</h3>
        {canRequest && <button className="hb-repair-add" disabled={busy || detail.isError || requests.isError || !requests.data}
          onClick={e => start({ kind: "supply" }, e.currentTarget)}><PackageOpen size={16}/>Запросить со склада</button>}
      </div>
      {assigned && (requests.isError ? <p role="alert">Не удалось проверить запросы. <button className="hb-default"
        onClick={() => requests.refetch()}>Повторить</button></p> : <RequestHistory items={related}/>)}
      {(data.waiting.length > 0 || !waiting.size) &&
        <Parts rows={data.waiting} empty="Нет деталей, ожидающих установки."/>}
    </section>
    {data.pending.length > 0 && <section>
      <h3>На согласовании у директора</h3>
      {data.pending.map(line => <div key={line.movement}>
        <div className="hb-repair-line"><span>{line.name}</span><strong>{count(line.amount)}</strong></div>
        {director && <div className="hb-repair-bar">
          <button className="hb-secondary" disabled={busy || detail.isError}
            onClick={e => start({ kind: "approve", line }, e.currentTarget)}><Check size={17}/>Подтвердить расход</button>
          <button className="hb-default" disabled={busy || detail.isError}
            onClick={e => start({ kind: "reject", line }, e.currentTarget)}><X size={17}/>Отклонить</button>
        </div>}
      </div>)}
    </section>}
    <section>
      <h3>Установлено</h3>
      <Parts rows={data.installed} empty="Расход ещё не подтверждён."/>
    </section>
    {data.canUse && assigned ? <div className="hb-repair-action">
      <button className="hb-primary" disabled={busy || detail.isError}
        onClick={e => start({ kind: "part", mode: data.mode }, e.currentTarget)}><Plus size={18}/>Выбрать деталь в мастерской</button>
      {!waiting.size && !data.installed.length && !data.waiting.length && !data.pending.length &&
        <p className="hb-muted">Детали можно выбрать позже. Ремонт останется в работе.</p>}
    </div> : <p className="hb-muted">{assigned ? "Расход подтверждает директор или администратор." :
      "Детали можно добавить, когда механик возьмёт заявку."}</p>}

    {picker && <StockPanel title={title} busy={busy} origin={origin} close={() => setPicker(undefined)}
      back={selected && !decision ? () => {
        mutation.reset();
        setPicker(requesting ? { kind: "supply" } : pricing ? { kind: "rates" } : { kind: "part", mode: data.mode });
      } : undefined}>
      {selected ? <form className="hb-form hb-repair-confirm" onSubmit={e => { e.preventDefault(); save(); }}>
        <p className="hb-muted">{vehicle} · {service ? "Обслуживание" : "Ремонт"} №{number}</p>
        <div>
          <h3>{selected.name}</h3>
          {rate?.priceA != null && <p>{rub(rate.priceA)} {billedPart ? "за штуку" : "за работу"}</p>}
          {supply && <p className="hb-muted">{supply.sku && supply.sku + " · "}На основном складе · {count(supply.quantity)}</p>}
          {choice && <>
            <p className="hb-muted">{choice.sku && choice.sku + " · "}Свободно в мастерской · {count(choice.free)}</p>
            <p>Доступно по выдаче №{choice.movement} · {count(choice.quantity)}</p>
          </>}
          {decision && <p>{count(decision.amount)} · выдача №{decision.movement}</p>}
        </div>
        {!decision && <Amount value={amount} max={max} change={change}/>}
        {!decision && !valid && <p role="alert">Введите целое число от 1 до {max}.</p>}
        {rate?.priceA != null && valid && <div className="hb-repair-line">{billedPart ? "Стоимость запчастей" : "Стоимость работ"}<strong>{rub(rate.priceA * qty)}</strong></div>}
        <p className="hb-muted">{supply ? "После подтверждения склад передаст детали в мастерскую. Установку нужно отметить отдельно." : rate ? billedPart ? "Запчасть войдёт в счёт. Выдачу и установку оформляйте отдельно." : (service ? "Работа войдёт в счёт. Остатки деталей не изменятся." :
          "Работа войдёт в план ремонта парка. Клиенту ничего не начислится.") :
          rejecting ? "Детали останутся в мастерской." : !decision && approval ?
          "Детали спишутся после подтверждения директора." :
          "Детали спишутся со склада мастерской." + (service ? " Сумма счёта не изменится." : "")}</p>
        {outdated && !busy ? <p role="alert">Данные изменились. Закройте окно и проверьте ремонт.</p> :
          mutation.isError && <p role="alert">{mutation.error.message || "Не удалось сохранить. Проверьте ремонт."}</p>}
        <button type="submit" className="hb-primary" disabled={busy || outdated || (!decision && !valid)}>
          {rejecting ? <X size={18}/> : <Check size={18}/>}{busy ? "Сохраняем…" : submit}
        </button>
      </form> : pricing ? <div ref={results} className="hb-price-browser">
        <StockPriceList service={service} kind={priceKind} switchTo={switchPrice}
          filter={filters[priceKind]} filterBy={filter => setFilters(prev => ({ ...prev, [priceKind]: filter }))}
          groups={prices.data?.groups ?? []} loading={prices.isPending} error={prices.isError}
          retry={() => prices.refetch()} returning={!!anchor.current}
          onPick={(item, button) => select({ kind: "rates", rate: item }, button)}/>
      </div> : <>
        <label className="hb-search hb-sticky"><Search size={18}/>
          <input type="search" aria-label="Поиск детали"
            placeholder={requesting ? "Деталь, артикул или ячейка" : "Деталь, артикул или склад"}
            value={search} onChange={e => find(e.target.value)}/>
        </label>
        <div className="hb-repair-options" ref={results}>
          {requesting ? stock.isError || requests.isError ? <p role="alert">Не удалось проверить наличие.
            <button className="hb-default" onClick={() => { stock.refetch(); requests.refetch(); }}>Повторить</button></p> :
            stock.isPending ? <p role="status">Загружаем основной склад…</p> :
            supplies.length ? supplies.map(item => <button key={item.id} className="hb-request" data-row={item.id}
              disabled={waiting.has(Number(item.id))}
              onClick={e => select({ kind: "supply", supply: item }, e.currentTarget)}>
              <span><b>{item.name}</b>
                <small>{[item.sku, item.shelf].filter(Boolean).join(" · ")}</small>
                {waiting.has(Number(item.id)) && <small>Уже запрошено</small>}
              </span><strong>{count(item.quantity)}</strong><ChevronRight size={17}/>
            </button>) : <p className="hb-muted">{query ? "Нет таких деталей в наличии." : "На основном складе пока нет деталей."}</p>
          : parts.length ? parts.map(c => <button key={c.movement} className="hb-request" data-row={c.movement}
            onClick={e => select({ kind: "part", choice: c, mode: data.mode }, e.currentTarget)}>
            <span><b>{c.name}</b>
              <small>{[c.sku, c.assigned ? "Для этого ремонта" : c.origin].filter(Boolean).join(" · ")}</small>
              <small>Выдача №{c.movement}</small>
            </span>
            <strong>{count(c.quantity)}</strong><ChevronRight size={17}/>
          </button>) : <p className="hb-muted">{query ? "Детали не найдены." :
            "Нет доступных деталей. Выдайте детали в мастерскую со склада или вернитесь к ремонту позже."}</p>}
        </div>
      </>}
    </StockPanel>}
  </div>;
}
