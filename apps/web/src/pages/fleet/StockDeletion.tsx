import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ChevronRight, Package, RotateCcw, Search, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { StockPanel } from "./StockPanel";
import { deletionPayload, type Deletion, type DeletionAction } from "./stockDeletionLogic";
import "./stockDeletion.css";

const endpoint = "/api/stock/deletions";
const status = {
  waiting: "На рассмотрении",
  deleted: "Удалено",
  active: "В каталоге",
};
const result = {
  request: "Запрос отправлен директору",
  reject: "Запрос отклонён",
  delete: "Товар удалён",
  restore: "Товар восстановлен",
};
function date(value: string | null) {
  return value ? new Date(value).toLocaleString("ru-RU", {dateStyle: "short", timeStyle: "short"}) : "";
}

function Picture({row}: {row: Deletion}) {
  const [failed, fail] = useState(false);
  const base = import.meta.env.VITE_API_URL?.replace(/\/$/, "") ?? "http://localhost:4000";
  return <span className="hb-thumb">
    {row.has_photo && !failed ? <img alt={row.name} crossOrigin="use-credentials"
      src={base + "/api/stock/photo/" + row.part + "?v=" + encodeURIComponent(row.revision)}
      loading="lazy" onError={() => fail(true)}/> : <Package size={23}/>}
  </span>;
}

function Summary({row}: {row: Deletion}) {
  const balances = row.balances.filter(balance => balance.quantity > 0);
  return <>
    <div className="hb-del-product">
      <Picture row={row}/>
      <div>
        <h3>{row.name}</h3>
        {row.sku && <p className="hb-muted">Арт. {row.sku}</p>}
        {row.status !== "active" && <small>{status[row.status]}</small>}
      </div>
    </div>
    <div>
      <div className="hb-del-total">
        <span>{row.status === "deleted" ? "На момент удаления" : "Всего на складах"}</span>
        <b>{row.total} шт.</b>
      </div>
      {balances.map(b => <div key={b.id} className="hb-amount">
        <span>{b.name}</span><b>{b.quantity} шт.</b>
      </div>)}
    </div>
    {row.reason && <div>
      <b>Причина удаления</b>
      <p className="mt-1 whitespace-pre-wrap">{row.reason}</p>
      <small>{[row.author, date(row.created)].filter(Boolean).join(" · ")}</small>
    </div>}
  </>;
}

type Access = {manager: boolean; offline: boolean};
type Details = Access & {
  row: Deletion; close: () => void; back: () => void;
  done: (action: DeletionAction, row: Deletion) => void;
};

function Review({row, manager, offline, close, back, done}: Details) {
  const [reason, typeReason] = useState("");
  const [action, confirm] = useState<DeletionAction>();
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  const [armed, arm] = useState(false);
  useEffect(() => {
    // A double click on the first approval must never count as two decisions.
    if (action !== "delete") {arm(false);return}
    const timer = window.setTimeout(() => arm(true), 350);
    return () => window.clearTimeout(timer);
  }, [action]);
  const client = useQueryClient();
  const active = row.status === "active";
  const waiting = row.status === "waiting";
  const deleted = row.status === "deleted";
  const target = manager ? "delete" : "request";
  const payload = deletionPayload(row, action ?? target, manager, reason);
  const title = action === "delete" ? "Подтвердите удаление" :
    action === "restore" ? "Восстановить товар?" : action === "reject" ? "Отклонить запрос?" :
    active ? manager ? "Удаление товара" : "Запрос на удаление" : deleted ? "Удалённый товар" : "Запрос на удаление";

  async function submit() {
    if (!payload || lock.current || offline) return;
    if (payload.action === "delete" && (action !== "delete" || !armed)) return;
    lock.current = true;
    wait(true);
    warn("");
    try {
      await api.post(endpoint, payload);
      done(payload.action, row);
      // Do not refetch availability from the closing card of an archived item.
      await client.invalidateQueries({queryKey: ["hb-availability", row.part], refetchType: "none"});
      await Promise.all(["stock", "stock-deletions", "hb-movements"]
        .map(key => client.invalidateQueries({queryKey: [key]})));
    } catch (e) {
      warn(e instanceof ApiError ? e.message : "Нет ответа от склада. Обновите список перед повтором.");
      if (e instanceof ApiError && e.status === 409) {
        confirm(undefined);
        void client.invalidateQueries({queryKey: ["stock-deletions"]});
      }
    } finally {
      lock.current = false;
      wait(false);
    }
  }

  return <StockPanel title={title} busy={busy} close={close}
    back={action ? () => {warn("");confirm(undefined)} : back}>
    <Summary row={row}/>
    {action ? <>
      {active && <div><b>Причина удаления</b><p className="whitespace-pre-wrap">{reason.trim()}</p></div>}
      <p className="hb-del-explain">
        {action === "delete" ? "Товар исчезнет со всех складов. История сохранится. Отменить удаление можно в разделе «Удалённые»." :
         action === "restore" ? "Товар вернётся в каталог с остатками по складам." :
         "Товар и остатки останутся без изменений."}
      </p>
      <div className="hb-del-actions">
        <button type="button" className={action === "delete" ? "hb-primary hb-danger" : "hb-primary"}
          disabled={!payload || busy || offline || (action === "delete" && !armed)} onClick={submit}>
          {busy ? "Сохраняем…" : action === "delete" ? "Подтвердить удаление" :
            action === "reject" ? "Отклонить запрос" : "Восстановить товар"}
        </button>
        <button type="button" className="hb-default" disabled={busy}
          onClick={() => {warn("");confirm(undefined)}}>Отмена</button>
      </div>
    </> : <>
      {active && <label>Причина удаления
        <textarea required maxLength={500} rows={3} className="text-base" disabled={busy}
          placeholder="Например, создали вторую карточку одной детали"
          value={reason} onChange={event => typeReason(event.target.value)}/>
      </label>}
      {row.blocked && (active || waiting) && <p role="status" className="hb-del-explain">{row.blocked}</p>}
      {active && !manager && <>
        <p className="hb-muted">До решения директора товар останется в каталоге.</p>
        <button className="hb-primary" type="button" disabled={!payload || busy || offline}
          onClick={submit}>{busy ? "Отправляем…" : "Отправить директору"}<ArrowRight size={17}/></button>
      </>}
      {manager && (active || waiting) && <div className="hb-del-actions">
        <button className="hb-primary hb-danger" type="button" disabled={!payload || offline}
          onClick={() => {warn("");confirm("delete")}}>
          <Trash2 size={17}/>{waiting ? "Одобрить удаление" : "Удалить товар"}
        </button>
        {waiting && <button className="hb-default" type="button" disabled={offline}
          onClick={() => {warn("");confirm("reject")}}>Отклонить</button>}
      </div>}
      {manager && deleted && <button type="button" className="hb-primary" disabled={offline}
        onClick={() => {warn("");confirm("restore")}}><RotateCcw size={17}/>Отменить удаление</button>}
    </>}
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {offline && <p role="alert">Нет связи со складом. Проверьте данные после подключения.</p>}
  </StockPanel>;
}

export function StockDeletion({manager, offline, part, finished}: Access & {
  part?: number;
  finished?: (message: string) => void;
}) {
  const {data: me} = useMe();
  const [opened, show] = useState(false);
  const [selected, choose] = useState<Deletion>();
  const [past, archive] = useState(false);
  const [query, search] = useState("");
  const [message, report] = useState("");
  const card = part !== undefined;
  const list = useQuery({
    queryKey: ["stock-deletions", me?.id, me?.role, part ?? (opened ? "all" : "summary")],
    queryFn: () => api.get<{items: Deletion[], waiting?: number}>(endpoint + (part ? "?part=" + part : opened ? "" : "?summary=1")),
    enabled: !card || opened,
    retry: false,
    refetchInterval: opened ? 5000 : 15000,
    refetchOnWindowFocus: true,
  });
  const rows = list.data?.items ?? [];
  const waiting = rows.filter(r => r.status === "waiting");
  const count = list.data?.waiting ?? waiting.length;
  const history = rows.filter(r => r.status === "deleted");
  const filtered = (past ? history : waiting).filter(r =>
    [r.name, r.sku, r.author, r.reason].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const current = card
    ? rows.find(r => Number(r.part) === part && (r.status === "waiting" || r.status === "active"))
    : selected && rows.find(r => r.id === selected.id && r.status === selected.status);
  const viewing = card || !!selected;
  const changed = selected && selected.revision !== current?.revision;

  function close() {
    show(false);
    choose(undefined);
  }
  function done(action: DeletionAction, row: Deletion) {
    const message = result[action] + " · " + row.name;
    if (card) {
      close();
      finished?.(message);
    } else {
      choose(undefined);
      report(message);
    }
  }

  return <>
    <button className={card ? "hb-default hb-delete-link" : "hb-default hb-removals"}
      type="button" onClick={() => {search("");report("");archive(false);show(true)}}>
      <Trash2 size={17}/>
      {card ? manager ? "Удалить товар" : "Запросить удаление" : "Удаления"}
      {!card && count > 0 && <b>{count}</b>}
    </button>
    {opened && (viewing && current && !changed ? <Review key={current.revision + ":" + current.status}
      manager={manager} row={current} offline={offline || list.isError || list.isPaused}
      back={card ? close : () => choose(undefined)} close={close} done={done}/> :
      <StockPanel title={card ? "Удаление товара" : "Удаления"} close={close}>
        {list.isError ? <div role="alert">
          <p>Не удалось получить данные склада.</p>
          <button type="button" onClick={() => list.refetch()} className="hb-default">Повторить</button>
        </div> : list.isPending ? <p role="status">Получаем остатки…</p> : viewing ? <>
          <p role="alert">Данные товара или статус запроса изменились. Проверьте их ещё раз.</p>
          <button type="button" className="hb-default" onClick={card ? close : () => choose(undefined)}>
            {card ? "К карточке" : "К списку"}
          </button>
        </> : <>
          <div className="hb-tabs" data-parts={past}>
            <button type="button" aria-pressed={!past} onClick={() => {archive(false);search("");report("")}}>
              Запросы · {waiting.length}
            </button>
            <button type="button" aria-pressed={past} onClick={() => {archive(true);search("");report("")}}>
              Удалённые · {history.length}
            </button>
          </div>
          <label className="hb-search hb-sticky"><Search size={18}/><input aria-label="Поиск по удалениям"
            type="search" placeholder="Товар, артикул или причина" value={query} onChange={event => search(event.target.value)}/>
          </label>
          {message && <p role="status">{message}</p>}
          <div>
            {filtered.map(row => <button key={row.id} type="button" className="hb-request hb-del-row"
              onClick={() => choose(row)}>
              <Picture row={row}/>
              <span><b>{row.name}</b>
                <small>{[row.sku, row.author, date(row.created)].filter(Boolean).join(" · ")}</small>
                {row.reason && <span className="line-clamp-2">{row.reason}</span>}
              </span>
              <strong>{row.total} шт.</strong><ChevronRight size={17}/>
            </button>)}
            {!filtered.length && <p className="hb-empty">{query ? "Совпадений нет" :
              !past ? "Запросов на удаление нет" : "Удалённых товаров нет"}</p>}
          </div>
        </>}
      </StockPanel>)}
  </>;
}
