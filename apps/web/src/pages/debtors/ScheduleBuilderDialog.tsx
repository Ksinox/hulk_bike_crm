import { useMemo, useState, useRef, useEffect } from "react";
import { CalendarRange, Check, X } from "lucide-react";
import { useCreateSchedule } from "@/lib/api/debtors";
import { toast } from "@/lib/toast";
import { scheduleInput, type ScheduleMode } from "./scheduleInput";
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
  const [mode, setMode] = useState<ScheduleMode>("by_amount");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector("input")?.focus();
    return () => el.close();
  }, []);
  const [perPayment, setPerPayment] = useState<string>("");
  const [count, setCount] = useState<string>(String(Math.min(remaining, 3)));
  const [freq, setFreq] = useState<Freq>("monthly");
  const [startDate, setStartDate] = useState<string>(day());
  const create = useCreateSchedule();

  const totalNum = remaining;
  const byAmount = mode === "by_amount";
  const raw = byAmount ? perPayment : count;
  const update = byAmount ? setPerPayment : setCount;
  const {min, max, error, value} = scheduleInput(mode, raw, remaining);
  const presets = (byAmount ? [300, 500, 1000, 2000, 5000] : [2, 3, 6, 12])
    .filter(n => n >= min && (byAmount ? n < max : n <= max));
  const label = byAmount ? "Сумма одного платежа" : "Количество платежей";

  const preview = useMemo(() => {
    if (value === null) return [];
    const [y, m, dd] = startDate.split("-").map(Number);
    if (!y || !m || !dd) return [];
    const base = new Date(y, m - 1, dd);
    const rows: { n: number; date: Date; amount: number }[] = [];
    if (mode === "by_amount") {
      const cnt = Math.ceil(totalNum / value);
      let left = totalNum;
      for (let i = 0; i < cnt; i++) {
        const amount = Math.min(value, left);
        rows.push({ n: i + 1, date: addPeriod(base, i, freq), amount });
        left -= amount;
      }
    } else {
      const baseAmt = Math.floor(totalNum / value);
      const rem = totalNum - baseAmt * value;
      for (let i = 0; i < value; i++) {
        rows.push({
          n: i + 1,
          date: addPeriod(base, i, freq),
          amount: baseAmt + (i === value - 1 ? rem : 0),
        });
      }
    }
    return rows;
  }, [mode, totalNum, value, freq, startDate]);

  // Без этой проверки new Date(26, ...) молча заменит введённый год на 1926.
  const dateError = !startDate ? "Укажите дату первого платежа"
    : !/^[1-9]\d{3}-/.test(startDate) ? "Введите полный четырёхзначный год"
    : (preview.at(-1)?.date.getFullYear() ?? 0) > 9999 ? "Последний взнос выходит за пределы 9999 года"
    : "";
  const canCreate = !dateError && preview.length > 0 && !create.isPending;

  const submit = async () => {
    if (!canCreate || value === null) return;
    try {
      await create.mutateAsync({
        id: debtorId,
        mode,
        totalAmount: totalNum,
        expectedRemaining: remaining, expectedSchedule,
        perPayment: mode === "by_amount" ? value : undefined,
        count: mode === "by_count" ? value : undefined,
        startDate,
        frequency: freq,
      });
      toast.success(
        editing ? "График изменён" : "График создан",
        `Взносов — ${preview.length} на сумму ${fmtNum(totalNum)} ₽`,
      );
      onCreated();
    } catch (e) {
      toast.error("Не удалось", (e as Error).message);
    }
  };

  return createPortal(
    <dialog ref={ref} aria-label="График платежей" onCancel={e=>{ e.preventDefault(); if(!create.isPending) onClose(); }}
      className="debt-plan-editor fixed inset-0 m-auto max-h-none w-full max-w-[550px] overflow-hidden bg-white text-ink shadow-card-lg backdrop:bg-ink/40 backdrop:backdrop-blur-sm sm:rounded-[22px]">
      <div className="flex h-[100dvh] flex-col overflow-hidden sm:h-auto sm:max-h-[92dvh]">
        <header className="flex items-start justify-between gap-2 border-b border-border p-5">
          <div>
            <div className="mb-1 inline-flex items-center gap-2 text-sm text-muted">
              <CalendarRange size={16}/> {basis ?? caseNumber}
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

          <div className="mb-4">
            <label htmlFor="plan-value" className="mb-1.5 block text-sm font-semibold">{label}</label>
            <div className="db-plan-field" data-invalid={!!error}>
              <input id="plan-value" inputMode="numeric" autoComplete="off"
                aria-label={label} aria-invalid={!!error} aria-describedby="plan-hint"
                placeholder={byAmount ? fmtNum(Math.min(max, Math.max(min, 1000))) : "1"}
                value={raw} onChange={event => update(event.target.value)}
                className="min-w-0 flex-1 border-none bg-transparent p-0 text-[18px] font-semibold tabular-nums text-ink"/>
              <span className="text-sm text-muted">{byAmount ? "₽" : "платежей"}</span>
            </div>
            <p id="plan-hint" aria-live="polite" className={`mt-1.5 text-[13px] ${error ? "text-red-700" : "text-muted"}`}>
              {error || (byAmount
                ? min === max ? "Остаток долга — 1 ₽" : `От ${fmtNum(min)} до ${fmtNum(max)} ₽ за взнос`
                : max === 1 ? "Доступен один платёж" : `От 1 до ${max} платежей`)}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {presets.map(n => (
                <button key={n} type="button" onClick={() => update(String(n))}
                  className="rounded-full border border-border px-3 py-1.5 text-[13px] font-semibold text-ink-2 hover:border-blue-600">
                  {fmtNum(n)}
                </button>
              ))}
              {byAmount && max > 0 &&
                <button type="button" onClick={() => update(String(max))}
                  className="rounded-full bg-blue-50 px-3 py-1.5 text-[13px] font-semibold text-blue-700 hover:bg-blue-100">
                  Весь долг
                </button>}
            </div>
          </div>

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
            <input type="date" aria-label="Первый платёж" min="1000-01-01" max="9999-12-31"
              aria-invalid={!!dateError} aria-describedby={dateError ? "plan-date-error" : undefined}
              className="h-11 w-full min-w-0 rounded-xl border border-border px-3 text-base aria-[invalid=true]:border-red-600"
              value={startDate} onChange={e=>setStartDate(e.target.value)}/>
            {dateError && <p role="alert" id="plan-date-error" className="mt-1.5 text-[13px] text-red-700">{dateError}</p>}
          </div>

          {/* Превью */}
          {!dateError && preview.length > 0 && (
            <div className="rounded-[14px] border border-border bg-surface-soft/50 p-4">
              <div className="mb-2 flex items-center justify-between text-sm font-semibold text-ink">
                <span>Взносов {preview.length}</span>
                <span>Итого {fmtNum(preview.reduce((s, r) => s + r.amount, 0))} ₽</span>
              </div>
              <div className="space-y-0.5">
                {preview.map((r) => (
                  <div
                    key={r.n}
                    className="flex items-center justify-between rounded-[8px] bg-white px-3 py-1.5 text-[14px]"
                  >
                    <span className="font-mono text-xs text-muted">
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
            disabled={!canCreate}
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
