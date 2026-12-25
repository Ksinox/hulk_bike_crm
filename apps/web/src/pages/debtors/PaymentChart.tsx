import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  ReceiptText,
} from "lucide-react";
import { caseTitle, day, money, pretty, source, time, type Account, type RecordCase } from "./account";
import { caseSchedule, countPayments, dayCount, elapsedDays, type ChartPoint } from "./paymentTimeline";
import "./paymentChart.css";
import { ScheduleBuilderDialog } from "./ScheduleBuilderDialog";

const caption = {
  received: "Оплачено",
  paid: "Оплачено",
  late: "Оплачено",
  overdue: "Просрочено",
  today: "Сегодня",
  partial: "Частично",
  future: "По графику",
  undated: "Без срока",
};
function dateLabel(date: string) {
  return !date
    ? "Без даты"
    : pretty(date) + (date.slice(0, 4) !== day().slice(0, 4) ? " " + date.slice(0, 4) : "");
}
type OpenSchedule = (id: number, point?: string) => void;

function description(p: ChartPoint) {
  if (p.left && p.paid) {
    const delay = p.lateDays ? " · " + dayCount(p.lateDays).replace(" ", "\u00a0") : "";
    return "Внесено " + money(p.paid) + delay;
  }
  if (!p.left) {
    const method = p.credits.length === 1 ? p.credits[0]!.receipt.method : "";
    return [dateLabel(day(p.latest)), method].filter(Boolean).join(" · ");
  }
  if (p.lateDays) return "Задержка " + dayCount(p.lateDays);
  if (p.status === "today") return "К оплате";
  const days = elapsedDays(day(), p.date);
  return days === 0 ? dateLabel(p.date) : days === 1 ? "Завтра" : "Через " + dayCount(days);
}

const month = new Intl.DateTimeFormat("ru-RU", { month: "short", timeZone: "UTC" });

function DueCalendar({ date }: { date: string }) {
  if (!date) return <CalendarPlus size={20} />;
  return (
    <time className="pc-date" dateTime={date} title={dateLabel(date)} data-year={date.slice(0, 4) !== day().slice(0, 4) || undefined}>
      <span>
        {month.format(new Date(date)).slice(0, 3)}
        {date.slice(0, 4) !== day().slice(0, 4) && " ’" + date.slice(2, 4)}
      </span>
      {Number(date.slice(-2))}
    </time>
  );
}

function CaseSchedules({ a, show }: { a: Account; show: OpenSchedule }) {
  const cases = a.active.length ? a.active : a.all;
  const today = day();
  return (
    <div className="pc-cases">
      {cases.map((d) => {
        const schedule = caseSchedule(a, d, today);
        const { points, undated } = schedule;
        const name = cases.some((other) => other.id !== d.id && source(other) === source(d))
          ? caseTitle(d)
          : source(d);
        const first = points.find((p) => p.left) ?? points.at(-1);
        const select = (point?: ChartPoint) => show(d.id, point?.key);
        if (points.length <= 1 && !(first && undated) && !first?.paid) {
          const label = first
            ? first.lateDays ? "Просрочено на " + dayCount(first.lateDays) : description(first)
            : !d.remaining ? "Дело закрыто" : d.buyoutDealId ? "По договору" : "Нет графика";
          return (
            <button type="button" className="pc-standalone" key={d.id}
              data-state={first?.status} onClick={() => select(first)}
              aria-label={[name, first && dateLabel(first.date), label, money(d.remaining)].filter(Boolean).join(", ")}>
              <DueCalendar date={first?.date ?? ""} />
              <span>{name}<small>{label}</small></span>
              <b>{money(d.remaining)}</b>
              <ChevronRight size={17} />
            </button>
          );
        }
        return (
          <section className="pc-case" key={d.id} aria-label={name}>
            <button type="button" className="pc-case-title" onClick={() => select()}>
              <span>{name}</span><b>Остаток {money(d.remaining)}</b><ChevronRight size={17} />
            </button>
            <PaymentTimeline points={points} onSelect={select} />
            {undated && <button className="pc-receipts" onClick={() => select(undated)}>
              Без даты в графике <b>{money(undated.left)}</b><ChevronRight size={16} />
            </button>}
          </section>
        );
      })}
    </div>
  );
}

export function PaymentChart({
  a,
  showSchedule,
  initialPoint,
  open,
  history,
  canSchedule,
  pay,
}: {
  a: Account;
  showSchedule: OpenSchedule;
  initialPoint?: string;
  open: (id: number) => void;
  history: () => void;
  canSchedule: boolean;
  pay?: (n: number) => void;
}) {
  const [editing, edit] = useState<RecordCase>();
  if (a.all.length > 1) return <CaseSchedules a={a} show={showSchedule} />;
  const d = a.head;
  const planned = a.plan.some((p) => p.planId != null);
  const schedule = caseSchedule(a, d);
  const { points, receipts, undated, remaining } = schedule;
  return (
    <>
      {canSchedule && !d.buyoutDealId && (
        <div className="db-graph-head">
          <strong>
            {planned ? "Осталось " + remaining + " из " + points.length : "Оплата частями"}
          </strong>
          <button className="db-btn db-primary" onClick={() => edit(d)}>
            <CalendarPlus size={16} />
            {planned ? "Изменить график" : "Составить график"}
          </button>
        </div>
      )}
      {points.length > 0 && (
        <PaymentTimeline
          initialPoint={initialPoint}
          key={d.id + ":" + d.scheduleKey}
          points={points}
          open={open}
          history={history}
          pay={pay}
        />
      )}
      {undated && (
        <button type="button" className="pc-receipts" onClick={() => open(d.id)}>
          <CalendarPlus size={17} />
          <span>{d.buyoutDealId ? "По договору выкупа" : "Без графика"}</span>
          <b>{money(undated.left)}</b><ChevronRight size={16} />
        </button>
      )}
      {receipts.length > 0 && (
        <button type="button" className="pc-receipts" onClick={history}>
          <ReceiptText size={17} />
          <span>
            {receipts.length === 1
              ? "Оплачено " + dateLabel(receipts[0]!.date)
              : "Поступления без привязки к взносам"}
          </span>
          <b>{money(receipts.reduce((sum, p) => sum + p.paid, 0))}</b>
          <ChevronRight size={16} />
        </button>
      )}
      {editing && (
        <ScheduleBuilderDialog
          debtorId={editing.id}
          caseNumber={editing.caseNumber}
          basis={caseTitle(editing)}
          editing={editing.plan.some((p) => !p.paidAt)}
          expectedSchedule={editing.scheduleKey}
          remaining={editing.remaining}
          onClose={() => edit(undefined)}
          onCreated={() => edit(undefined)}
        />
      )}
    </>
  );
}

type TimelineProps = {
  points: ChartPoint[];
  initialPoint?: string;
  pay?: (n: number) => void;
} & (
  | { onSelect: (point: ChartPoint) => void; open?: never; history?: never }
  | { onSelect?: never; open: (id: number) => void; history: () => void }
);

export function PaymentTimeline({ points, initialPoint, onSelect, open, history, pay }: TimelineProps) {
  const { remaining, paid, overdue } = countPayments(points);
  const [picked, pick] = useState(initialPoint);
  // При выборе взноса из общего списка сначала загружается дело. Над
  // графиком ещё могут появиться проверка платежа и кнопка изменения плана.
  const loadingTarget = !!initialPoint && !pay;
  const target = useRef<HTMLButtonElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const firstOpen = points.findIndex((p) => p.left > 0);
  // При длинном договоре показываем последний оплаченный срок перед ближайшим.
  const hiddenCount = firstOpen > 3 ? firstOpen - 1 : 0;
  const [earlier, showEarlier] = useState(() =>
    !!initialPoint && points.slice(0, hiddenCount).some((p) => p.key === initialPoint),
  );
  useLayoutEffect(() => {
    if (!picked || loadingTarget) return;
    const frame = requestAnimationFrame(() => {
      if (picked === initialPoint) target.current?.focus({ preventScroll: true });
      detail.current?.parentElement?.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [initialPoint, picked, loadingTarget]);
  return (
    <section className="pc" aria-label="График платежей">
      {points.length > 1 && (
        <div className="pc-summary">
          <div className="pc-track" aria-hidden="true">
            {points.map((p) => (
              <span key={p.key} data-state={p.status}>
                {p.paid > 0 && <i style={{ width: (100 * p.paid / p.total) + "%" }} />}
              </span>
            ))}
          </div>
          <div className="pc-counts">
            <span>Оплачено <b>{paid}</b></span>
            <span>Просрочено <b>{overdue}</b></span>
            <span>По плану <b>{remaining - overdue}</b></span>
          </div>
        </div>
      )}
      {!!hiddenCount && (
        <button type="button" className="pc-earlier" aria-expanded={earlier} onClick={() => showEarlier(!earlier)}>
          {earlier ? "Скрыть предыдущие" : "Предыдущие платежи · " + hiddenCount}
          <ChevronDown size={16} />
        </button>
      )}
      <ol className="pc-list">
        {points.slice(earlier ? 0 : hiddenCount).map((p) => {
          const expanded = !onSelect && picked === p.key;
          const partial = !!p.left && !!p.paid;
          const label = !p.left && p.status === "late" ? "Оплачено позже" : caption[p.status];
          return (
            <li key={p.key} data-state={p.status}>
              <button
                type="button"
                ref={p.key === initialPoint ? target : undefined}
                className="pc-point"
                data-state={p.status}
                aria-expanded={onSelect ? undefined : expanded}
                aria-label={[dateLabel(p.date), label, description(p), money(p.left || p.total)].join(", ")}
                onClick={() => onSelect ? onSelect(p) : pick(expanded ? undefined : p.key)}
              >
                <DueCalendar date={p.date} />
                <span className="pc-subject">
                  {label}
                  <small>{description(p)}</small>
                </span>
                <span className="pc-amount">
                  {partial && <small>Осталось</small>}
                  <b>{money(p.left || p.total)}</b>
                </span>
                {onSelect ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
              </button>
              {expanded && (
                <div ref={detail} className="pc-more">
                  {partial && <small>Сумма взноса {money(p.total)}</small>}
                  {p.open.map((line) => {
                    const row = line.d.plan.find((r) => r.id === line.planId);
                    return (
                      <div key={line.planId ?? "open"}>
                        <button className="pc-line" onClick={() => open(line.d.id)}>
                          {source(line.d)} <ArrowUpRight size={14} />
                        </button>
                        {pay && row && (
                          <button type="button" className="db-btn db-instalment" onClick={() => pay(row.n)}>
                            Оплатить взнос · {money(line.amount)}
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {p.credits.map((c, i) => (
                    <button key={i} className="pc-line pc-credit" onClick={history}>
                      <ReceiptText size={17} />
                      <span>
                        {dateLabel(day(c.receipt.at))} · {time(c.receipt.at)}
                        <small>{source(c.d)} · {c.receipt.method}</small>
                        {c.receipt.amount !== c.amount && <small>Из платежа {money(c.receipt.amount)}</small>}
                      </span>
                      <b>+{money(c.amount)}</b>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
