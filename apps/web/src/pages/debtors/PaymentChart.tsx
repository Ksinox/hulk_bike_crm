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
import { dayCount, elapsedDays, outstandingGroups, paymentChart, type ChartPoint } from "./paymentTimeline";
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
        ? "Оплачено досрочно"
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

type OpenSchedule = (id: number, date: string) => void;

const month = new Intl.DateTimeFormat("ru-RU", { month: "short", timeZone: "UTC" });

function termLabel(date: string, today: string, buyout: boolean) {
  if (!date) return buyout ? "По договору" : "Нет графика";
  if (date < today) return "Задержка " + dayCount(elapsedDays(date, today));
  if (date === today) return "Сегодня";
  const days = elapsedDays(today, date);
  return days === 1 ? "Завтра" : "Через " + dayCount(days);
}

function OutstandingList({ a, show }: { a: Account; show: OpenSchedule }) {
  const today = day();
  const groups = outstandingGroups(a, today);
  if (!groups.length) return <p className="db-empty">Все дела закрыты</p>;
  return (
    <div className="pc-outstanding">
      {groups.map(({ key, title, total, items }) => (
        <section key={key} aria-label={title} data-bucket={key}>
          <h3>
            {key === "overdue" ? <Clock3 size={19} /> : <CalendarDays size={19} />}
            <span>{title}</span>
            <b>{money(total)}</b>
          </h3>
          {items.map(({ d, amount, date, planId }) => {
            const name = a.active.some((other) => other.id !== d.id && source(other) === source(d))
              ? caseTitle(d)
              : source(d);
            const term = termLabel(date, today, !!d.buyoutDealId);
            const otherYear = date && date.slice(0, 4) !== today.slice(0, 4);
            return (
              <button
                type="button"
                key={d.id + ":" + planId}
                aria-label={[name, date && dateLabel(date), term, money(amount)].filter(Boolean).join(", ")}
                onClick={() => show(d.id, date)}
              >
                {date ? (
                  <time dateTime={date} title={dateLabel(date)}>
                    <span>
                      {month.format(new Date(date)).slice(0, 3)}
                      {otherYear && " ’" + date.slice(2, 4)}
                    </span>
                    {Number(date.slice(-2))}
                  </time>
                ) : (
                  <span className="pc-no-date"><CalendarPlus size={20} /></span>
                )}
                <span className="pc-subject">
                  {name}
                  <small>{term}</small>
                </span>
                <b>{money(amount)}</b>
                <ChevronRight className="pc-go" size={17} aria-hidden />
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}

export function PaymentChart({
  a,
  showSchedule,
  initialDate,
  open,
  history,
  canSchedule,
  pay,
}: {
  a: Account;
  showSchedule: OpenSchedule;
  initialDate?: string;
  open: (id: number) => void;
  history: () => void;
  canSchedule: boolean;
  pay?: (n: number) => void;
}) {
  const [editing, edit] = useState<RecordCase>();
  if (a.all.length > 1) return <OutstandingList a={a} show={showSchedule} />;
  const d = a.head;
  const rows = a.plan;
  const count = rows.filter((p) => p.planId != null).length;
  const planned = count > 0;
  const form = new Intl.PluralRules("ru").select(count);
  const slots = paymentChart(a, day());
  // Оплата без связи со взносом не доказывает, что в эту дату был срок.
  const points = slots.filter((p) => p.due || p.left);
  const receipts = slots.filter((p) => !p.due && !p.left);
  return (
    <>
      {canSchedule && !d.buyoutDealId && (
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
      {!planned && !!rows.length && !d.paymentDueDate ? (
        <small>
          {d.buyoutDealId
            ? "Сроки платежей указаны в договоре выкупа."
            : "Выберите сумму взноса и дату первого платежа."}
        </small>
      ) : (
        points.length > 0 && (
          <PaymentTimeline
            initialDate={initialDate}
            key={d.id + ":" + d.scheduleKey}
            points={points}
            open={open}
            history={history}
            pay={pay}
          />
        )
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

export function PaymentTimeline({
  initialDate,
  points,
  open,
  history,
  pay,
}: {
  initialDate?: string;
  points: ChartPoint[];
  open: (id: number) => void;
  history: () => void;
  pay?: (n: number) => void;
}) {
  const [picked, pick] = useState(() => initialDate && points.some((p) => p.date === initialDate && p.left) ? initialDate : "");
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
      ? "Срок " + dateLabel(current.date) + (current.lateDays ? " · задержка " + dayCount(current.lateDays) : "")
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
            <span>{contractOnly(p) ? "По договору" : caption[p.status]}</span>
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
