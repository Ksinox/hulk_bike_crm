import { useState } from "react";
import { Check, ChevronDown, Gift, Play, SquareParking, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { Rental } from "@/lib/mock/rentals";
import { PARKING_MAX_DAYS, useEndParking, useDeleteParking, useForgiveParking, type ParkingSession } from "@/lib/api/parking";
import { ParkingDrawer } from "./ParkingDialog";
import { Change, focusRing, Outcome, ParkingPanel, ParkingSubmit, ReturnDate, secondary } from "./ParkingPanel";
import { dayCount, dayLabel, dayOfWeek, distance, money, planDate, plus, rangeLabel, resumeQuote, ru, todayMsk } from "./parkingDates";
import { useCanRollbackRental, requireRentalRollback } from "../rentalRollbackAccess";
import { toastRentalDone } from "../rentalUndo";

type Operation = "resume" | "cancel" | "forgive" | "pay";
type Props = { rental: Rental; session: ParkingSession };

export function ParkingActions({ rental, session: s, banner = false }: Props & { banner?: boolean }) {
  const [action, setAction] = useState<Operation | null>(null);
  const close = () => setAction(null);
  const active = s.status === "active";
  const future = s.startDate > todayMsk();
  const due = Math.max(0, s.amount - s.paidAmount);
  const canForgive = !s.waiver && s.amount > 0;
  const canCancel = useCanRollbackRental();
  const canResume = active && rental.status === "active" && (!future || canCancel);
  const actions = (
    <>
      {canResume && (
        <button type="button" onClick={() => setAction(future ? "cancel" : "resume")}
          className={cn(focusRing, "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold",
            banner ? "bg-surface text-ink shadow-card-sm hover:bg-yellow-100 max-sm:w-full"
              : future ? "text-red-ink hover:bg-red-soft" : "bg-blue-50 text-blue-700 hover:bg-blue-100")}>
          {!future && <Play size={14} />}{future ? "Отменить паркинг" : "Возобновить аренду"}
        </button>
      )}
      {!banner && due > 0 && (
        <button type="button" onClick={() => setAction("pay")}
          className={cn(secondary, "bg-blue-50 hover:bg-blue-100")}><Wallet size={15}/>Оплатить</button>
      )}
      {!banner && canForgive && (
        <button type="button" onClick={() => setAction("forgive")} className={cn(secondary, "text-ink-2 hover:bg-surface-soft")}>
          <Gift size={15}/>Сделать паркинг бесплатным
        </button>
      )}
      {action === "pay" && due > 0 && <ParkingDrawer rental={rental} startIso={s.startDate} days={s.days}
        settle={{ sessionId: s.id, amount: due }} onClose={close} />}
      {action && action !== "pay" && (action !== "cancel" || canCancel) && <ParkingChange rental={rental} session={s} action={action} onClose={close} />}
    </>
  );
  if (banner) return actions;
  return <ParkingSessionLine session={s} today={todayMsk()}
    actions={canResume || canForgive || due > 0 ? actions : null} />;
}

export function ParkingSessionLine({ session: s, today, actions }: {
  session: ParkingSession; today: string; actions?: React.ReactNode;
}) {
  const active = s.status === "active";
  const future = s.startDate > today;
  const due = Math.max(0, s.amount - s.paidAmount);
  return (
    <section className="space-y-2 py-3 text-[13px]" data-parking-start={s.startDate}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div>
          <div className="flex items-center gap-1.5 font-bold">
            <SquareParking size={16} className={active ? "text-yellow-700" : "text-muted"}/>
            {active ? future ? "Паркинг запланирован" : "На паркинге" : "Паркинг завершён"}
          </div>
          <p className="mt-1 text-muted">{active && !s.prepaid ? "С " + dayLabel(s.startDate) + " · до снятия" : rangeLabel(s.startDate, s.endDate) + (s.endDate.slice(0, 4) !== today.slice(0, 4) && s.startDate.slice(0, 4) === s.endDate.slice(0, 4) ? " " + s.endDate.slice(0, 4) : "") + " · " + dayCount(s.days)}</p>
        </div>
        <div className="text-right">
          <div className={cn("font-bold tabular-nums", due > 0 ? "text-red-ink" : "text-green-ink")}>
            {s.waiver ? s.waiver === "full" ? "Бесплатно" : "Долг списан" :
              !s.ratePerDay ? "Бесплатно" : due ? "Долг " + money(due) : s.amount ? "Оплачено " + money(s.paidAmount) : "0 ₽"}
          </div>
          {s.paidAmount > 0 && (due > 0 || s.waiver) && <p className="mt-1 text-muted">Внесено {money(s.paidAmount)}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">{actions}</div>}
    </section>
  );
}

function ResumeDates({ session: s, value, onChange, today, canCancel }: { canCancel: boolean; session: ParkingSession; value: string; onChange: (date: string) => void; today: string }) {
  const last = s.prepaid ? s.endDate : plus(s.startDate, PARKING_MAX_DAYS - 1);
  const latest = plus(last < today ? last : today, 1);
  const showUntil = s.prepaid && last > latest ? last : latest;
  const count = Math.min(PARKING_MAX_DAYS + 1, distance(s.startDate, showUntil) + 1);
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-bold">Первый день поездок</legend>
      <div className={cn("mt-3 grid gap-y-2", count === 8 && "max-[385px]:!grid-cols-4", count === 7 && "max-[340px]:!grid-cols-4")} style={{ gridTemplateColumns: "repeat(" + count + ", minmax(0, 1fr))" }}>
        {Array.from({ length: count }, (_, n) => {
          const iso = plus(s.startDate, n);
          const selected = iso === value;
          const before = iso < value;
          const rollback = !n && !canCancel;
          const disabled = rollback || iso > latest;
          return (
            <label key={iso} className={cn("relative flex flex-col items-center pb-0.5",
              disabled ? "cursor-not-allowed" : "cursor-pointer")} title={rollback ? "Отменить период может только директор" : disabled ? "Можно выбрать не позднее завтрашнего дня" : ru(iso)}>
              <span className="mb-1.5 text-xs font-medium capitalize text-muted">{dayOfWeek(iso)}</span>
              <input type="radio" name="resume" className="peer sr-only" value={iso} aria-label={ru(iso)}
                disabled={disabled} checked={selected} onChange={() => onChange(iso)} />
              <span className={cn("grid min-h-11 w-full place-items-center text-base font-semibold tabular-nums transition-colors duration-150 peer-focus-visible:z-10 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-700 peer-focus-visible:ring-offset-2",
                before ? "bg-yellow-100 text-yellow-950 hover:bg-yellow-200" : "bg-blue-50 text-blue-800",
                !n && "rounded-l-xl", iso === plus(value, -1) && "rounded-r-xl",
                n === count - 1 && "rounded-r-xl", selected && "rounded-xl bg-blue-600 text-white",
                !before && !selected && !disabled && "hover:bg-blue-100",
                disabled && "text-blue-800/60")}>
                {Number(iso.slice(-2))}
              </span>
              {iso === today && <span className={cn("absolute bottom-1.5 size-1 rounded-full", selected ? "bg-white" : "bg-ink")}/>}
            </label>
          );
        })}
      </div>
      <div className="mt-2.5 flex flex-wrap justify-between gap-x-2 gap-y-1 text-xs font-medium">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-yellow-400"/>
          {value === s.startDate ? "Без паркинга" : "Паркинг " + rangeLabel(s.startDate, plus(value, -1))}</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-blue-600"/>
          Аренда с {dayLabel(value)}</span>
      </div>
    </fieldset>
  );
}

export function ParkingAtSettlement({ rental, session: s }: Props) {
  const [open, setOpen] = useState(false);
  const period = rangeLabel(s.startDate, s.endDate);
  if (s.waiver) return (
    <p role="status" className="flex items-center gap-2 text-[13px] font-semibold text-green-ink">
      <Check size={16} className="shrink-0" />
      {s.waiver === "full" ? "Паркинг " + period + " · бесплатно" : "Долг за паркинг " + period + " списан"}
    </p>
  );
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="space-y-1 text-[13px]">
        <p className="font-semibold">Паркинг {period} · долг {money(s.amount - s.paidAmount)}</p>
        <p className="text-muted">
          {s.freeFirstDay && "1-й день бесплатно · "}
          {Math.max(0, s.days - Number(s.freeFirstDay))} дн. × {money(s.ratePerDay)}
          {s.paidAmount > 0 && " · внесено " + money(s.paidAmount)}
        </p>
      </div>
      <button type="button" className={cn(secondary, "bg-surface")} onClick={() => setOpen(true)}>
        <Gift size={15}/>Сделать паркинг бесплатным
      </button>
      {open && <ParkingChange rental={rental} session={s} action="forgive" onClose={() => setOpen(false)} atReturn />}
    </div>
  );
}

function ParkingChange({ rental, session: s, action, onClose, atReturn }: Props & { action: Exclude<Operation, "pay">; onClose: () => void; atReturn?: boolean }) {
  const today = todayMsk();
  const last = s.prepaid ? s.endDate : plus(s.startDate, PARKING_MAX_DAYS - 1);
  const lastOption = plus(last < today ? last : today, 1);
  const canCancel = useCanRollbackRental();
  const [selected, setResume] = useState(today > lastOption ? lastOption : today);
  // Выезд в первый день возвращает всю сумму и фактически отменяет период.
  const resume = !canCancel && selected <= s.startDate ? plus(s.startDate, 1) : selected;
  const [reason, setReason] = useState("");
  const due = Math.max(0, s.amount - s.paidAmount);
  const [mode, setMode] = useState<"full" | "balance">(due && s.paidAmount ? "balance" : "full");
  const end = useEndParking();
  const cancel = useDeleteParking();
  const forgive = useForgiveParking();
  const busy = end.isPending || cancel.isPending || forgive.isPending;
  const [error, setError] = useState("");
  const plan = planDate(rental.endPlanned);
  const quote = parkingChangeQuote(s, action, resume, mode, plan);
  const { refund, newPlan } = quote;
  const submit = async () => {
    if (busy) return;
    setError("");
    try {
      const args = { rentalId: rental.id, sessionId: s.id };
      if (action === "cancel" || (action === "resume" && resume <= s.startDate)) requireRentalRollback();
      if (action === "resume") await end.mutateAsync({ ...args, resumeDate: resume });
      else if (action === "cancel") await cancel.mutateAsync(args);
      else await forgive.mutateAsync({ session: s, mode, reason });
      const message = refund ? "На депозит +" + money(refund) : "Возврат " + ru(newPlan);
      if (action === "resume") toastRentalDone(rental, "Аренда возобновлена с " + ru(resume), message);
      else if (!atReturn) toast.success(action === "cancel" ? "Паркинг отменён"
        : mode === "balance" ? "Долг за паркинг списан" : "Паркинг стал бесплатным", message);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) return;
      setError(e instanceof Error ? e.message : "Не удалось изменить паркинг");
    }
  };

  return <ParkingChangeForm {...{ rental, session: s, action, onClose, atReturn, today, resume, setResume, reason,
    setReason, mode, setMode, busy, error, plan, submit, canCancel }} />;
}

type ChangeAction = Exclude<Operation, "pay">;
type Waiver = "balance" | "full";

export function parkingChangeQuote(s: ParkingSession, action: ChangeAction, resume: string, mode: Waiver, plan: string) {
  const title = action === "resume" ? "Возобновить аренду" : action === "cancel" ? "Отменить паркинг"
    : "Сделать паркинг бесплатным";
  const { days, amount } = action === "resume" ? resumeQuote(s, resume) :
    { days: action === "cancel" ? 0 : s.days, amount: action === "forgive" && mode === "balance" ? s.paidAmount : 0 };
  const refund = Math.max(0, s.paidAmount - amount);
  const newPlan = plus(plan, days - s.days);
  return { title, days, amount, refund, newPlan };
}

export function ParkingChangeForm({
  rental, session: s, action, onClose, atReturn, today, resume, setResume, reason, setReason, mode, setMode,
  busy, error, plan, submit, inline, canCancel = false,
}: {
  rental: Pick<Rental, "id" | "scooter">; session: ParkingSession; action: ChangeAction; onClose: () => void;
  atReturn?: boolean; today: string; resume: string; setResume: (v: string) => void; reason: string;
  setReason: (v: string) => void; mode: Waiver; setMode: (v: Waiver) => void;
  busy: boolean; error: string; plan: string; submit: () => void; inline?: boolean; canCancel?: boolean;
}) {
  const due = Math.max(0, s.amount - s.paidAmount);
  const { title, days, amount, refund, newPlan } = parkingChangeQuote(s, action, resume, mode, plan);
  const left = Math.max(0, amount - s.paidAmount);
  const cta = action === "resume" ? "Возобновить с " + dayLabel(resume)
    : action === "cancel" ? title
    : refund && due ? "Списать долг и вернуть " + money(refund) + " на депозит"
    : refund ? "Вернуть " + money(refund) + " на депозит" : "Списать долг " + money(due);
  return (
    <ParkingPanel inline={inline} rental={rental} title={title} busy={busy} onClose={onClose} error={error}
      footer={<ParkingSubmit label={cta} busy={busy} onClick={submit} />}>
      {action === "resume" ? <ResumeDates canCancel={canCancel} today={today} session={s} value={resume} onChange={setResume} /> : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg">{rangeLabel(s.startDate, s.endDate)}</h3>
            <p className="text-[13px] text-muted">{dayCount(s.days)} · {money(s.amount)}</p>
          </div>
          <div className="text-right text-[13px]">
            {due > 0 && <p className="font-bold text-red-ink">Долг {money(due)}</p>}
            <p className="font-medium">Внесено {money(s.paidAmount)}</p>
          </div>
        </div>
      )}
      {action === "forgive" && s.paidAmount > 0 && due > 0 && (
        <fieldset className="min-w-0 space-y-2">
          <legend className="font-semibold">Что делать с оплатой?</legend>
          {(["balance", "full"] as const).map(v => (
            <label key={v} className="relative block cursor-pointer">
              <input type="radio" name="waive" checked={mode === v} value={v} onChange={() => setMode(v)}
                className="peer sr-only" />
              <span className={cn("flex items-center gap-3 rounded-xl border px-3 py-3 transition-colors duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-600 peer-focus-visible:ring-offset-2",
                mode === v ? "border-blue-600 bg-blue-50" : "border-border-strong hover:bg-surface-soft")}>
                <span className={cn("grid size-5 shrink-0 place-items-center rounded-full",
                  mode === v ? "bg-blue-600 text-white" : "border border-slate-400")}>
                  {mode === v && <Check size={14} strokeWidth={3} />}
                </span>
                <span>
                  <span className="block font-bold">{v === "balance" ? "Списать только долг" : "Сделать паркинг бесплатным"}</span>
                  <span className="mt-0.5 block text-[13px] text-ink-2">
                    {money(s.paidAmount)} {v === "balance" ? "останутся в счёт паркинга" : "вернутся на депозит клиента"}
                  </span>
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div aria-live="polite" className="space-y-3 rounded-xl bg-surface-soft p-3.5 text-[13px]">
        {action === "resume" && <div className="flex flex-wrap justify-between gap-x-2">
          <span>Паркинг</span><Change before={dayCount(s.days)} after={dayCount(days)} />
        </div>}
        {action !== "forgive" && <ReturnDate from={plan} to={newPlan} />}
        <div className="flex flex-wrap justify-between gap-x-2">
          <span>Стоимость паркинга</span><Change before={money(s.amount)} after={money(amount)} />
        </div>
        {action === "resume" && s.paidAmount > 0 &&
          <div className="flex justify-between"><span>Внесено</span><strong>{money(s.paidAmount)}</strong></div>}
        {action === "forgive" && due > 0 &&
          <div className="flex justify-between"><span>Списать долг</span><strong>{money(due)}</strong></div>}
        <hr className="border-border-strong" />
        {refund > 0 ? <Outcome label="На депозит клиента" detail={action === "forgive" ? "Без выдачи наличных" : "Доплата не нужна"} credit value={"+" + money(refund)} />
          : <Outcome label="Останется к оплате" value={money(left)} credit={!left} />}
      </div>
      {action === "forgive" && (
        <div>
          <p className="text-[13px] text-muted">
            {mode === "full" ? "После подтверждения директора весь период станет бесплатным." : "Директор подтверждает списание только долга."}
            {" "}Плановая дата возврата останется прежней — {ru(plan)}.
            {atReturn && " Аренду нужно завершить отдельно."}
            {s.status === "active" && !s.prepaid && " Новых начислений за этот паркинг не будет."}
          </p>
          <details className="group mt-1">
            <summary className={cn(secondary, "-ml-2 list-none cursor-pointer [&::-webkit-details-marker]:hidden")}>
              <ChevronDown size={16} className="group-open:rotate-180"/>Причина для журнала
            </summary>
            <textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={300} rows={2}
              aria-label="Причина для журнала" placeholder="Например, по договорённости с клиентом"
              className={cn(focusRing, "block w-full resize-none rounded-xl border border-border-strong p-3 text-base placeholder:text-muted sm:text-sm")} />
          </details>
        </div>
      )}
    </ParkingPanel>
  );
}
