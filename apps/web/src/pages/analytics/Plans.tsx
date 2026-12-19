import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, Pencil, Plus, X } from "lucide-react";
import { useSensitiveRevealed } from "@/lib/sensitive";
import { Sensitive } from "@/components/Sensitive";
import { cn } from "@/lib/utils";
import { PERIOD_LABEL, type Board, type BoardPeriod, type BoardTile } from "./board";
import { METRICS, METRIC_BY_ID, fixedMonth, useMetricAllowed, type MetricDef, type MetricValue } from "./metrics";
import { planState } from "./status";

export type ReportProps = {
  board: Board;
  values: Record<string, MetricValue>;
  periodOf: (metric: string) => BoardPeriod;
};
const priority = ["sales.urgent", "buyout.new"];
export function Plans({ board, values, periodOf, edit, openAll }: ReportProps & {
  edit?: (id: string) => void; openAll?: () => void;
}) {
  const allowed = useMetricAllowed();
  const revealed = useSensitiveRevealed();
  const small = !!openAll;
  const tiles = new Map(board.tiles.map(t => [t.metric, t]));
  const list = METRICS.filter(m => m.planable && allowed(m.id));
  const targets = list.filter(m => priority.includes(m.id) || tiles.get(m.id)?.plan)
    .sort((a,b) => Number(priority.includes(b.id)) - Number(priority.includes(a.id)));
  const others = list.filter(m => !targets.includes(m));

  function render(m: MetricDef) {
    const tile = tiles.get(m.id);
    const hidden = m.sensitive && !revealed;
    const value = values[m.id];
    const period = periodOf(m.id);
    const state = !hidden && tile?.plan && value ? planState(value.value, tile.plan) : null;
    const title = m.id === "buyout.new" ? "Новая аренда с выкупом" : m.title;
    const timing = m.periodic ? PERIOD_LABEL[period] : "Сейчас";
    const fact = m.sensitive ? <Sensitive>{hidden ? "•••••" : value?.display ?? "—"}</Sensitive> : value?.display ?? "—";
    return <div key={m.id} className={cn("an-goal", !small && "an-goal-wide")}>
      <div className="min-w-0">
        <h3 className="font-semibold leading-tight">{title}</h3>
        <div className="mt-1 text-[12px] text-muted">{timing}
          {!small && !!tile?.bonus && !hidden && <> · Премия {tile.bonus.toLocaleString("ru-RU")} ₽</>}
        </div>
      </div>
      <div className="text-right">
        <strong className="font-display text-[16px]">{fact}</strong>
        {!!tile?.plan && <span className="text-muted"> / {m.format(tile.plan)}</span>}
        {!tile?.plan && <div className="text-[12px] text-muted">Без плана</div>}
      </div>
      {state && <div className="an-progress" data-state={state.status}>
        <div className="an-track"><span style={{width: Math.min(100, state.pct) + "%"}}/></div>
        <b>{state.done && <Check size={14} />} {state.pct}%</b>
      </div>}
      {!small && edit && <button className="an-edit" onClick={() => edit(m.id)} aria-label={(tile?.plan ? "Изменить план" : "Задать план") + " · " + title}>
        {tile?.plan ? <Pencil size={15}/> : <Plus size={17}/>}
        <span>{tile?.plan ? "Изменить" : "Задать план"}</span>
      </button>}
    </div>;
  }
  return <section className="an-panel an-plans">
    <div className="an-head">
      <h2>План и факт</h2>
      {small ? <button className="an-link" onClick={openAll}>Все цели <ArrowRight size={15}/></button>
        : <span className="text-muted text-[12px]">Факт / план</span>}
    </div>
    {(small ? targets.slice(0, 6) : targets).map(render)}
    {!small && !!others.length && <details>
      <summary className="an-link min-h-11">Другие показатели · {others.length}<ChevronDown size={16}/></summary>
      {others.map(render)}
    </details>}
  </section>;
}

export function GoalEditor({ board, id, close, apply, saving, setup }: {
  board: Board; id: string; close: () => void; apply: (next: Board) => void; saving: boolean; setup: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const def = METRIC_BY_ID.get(id)!;
  const tile = board.tiles.find(t => t.metric === id);
  const [target, setTarget] = useState(String(tile?.plan || ""));
  const [bonus, setBonus] = useState(String(tile?.bonus || ""));
  const [period, setPeriod] = useState<BoardPeriod>(fixedMonth(id) ? "month" : tile?.period ?? board.period);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return () => dialog.close();
  }, []);
  const valid = Number(target) > 0 && Number(target) <= (def.percentValue ? 100 : 9999999999) && Number(bonus) <= 10000000;
  function submit(clear: boolean) {
    const patch: BoardTile = { w: 1, h: 1, ...tile, metric: id, plan: clear ? null : Number(target),
      bonus: clear ? null : Number(bonus) || null, period: def.periodic ? period : null };
    apply({ ...board, tiles: tile ? board.tiles.map(t => t.metric === id ? patch : t) : [...board.tiles, patch] });
  }
  return <dialog aria-labelledby="goal-title" ref={ref} className="an-dialog" onCancel={e => { e.preventDefault(); if (!saving) close(); }}>
    <form onSubmit={e => { e.preventDefault(); if (valid && !saving) submit(false); }}>
      <div className="an-head">
        <h2 id="goal-title">{def.title}</h2>
        <button type="button" className="an-tool" aria-label="Закрыть" onClick={close} disabled={saving}><X size={18}/></button>
      </div>
      <p className="mb-4 text-[13px] text-muted">{def.about}</p>
      {def.periodic && !fixedMonth(id) && <label>Период
        <select value={period} onChange={e => setPeriod(e.target.value as BoardPeriod)}>
          {Object.entries(PERIOD_LABEL).map(([p,label]) => <option key={p} value={p}>{label}</option>)}
        </select>
      </label>}
      <label>{fixedMonth(id) ? "План на месяц" : "План"}, {def.percentValue ? "%" : def.format(1).includes("₽") ? "₽" : "шт."}
        <input inputMode="numeric" value={target} onChange={e => setTarget(e.target.value.replace(/\D/g,"").slice(0,10))} />
      </label>
      <label>Премия за выполнение, ₽
        <input inputMode="numeric" value={bonus} placeholder="Без премии" onChange={e => setBonus(e.target.value.replace(/\D/g,"").slice(0,8))} />
      </label>
      {!tile && <p className="text-[13px] text-muted">Показатель появится на общей доске.</p>}
      {!valid && (!!target || !!bonus) && <p role="alert" className="text-[13px] text-red-700">{Number(bonus) > 10000000 ? "Премия до 10 000 000 ₽" : def.percentValue ? "Укажите от 1 до 100%" : "Укажите план больше нуля"}</p>}
      <div className="mt-5 flex items-center justify-between gap-2">
        {!!tile?.plan && <button type="button" className="min-h-11 text-[13px] font-semibold text-red-700" disabled={saving} onClick={() => submit(true)}>Убрать план</button>}
        <button className="an-primary ml-auto" disabled={!valid || saving}>{setup ? "Применить" : "Сохранить план"}</button>
      </div>
    </form>
  </dialog>;
}
