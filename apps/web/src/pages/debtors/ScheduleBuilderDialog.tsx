import { useMemo, useState, useRef, useEffect } from "react";
import { CalendarRange, Check, X } from "lucide-react";
import { useCreateSchedule } from "@/lib/api/debtors";
import { toast } from "@/lib/toast";
import { day } from "./account";
import { createPortal } from "react-dom";

/**
 * Диалог формирования графика платежей.
 *
 * Два режима:
 *  - «По сумме платежа» — клиент называет комфортную сумму (напр. 500 ₽),
 *    мы делим остаток на платежи этого размера (хвост — меньшим финальным).
 *  - «По количеству» — указываем число платежей, делим поровну.
 *
 * Периодичность: ежедневно / еженедельно / раз в 2 недели / ежемесячно.
 * Живое превью строк перед созданием.
 */

type Freq = "daily" | "every3" | "weekly" | "biweekly" | "monthly";
type Mode = "by_amount" | "by_count";

const FREQ: { id: Freq; label: string }[] = [
  { id: "daily", label: "День" },
  { id: "every3", label: "3 дня" },
  { id: "weekly", label: "Неделя" },
  { id: "biweekly", label: "2 недели" },
  { id: "monthly", label: "Месяц" },
];

function addPeriod(base: Date, i: number, freq: Freq): Date {
  const out = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  if (freq === "daily") out.setDate(out.getDate() + i);
  else if (freq === "every3") out.setDate(out.getDate() + i * 3);
  else if (freq === "weekly") out.setDate(out.getDate() + i * 7);
  else if (freq === "biweekly") out.setDate(out.getDate() + i * 14);
  else {
    out.setMonth(out.getMonth() + i, 1);
    const last = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
    out.setDate(Math.min(last, base.getDate()));
  }
  return out;
}

function fmtDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
}
function fmtNum(n: number): string {
  return Math.round(n).toLocaleString("ru-RU");
}

export function ScheduleBuilderDialog({
  debtorId, expectedSchedule, editing, basis,
  remaining,
  caseNumber,
  onClose,
  onCreated,
}: {
  debtorId: number; expectedSchedule?: string; editing: boolean; basis?: string;
  remaining: number;
  caseNumber: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [mode, setMode] = useState<Mode>("by_amount");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector("input")?.focus();
    return () => el.close();
  }, []);
  const [perPayment, setPerPayment] = useState<string>("");
  const [count, setCount] = useState<string>("3");
  const [freq, setFreq] = useState<Freq>("monthly");
  const [startDate, setStartDate] = useState<string>(day());
  const create = useCreateSchedule();

  const totalNum = remaining;
  const perNum = Math.floor(Number(perPayment) || 0);
  const countNum = Math.floor(Number(count) || 0);

  const preview = useMemo(() => {
    if (totalNum <= 0) return [];
    const [y, m, dd] = startDate.split("-").map(Number);
    if (!y || !m || !dd) return [];
    const base = new Date(y, m - 1, dd);
    const rows: { n: number; date: Date; amount: number }[] = [];
    if (mode === "by_amount") {
      if (perNum <= 0) return [];
      const cnt = Math.ceil(totalNum / perNum);
      if (cnt > 120) return [];
      let left = totalNum;
      for (let i = 0; i < cnt; i++) {
        const amount = Math.min(perNum, left);
        rows.push({ n: i + 1, date: addPeriod(base, i, freq), amount });
        left -= amount;
      }
    } else {
      if (countNum < 1 || countNum > 60 || countNum > totalNum) return [];
      const baseAmt = Math.floor(totalNum / countNum);
      const rem = totalNum - baseAmt * countNum;
      for (let i = 0; i < countNum; i++) {
        rows.push({
          n: i + 1,
          date: addPeriod(base, i, freq),
          amount: baseAmt + (i === countNum - 1 ? rem : 0),
        });
      }
    }
    return rows;
  }, [mode, totalNum, perNum, countNum, freq, startDate]);

  const canCreate =
    totalNum > 0 &&
    preview.length > 0 &&
    (mode === "by_amount" ? perNum > 0 : countNum >= 1);

  const submit = async () => {
    if (!canCreate) return;
    try {
      await create.mutateAsync({
        id: debtorId,
        mode,
        totalAmount: totalNum,
        expectedRemaining: remaining, expectedSchedule,
        perPayment: mode === "by_amount" ? perNum : undefined,
        count: mode === "by_count" ? countNum : undefined,
        startDate,
        frequency: freq,
      });
      toast.success(
        editing ? "График изменён" : "График создан",
        `${preview.length} платежей на ${fmtNum(totalNum)} ₽`,
      );
      onCreated();
    } catch (e) {
      toast.error("Не удалось", (e as Error).message);
    }
  };

  return createPortal(
    <dialog ref={ref} aria-label="График платежей" onCancel={e=>{ e.preventDefault(); if(!create.isPending) onClose(); }}
      className="fixed inset-0 m-auto max-h-none w-full max-w-[550px] overflow-hidden bg-white text-ink shadow-card-lg backdrop:bg-ink/40 backdrop:backdrop-blur-sm sm:rounded-[22px]">
      <div className="flex h-[100dvh] flex-col overflow-hidden sm:h-auto sm:max-h-[92dvh]">
        <header className="flex items-start justify-between gap-2 border-b border-border p-5">
          <div>
            <div className="mb-1 inline-flex items-center gap-2 text-sm text-muted">
              <CalendarRange size={16}/> {basis ? basis + " · " : ""}{caseNumber}
            </div>
            <h3 className="text-xl font-bold tracking-tight">График платежей</h3>
          </div>
          <button type="button" aria-label="Закрыть" disabled={create.isPending}
            onClick={onClose} className="grid size-10 place-items-center rounded-full bg-surface-soft text-muted">
            <X size={18}/>
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-4 sm:p-5">
          {editing && <p className="mb-4 text-sm text-muted">Новые сроки заменят прежние только для остатка долга. Все поступления сохранятся.</p>}
          {/* Режим */}
          <div className="mb-4 grid grid-cols-2 gap-2">
            <ModeBtn
              active={mode === "by_amount"}
              onClick={() => setMode("by_amount")}
              title="По сумме"
              hint="размер взноса"
            />
            <ModeBtn
              active={mode === "by_count"}
              onClick={() => setMode("by_count")}
              title="По количеству"
              hint="число платежей"
            />
          </div>

          {/* Параметр режима */}
          {mode === "by_amount" ? (
            <div className="mb-4">
              <Label>Сумма одного платежа</Label>
              <div className="flex items-baseline gap-2 rounded-[12px] border border-border bg-white px-4 py-2.5 focus-within:border-blue-600">
                <input
                  inputMode="numeric"
                  aria-label="Сумма одного платежа" placeholder="Например, 1 000"
                  value={perPayment}
                  onChange={(e) =>
                    setPerPayment(e.target.value.replace(/[^\d]/g, ""))
                  }
                  className="min-w-0 flex-1 border-none bg-transparent p-0 text-[18px] font-semibold text-ink outline-none"
                />
                <span className="text-[14px] text-muted-2">₽ / платёж</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[300, 500, 1000, 2000, 5000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setPerPayment(String(v))}
                    className="rounded-full border border-border px-3 py-1 text-[12px] font-semibold text-ink-2 hover:border-ink"
                  >
                    {fmtNum(v)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mb-4">
              <Label>Количество платежей</Label>
              <div className="flex items-baseline gap-2 rounded-[12px] border border-border bg-white px-4 py-2.5 focus-within:border-blue-600">
                <input
                  inputMode="numeric"
                  aria-label="Количество платежей" value={count}
                  onChange={(e) =>
                    setCount(e.target.value.replace(/[^\d]/g, ""))
                  }
                  className="min-w-0 flex-1 border-none bg-transparent p-0 text-[18px] font-semibold text-ink outline-none"
                />
                <span className="text-[14px] text-muted-2">платежей</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[2, 3, 6, 12].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setCount(String(v))}
                    className="rounded-full border border-border px-3 py-1 text-[12px] font-semibold text-ink-2 hover:border-ink"
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Периодичность */}
          {((mode==="by_amount" && perNum>0 && Math.ceil(totalNum/perNum)>120) || (mode==="by_count" && countNum>Math.min(totalNum,60))) &&
            <p role="alert" className="mb-3 text-sm text-red-700">{mode==="by_amount" ? "Увеличьте взнос. В графике может быть до 120 платежей." : "Допустимо взносов от 1 до " + Math.min(totalNum,60)}</p>}
          <Label>Интервал между взносами</Label>
          <div className="mb-4 grid grid-cols-5 gap-1">
            {FREQ.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={freq===f.id} onClick={() => setFreq(f.id)}
                className={`h-10 rounded-[10px] border text-[12.5px] font-semibold transition-colors ${
                  freq === f.id
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-border text-ink-2 hover:border-ink"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Дата первого платежа */}
          <Label>Первый платёж</Label>
          <div className="mb-5">
            <input type="date" aria-label="Первый платёж" className="h-11 w-full min-w-0 rounded-xl border border-border px-3 text-base" value={startDate} onChange={e=>setStartDate(e.target.value)}/>
          </div>

          {/* Превью */}
          {preview.length > 0 && (
            <div className="rounded-[14px] border border-border bg-surface-soft/50 p-4">
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-2">
                <span>Взносов · {preview.length}</span>
                <span>итог {fmtNum(preview.reduce((s, r) => s + r.amount, 0))} ₽</span>
              </div>
              <div className="space-y-0.5">
                {preview.map((r) => (
                  <div
                    key={r.n}
                    className="flex items-center justify-between rounded-[8px] bg-white px-3 py-1.5 text-[12.5px]"
                  >
                    <span className="font-mono text-[10.5px] text-muted-2">
                      {r.n}
                    </span>
                    <span className="text-ink-2">{fmtDate(r.date)}</span>
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {fmtNum(r.amount)} ₽
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <footer className="flex items-center gap-2.5 border-t border-border bg-surface-soft p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
          <div className="ml-auto text-right"><div className="text-xs text-muted">Остаток долга</div>
            <b className="text-lg tabular-nums">{fmtNum(remaining)} ₽</b>
          </div>
          <button
            type="button"
            disabled={!canCreate || create.isPending}
            onClick={submit}
            className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-blue-600 px-4 text-[14px] font-semibold text-white shadow-card-sm hover:bg-blue-700 disabled:opacity-40"
          >
            <Check size={15} /> {editing ? "Сохранить" : "Создать график"}
          </button>
        </footer>
      </div>
    </dialog>, document.body
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
      {children}
    </div>
  );
}

function ModeBtn({
  active,
  onClick,
  title,
  hint,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active} onClick={onClick}
      className={`flex flex-col items-start rounded-[12px] border px-4 py-2.5 text-left transition-colors ${
        active ? "border-blue-600 bg-blue-600 text-white" : "border-border hover:border-ink"
      }`}
    >
      <span className="text-[14px] font-semibold">{title}</span>
      <span
        className={`text-[11px] ${active ? "text-white/60" : "text-muted-2"}`}
      >
        {hint}
      </span>
    </button>
  );
}
