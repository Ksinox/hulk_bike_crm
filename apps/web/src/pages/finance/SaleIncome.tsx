import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { navigate } from "@/app/navigationStore";
import { useSaleDeals } from "@/lib/api/sales";
import { SaleDealDrawer } from "../sales/SaleDealDrawer";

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
