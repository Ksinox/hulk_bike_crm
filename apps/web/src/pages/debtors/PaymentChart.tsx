import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ReceiptText,
  AlertCircle,
} from "lucide-react";
import { day, money, pretty, source, time, type Account } from "./account";
import { paymentChart, type ChartPoint } from "./paymentTimeline";
import "./paymentChart.css";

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
  const points = paymentChart(a);
  const [picked, pick] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const current = points.find((p) => p.key === picked) ?? points.find((p) => p.left) ?? points.at(-1);
  const index = current ? points.indexOf(current) : 0;
  useLayoutEffect(() => {
    const rail = ref.current;
    const target = rail?.children[index] as HTMLElement | undefined;
    if (!rail || !target) return;
    const reveal = () => {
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
  if (!current) return <p className="db-empty">Нет платежей по делу</p>;
  const move = (i: number, focus = false) => {
    if (!points[i]) return;
    pick(points[i].key);
    if (focus) (ref.current?.children[i] as HTMLElement)?.focus({ preventScroll: true });
  };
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
            <span>{caption[p.status]}</span>
          </button>
        ))}
      </div>
      <div className="pc-detail" aria-live="polite" key={current.key} data-state={current.status}>
        <div className="pc-nav">
          <strong>
            {current.due
              ? "Взнос " + dateLabel(current.date)
              : current.left
                ? "Срок не назначен"
                : "Оплата " + dateLabel(current.date)}
            {!!current.left && !!current.paid && " · " + money(current.total)}
          </strong>
          {current.lateDays > 0 && (
            <span>
              {current.left ? "Просрочка" : "Задержка"} {current.lateDays} дн.
            </span>
          )}
          {points.length > 1 && (
            <div>
              <button aria-label="Предыдущий срок" onClick={() => move(index - 1)} disabled={!index}>
                <ChevronLeft size={19} />
              </button>
              <button
                aria-label="Следующий срок"
                onClick={() => move(index + 1)}
                disabled={index === points.length - 1}
              >
                <ChevronRight size={19} />
              </button>
            </div>
          )}
        </div>
        {current.left > 0 && current.paid > 0 && (
          <>
            <div className="pc-meter" aria-hidden>
              <i style={{ width: (100 * current.paid) / current.total + "%" }} />
            </div>
            <div className="pc-split">
              <b>Внесено {money(current.paid)}</b>
              <b>Осталось {money(current.left)}</b>
            </div>
          </>
        )}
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
    </section>
  );
}
