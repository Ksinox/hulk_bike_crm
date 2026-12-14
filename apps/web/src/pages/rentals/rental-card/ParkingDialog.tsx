import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SquareParking, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { isTouchPrimary } from "@/lib/useIsMobile";
import { MixedSplitFields } from "@/components/PayMethodPicker";
import { ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { Rental } from "@/lib/mock/rentals";
import {
  useCreateParking,
  usePayParking,
  parkingAmount,
  PARKING_RATE_PER_DAY,
} from "@/lib/api/parking";
import { useApiClient } from "@/lib/api/clients";
import { toastRentalDone } from "../rentalUndo";

/**
 * Паркинг в БОКОВОМ дровере приёмки оплаты (заказчик: все приёмки через один
 * боковой дровер с подменой контента). Два режима:
 *   • «период» (по умолчанию) — создаёт предоплаченную сессию [startIso..+days]
 *     и сразу принимает оплату (или «в долг»). Период выбран на календаре —
 *     здесь read-only.
 *   • «расчёт» (settle) — открытый паркинг УЖЕ снят (сессия закрыта); здесь
 *     только принимаем оплату накопленной суммы (нал/перевод/депозит) или
 *     закрываем → счёт падает в долг.
 *
 * Рендерится в том же слоте, что и PaymentAcceptDialog: inline — push-колонка
 * на странице Аренд (сдвигает карточку); иначе — slide-in справа (fallback
 * для дашборда/мобилы).
 */

const plusDaysIso = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);
const fmtRu = (iso: string) => {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1].slice(2)}` : iso;
};

export function ParkingDrawer({
  rental,
  startIso,
  days,
  inline = false,
  onClose,
  settle,
  openEnded = false,
}: {
  openEnded?: boolean;
  rental: Rental;
  startIso: string;
  days: number;
  inline?: boolean;
  onClose: () => void;
  /** Режим РАСЧЁТА снятого открытого паркинга: сессия уже закрыта, здесь
   *  только принимаем оплату накопленной суммы (или закрываем → долг). */
  settle?: { sessionId: number; amount: number };
}) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (inline) return;
    const trigger = document.activeElement;
    root.current?.querySelector<HTMLElement>("[role=switch], button:not([aria-label])")?.focus({ preventScroll: true });
    return () => { if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true }); };
  }, [inline]);
  const create = useCreateParking();
  const pay = usePayParking();
  const [free, setFree] = useState(false);
  const [freeFirstDay, setFreeFirstDay] = useState(true);
  const [method, setMethod] = useState<"cash" | "transfer" | "deposit" | "mixed">("cash");
  const [cashPart, setCashPart] = useState(0);
  const busy = create.isPending || pay.isPending;
  // Депозит клиента (кошелёк) — можно оплатить паркинг с него, если хватает.
  const { data: client } = useApiClient(rental.clientId ?? null);
  const depositBalance = client?.depositBalance ?? 0;

  const isSettle = !!settle;
  const planned = rental.endPlanned.slice(0, 10).split(".").reverse().join("-");
  const safeDays = Math.max(1, days);
  const endIso = useMemo(
    () => plusDaysIso(startIso, safeDays - 1),
    [startIso, safeDays],
  );
  const periodAmount = useMemo(
    () => parkingAmount(safeDays, freeFirstDay),
    [safeDays, freeFirstDay],
  );
  // Сумма к оплате: в режиме расчёта — накопленное по сессии; иначе — по периоду.
  const amount = settle ? settle.amount : free || openEnded ? 0 : periodAmount;

  // Если выбран депозит, но на полную оплату не хватает (период вырос) —
  // откатываемся на наличные, чтобы не слать заведомо отклоняемую оплату.
  useEffect(() => {
    if (method === "deposit" && depositBalance < amount) setMethod("cash");
  }, [method, depositBalance, amount]);

  const errToast = (e: unknown) => {
    if (e instanceof ApiError && e.status === 428) return;
    const msg =
      e instanceof ApiError
        ? (e.body as { message?: string } | null)?.message
        : null;
    toast.error(msg || "Не удалось");
  };

  const submit = async (collect: boolean) => {
    try {
      if (isSettle) {
        // Сессия уже закрыта снятием — только принимаем оплату накопленного.
        if (collect && amount > 0) {
          await pay.mutateAsync({ rentalId: rental.id, sessionId: settle!.sessionId, amount, method, cashAmount: cashPart });
          toastRentalDone(
            rental,
            "Паркинг оплачен",
            `${amount.toLocaleString("ru-RU")} ₽`,
          );
        } else {
          toastRentalDone(
            rental,
            "Оплата отложена",
            amount > 0 ? `${amount.toLocaleString("ru-RU")} ₽ — в долг` : "",
          );
        }
        onClose();
        return;
      }
      await create.mutateAsync({
        rentalId: rental.id,
        startDate: startIso,
        endDate: openEnded ? undefined : endIso,
        freeFirstDay, free,
        payment: collect && amount > 0 ? { amount, method, cashAmount: method === "mixed" ? cashPart : undefined } : undefined,
      });
      if (collect && amount > 0) {
        toastRentalDone(rental, "Паркинг оплачен", `${safeDays} дн · ${amount} ₽`);
      } else {
        toastRentalDone(
          rental,
          "Паркинг поставлен",
          free ? "Без начислений" : openEnded ? "До снятия, максимум 7 дней" : amount > 0 ? `${amount} ₽ — в долг` : `${safeDays} дн`,
        );
      }
      onClose();
    } catch (e) {
      errToast(e);
    }
  };

  const body = (
    <>
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <div className="inline-flex items-center gap-2 text-[15px] font-bold text-ink">
          <SquareParking size={17} className="text-yellow-600" /> Паркинг ·{" "}
          {isSettle ? "оплата" : openEnded ? "до снятия" : "на период"}
        </div>
        <button
          type="button"
          aria-label="Закрыть паркинг" disabled={busy} onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-2 hover:bg-surface-soft hover:text-ink"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-4">
        <div>
          <div className="text-xs text-muted">Аренда №{String(rental.id).padStart(4, "0")}</div>
          <div className="mt-1 text-[16px] font-bold text-ink">
            {openEnded ? `С ${fmtRu(startIso)} · до 7 дней` : `${fmtRu(startIso)} – ${fmtRu(endIso)} · ${safeDays} дн.`}
          </div>
          {!isSettle && <p className="mt-1 text-[13px] text-muted">
            {openEnded ? "Срок аренды сдвигается на каждый день паркинга." :
              `Возврат скутера · ${fmtRu(planned)} → ${fmtRu(plusDaysIso(planned, safeDays))}`}
          </p>}
        </div>
        {!isSettle && <div className="divide-y divide-border border-y border-border">
          <ParkingSwitch label="Бесплатный паркинг" checked={free} onChange={setFree} />
          {!free && <ParkingSwitch label="Первый день бесплатно" checked={freeFirstDay} onChange={setFreeFirstDay} />}
        </div>}
        <div className="flex items-center justify-between gap-3 text-[13px] text-muted">
          <span>{isSettle ? "Осталось оплатить" : free ? "За весь период" :
            openEnded ? freeFirstDay ? "Со второго дня" : "С первого дня" :
            `${safeDays - Number(freeFirstDay)} дн. × ${PARKING_RATE_PER_DAY} ₽`}</span>
          <b className="shrink-0 text-[19px] font-bold tabular-nums text-ink">
            {openEnded && !free ? `${PARKING_RATE_PER_DAY} ₽/день` : amount.toLocaleString("ru-RU") + " ₽"}
          </b>
        </div>
        {amount > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium text-muted-2">
              Способ оплаты
            </span>
            <div className={cn("grid gap-2", depositBalance > 0 ? "grid-cols-2" : "grid-cols-3")}>
              {(["cash", "transfer", "mixed"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={cn(
                    "flex-1 rounded-lg border py-2 text-[13px] font-semibold transition-colors",
                    method === m
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-border text-ink-2 hover:bg-surface-soft",
                  )}
                >
                  {m === "cash" ? "Наличные" : m === "transfer" ? "Перевод" : "Смешанно"}
                </button>
              ))}
              {depositBalance > 0 && (
                <button
                  type="button"
                  disabled={depositBalance < amount}
                  onClick={() => setMethod("deposit")}
                  title={
                    depositBalance < amount
                      ? "Недостаточно средств на депозите клиента"
                      : undefined
                  }
                  className={cn(
                    "flex-1 rounded-lg border py-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                    method === "deposit"
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-border text-ink-2 hover:bg-surface-soft",
                  )}
                >
                  Депозит
                </button>
              )}
            </div>
            {method === "mixed" && (
              <MixedSplitFields
                total={amount}
                cash={cashPart}
                onCash={setCashPart}
                touch={isTouchPrimary()}
              />
            )}
            {depositBalance > 0 && (
              <span className="text-[11px] text-muted-2">
                На депозите клиента: {depositBalance.toLocaleString("ru-RU")} ₽
                {depositBalance < amount ? " — на полную оплату не хватит" : ""}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-border bg-surface-soft px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p className="text-center text-xs text-muted">Потребуется ключ директора</p>
        <button
          type="button"
          onClick={() => submit(true)}
          disabled={busy}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-ink px-4 text-[14px] font-bold text-white transition-colors hover:bg-blue-600 disabled:opacity-60"
        >
          {amount > 0
            ? `Оплатить ${amount.toLocaleString("ru-RU")} ₽`
            : isSettle
              ? "Готово"
              : free ? "Поставить бесплатно" : "Поставить на паркинг"}
        </button>
        {amount > 0 && (
          <button
            type="button"
            onClick={() => submit(false)}
            disabled={busy}
            className="inline-flex h-9 items-center justify-center rounded-lg px-4 text-[13px] font-semibold text-muted transition-colors hover:bg-surface hover:text-ink disabled:opacity-60"
          >
            {isSettle ? "Оплатить позже" : "Поставить в долг"}
          </button>
        )}
      </div>
    </>
  );

  if (inline) {
    return (
      <aside className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-card-sm">
        {body}
      </aside>
    );
  }
  return createPortal(
    <div className="fixed inset-0 z-[135] flex items-end justify-center bg-ink/30 sm:items-center sm:p-4" onClick={e => { if (!busy && e.target === e.currentTarget) onClose(); }}>
      <aside ref={root} role="dialog" aria-modal="true" aria-label="Паркинг"
        onKeyDown={e => {
          if (e.key === "Escape") { e.stopPropagation(); if (!busy) onClose(); }
          if (e.key !== "Tab") return;
          const nodes = e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)");
          if (!nodes.length) return;
          if (e.shiftKey && document.activeElement === nodes[0]) { e.preventDefault(); nodes[nodes.length - 1].focus(); }
          else if (!e.shiftKey && document.activeElement === nodes[nodes.length - 1]) { e.preventDefault(); nodes[0].focus(); }
        }}
        className="flex max-h-[95dvh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-2xl bg-surface shadow-card-lg sm:rounded-2xl">
        {body}
      </aside>
    </div>, document.body,
  );
}

function ParkingSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg text-left text-sm font-medium text-ink focus-visible:outline-blue-600"
      onClick={() => onChange(!checked)}>
      {label}
      <span className={cn("flex h-6 w-11 shrink-0 items-center rounded-full p-0.5", checked ? "bg-blue-600" : "bg-slate-300")}>
        <span className={cn("h-5 w-5 rounded-full bg-white shadow transition-transform", checked && "translate-x-5")} />
      </span>
    </button>
  );
}
