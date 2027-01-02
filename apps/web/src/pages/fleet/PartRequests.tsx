import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, PackageOpen, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { StockPanel } from "./StockPanel";

const endpoint = "/api/stock/part-requests";
const status = { waiting: "Ожидает выдачи", issued: "Выдано", rejected: "Отклонено" };
type Request = {
  source: "service" | "fleet";
  id: string;
  task: string;
  vehicle: string;
  part: number;
  name: string;
  sku: string;
  amount: number;
  employee: string;
  mechanic: string;
  created: string;
  status: keyof typeof status;
  available: number;
};
type Task = { source: string; id: string; number: string; employee: string | null };
const date = (value: string) => new Date(value).toLocaleString("ru-RU", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});

export function usePartRequests(enabled = true) {
  const me = useMe().data;
  return useQuery({
    queryKey: ["stock-requests", me?.id, me?.role],
    enabled: enabled && !!me,
    queryFn: () => api.get<{ items: Request[] }>(endpoint),
    retry: false,
    refetchInterval: 2500,
    refetchOnMount: "always",
  });
}

function Context({ item, task }: { item: Request; task?: Task }) {
  return <small>{item.vehicle} · {item.source === "service" ? "Обслуживание" : "Ремонт"}
    {task && " №" + task.number} · {item.mechanic}</small>;
}

export function RequestHistory({ items }: { items: Request[] }) {
  if (!items.length) return null;
  const waiting = items.filter(item => item.status === "waiting");
  const history = items.filter(item => item.status !== "waiting");
  const line = (item: Request) => <div className="hb-repair-line" key={item.id}>
    <div>{item.name}
      <small>{status[item.status]} · запрос от {date(item.created)}</small>
    </div>
    <strong>{item.amount} шт.</strong>
  </div>;
  return <div className="hb-request-status">
    {waiting.map(line)}
    {!!history.length && <details>
      <summary>{waiting.length ? "Прошлые запросы" : "Последний запрос · " + status[history[0].status].toLowerCase()}</summary>
      {history.map(line)}
    </details>}
  </div>;
}

export function PartRequestQueue({ tasks }: { tasks: Task[] }) {
  const client = useQueryClient();
  const requests = usePartRequests();
  const [search, find] = useState("");
  const [chosen, select] = useState<{ item: Request; origin: DOMRect }>();
  const [result, report] = useState("");
  const waiting = requests.data?.items.filter(item => item.status === "waiting") ?? [];
  const taskFor = (item: Request) => tasks.find(t => t.source === item.source && String(t.id) === String(item.task));
  const query = search.trim().toLowerCase();
  const matches = waiting.filter(i => [i.name, i.sku, i.vehicle, i.mechanic, taskFor(i)?.number].join(" ").toLowerCase().includes(query));
  const active = chosen && waiting.find(item => item.id === chosen.item.id);
  const task = active && taskFor(active);
  const candidate = active ?? chosen?.item;
  const decide = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) =>
      api.post(endpoint + "/decision", { id: Number(id), approve }),
    retry: false,
    onSettled: async (_, error, { approve }) => {
      await Promise.all(["stock-requests", "stock-tasks", "stock", "stock-repair", "stock-workshop", "hb-movements", "hb-availability"]
        .map(key => client.invalidateQueries({ queryKey: [key] })));
      if (!error) {
        report(approve ? "Выдано в мастерскую · " + candidate?.name + " · " + candidate?.amount + " шт." : "Запрос отклонён · " + candidate?.name);
        select(undefined);
      }
    },
  });
  const busy = decide.isPending;
  const cannotIssue = !active ? "Запрос уже обработан." :
    !task || String(task.employee) !== String(active.employee) ? "Ремонт закрыт или сменился механик. Отклоните запрос." :
    active.available < active.amount ? "На основном складе недостаточно деталей." : "";
  if (requests.isError && !chosen) return <p role="alert">Не удалось загрузить запросы.
    <button className="hb-default" onClick={() => requests.refetch()}>Повторить</button></p>;
  if (!requests.isFetchedAfterMount) return <p role="status">Обновляем запросы…</p>;
  return <>
    {(!!waiting.length || search) && <label className="hb-search hb-sticky"><Search size={18}/>
      <input type="search" aria-label="Поиск запроса" placeholder="Деталь, техника или механик"
        value={search} onChange={e => find(e.target.value)}/>
    </label>}
    {result && <p role="status">{result}</p>}
    <div className="hb-repair-options">
      {matches.map(item => <button className="hb-request" key={item.id} onClick={e => {
        report("");
        decide.reset();
        select({ item, origin: e.currentTarget.getBoundingClientRect() });
      }}>
        <span>
          <b>{item.name}</b>
          <Context item={item} task={taskFor(item)}/>
          <small>{date(item.created)}{item.available < item.amount && " · Не хватает на складе"}</small>
        </span>
        <strong>{item.amount} шт.</strong><ChevronRight size={17}/>
      </button>)}
      {!matches.length && <p className="hb-empty">{waiting.length ? "Запросы не найдены." : "Нет запросов на выдачу."}</p>}
    </div>
    {chosen && candidate && <StockPanel title="Выдача по запросу" busy={busy} origin={chosen.origin} close={() => select(undefined)}>
      <div className="hb-repair-options">
        <h3>{candidate.name}</h3>
        <Context item={candidate} task={task}/>
        <small>{[candidate.sku, date(candidate.created)].filter(Boolean).join(" · ")}</small>
      </div>
      <div className="hb-repair-bill">
        <div className="hb-repair-line">На основном складе<strong>{candidate.available} шт.</strong></div>
        <div className="hb-repair-line">В мастерскую<strong>{candidate.amount} шт.</strong></div>
        {!cannotIssue && <div className="hb-repair-line">Останется на складе<strong>{candidate.available - candidate.amount} шт.</strong></div>}
      </div>
      {requests.isError ? <p role="alert">Не удалось проверить запрос. Обновите список.</p> :
        cannotIssue && !busy ? <p role="status">{cannotIssue}</p> :
        <p className="hb-muted">Установку нужно отметить отдельно.</p>}
      {decide.isError && <p role="alert">{decide.error.message}</p>}
      {active && <div className="hb-repair-bar">
        <button className="hb-default" disabled={busy || requests.isError}
          onClick={() => decide.mutate({ id: active.id, approve: false })}><X size={16}/>Отклонить</button>
        <button className="hb-primary" disabled={busy || requests.isError || !!cannotIssue}
          onClick={() => decide.mutate({ id: active.id, approve: true })}>
          <PackageOpen size={17}/>Выдать {active.amount} шт.
        </button>
      </div>}
    </StockPanel>}
  </>;
}
