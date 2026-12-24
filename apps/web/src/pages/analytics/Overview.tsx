import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Sensitive } from "@/components/Sensitive";
import { useSensitiveRevealed } from "@/lib/sensitive";
import { buildAdvice } from "./advice";
import { Plans, type ReportProps } from "./Plans";
import { METRIC_BY_ID, periodRange, useMetricAllowed } from "./metrics";

const modules = ["Аренда", "Продажи", "Выкуп", "Ремонт"];
const rub = (v?: number) => v == null ? "—" : v.toLocaleString("ru-RU") + " ₽";

export function Overview(props: ReportProps & { openPlans: () => void; user: string; active: number; setActive: (next: number) => void }) {
  const { values, board, periodOf, openPlans, user } = props;
  const { active, setActive } = props;
  const key = "analytics.buyout.money." + user;
  const [cash, setCash] = useState(() => {
    try { return localStorage.getItem(key) === "1"; } catch { return false; }
  });
  const revealed = useSensitiveRevealed();
  const allowed = useMetricAllowed();
  const period = periodRange(board.period).label;
  const month = periodRange("month").label;
  const val = (id: string) => values[id]?.display ?? "—";
  const urgent = values["sales.urgent"];
  const receipts = values["buyout.collected"]?.raw;
  const park = values["rent.park_load"];
  const showCash = cash && receipts?.money != null;
  const compatible = {
    ...board,
    tiles: board.tiles.filter(t => !METRIC_BY_ID.get(t.metric)?.periodic || !t.period || t.period === periodOf(t.metric)),
  };
  const advice = buildAdvice(Object.fromEntries(Object.entries(values)
    .filter(([id]) => !METRIC_BY_ID.get(id)?.sensitive || revealed)), compatible, periodOf);

  function row(label: string, value: ReactNode, hint?: string) {
    return <div className="an-row"><span>{label}{hint && <small>{hint}</small>}</span><strong>{value}</strong></div>;
  }
  function profit(id: string, label: string) {
    return allowed(id) ? row(label, METRIC_BY_ID.get(id)?.sensitive
      ? <Sensitive>{revealed ? val(id) : "••••••"}</Sensitive> : val(id)) : null;
  }
  function section(index: number, title: string, content: ReactNode) {
    return <section className="an-panel an-module" aria-label={title} data-current={active === index}>
      <div className="an-head"><h2>{title}</h2><span className="an-period">{period}</span></div>
      {content}
    </section>;
  }
  return <div className="an-overview">
    <div className="an-switch an-modules" role="group" aria-label="Направление">
      {modules.map((m,i) => <button key={m} aria-pressed={i === active} onClick={() => setActive(i)}>{m}</button>)}
    </div>
    <div className="an-reports">
      {section(0, "Аренда", <>
        <div className="an-key"><span>Выручка за прокат</span><strong>{val("rent.revenue")}</strong></div>
        <div className="an-pair">
          <div><span>Договоры</span><b>{val("rent.active")}</b></div>
          <div><span>Прогноз на сегодня</span><b>{val("rent.income_today")}</b></div>
        </div>
        <div className="an-fleet">
          {([["Бензин",park?.raw?.active,park?.raw?.rentable],["Электро",park?.raw?.electric,park?.raw?.electricFleet]] as const).map(([name,n,total]) => {
            if (n == null || !total) return null;
            const pct = Math.round(n / total * 100);
            return <div key={name}>
              <span>{name}</span>
              <div className="an-track" aria-hidden><span style={{width: Math.min(100,pct)+"%"}} /></div>
              <span>{n} из {total}</span><b>{pct}%</b>
            </div>;
          })}
          {!!values["rent.active"]?.raw?.outside && <span>Вне арендного парка · {values["rent.active"]?.raw?.outside}</span>}
          {!park?.raw?.rentable && !park?.raw?.electricFleet && <span>Нет данных о загрузке парка</span>}
        </div>
        <table className="an-times">
          <thead><tr><th>Аренда</th><th>Сегодня</th><th>7 дней</th><th>30 дней</th></tr></thead>
          <tbody>{["rent.new_clients","rent.new_rentals","rent.returns"].map((id,i) =>
            <tr key={id}><th scope="row">{["Новые клиенты","Новые аренды","Возвраты"][i]}</th>
              {[0,1,2].map(n => <td key={n}>{values[id]?.periods?.[n]?.value ?? "—"}</td>)}
            </tr>)}</tbody>
        </table>
      </>)}
      {section(1, "Продажи", <>
        <div className="an-key"><span>Выручка</span><strong>{val("sales.revenue")}</strong></div>
        {row("Продано техники", val("sales.count"))}
        {profit("sales.profit","Прибыль с продаж")}
        <div className="an-urgent">
          <div className="an-head"><h3>Срочный выкуп</h3><span>Закупки</span></div>
          <div className="an-pair">
            <div><span>С понедельника</span><b>{urgent?.periods?.[0]?.value ?? "—"}</b></div>
            <div><span>С начала месяца</span><b>{urgent?.periods?.[1]?.value ?? "—"}</b></div>
          </div>
          {profit("sales.urgent_profit","Прибыль СВ · " + month)}
        </div>
      </>)}
      {section(2, "Аренда с выкупом", <>
        <div role="group" aria-label="Основная сумма по выкупам" className="an-switch mt-3">
          {["Погашено","Деньгами"].map((label,i) => <button key={label} disabled={i === 1 && receipts?.money == null}
            aria-pressed={showCash === !!i} onClick={() => {
              setCash(!!i);
              try { localStorage.setItem(key, String(i)); } catch { /* Выбор остаётся до выхода. */ }
            }}>{label}</button>)}
        </div>
        <div className="an-key" aria-live="polite">
          <span>{showCash ? "Поступило денег" : "Погашено всего"}</span>
          <strong>{showCash ? rub(receipts?.money) : val("buyout.collected")}</strong>
        </div>
        <div className="an-expression">
          <span>Деньги <b>{rub(receipts?.money)}</b></span><i>+</i>
          <span>Депозит <b>{rub(receipts?.deposit)}</b></span><i>=</i>
          <span>Всего <b>{val("buyout.collected")}</b></span>
        </div>
        {row("Новые договоры · " + month, val("buyout.new"))}
        {row("Выплачивают сейчас",val("buyout.active"),values["buyout.active"]?.extra)}
      </>)}
      {section(3, "Ремонты", <>
        <div className="an-key"><span>Выручка от клиентов</span><strong>{val("service.revenue")}</strong></div>
        {profit("service.profit","Прибыль с ремонтов")}
        {row("Принято от клиентов",val("service.count"))}
        {row("Ждём оплату",rub(values["service.count"]?.raw?.unpaidSum))}
        {row("Свой парк · завершено",val("service.jobs"),values["service.jobs"]?.extra)}
        <details className="mt-auto pt-2">
          <summary className="an-link">Как считаем показатели <ChevronDown size={16}/></summary>
          <div className="an-notes">
            {["rent.active","rent.income_today","rent.revenue","rent.new_clients","rent.new_rentals","rent.returns","sales.urgent","sales.urgent_profit","buyout.new","buyout.collected","service.revenue","service.profit"].filter(allowed).map(id => {
              const def = METRIC_BY_ID.get(id)!;
              return <p key={id}><b>{def.title}.</b> {def.about}</p>;
            })}
          </div>
        </details>
      </>)}
    </div>
    <aside className="an-aside">
      <section className="an-panel">
        <div className="an-head"><h2>Просрочки</h2><span className="an-period">Сейчас</span></div>
        {["rent.overdue","buyout.overdue"].map((id,i) =>
          <div key={id} className="an-row"><span>{i ? "Выкупы" : "Аренды"} · {val(id)}</span>
            <strong className={values[id]?.value ? "text-red-700" : ""}>{rub(values[id]?.raw?.[i ? "amount" : "debt"])}</strong>
          </div>)}
        {!!advice.length && <details>
          <summary className="an-link">Что проверить <ChevronRight size={15}/></summary>
          <div className="an-notes">{advice.map(a => <p key={a.title}><b>{a.title}</b><br/>{a.text}</p>)}</div>
        </details>}
      </section>
      <Plans board={compatible} values={values} periodOf={periodOf} openAll={openPlans}/>
    </aside>
  </div>;
}
