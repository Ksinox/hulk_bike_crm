import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { Rental } from "@/lib/mock/rentals";
import { useEndParking, useDeleteParking, useForgiveParking, type ParkingSession } from "@/lib/api/parking";
import { ParkingDrawer } from "./ParkingDialog";
import { toastRentalDone } from "../rentalUndo";

const plus = (date: string, n: number) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
const ru = (iso: string) => iso.split("-").reverse().join(".");
const money = (n: number) => n.toLocaleString("ru-RU") + " ₽";
const todayMsk = () => new Date(Date.now() + 10800000).toISOString().slice(0, 10);
type Operation = "resume" | "cancel" | "forgive" | "pay";
type Props = { rental: Rental; session: ParkingSession };

export function ParkingActions({ rental, session: s, banner = false }: Props & { banner?: boolean }) {
  const [action, setAction] = useState<Operation | null>(null);
  const close = () => setAction(null);
  const active = s.status === "active";
  const future = s.startDate > todayMsk();
  const due = Math.max(0, s.amount - s.paidAmount);
  const canForgive = !s.waiver && s.amount > 0;
  if (!active && !canForgive && !s.waiver && s.ratePerDay > 0) return null;
  const actions = (
    <>
      {active && rental.status === "active" && (
        <button type="button" onClick={() => setAction(future ? "cancel" : "resume")}
          className="min-h-10 rounded-xl bg-yellow-100 px-3 text-[13px] font-semibold text-yellow-950 hover:bg-yellow-200">
          {future ? "Отменить паркинг" : "Возобновить аренду"}
        </button>
      )}
      {!banner && canForgive && (
        <button type="button" onClick={() => setAction("forgive")}
          className="min-h-10 px-2 text-[13px] font-semibold text-blue-700 hover:underline">Простить паркинг</button>
      )}
      {!banner && due > 0 && (
        <button type="button" onClick={() => setAction("pay")}
          className="min-h-10 px-2 text-[13px] font-semibold text-blue-700 hover:underline">Оплатить</button>
      )}
      {action === "pay" && due > 0 && <ParkingDrawer rental={rental} startIso={s.startDate} days={s.days}
        settle={{ sessionId: s.id, amount: due }} onClose={close} />}
      {action && action !== "pay" && <ParkingChange rental={rental} session={s} action={action} onClose={close} />}
    </>
  );
  if (banner) return actions;
  return (
    <div className="mb-3 border-b border-border pb-2 text-[13px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <b className="text-ink">{active ? future ? "Запланирован паркинг" : "На паркинге" : "Паркинг завершён"}</b>
        <span className="font-semibold tabular-nums text-ink">
          {s.waiver ? s.waiver === "full" ? "Прощён полностью" : "Остаток прощён" :
            !s.ratePerDay ? "Бесплатно" : due ? "Долг " + money(due) : s.amount ? "Оплачено " + money(s.paidAmount) : "0 ₽"}
        </span>
      </div>
      <p className="mt-1 text-[12px] tabular-nums text-muted">
        {active && !s.prepaid ? `С ${ru(s.startDate)} · до снятия, максимум 7 дней` : `${ru(s.startDate)} – ${ru(s.endDate)} · ${s.days} дн.`}
        {s.paidAmount > 0 && (due > 0 || s.waiver) ? " · внесено " + money(s.paidAmount) : ""}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-1">{actions}</div>
    </div>
  );
}

function ParkingChange({ rental, session: s, action, onClose }: Props & { action: Exclude<Operation, "pay">; onClose: () => void }) {
  const today = todayMsk();
  const last = s.prepaid ? s.endDate : plus(s.startDate, 6);
  const lastOption = plus(last < today ? last : today, 1);
  const [resume, setResume] = useState(today > lastOption ? lastOption : today);
  const [reason, setReason] = useState("");
  const due = Math.max(0, s.amount - s.paidAmount);
  const [mode, setMode] = useState<"full" | "balance">(due && s.paidAmount ? "balance" : "full");
  const end = useEndParking();
  const cancel = useDeleteParking();
  const forgive = useForgiveParking();
  const busy = end.isPending || cancel.isPending || forgive.isPending;
  const panel = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const title = action === "resume" ? "Возобновить аренду" : action === "forgive" ? "Простить паркинг" : "Отменить паркинг";
  const days = action === "resume" ? (Date.parse(resume) - Date.parse(s.startDate)) / 86400000 :
    action === "cancel" ? 0 : s.days;
  const nominal = Math.max(0, days - Number(s.freeFirstDay)) * s.ratePerDay;
  const amount = action === "forgive" ? (mode === "balance" ? s.paidAmount : 0) :
    s.waiver === "full" ? 0 : s.waiver ? Math.min(s.paidAmount, nominal) : nominal;
  const refund = Math.max(0, s.paidAmount - amount);
  const plan = rental.endPlanned.slice(0, 10).split(".").reverse().join("-");
  const newPlan = plus(plan, days - s.days);
  useEffect(() => {
    const trigger = document.activeElement;
    panel.current?.querySelector<HTMLElement>(action === "resume" ? "select" : "button[aria-label=Закрыть]")?.focus();
    return () => { if (trigger instanceof HTMLElement) trigger.focus(); };
  }, [action]);
  const submit = async () => {
    if (busy) return;
    setError("");
    try {
      const args = { rentalId: rental.id, sessionId: s.id };
      if (action === "resume") await end.mutateAsync({ ...args, resumeDate: resume });
      else if (action === "cancel") await cancel.mutateAsync(args);
      else await forgive.mutateAsync({ session: s, mode, reason });
      const message = refund ? "На депозит +" + money(refund) : "Возврат " + ru(newPlan);
      if (action === "resume") toastRentalDone(rental, "Аренда возобновлена с " + ru(resume), message);
      else toast.success(action === "cancel" ? "Паркинг отменён" : "Паркинг прощён", message);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) return;
      setError(e instanceof Error ? e.message : "Не удалось изменить паркинг");
    }
  };
  return createPortal(
    <div className="fixed inset-0 z-[135] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4"
      onClick={e => { if (!busy && e.target === e.currentTarget) onClose(); }}
      onKeyDown={e => {
        if (e.key === "Escape") { e.stopPropagation(); if (!busy) onClose(); }
        if (e.key === "Tab") {
          const nodes = panel.current?.querySelectorAll<HTMLElement>("button:not(:disabled), select, textarea, input:checked");
          if (!nodes?.length) return;
          const first = nodes[0], last = nodes[nodes.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }}>
      <div role="dialog" aria-modal="true" aria-label={title} ref={panel}
        className="flex max-h-[95dvh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-2xl bg-surface shadow-card-lg sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 className="text-base font-bold text-ink">{title}</h2>
          <button type="button" aria-label="Закрыть" disabled={busy} onClick={onClose} className="grid h-10 w-10 place-items-center text-muted hover:text-ink"><X size={18}/></button>
        </div>
        <form className="flex min-h-0 flex-col" onSubmit={e => { e.preventDefault(); void submit(); }}>
          <div className="space-y-4 overflow-y-auto px-5 py-4 text-sm text-ink">
            <p className="text-[13px] text-muted">Аренда №{String(rental.id).padStart(4, "0")} · {ru(s.startDate)} – {ru(s.endDate)}</p>
            {action === "resume" && <div>
              <label className="block font-semibold" htmlFor="parking-resume">Первый день поездок</label>
              <select id="parking-resume" value={resume} onChange={e => setResume(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-xl border border-border bg-surface px-3">
                {Array.from({ length: Math.min(9, 1 + (Date.parse(lastOption) - Date.parse(s.startDate)) / 86400000) }, (_, n) => {
                  const iso = plus(s.startDate, n);
                  return <option key={iso} value={iso}>{ru(iso)}{iso === today ? " · сегодня" : iso > today ? " · завтра" : ""}</option>;
                })}
              </select>
              <p className="mt-1.5 text-[13px] text-muted">{days === 0 ? "Паркинг займёт 0 дней." : "Последний день паркинга — " + ru(plus(resume, -1)) + "."} День выезда входит в аренду.</p>
            </div>}
            {action === "forgive" && <>
              {s.paidAmount > 0 && due > 0 && <fieldset className="space-y-1">
                <legend className="font-semibold">Что делать с оплатой</legend>
                {(["balance","full"] as const).map(v => (
                  <label key={v} className="flex min-h-11 items-center gap-2">
                    <input type="radio" name="waive" checked={mode === v} value={v} onChange={() => setMode(v)} className="h-4 w-4 shrink-0 accent-blue-600" />
                    {v === "balance" ? "Простить остаток, сохранить оплату" : "Простить всё, вернуть оплату на депозит"}
                  </label>
                ))}
              </fieldset>}
              <p>Срок аренды сохранится.{s.status === "active" && " Паркинг продолжится без новых начислений."}</p>
              <label className="block text-[13px] font-semibold">Причина для журнала
                <textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={300} rows={2}
                  className="mt-1 block w-full resize-none rounded-xl border border-border bg-surface p-2.5 text-sm font-normal" placeholder="Необязательно" />
              </label>
            </>}
            <dl aria-live="polite" className="space-y-2 border-t border-border pt-3 tabular-nums">
              {action !== "forgive" && <>
                <div className="flex justify-between"><dt>Дни паркинга</dt><dd>{s.days !== days && s.days + " → "}{days}</dd></div>
                <div className="flex flex-wrap justify-between gap-x-2"><dt>Возврат скутера</dt><dd className="font-semibold">{plan !== newPlan && ru(plan) + " → "}{ru(newPlan)}</dd></div>
              </>}
              <div className="flex justify-between"><dt>Стоимость</dt><dd>{s.amount !== amount && money(s.amount) + " → "}{money(amount)}</dd></div>
              <div className="flex justify-between"><dt>Внесено</dt><dd>{money(s.paidAmount)}</dd></div>
              {action === "forgive" && due > 0 && <div className="flex justify-between"><dt>Списать долг</dt><dd>{money(due)}</dd></div>}
              {refund > 0 && <div className="flex justify-between font-semibold text-green-ink"><dt>На депозит клиента</dt><dd>+{money(refund)}</dd></div>}
              <div className="flex justify-between font-bold"><dt>Останется к оплате</dt><dd>{money(Math.max(0, amount - s.paidAmount))}</dd></div>
            </dl>
            {error && <p role="alert" className="text-red-ink">{error}</p>}
          </div>
          <div className="border-t border-border p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button type="submit" disabled={busy} className="h-12 w-full rounded-xl bg-blue-600 px-4 font-bold text-white disabled:opacity-60">
              {busy ? "Ожидаем подтверждения…" : "Подтвердить ключом директора"}
            </button>
          </div>
        </form>
      </div>
    </div>, document.body);
}
