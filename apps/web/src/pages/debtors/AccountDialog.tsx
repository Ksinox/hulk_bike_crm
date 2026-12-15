import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, ArrowUpRight } from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { useAddNote, useLogCall, useReceipt } from "@/lib/api/debtors";
import { toast } from "@/lib/toast";
import {
  allocate,
  day,
  money,
  num,
  pretty,
  reason,
  shift,
  source,
  type Account,
  type RecordCase,
} from "./account";

export type Panel = "pay" | "call" | "note" | "explain" | "details";
export function openRental(rentalId: number) {
  navigate({ route: "rentals", rentalId, openTab: "debt", from: { route: "debtors" } });
}
export function Basis({ d, open }: { d: RecordCase; open: (id: number) => void }) {
  return (
    <section className="db-basis">
      <strong>{source(d)}</strong>
      <p>{reason(d)}</p>
      {d.rental && (
        <p>
          Аренда с {pretty(d.rental.start)} · план до {pretty(d.rental.planned)}
          {d.rental.end ? " · сдан " + pretty(d.rental.end) : ""} · {money(d.rental.rate)} за{" "}
          {d.rental.unit === "week" ? "неделю" : "сутки"}
        </p>
      )}
      {d.report && (
        <p>
          Акт от {pretty(d.report.createdAt)} на {money(d.report.total)}
          {d.report.deposit ? " · из залога " + money(d.report.deposit) : ""}
        </p>
      )}
      {!!d.penalty && <p>В том числе пеня {money(d.penalty)}</p>}
      <div>
        Начислено {money(d.remaining + d.paid)} · внесено {money(d.paid)} ·{" "}
        <b>{d.stage.startsWith("closed_") ? "Закрыто" : "остаток " + money(d.remaining)}</b>
      </div>
      <div className="db-links">
        {d.relatedRentalId && (
          <button onClick={() => openRental(d.relatedRentalId!)}>
            Аренда {num(d.relatedRentalId)} <ArrowUpRight size={14} />
          </button>
        )}
        <button onClick={() => open(d.id)}>
          {d.damageReportId ? "Акт и дело" : "Дело"} {d.caseNumber} <ArrowUpRight size={14} />
        </button>
      </div>
    </section>
  );
}

const digits = (s: string) => s.replace(/\D/g, "").slice(0, 9);
export function AccountDialog({
  a,
  panel,
  onClose,
  open,
}: {
  a: Account;
  panel: Panel;
  onClose: () => void;
  open: (id: number) => void;
}) {
  const [amount, setAmount] = useState(String(a.total));
  const [mode, setMode] = useState("cash");
  const [split, setSplit] = useState("");
  const [shares, setShares] = useState(() => allocate(a, a.total));
  const [outcome, setOutcome] = useState<"promised" | "answered" | "no_answer" | "refused">("promised");
  const [date, setDate] = useState(shift(day(), 1));
  const [hour, setHour] = useState("12:00");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const pay = useReceipt(),
    call = useLogCall(),
    note = useAddNote();
  const pending = pay.isPending || call.isPending || note.isPending;
  const root = useRef<HTMLDivElement>(null);
  const paying = panel === "pay",
    calling = panel === "call",
    promised = calling && outcome === "promised";
  const cash = mode === "cash" ? +amount : mode === "transfer" ? 0 : +split;
  const sum = Object.values(shares).reduce((s, n) => s + n, 0);
  const invalid =
    (paying || promised) && (!+amount || +amount > a.total)
      ? "Укажите от 1 ₽ до " + money(a.total)
      : paying && a.active.some((d) => shares[d.id]! > d.remaining)
        ? "Доля превышает остаток по делу"
        : paying && sum !== +amount
          ? (sum > +amount ? "Лишние " : "Распределите ещё ") + money(Math.abs(sum - Number(amount)))
          : paying && mode === "mixed" && (cash <= 0 || cash >= +amount)
            ? "Укажите наличную часть платежа"
            : calling &&
                (!date ||
                  date < day() ||
                  (!promised && (!hour || Date.parse(date + "T" + hour + ":00+03:00") <= Date.now())))
              ? "Проверьте дату и время"
              : panel === "note" && !text.trim()
                ? "Напишите заметку"
                : "";
  useEffect(() => {
    const back = document.activeElement as HTMLElement;
    root.current?.querySelector<HTMLElement>("input,textarea,button")?.focus({ preventScroll: true });
    return () => back?.focus({ preventScroll: true });
  }, []);
  const save = async () => {
    if (pending || invalid) return;
    setError("");
    try {
      if (paying) {
        await pay.mutateAsync({
          requestId,
          cash,
          transfer: +amount - cash,
          parts: a.active
            .filter((d) => shares[d.id])
            .map((d) => ({ id: d.id, amount: shares[d.id]!, expectedRemaining: d.remaining })),
        });
        toast.success(
          "Принято " + money(+amount),
          +amount === a.total ? "Долг погашен" : "Осталось " + money(a.total - Number(amount)),
        );
      } else if (calling) {
        await call.mutateAsync({
          id: a.head.id,
          outcome,
          promisedDate: promised ? date : undefined,
          promisedAmount: promised ? +amount : undefined,
          followUpAt: promised ? undefined : new Date(date + "T" + hour + ":00+03:00").toISOString(),
          note: text.trim() || undefined,
        });
        toast.success("Итог звонка сохранён");
      } else {
        await note.mutateAsync({ id: a.head.id, text: text.trim() });
        toast.success("Заметка добавлена");
      }
      onClose();
    } catch (e) {
      setError((e as Error).message || "Не удалось сохранить");
    }
  };
  return createPortal(
    <div
      className="db-ui db-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div
        className="db-dialog"
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-labelledby="db-title"
        onKeyDown={(e) => {
          if (e.key === "Escape" && !pending) onClose();
          if (e.key === "Tab") {
            const nodes = root.current!.querySelectorAll<HTMLElement>(
              "button:not(:disabled),input,textarea,select",
            );
            const first = nodes[0],
              last = nodes[nodes.length - 1];
            if (e.shiftKey && document.activeElement === first) {
              last?.focus();
              e.preventDefault();
            } else if (!e.shiftKey && document.activeElement === last) {
              first?.focus();
              e.preventDefault();
            }
          }
        }}
      >
        <header>
          <div>
            <h2 id="db-title">
              {
                {
                  pay: "Принять платёж",
                  call: "Итог звонка",
                  note: "Новая заметка",
                  explain: "Как объяснить долг",
                  details: "Дела и документы",
                }[panel]
              }
            </h2>
            <small>
              {a.name} · {money(a.total)}
            </small>
          </div>
          <button aria-label="Закрыть" className="db-btn" disabled={pending} onClick={onClose}>
            <X size={19} />
          </button>
        </header>
        <div className="db-content">
          {panel === "explain" && (
            <p>
              Общий долг на {pretty(day())} составляет <b>{money(a.total)}</b>.{" "}
              {a.overdue > 0 && "Из них просрочено " + money(a.overdue) + "."}
            </p>
          )}
          {(panel === "details" ? a.all : panel === "explain" ? a.active : []).map((d) => (
            <Basis key={d.id} d={d} open={open} />
          ))}
          {calling && (
            <div className="db-options">
              {(["promised", "answered", "no_answer", "refused"] as const).map((v) => (
                <button key={v} aria-pressed={outcome === v} onClick={() => setOutcome(v)}>
                  {
                    {
                      promised: "Обещал оплатить",
                      answered: "Перезвонить",
                      no_answer: "Не ответил",
                      refused: "Отказался",
                    }[v]
                  }
                </button>
              ))}
            </div>
          )}
          {(promised || paying) && (
            <label>
              {paying ? "Получено, ₽" : "Обещал внести, ₽"}
              <input
                inputMode="numeric"
                className="db-amount"
                value={amount}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  const v = digits(e.target.value);
                  setAmount(v);
                  setShares(allocate(a, +v));
                }}
              />
            </label>
          )}
          {paying && (
            <>
              <div className="db-options db-method">
                {["cash", "transfer", "mixed"].map((m, i) => (
                  <button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>
                    {["Наличные", "Перевод", "Смешанно"][i]}
                  </button>
                ))}
              </div>
              {mode === "mixed" && (
                <label>
                  Наличными, ₽
                  <input
                    inputMode="numeric"
                    value={split}
                    onChange={(e) => setSplit(digits(e.target.value))}
                  />
                  <small>Переводом {money(Math.max(0, +amount - cash))}</small>
                </label>
              )}
              <div>
                <b>Куда зачислить</b>
                <small>Сначала ближайшие по сроку взносы. Суммы можно изменить.</small>
              </div>
              {a.active.map((d) => (
                <label key={d.id} className="db-share">
                  <span>
                    {source(d)}
                    <small>Остаток {money(d.remaining)}</small>
                  </span>
                  <input
                    aria-label={source(d)}
                    inputMode="numeric"
                    value={shares[d.id] || ""}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setShares({ ...shares, [d.id]: +digits(e.target.value) })}
                  />
                </label>
              ))}
              {!invalid && <strong>После оплаты останется {money(a.total - Number(amount))}</strong>}
            </>
          )}
          {calling && (
            <div className="db-pair">
              <label>
                {promised ? "Оплата до" : "Следующий звонок"}
                <input type="date" min={day()} value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              {!promised && (
                <label>
                  Время, МСК
                  <input type="time" value={hour} onChange={(e) => setHour(e.target.value)} />
                </label>
              )}
            </div>
          )}
          {(calling || panel === "note") && (
            <label>
              {calling ? "Комментарий" : "Заметка"}
              <textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
            </label>
          )}
        </div>
        {(paying || calling || panel === "note") && (
          <footer>
            {(invalid || error) && (
              <p role="alert" className="db-red">
                {invalid || error}
              </p>
            )}
            <button
              className="db-btn db-primary"
              disabled={pending || !!invalid || pay.isError}
              onClick={save}
            >
              {pending ? "Сохраняю…" : paying ? "Принять " + money(+amount) : "Сохранить"}
            </button>
            {pay.isError && (
              <small>Закройте окно и проверьте историю платежей перед повторной оплатой.</small>
            )}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}
