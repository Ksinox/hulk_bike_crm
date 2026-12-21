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
import { accounts, caseTitle, day, money, pretty, source, time, type Account, type RecordCase } from "./account";
import { paymentChart, type ChartPoint } from "./paymentTimeline";
import "./paymentChart.css";
import { ScheduleBuilderDialog } from "./ScheduleBuilderDialog";
import { AccountDialog } from "./AccountDialog";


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
const statusLabel = (p: ChartPoint) =>
  p.status === "paid" && p.latest && day(p.latest) < p.date ? "Досрочно" : caption[p.status];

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
}: {
  a: Account;
  open: (id: number) => void;
  history: () => void;
}) {
  const [picked, pick] = useState<number>();
  const [editing, edit] = useState<RecordCase>();
  const [paying, pay] = useState<Account>();
  const cases = a.active.length ? a.active : a.all;
  const d = cases.find(c => c.id === picked) ?? a.plan[0]?.d ?? cases[0]!;
  const rows = a.plan.filter(p => p.d.id === d.id);
  const planned = rows.some(p => p.planId != null);
  const points = paymentChart(a, day(), d.id);
  return (
    <>
      {cases.length > 1 && <div className="flex flex-wrap gap-2 pt-4" role="group" aria-label="Выберите дело">
        {cases.map(c => <button key={c.id} aria-pressed={c.id===d.id}
          className="rounded-xl bg-surface-soft px-3 py-2.5 text-sm font-medium aria-pressed:bg-blue-50 aria-pressed:text-blue-700"
          onClick={()=>pick(c.id)}>{caseTitle(c)}</button>)}
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-5">
        <div className="grid gap-1">
          <strong className="text-[15px]">{caseTitle(d)}</strong>
          <span className="text-sm text-muted">
            {!rows.length ? "Дело закрыто" : planned
              ? "Осталось " + money(d.remaining) + " · взносов " + rows.length
              : money(d.remaining) + (d.paymentDueDate ? " до " + pretty(d.paymentDueDate) : " · без срока оплаты")}
          </span>
        </div>
        {!!rows.length && !d.buyoutDealId && (
          <button type="button" className="db-btn db-primary" onClick={()=>edit(d)}>
            <CalendarPlus size={17}/>{planned ? "Изменить график" : "Составить график"}
          </button>
        )}
      </div>
      {!planned && rows.length && !points.some(p=>p.paid) ? (
        <p className="mt-4 rounded-xl bg-surface-soft p-3 text-sm text-muted">
          {d.buyoutDealId ? "Сроки платежей указаны в договоре выкупа." :
          "Рассрочка не согласована. Договоритесь с клиентом о первом платеже, сумме и периодичности взносов."}
        </p>
      ) : <PaymentTimeline key={d.id + ":" + d.scheduleKey} points={points} open={open} history={history}/>}
      {a.active.length > 1 && <button className="db-btn mt-3" onClick={()=>pay(accounts([d])[0])}>
        Принять платёж по делу {d.caseNumber}
      </button>}
      {paying && <AccountDialog a={paying} panel="pay" open={open} onClose={()=>pay(undefined)}/>}
      {editing && <ScheduleBuilderDialog debtorId={editing.id} caseNumber={editing.caseNumber}
        basis={caseTitle(editing)} editing={editing.plan.some(p=>!p.paidAt)} expectedSchedule={editing.scheduleKey}
        remaining={editing.remaining} onClose={()=>edit(undefined)} onCreated={()=>{pick(editing.id);edit(undefined)}}/>}
    </>
  );
}

export function PaymentTimeline({points,open,history}: {
  points: ChartPoint[]; open: (id:number)=>void; history: ()=>void;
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
      : !current.due
        ? "Срок не назначен"
        : current.lateDays
          ? "Задержка " + current.lateDays + " дн."
          : "К оплате " + dateLabel(current.date);
  const context = partial
    ? "Взнос за " + dateLabel(current.date)
    : current.lateDays && !current.left
      ? "Задержка " + current.lateDays + " дн."
      : current.left && current.due
        ? "Взнос " + money(current.total)
        : current.due
          ? "За " + dateLabel(current.date)
          : current.left
            ? money(current.left)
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
              dateLabel(p.date),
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
            <span>{dateLabel(p.date)}</span>
            <SymbolMark point={p} />
            <b>{money(p.left || p.total)}</b>
            <span>{p.status === "future" ? "" : statusLabel(p)}</span>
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
