import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { useSaleDeals } from "@/lib/api/sales";
import type { FinanceEntry } from "@/lib/api/finance";
import { SaleDealDrawer } from "../sales/SaleDealDrawer";
import { fmtMoney } from "./Finance";

export function SaleIncomeRow({ entry, date, onOpen }: {
  entry: FinanceEntry; date: string; onOpen: (id: number) => void;
}) {
  const sale = entry.sale!;
  const payment = sale.cash == null || sale.transfer == null ? "" :
    sale.cash && sale.transfer ? `${fmtMoney(sale.cash)} наличными · ${fmtMoney(sale.transfer)} переводом` :
      sale.cash ? "Наличные" : "Перевод";
  return (
    <button type="button" onClick={() => onOpen(sale.id)}
      aria-label={`Открыть продажу ${entry.name} на ${fmtMoney(entry.amount)}`}
      className="grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-x-2 gap-y-1 rounded-xl border border-border bg-surface px-3 py-3 text-left hover:bg-surface-soft focus-visible:outline-blue sm:grid-cols-[64px_minmax(0,1fr)_140px_212px]">
      <span className="hidden text-xs font-semibold text-muted sm:block">{date}</span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-blue">
          <span className="text-muted sm:hidden">{date} · </span>
          {sale.urgent ? "Срочный выкуп" : "Продажа техники"}
        </span>
        <span className="block break-words text-sm font-bold text-ink">{entry.name}</span>
      </span>
      <span className="whitespace-nowrap text-right font-display text-[15px] font-bold tabular-nums text-emerald-700">
        {fmtMoney(entry.amount)}
      </span>
      <span className="flex items-center justify-end gap-1 text-[13px] font-semibold text-blue sm:pr-2">
        <span className="hidden sm:inline">Открыть сделку</span>
        <ChevronRight size={16} />
      </span>
      {payment && <span className="col-span-full text-xs text-muted sm:col-start-2 sm:col-end-5">{payment}</span>}
    </button>
  );
}

// Открываем исходную сделку поверх отчёта, чтобы сохранить выбранные даты и прокрутку.
export function IncomeDeal({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, isLoading, isError, refetch } = useSaleDeals();
  const deal = data?.items.find(s => s.id === id);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const trigger = document.activeElement;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prev;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end bg-ink/40" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Продажа техники" tabIndex={-1} ref={panel}
        className="h-dvh w-full max-w-xl bg-surface pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-xl outline-none"
        onKeyDown={e => {
          if (e.key === "Escape" && !e.defaultPrevented) onClose();
          if (e.key !== "Tab" || !e.currentTarget.contains(e.target as Node)) return;
          const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]'
          )).filter(el => el.offsetWidth > 0);
          const first = all[0], last = all[all.length - 1];
          if (e.shiftKey && (e.target === first || e.target === panel.current)) {
            e.preventDefault(); last?.focus();
          } else if (!e.shiftKey && e.target === last) {
            e.preventDefault(); first?.focus();
          }
        }}>
        {deal?.status === "signed" ? (
          <SaleDealDrawer deal={deal} onClose={onClose} onContinue={onClose}
            onOpenScooter={scooterId => navigate({ route: "fleet", scooterId })} />
        ) : (
          <div className="flex flex-col items-start gap-3 p-5 text-sm">
            <p role="status">{isLoading ? "Загрузка сделки…" : isError ? "Не удалось загрузить продажу" : "Продажа больше не входит в приход."}</p>
            {isError && <button className="min-h-11 font-semibold text-blue" onClick={() => void refetch()}>Повторить</button>}
            <button type="button" className="min-h-11 font-semibold text-blue" onClick={onClose}>Вернуться в приход</button>
          </div>
        )}
      </div>
    </div>, document.body,
  );
}
