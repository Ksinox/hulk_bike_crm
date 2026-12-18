import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, KeyRound, SquareParking, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Rental } from "@/lib/mock/rentals";
import { ru } from "./parkingDates";

export const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2";
export const secondary = cn(focusRing, "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50");
export const primary = cn(focusRing, "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-sm font-bold text-white hover:bg-blue-700 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50");

export function ParkingPanel({ rental, title, inline, busy, onClose, children, footer, error }: {
  rental: Pick<Rental, "id" | "scooter">;
  title: string;
  inline?: boolean;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  error?: string;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (inline) return;
    const trigger = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => { if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true }); };
  }, [inline]);
  // Пока директор отвечает, кнопка отправки отключена и браузер сбрасывает фокус.
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy && document.activeElement === document.body) {
      panel.current?.focus({ preventScroll: true });
    }
    wasBusy.current = busy;
  }, [busy]);

  const surface = (
    <aside ref={panel} tabIndex={-1} aria-label={title} aria-modal={inline ? undefined : true} data-parking-panel
      role={inline ? "region" : "dialog"}
      className={cn("flex w-full min-h-0 flex-col overflow-hidden bg-surface text-ink outline-none",
        inline ? "h-full rounded-2xl border border-border" : "max-h-[96dvh] max-w-[480px] rounded-t-2xl shadow-card-lg sm:rounded-2xl")}
      onKeyDown={e => {
        if (e.key === "Escape") { e.stopPropagation(); if (!busy) onClose(); }
        if (inline || e.key !== "Tab") return;
        const nodes = e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), textarea, input:not([type=radio]):not(:disabled), input[type=radio]:checked, summary");
        const visible = Array.from(nodes).filter(n => n.getClientRects().length);
        const first = visible.at(0), last = visible.at(-1);
        if (!first || !last) return;
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault(); first.focus();
        }
      }}>
      <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3 sm:px-5 sm:py-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-yellow-100 text-yellow-900">
          <SquareParking size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg leading-tight">{title}</h2>
          <div className="mt-0.5 truncate text-xs text-muted">Аренда №{String(rental.id).padStart(4, "0")} · {rental.scooter}</div>
        </div>
        <button type="button" aria-label="Закрыть паркинг" disabled={busy} onClick={onClose}
          className={cn(focusRing, "-mr-2 grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface-soft hover:text-ink")}>
          <X size={20} />
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 text-sm sm:space-y-5 sm:p-5">{children}</div>
      <footer className="shrink-0 border-t border-border bg-surface px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5 sm:pt-4">
        {error && <p role="alert" className="mb-2 text-sm text-red-ink">{error}</p>}
        {footer}
      </footer>
    </aside>
  );
  if (inline) return surface;
  return createPortal(
    <div className="fixed inset-0 z-[135] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4"
      onClick={e => { if (!busy && e.target === e.currentTarget) onClose(); }}>
      {surface}
    </div>, document.body);
}

export function ParkingSubmit({ label, busy, onClick, disabled }: {
  label: string; busy: boolean; onClick: () => void; disabled?: boolean;
}) {
  return <button type="button" onClick={onClick} disabled={disabled || busy} className={primary}
    title="Потребуется подтверждение директора" aria-description="Потребуется подтверждение директора">
    <KeyRound size={17} aria-hidden />{busy ? "Ожидаем подтверждения…" : label}
  </button>;
}

export function Change({ before, after }: { before: string; after: string }) {
  return <span className="inline-flex flex-wrap items-center justify-end gap-x-1.5 tabular-nums">
    {before !== after && <>
      <span className="whitespace-nowrap font-medium text-muted">{before}</span>
      <ArrowRight className="text-muted" size={14} aria-label="меняется на" />
    </>}
    <b className="whitespace-nowrap text-ink">{after}</b>
  </span>;
}

export function ReturnDate({ from, to }: { from: string; to: string }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
    <span>Возврат скутера</span><Change before={ru(from)} after={ru(to)} />
  </div>;
}

export function Outcome({ label, value, credit, detail }: {
  label: string; value: string; credit?: boolean; detail?: string;
}) {
  return <div className={cn("flex flex-wrap items-center justify-between gap-x-2 gap-y-1", credit && "text-green-ink")}>
    <div>
      <div className="text-sm font-bold">{label}</div>
      {detail && <div className="mt-0.5 text-xs font-medium text-muted">{detail}</div>}
    </div>
    <strong className="font-display text-2xl tabular-nums">{value}</strong>
  </div>;
}
