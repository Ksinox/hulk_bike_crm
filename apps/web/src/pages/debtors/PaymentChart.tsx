import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ReceiptText,
  AlertCircle,
} from "lucide-react";
import { caseTitle, day, money, pretty, source, time, type Account, type RecordCase } from "./account";
import { dayCount, paymentChart, type ChartPoint } from "./paymentTimeline";
import "./paymentChart.css";
import { ScheduleBuilderDialog } from "./ScheduleBuilderDialog";

const caption = {
  received: "Внесено",
  paid: "В срок",
  late: "С опозданием",
  overdue: "Просрочено",
  today: "Сегодня",
  partial: "Частично",
  future: "По плану",
  undated: "Без срока",
};
const icons = {
  received: Check,
  paid: Check,
  late: Check,
  overdue: AlertCircle,
  today: CalendarDays,
  partial: Clock3,
  future: CalendarDays,
  undated: CalendarPlus,
};

function dateLabel(date: string) {
  return !date
    ? "Без даты"
    : pretty(date) + (date.slice(0, 4) !== day().slice(0, 4) ? " " + date.slice(0, 4) : "");
}
const contractOnly = (p: ChartPoint) =>
  p.status === "undated" && p.open.length > 0 && p.open.every((x) => !!x.d.buyoutDealId);
const pointDate = (p: ChartPoint) => (contractOnly(p) ? "Выкуп" : dateLabel(p.date));
const statusLabel = (p: ChartPoint) =>
  contractOnly(p)
    ? "По договору"
    : p.left && p.lateDays
      ? "Просрочка " + dayCount(p.lateDays)
      : p.status === "paid" && p.latest && day(p.latest) < p.date
        ? "Досрочно"
        : caption[p.status];

function SymbolMark({ point: p }: { point: ChartPoint }) {
  const Mark = icons[p.status];
  return (
    <span aria-hidden className="pc-mark">
      <Mark size={20} strokeWidth={p.left ? 2 : 3} />
      {p.paid > 0 && p.left > 0 && (
        <svg viewBox="0 0 42 42" className="pc-ring">
          <circle cx="21" cy="21" r="18" fill="none" stroke="currentColor" strokeWidth="4" />
          <circle
            cx="21"
            cy="21"
            r="18"
            fill="none"
            stroke="hsl(var(--green))"
            strokeWidth="4"
            pathLength="100"
            strokeDasharray={(100 * p.paid) / p.total + " 100"}
          />
        </svg>
      )}
      {p.status === "late" && <Clock3 className="pc-late-clock" size={18} />}
    </span>
  );
}

export function PaymentChart({
  a,
  open,
  history,
  canSchedule,
  pay,
}: {
  a: Account;
  open: (id: number) => void;
  history: () => void;
  canSchedule: boolean;
  pay?: (n: number) => void;
}) {
  const [editing, edit] = useState<RecordCase>();
  const single = a.all.length === 1;
  const d = a.head;
  const rows = a.plan;
  const count = rows.filter((p) => p.planId != null).length;
  const planned = count > 0;
  const form = new Intl.PluralRules("ru").select(count);
  const points = paymentChart(a, day());
  return (
    <>
      {canSchedule && single && !d.buyoutDealId && (
        <div className="db-graph-head">
          <strong>
            {planned
              ? "Ещё " + count + (form === "one" ? " взнос" : form === "few" ? " взноса" : " взносов")
              : "Оплата частями"}
          </strong>
          <button className="db-btn db-primary" onClick={() => edit(d)}>
            <CalendarPlus size={16} />
            {planned ? "Изменить график" : "Составить график"}
          </button>
        </div>
      )}
      {single && !planned && !!rows.length && !points.some((p) => p.paid) && !d.paymentDueDate ? (
        <small>
          {d.buyoutDealId
            ? "Сроки платежей указаны в договоре выкупа."
            : "Выберите сумму взноса и дату первого платежа."}
        </small>
      ) : (
        <PaymentTimeline
          key={a.all.map((r) => r.id + ":" + r.scheduleKey).join(",")}
          points={points}
          open={open}
          history={history}
          pay={pay}
        />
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

export function PaymentTimeline({
  points,
  open,
  history,
  pay,
}: {
  points: ChartPoint[];
  open: (id: number) => void;
  history: () => void;
  pay?: (n: number) => void;
}) {
  const [picked, pick] = useState("");
  const [expanded, expand] = useState(false);
  const [paged, setPaged] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLDivElement>(null);
  const current = points.find((p) => p.key === picked) ?? points.find((p) => p.left) ?? points.at(-1);
  const index = current ? points.indexOf(current) : 0;
  useLayoutEffect(() => {
    const rail = ref.current;
    const target = rail?.children[index] as HTMLElement | undefined;
    if (!rail || !target) return;
    const reveal = () => {
      setPaged(rail.scrollWidth > rail.clientWidth + 1);
      rail.scrollTo({
        left: target.offsetLeft + (target.offsetWidth - rail.clientWidth) / 2,
        behavior: picked && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant",
      });
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [index, picked, points.length]);
  useLayoutEffect(() => {
    if (!expanded || !more.current) return;
    more.current.scrollIntoView({
      block: "nearest",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [expanded, current?.key]);
  if (!current) return <p className="db-empty">Нет платежей по делу</p>;
  if (points.length === 1 && current.status === "undated") {
    return (
      <div className="pc-empty">
        <CalendarPlus size={26} />
        <strong>График пока не задан</strong>
        {current.open.map(({ d }) => (
          <button key={d.id} className="pc-line" onClick={() => open(d.id)}>
            <span>
              {source(d)} <ArrowUpRight size={14} />
            </span>
            {current.open.length > 1 && <b>{money(d.remaining)}</b>}
          </button>
        ))}
      </div>
    );
  }
  const move = (i: number, focus = false) => {
    if (!points[i]) return;
    pick(points[i].key);
    if (focus) (ref.current?.children[i] as HTMLElement)?.focus({ preventScroll: true });
  };
  const partial = !!current.paid && !!current.left;
  const fact = current.latest ? pretty(current.latest) : "";
  const title = partial
    ? "Внесено " + money(current.paid) + " из " + money(current.total)
    : !current.left
      ? "Оплачено " + fact
      : current.open.length === 1
        ? source(current.open[0]!.d)
        : "По нескольким делам";
  const context = current.left
    ? current.due
      ? "Взнос за " + dateLabel(current.date)
      : (contractOnly(current) ? "По договору · " : "Без срока · ") + money(current.left)
    : current.lateDays
      ? "Задержка " + dayCount(current.lateDays)
      : money(current.paid);
  return (
    <section className="pc" aria-label="График платежей">
      <div className="pc-rail" ref={ref} role="group" aria-label="Сроки и суммы">
        {points.map((p, i) => (
          <button
            key={p.key}
            data-state={p.status}
            className="pc-point"
            aria-pressed={p === current}
            tabIndex={p === current ? 0 : -1}
            data-linked={(!p.left && i > 0 && !points[i - 1].left) || undefined}
            data-next={(!p.left && points[i + 1]?.left === 0) || undefined}
            aria-label={[
              pointDate(p),
              statusLabel(p),
              money(p.left || p.total),
              p.paid && p.left ? "Внесено " + money(p.paid) + " из " + money(p.total) : "",
            ]
              .filter(Boolean)
              .join(", ")}
            onClick={() => move(i)}
            onKeyDown={(e) => {
              const to = (
                { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: points.length - 1 } as Record<
                  string,
                  number
                >
              )[e.key];
              if (to != null) {
                e.preventDefault();
                move(to, true);
              }
            }}
          >
            <span>{pointDate(p)}</span>
            <SymbolMark point={p} />
            <b>{money(p.left || p.total)}</b>
            {p.left > 0 && p.lateDays > 0 ? (
              <span className="pc-delay">
                <Clock3 size={13} /> {dayCount(p.lateDays)}
              </span>
            ) : (
              <span>{p.status === "future" ? "" : statusLabel(p)}</span>
            )}
          </button>
        ))}
      </div>
      <div className="pc-detail" aria-live="polite" data-state={current.status}>
        <div className="pc-nav">
          {paged && (
            <button aria-label="Предыдущий срок" onClick={() => move(index - 1)} disabled={!index}>
              <ChevronLeft size={18} />
            </button>
          )}
          <button className="pc-peek" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            <span key={current.key}>
              <small>{context}</small>
              <strong>{title}</strong>
              {partial && (
                <span className="pc-meter" aria-hidden>
                  <i style={{ width: (100 * current.paid) / current.total + "%" }} />
                </span>
              )}
            </span>
            <span>
              {expanded ? "Свернуть" : "Детали"}
              <ChevronDown size={17} />
            </span>
          </button>
          {paged && (
            <button
              aria-label="Следующий срок"
              onClick={() => move(index + 1)}
              disabled={index === points.length - 1}
            >
              <ChevronRight size={18} />
            </button>
          )}
        </div>
        {expanded &&
          pay &&
          current.open.map((p) => {
            const row = p.d.plan.find((r) => r.id === p.planId);
            return (
              row && (
                <button
                  key={row.id}
                  type="button"
                  className="db-btn db-instalment"
                  onClick={() => pay(row.n)}
                >
                  Оплатить взнос · {money(p.amount)}
                </button>
              )
            );
          })}
        {expanded && (
          <div className="pc-more" ref={more} key={current.key}>
            {current.open.map((p, i) => (
              <button className="pc-line" key={i} onClick={() => open(p.d.id)}>
                <span>
                  {source(p.d)} <ArrowUpRight size={14} />
                </span>
                <b>{money(p.amount)}</b>
              </button>
            ))}
            {current.credits.map((c, i) => (
              <button key={i} className="pc-line pc-credit" onClick={history}>
                <ReceiptText size={18} />
                <div>
                  <b>
                    {dateLabel(c.receipt.at)} · {time(c.receipt.at)}
                  </b>
                  <small>
                    {source(c.d)} · {c.receipt.method}
                  </small>
                  {c.receipt.amount !== c.amount && <small>Из платежа {money(c.receipt.amount)}</small>}
                </div>
                <b>+{money(c.amount)}</b>
                <ChevronRight size={15} />
              </button>
            ))}
            {current.amended && <small>После частичной оплаты график изменили.</small>}
            {!current.due && !current.left && <small>Срок взноса не зафиксирован.</small>}
          </div>
        )}
      </div>
    </section>
  );
}
