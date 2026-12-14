import { useEffect, useRef, type KeyboardEvent } from "react";
import { Check, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ReturnIntake } from "./returnIntake";
import { focusRing } from "./rental-card/ParkingPanel";
import { money } from "./rental-card/parkingDates";

type Props = {
  index: number;
  go: (step: number) => void;
  intake: ReturnIntake;
  busy: boolean;
  detailsIssue: string | null;
};

const titles = ["Возврат", "Осмотр", "Расчёт"];

export function keepReturnFocus(e: KeyboardEvent<HTMLDivElement>) {
  if (e.key !== "Tab" || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
  const controls = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(
    "button, input, select, textarea, a[href], [tabindex], summary",
  )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length);
  const first = controls.at(0), last = controls.at(-1);
  if (first && last && e.target === (e.shiftKey ? first : last)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

export function ReturnSteps({ index, go, intake, busy, detailsIssue }: Props) {
  const activeStep = useRef<HTMLButtonElement>(null);
  useEffect(() => { activeStep.current?.focus({ preventScroll: true }); }, [index]);
  const hints = [
    detailsIssue ? "Дата, пробег и причина" : Number(intake.mileageAtReturn).toLocaleString("ru-RU") + " км",
    intake.decidedCount ? "Проверено " + intake.decidedCount + " из " + intake.positionCount : "Скутер и экипировка",
    "Суммы и оплата",
  ];
  return <nav className="grid shrink-0 grid-cols-3 gap-1.5 px-3 py-3 sm:gap-3 sm:px-6 sm:py-4" aria-label="Шаги завершения">
    {titles.map((title, i) => {
      const current = i === index;
      const done = i === 0 ? !detailsIssue : i === 1 && !intake.inspectionIssue;
      const locked = i > 0 && !!detailsIssue || i === 2 && !!intake.inspectionIssue;
      return <button key={title} ref={current ? activeStep : null} type="button" aria-current={current ? "step" : undefined} disabled={busy || locked}
        onClick={() => { if (!current) go(i); }}
        className={cn(focusRing, "flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border p-1.5 text-center sm:min-h-[76px] sm:flex-row sm:justify-start sm:gap-2.5 sm:p-3 sm:text-left",
          current ? "border-blue-600 bg-blue-50 text-blue-800" : "border-border bg-surface text-ink enabled:hover:bg-surface-soft disabled:bg-surface-soft disabled:text-muted")}>
        <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold sm:size-8 sm:text-sm",
          current ? "bg-blue-600 text-white" : done ? "bg-green-soft text-green-ink" : "border border-border-strong bg-surface")}>
          {done && !current ? <Check size={16}/> : i + 1}
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-bold sm:text-[15px]">{title}</span>
          <span className={cn("mt-0.5 hidden text-xs sm:block", current ? "text-blue-700" : "text-muted")}>{hints[i]}</span>
        </span>
      </button>;
    })}
  </nav>;
}

export function ReturnFooter({ index, go, intake, busy, detailsIssue, hint, disabled, submit, close, amount, parkingOnly }: Props & {
  hint: string | null; disabled: boolean; submit: () => void; close: () => void; amount: number; parkingOnly: boolean;
}) {
  const issue = index === 0 ? detailsIssue : index === 1 ? intake.inspectionIssue : hint;
  const final = index === 2;
  const label = index === 0 ? "Перейти к осмотру" : index === 1 ? "Перейти к расчёту" :
    amount > 0 ? "Завершить и принять " + money(amount) + (parkingOnly ? " за паркинг" : "") : "Завершить аренду";
  return <footer className="shrink-0 border-t border-border bg-surface px-4 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] sm:px-6 sm:py-4">
    {issue && <p role="status" className="mb-2 text-center text-[13px] font-semibold text-orange-ink">{issue}</p>}
    <div className="flex items-center gap-3">
      <button type="button" disabled={busy} onClick={index ? () => go(index - 1) : close}
        className={cn(focusRing, "min-h-12 rounded-xl border border-border-strong px-4 text-sm font-semibold text-ink-2 hover:bg-surface-soft")}>
        {index ? "Назад" : "Отмена"}
      </button>
      <button type="button" onClick={final ? submit : () => go(index + 1)} disabled={busy || (final ? disabled : !!issue)}
        className={cn(focusRing, "inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:bg-surface-soft disabled:text-muted",
          final ? "bg-orange hover:bg-orange-ink" : "bg-blue-600 hover:bg-blue-700")}>
        {final && <Check size={16}/>}{busy ? "Подождите…" : label}{!final && <ChevronRight size={17}/>}
      </button>
    </div>
  </footer>;
}
