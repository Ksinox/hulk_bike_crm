import { FineDetail, PendingRentDetail } from "../rentals/FineDetail";
import { useRentalDebt } from "@/lib/api/debt";
import { DepositChoice, useWallet } from "../rentals/DepositChoice";
import { useEffect, useRef, useState } from "react";
import { parseRubles, paymentPreview, shortcuts } from "./paymentTimeline";
import { createPortal } from "react-dom";
import { CheckCircle2, Clock3, X, ArrowUpRight } from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { useAddNote, useLogCall, useReceipt } from "@/lib/api/debtors";
import { toast } from "@/lib/toast";
import {
  allocate,
  caseTitle,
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
export function Basis({ d, open }: { d: RecordCase; open?: (id: number) => void }) {
  const rental = useRentalDebt(
    d.type === "rental_overdue" && !d.stage.startsWith("closed_") && !d.damageReportId && !d.buyoutDealId
      ? d.relatedRentalId
      : null,
  ).data;
  return (
    <section className="db-basis">
      <div className="db-basis-sum">
        <strong>{source(d)}</strong>
        <b>{d.stage.startsWith("closed_") ? "Закрыто" : money(d.remaining)}</b>
      </div>
      <small>
        Начислено {money(d.totalAmount)} · внесено {money(d.paid)}
      </small>
      {rental && (
        <>
          <FineDetail bill={rental.fineDetail} />
          {rental.events
            .filter((e) => e.kind === "manual_charge" && e.comment?.startsWith("Остаток при возврате"))
            .map((e) => (
              <small key={e.id}>{e.comment}</small>
            ))}
          <PendingRentDetail data={rental} />
          {(rental.parkingBalance ?? 0) > 0 && <small>Паркинг · {money(rental.parkingBalance!)}</small>}
          {rental.manualBalance > 0 && <small>Остаток начислений · {money(rental.manualBalance)}</small>}
        </>
      )}
      {(d.comment || d.report?.note || d.damageReportId || d.relatedRentalId || d.buyoutDealId) && (
        <>
          <p>{reason(d)}</p>
          {d.report?.note && d.comment && d.comment !== d.report.note && <p>{d.comment}</p>}
        </>
      )}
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
      {open && !!d.penalty && <p>В том числе пеня {money(d.penalty)}</p>}
      <div className="db-links">
        {d.relatedRentalId && (
          <button onClick={() => openRental(d.relatedRentalId!)}>
            Аренда {num(d.relatedRentalId)} <ArrowUpRight size={14} />
          </button>
        )}
        {open && (
          <button onClick={() => open(d.id)}>
            Посмотреть основание · {d.caseNumber} <ArrowUpRight size={14} />
          </button>
        )}
      </div>
    </section>
  );
}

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
  const choices = shortcuts(a);
  const initial =
    panel === "pay"
      ? choices[0]?.amount || a.total
      : panel === "call"
        ? a.promise?.amount || a.overdue || choices[0]?.amount || a.total
        : a.total;
  const [input, setInput] = useState(String(initial));
  const amount = parseRubles(input);
  const [mode, setMode] = useState("cash");
  const [split, setSplit] = useState("");
  const [parts, setParts] = useState<Record<number, string>>({});
  const shares = allocate(a, amount);
  for (const [id, value] of Object.entries(parts)) shares[+id] = parseRubles(value);
  function change(v: string) {
    setInput(v);
    setParts({});
  }
  const distribution = paymentPreview(a, shares);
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
  const lateAfter = Math.max(
    0,
    a.overdue - distribution.reduce((s, p) => s + (p.date && p.date < day() ? p.amount : 0), 0),
  );
  const single = distribution.length === 1 ? distribution[0] : undefined;
  const lateInRow = single?.date && single.date < day() && single.left === lateAfter && lateAfter > 0;
  const root = useRef<HTMLDivElement>(null);
  const paying = panel === "pay",
    calling = panel === "call",
    promised = calling && outcome === "promised";
  const wallet = useWallet(a.active[0]?.clientId, paying ? amount : 0, "debt");
  const cash = mode === "cash" ? wallet.due : mode === "transfer" ? 0 : parseRubles(split);
  const sum = Object.values(shares).reduce((s, n) => s + n, 0);
  const invalid =
    paying && Object.values(parts).some((v) => v !== "" && !/^0+$/.test(v) && !parseRubles(v))
      ? "Укажите доли в целых рублях"
      : (paying || promised) && (!amount || amount > a.total)
        ? "Укажите целую сумму от 1 ₽ до " + money(a.total)
        : paying && a.active.some((d) => shares[d.id]! > d.remaining)
          ? "Доля превышает остаток по делу"
          : paying && sum !== amount
            ? (sum > amount ? "Лишние " : "Распределите ещё ") + money(Math.abs(sum - Number(amount)))
            : paying && wallet.invalid
              ? "Проверьте депозит"
              : paying && wallet.due > 0 && mode === "mixed" && (cash <= 0 || cash >= wallet.due)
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
    root.current
      ?.querySelector<HTMLElement>(paying ? ".db-amount" : "input,textarea,button")
      ?.focus({ preventScroll: true });
    return () => back?.focus({ preventScroll: true });
  }, [paying]);
  useEffect(() => {
    // Клик по тексту может снять фокус с поля, но клавиатура остаётся в диалоге.
    const handleKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !root.current) return;
      if (e.key === "Escape" && !pending) {
        e.preventDefault();
        onClose();
      }
      if (e.key !== "Tab") return;
      const nodes = root.current.querySelectorAll<HTMLElement>(
        "button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)",
      );
      const first = nodes[0],
        last = nodes[nodes.length - 1];
      if (
        !root.current.contains(document.activeElement) ||
        document.activeElement === (e.shiftKey ? first : last)
      ) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [pending, onClose]);
  const save = async () => {
    if (pending || invalid || pay.isError) return;
    setError("");
    try {
      if (paying) {
        await pay.mutateAsync({
          requestId,
          wallet: wallet.payload,
          cash: wallet.due ? cash : 0,
          transfer: wallet.due ? wallet.due - cash : 0,
          parts: a.active
            .filter((d) => shares[d.id])
            .map((d) => ({
              id: d.id,
              amount: shares[d.id]!,
              expectedRemaining: d.remaining,
              expectedSchedule: d.scheduleKey,
            })),
        });
        toast.success(
          "Принято " + money(amount),
          (a.active.length === 1 ? a.head.caseNumber + " · " : "") +
            (amount === a.total ? "Долг погашен" : "Осталось " + money(a.total - Number(amount))),
        );
      } else if (calling) {
        await call.mutateAsync({
          id: a.head.id,
          outcome,
          promisedDate: promised ? date : undefined,
          promisedAmount: promised ? amount : undefined,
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
        className={"db-dialog" + (paying ? " db-payment" : "")}
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-labelledby="db-title"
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
              {a.name}
              {(paying || calling || panel === "note") && a.active.length === 1 && (
                <span className="block font-semibold text-ink">{caseTitle(a.active[0]!)}</span>
              )}
              {calling && <span className="block">Остаток по делу {money(a.total)}</span>}
              {panel === "details" && " · " + money(a.total)}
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
                value={input}
                onFocus={(e) => e.target.select()}
                onChange={(e) => change(e.target.value)}
              />
            </label>
          )}
          {paying && (
            <>
              {choices.length > 1 && (
                <div className="db-quick">
                  {choices.map((c) => (
                    <button
                      key={c.label}
                      aria-pressed={amount === c.amount && !Object.keys(parts).length}
                      onClick={() => change(String(c.amount))}
                    >
                      {c.label}
                      <b>{money(c.amount)}</b>
                    </button>
                  ))}
                </div>
              )}
              <DepositChoice value={wallet} disabled={pending} />
              {wallet.enabled && <p className="text-right font-semibold">Доплата {money(wallet.due)}</p>}
              {wallet.due > 0 && (
                <div className="db-options db-method">
                  {["cash", "transfer", "mixed"].map((m, i) => (
                    <button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>
                      {["Наличными", "Переводом", "Смешанно"][i]}
                    </button>
                  ))}
                </div>
              )}
              {wallet.due > 0 && mode === "mixed" && (
                <label>
                  Наличными, ₽
                  <input inputMode="numeric" value={split} onChange={(e) => setSplit(e.target.value)} />
                  <small>Переводом {money(Math.max(0, wallet.due - cash))}</small>
                </label>
              )}
              {a.active.length > 1 && (
                <>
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
                        value={parts[d.id] ?? (shares[d.id] || "")}
                        placeholder="0"
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setParts({ ...parts, [d.id]: e.target.value })}
                      />
                    </label>
                  ))}
                </>
              )}
              {!invalid && (
                <div className="db-forecast" aria-live="polite">
                  {distribution.length > 1 && <strong>По взносам</strong>}
                  {distribution.map((p, i) => (
                    <div key={i}>
                      {p.left ? <Clock3 size={18} /> : <CheckCircle2 size={18} />}
                      <span>
                        {p.date ? pretty(p.date) : "Без графика"}
                        {a.active.length > 1 ? " · " + source(p.d) : ""}
                        <small className={p.left && p.date && p.date < day() ? "db-red" : ""}>
                          {p.left
                            ? (lateInRow ? "Останется просрочено " : "Останется ") + money(p.left)
                            : p.date
                              ? "Взнос закроется"
                              : "Погашено полностью"}
                        </small>
                      </span>
                      <b>{money(p.amount)}</b>
                    </div>
                  ))}
                  {a.overdue > 0 && !lateInRow && (
                    <small className={lateAfter ? "db-red" : ""}>
                      {lateAfter ? "Просрочка после оплаты " + money(lateAfter) : "Просрочка будет погашена"}
                    </small>
                  )}
                  <strong>
                    {amount === a.total ? "Долг будет погашен" : "Остаток долга " + money(a.total - amount)}
                  </strong>
                </div>
              )}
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
          {promised && a.overdue > 0 && (
            <small className="db-late-note">
              Просрочка {money(a.overdue)} с {pretty(a.plan[0]!.date)} сохранится до оплаты.
            </small>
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
              {pending ? "Сохраняю…" : paying ? "Принять " + money(amount) : "Сохранить"}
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
