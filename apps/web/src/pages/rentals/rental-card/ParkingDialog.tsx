import { ParkingAmount, useParkingAmount } from "../ParkingAmount";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Banknote, CalendarDays, Split, Wallet } from "lucide-react";
import { dayCount, dayLabel, dayOfWeek, money, planDate, plus, rangeLabel } from "./parkingDates";
import { focusRing, Outcome, ParkingPanel, ParkingSubmit, ReturnDate, secondary } from "./ParkingPanel";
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
  PARKING_MAX_DAYS,
} from "@/lib/api/parking";
import { useDepositChoice, DepositChoice, type WalletChoice } from "../DepositChoice";
import { useApiClient } from "@/lib/api/clients";
import { toastRentalDone } from "../rentalUndo";

// На широком экране панель остаётся рядом с календарём.
export function ParkingDrawer({
  rental,
  startIso,
  days,
  inline = false,
  onClose,
  settle,
  openEnded = false,
  onEditDates,
  onCreated,
}: {
  openEnded?: boolean;
  onEditDates?: () => void;
  onCreated?: (sessionId: number) => void;
  rental: Rental;
  startIso: string;
  days: number;
  inline?: boolean;
  onClose: () => void;
  /** Режим РАСЧЁТА снятого открытого паркинга: сессия уже закрыта, здесь
   *  только принимаем оплату накопленной суммы (или закрываем → долг). */
  settle?: { sessionId: number; amount: number };
}) {
  const [error, setError] = useState("");
  const create = useCreateParking();
  const pay = usePayParking();
  const [free, setFree] = useState(false);
  const [payNow, setPayNow] = useState(false);
  const [freeFirstDay, setFreeFirstDay] = useState(true);
  const [method, setMethod] = useState<"cash" | "transfer" | "deposit" | "mixed">("cash");
  const [cashPart, setCashPart] = useState(0);
  const busy = create.isPending || pay.isPending;
  // Депозит клиента (кошелёк) — можно оплатить паркинг с него, если хватает.
  const { data: client } = useApiClient(rental.clientId ?? null);
  const depositBalance = client?.depositBalance ?? 0;

  const isSettle = !!settle;
  const planned = planDate(rental.endPlanned);
  const outsidePlan = !isSettle && startIso > planned;
  const safeDays = Math.max(1, days);
  const endIso = useMemo(
    () => plus(startIso, safeDays - 1),
    [startIso, safeDays],
  );
  const periodAmount = useMemo(
    () => parkingAmount(safeDays, freeFirstDay),
    [safeDays, freeFirstDay],
  );
  // Сумма к оплате: в режиме расчёта — накопленное по сессии; иначе — по периоду.
  const amount = settle ? settle.amount : free || openEnded ? 0 : periodAmount;

  const installment = useParkingAmount(amount);
  const accepted = installment.amount;
  const wallet = useDepositChoice(rental.clientId ?? null, depositBalance, accepted, "parking");
  const receipt = accepted < amount ? "Частичная оплата паркинга" : "Паркинг оплачен";
  const detail = money(accepted) + (accepted < amount ? " · осталось " + money(amount - accepted) : "");

  const errToast = (e: unknown) => {
    if (e instanceof ApiError && e.status === 428) return;
    const msg =
      e instanceof ApiError
        ? (e.body as { message?: string } | null)?.message
        : null;
    setError(msg || "Не удалось сохранить паркинг. Попробуйте ещё раз.");
  };

  const submit = async (collect: boolean) => {
    if (busy || outsidePlan || (collect && installment.invalid)) return;
    setError("");
    try {
      if (isSettle) {
        // Сессия уже закрыта снятием — только принимаем оплату накопленного.
        if (collect && amount > 0) {
          await pay.mutateAsync({ rentalId: rental.id, sessionId: settle!.sessionId, expectedDue: amount, amount: accepted, method: wallet.due ? method : "cash", wallet: wallet.payload, cashAmount: cashPart });
          toastRentalDone(rental, receipt, detail);
        } else {
          // Ничего не меняли, отменять предыдущую операцию здесь нельзя.
          toast.info("Оплата отложена", "К оплате за паркинг " + money(amount));
        }
        onClose();
        return;
      }
      const { session } = await create.mutateAsync({
        rentalId: rental.id,
        startDate: startIso,
        endDate: openEnded ? undefined : endIso,
        freeFirstDay, free,
        expectedCharge: collect ? amount : undefined,
        payment: collect && amount > 0 ? { amount: accepted, method: wallet.due ? method : "cash", wallet: wallet.payload, cashAmount: method === "mixed" ? cashPart : undefined } : undefined,
      });
      onCreated?.(session.id);
      if (collect && amount > 0) {
        toastRentalDone(rental, receipt, detail, { parking: true });
      } else {
        toastRentalDone(
          rental,
          "Паркинг поставлен",
          free ? "Без начислений" : openEnded ? "До снятия, максимум 7 дней" : amount > 0 ? `${money(amount)} · оплата позже` : `${safeDays} дн`,
          { parking: true },
        );
      }
      onClose();
    } catch (e) {
      errToast(e);
    }
  };

  return <ParkingForm {...{ rental, startIso, safeDays, endIso, planned, openEnded, isSettle, amount, installment, depositBalance, wallet,
    free, freeFirstDay, payNow, method, cashPart, setFree, setFreeFirstDay, setPayNow, setMethod, setCashPart,
    busy, error, setError, onClose, onEditDates, inline, submit }} />;
}

// Управляемое представление. Доступ к клиенту и выполнение операции остаются в ParkingDrawer.
export function ParkingForm({
  rental, startIso, safeDays, endIso, planned, openEnded = false, isSettle = false, amount, installment, depositBalance, wallet,
  free, freeFirstDay, payNow, method, cashPart, setFree, setFreeFirstDay, setPayNow, setMethod, setCashPart,
  busy, error, setError, onClose, onEditDates, inline, submit, autoScroll = true,
}: {
  rental: Pick<Rental, "id" | "scooter">; startIso: string; safeDays: number; endIso: string; planned: string;
  openEnded?: boolean; isSettle?: boolean; amount: number; depositBalance: number; wallet?: WalletChoice; installment?: ReturnType<typeof useParkingAmount>;
  free: boolean; freeFirstDay: boolean; payNow: boolean; method: "cash" | "transfer" | "deposit" | "mixed"; cashPart: number;
  setFree: (v: boolean) => void; setFreeFirstDay: (v: boolean) => void; setPayNow: (v: boolean) => void;
  setMethod: (v: "cash" | "transfer" | "deposit" | "mixed") => void; setCashPart: (v: number) => void;
  busy: boolean; error: string; setError: (v: string) => void; onClose: () => void;
  onEditDates?: () => void; inline?: boolean; submit: (collect: boolean) => void; autoScroll?: boolean;
}) {
  const outsidePlan = !isSettle && startIso > planned;
  const collectNow = amount > 0 && (isSettle || payNow);
  const paymentFields = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (autoScroll && (payNow || method === "mixed")) paymentFields.current?.scrollIntoView({ block: "nearest" });
  }, [payNow, method, autoScroll]);
  const due = wallet?.due ?? amount;
  const invalidSplit = collectNow && (!!wallet?.invalid || (due > 0 && method === "mixed" && (cashPart <= 0 || cashPart >= due)));
  const title = isSettle ? "Оплата паркинга" : openEnded ? "Паркинг до снятия" : "Паркинг на период";
  const label = collectNow && installment?.invalid ? "Проверьте сумму" : collectNow ? (due ? "Принять " + money(due) : "Списать с депозита " + money(installment?.amount ?? amount)) : amount ? "Поставить с оплатой позже"
    : free ? "Поставить бесплатно" : "Поставить на паркинг";
  const rate = PARKING_RATE_PER_DAY;
  const last = plus(startIso, PARKING_MAX_DAYS - 1);
  const chargeDays = safeDays - Number(freeFirstDay);
  const formula = free ? undefined : openEnded
    ? freeFirstDay ? "Со второго дня" : "С первого дня"
    : chargeDays ? dayCount(chargeDays) + " × " + money(rate) : "Первый день бесплатно";
  const methods = [
    { id: "cash", label: "Наличные", Icon: Banknote },
    { id: "transfer", label: "Перевод", Icon: ArrowLeftRight },
    { id: "mixed", label: "Смешанно", Icon: Split },
    ...(!wallet && depositBalance > 0 ? [{ id: "deposit" as const, label: "Депозит", Icon: Wallet }] : []),
  ] as const;

  return (
    <ParkingPanel rental={rental} title={title} inline={inline} busy={busy} onClose={onClose}
      error={outsidePlan ? "Начало паркинга позже плановой сдачи. Измените даты." : error}
      footer={<div className="flex flex-col gap-1">
        <ParkingSubmit label={label} busy={busy} disabled={invalidSplit || outsidePlan || (collectNow && installment?.invalid)} onClick={() => submit(collectNow)} />
        {isSettle && amount > 0 && (
          <button type="button" onClick={() => submit(false)} disabled={busy || outsidePlan} className={secondary}>
            Оплатить позже
          </button>
        )}
      </div>}>
      <section>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg">{openEnded ? "С " + dayLabel(startIso) : rangeLabel(startIso, endIso)}</h3>
            <p className="text-[13px] text-muted">{openEnded ? "До " + dayLabel(last) + " включительно · максимум 7 дней" : dayCount(safeDays) + " паркинга"}</p>
          </div>
          {onEditDates && !isSettle && !openEnded &&
            <button type="button" disabled={busy} className={cn(secondary, "px-1.5")} onClick={onEditDates}>
              <CalendarDays size={16}/>Изменить даты
            </button>}
        </div>
        {!isSettle && !openEnded && safeDays > 1 && (
          <div className="mt-3 flex overflow-hidden rounded-xl bg-yellow-100 text-center text-yellow-950">
            {Array.from({ length: safeDays }, (_, i) => {
              const iso = plus(startIso, i);
              const cost = free || (!i && freeFirstDay) ? 0 : rate;
              return <div key={iso} className="min-w-0 flex-1 border-r border-white/70 py-2 last:border-0">
                <div className="text-xs font-semibold capitalize text-yellow-900">{dayOfWeek(iso)}</div>
                <div className="text-lg font-bold tabular-nums">{Number(iso.slice(-2))}</div>
                <div className={cn("text-xs font-semibold tabular-nums", !cost && "text-green-ink")}>{money(cost)}</div>
              </div>;
            })}
          </div>
        )}
      </section>
      {!isSettle && <div className="divide-y divide-border border-y border-border">
        <ParkingSwitch label="Бесплатный паркинг" checked={free} onChange={v => { setFree(v); setPayNow(false); }} />
        {!free && <ParkingSwitch label="Первый день бесплатно" checked={freeFirstDay} onChange={v => { setFreeFirstDay(v); setPayNow(false); }} />}
      </div>}
      <div aria-live="polite" className="space-y-3 rounded-xl bg-surface-soft p-3.5 text-[13px]">
        {!isSettle && (openEnded
          ? <div className="space-y-2">
              <ReturnDate from={planned} to={plus(planned, 1)} />
              <p className="text-xs text-muted">Каждый следующий день паркинга сдвинет возврат ещё на сутки.{!free && " Оплата при снятии."}</p>
            </div>
          : <ReturnDate from={planned} to={plus(planned, safeDays)} />)}
        {!isSettle && <hr className="border-border-strong" />}
        <Outcome label={isSettle ? "К оплате" : openEnded && !free ? "Ставка в день" : "За весь период"}
          detail={isSettle ? undefined : formula} value={money(openEnded && !free ? rate : amount)}
          credit={amount === 0 && (!openEnded || free)} />
      </div>
      {!isSettle && amount > 0 && (
        <fieldset className="space-y-2">
          <legend className="font-semibold">Когда принять оплату?</legend>
          <div className="grid grid-cols-2 rounded-xl bg-surface-soft p-1">
            {[false, true].map(now => (
              <button type="button" key={String(now)} aria-pressed={payNow === now} disabled={busy}
                onClick={() => { setPayNow(now); setError(""); }}
                className={cn(focusRing, "min-h-11 rounded-lg text-sm font-semibold",
                  payNow === now ? "bg-surface text-blue-700 shadow-card-sm" : "text-ink-2 hover:text-blue-700")}>
                {now ? "Сейчас" : "Позже"}
              </button>
            ))}
          </div>
          {!payNow && <p className="text-[13px] text-muted">Сумма останется в долге за паркинг. Оплату можно принять, когда клиент приедет.</p>}
        </fieldset>
      )}
      {collectNow && (
        <fieldset ref={paymentFields} className="min-w-0 scroll-mb-4 space-y-2.5">
          <legend className="font-semibold">Способ оплаты</legend>
          {installment && <ParkingAmount value={installment} disabled={busy}/>}
          {wallet && <DepositChoice sourceChoice value={wallet} disabled={busy}/>}
          {due > 0 && <>
          <div className={cn("grid gap-2", !wallet && depositBalance > 0 ? "grid-cols-2" : "grid-cols-3")}>
            {methods.map(({ id, label, Icon }) => (
              <button key={id} type="button" aria-pressed={id === method} disabled={id === "deposit" && depositBalance < amount}
                onClick={() => setMethod(id)}
                className={cn(focusRing, "flex min-h-11 flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-xl border py-2 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50",
                  depositBalance === 0 && "max-sm:flex-col",
                  id === method ? "border-blue-600 bg-blue-50 text-blue-700" : "border-border-strong text-ink-2 hover:bg-surface-soft")}>
                <Icon size={16} aria-hidden />{label}
              </button>
            ))}
          </div>
          {method === "mixed" && <>
            <MixedSplitFields total={due} cash={cashPart} onCash={setCashPart} touch={isTouchPrimary()}
              labelClassName="text-[13px] font-semibold text-ink-2" />
            {invalidSplit && <p className="text-xs text-red-ink">Укажите обе части оплаты или выберите один способ.</p>}
          </>}
          </>}
          {!wallet && depositBalance > 0 && <p className="text-xs text-muted">
            На депозите {money(depositBalance)}{depositBalance < amount ? " · не хватает " + money(amount - depositBalance) : ""}
          </p>}
        </fieldset>
      )}
    </ParkingPanel>
  );
}

function ParkingSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      className={cn(focusRing, "flex min-h-12 w-full items-center justify-between gap-3 text-left text-sm font-medium hover:text-blue-700")}
      onClick={() => onChange(!checked)}>
      {label}
      <span className={cn("flex h-6 w-11 shrink-0 items-center rounded-full p-0.5", checked ? "bg-blue-600" : "bg-slate-300")}>
        <span className={cn("h-5 w-5 rounded-full bg-white shadow transition-transform duration-150 motion-reduce:transition-none", checked && "translate-x-5")} />
      </span>
    </button>
  );
}
