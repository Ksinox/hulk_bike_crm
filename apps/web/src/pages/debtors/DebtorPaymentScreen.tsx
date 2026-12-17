import { SectionLoader } from "@/components/SectionLoader";
/**
 * Фокус-экран «Платёж». Один шаг — сумма + способ + live-предпросмотр.
 */
import { useState } from "react";
import { parseRubles, remainingLate } from "./paymentTimeline";
import { money, pretty } from "./account";
import { ArrowLeft } from "lucide-react";
import { useDebtor, useRecordPayment } from "@/lib/api/debtors";
import type { PaymentMethod } from "@/lib/debtors/types";
import { PayMethodPicker, splitByMethod } from "@/components/PayMethodPicker";
import { isTouchPrimary } from "@/lib/useIsMobile";
import { toast } from "@/lib/toast";

export function DebtorPaymentScreen({
  id,
  paymentN,
  onClose,
}: {
  id: number;
  paymentN?: number;
  onClose: () => void;
}) {
  const q = useDebtor(id);
  const recordPay = useRecordPayment();
  const [requestId] = useState(() => crypto.randomUUID());

  // Целевой платёж: либо указанная строка графика, либо ближайший плановый.
  const target =
    paymentN != null ? q.data?.payments.find((p) => p.n === paymentN && p.paidAt == null) : undefined;
  const nextPlanned = paymentN != null ? target : q.data?.payments.find((p) => p.paidAt == null);
  // 23.10: остаток считает сервер (у дела ущерба — по акту + пеня).
  const remaining = q.data ? (q.data.remaining ?? q.data.totalAmount - q.data.paid) : 0;

  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("transfer");
  const [cashPart, setCashPart] = useState(0);
  // Как зачесть переплату, если сумма больше планового платежа.
  const [allocate, setAllocate] = useState<"term" | "total">("term");

  const value = amount ?? String(nextPlanned?.scheduledAmount ?? remaining);
  const numAmount = parseRubles(value);
  const invalid =
    paymentN != null && !target
      ? "Этот взнос уже оплачен или график изменился"
      : !numAmount || numAmount > remaining
        ? "Введите целую сумму от 1 ₽ до " + money(remaining)
        : method === "mixed" && (cashPart <= 0 || cashPart >= numAmount)
          ? "Укажите обе части платежа"
          : "";
  const lateAfter = remainingLate(
    q.data?.payments ?? [],
    remaining,
    numAmount,
    nextPlanned?.n,
    allocate,
    q.data?.paymentDueDate,
  );
  const afterPaid = (q.data?.paid ?? 0) + numAmount;
  const afterPct = q.data ? Math.min(100, Math.round((afterPaid / q.data.totalAmount) * 100)) : 0;
  const willClose = q.data ? afterPaid >= q.data.totalAmount : false;

  const overpay = nextPlanned != null && numAmount > nextPlanned.scheduledAmount;

  const submit = async () => {
    if (!q.data || invalid || recordPay.isPending || recordPay.isError) return;
    try {
      await recordPay.mutateAsync({
        id,
        requestId,
        expectedRemaining: remaining,
        expectedSchedule: q.data.scheduleKey,
        amount: numAmount,
        method,
        cashAmount: method === "mixed" ? splitByMethod(numAmount, "mixed", cashPart).cash : undefined,
        paymentN: nextPlanned?.n,
        allocate: overpay ? allocate : undefined,
      });
      toast.success(
        "Платёж зафиксирован",
        `${numAmount.toLocaleString("ru-RU")} ₽ зачислено${willClose ? " · дело закрыто" : ""}`,
      );
      onClose();
    } catch (e) {
      toast.error("Не удалось", (e as Error).message);
    }
  };

  if (q.isLoading || !q.data) {
    return <SectionLoader label="Загружаем данные…"/>;
  }

  const fmtNum = (n: number) => Math.floor(n).toLocaleString("ru-RU");

  return (
    <section className="grid min-h-[600px] place-items-center bg-surface-soft p-3 sm:p-10">
      <div className="w-full max-w-[520px] overflow-hidden rounded-[20px] bg-white shadow-card-lg">
        <header className="border-b border-border p-5 pb-4 sm:p-7 sm:pb-5">
          <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
            Платёж от <b className="font-bold text-ink">{q.data.displayName}</b> · дело {q.data.caseNumber}
          </div>
          <h3 className="m-0 font-display text-[28px] font-bold tracking-[-0.02em] text-ink">
            Сколько пришло?
          </h3>
          <div className="mt-1 text-[13px] text-muted">
            {nextPlanned
              ? `Взнос за ${pretty(nextPlanned.scheduledDate)} · к оплате ${money(nextPlanned.scheduledAmount)}`
              : `Досрочный / внеплановый платёж. Подставили остаток долга — ${fmtNum(remaining)} ₽, можно изменить.`}
          </div>
        </header>

        <div className="p-5 sm:p-7">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Сумма</div>
          <div className="mb-3 flex items-baseline gap-2.5 rounded-[14px] border-2 border-ink bg-gradient-to-b from-white to-[#FAFBFD] px-5 py-3.5 shadow-[0_0_0_4px_rgba(11,18,32,0.06)]">
            <input
              inputMode="numeric"
              className="flex-1 min-w-0 border-none bg-transparent p-0 font-display text-[38px] font-bold leading-none tracking-[-0.022em] text-ink outline-none"
              aria-label="Получено, ₽"
              value={value}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setAmount(e.target.value)}
            />
            <span className="font-display text-[32px] font-semibold leading-none text-muted-2">₽</span>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-2">
            {nextPlanned && (
              <button
                type="button"
                onClick={() => setAmount(String(nextPlanned.scheduledAmount))}
                className={`flex h-12 flex-col items-start justify-center gap-0.5 rounded-[11px] border px-3 text-left text-[12px] font-semibold ${
                  numAmount === nextPlanned.scheduledAmount
                    ? "border-ink bg-ink text-white"
                    : "border-border text-ink-2 hover:border-ink"
                }`}
              >
                За {pretty(nextPlanned.scheduledDate)}
                <span
                  className={`font-mono text-[10.5px] ${numAmount === nextPlanned.scheduledAmount ? "text-white/70" : "text-muted"}`}
                >
                  {fmtNum(nextPlanned.scheduledAmount)}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAmount(String(remaining))}
              className={`flex h-12 flex-col items-start justify-center gap-0.5 rounded-[11px] border px-3 text-left text-[12px] font-semibold ${
                numAmount === remaining
                  ? "border-ink bg-ink text-white"
                  : "border-border text-ink-2 hover:border-ink"
              }`}
            >
              Весь остаток
              <span
                className={`font-mono text-[10.5px] ${numAmount === remaining ? "text-white/70" : "text-muted"}`}
              >
                {fmtNum(remaining)}
              </span>
            </button>
          </div>

          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Способ</div>
          {/* 2.1: способ — как везде в CRM: наличными, переводом или смешанно
              (доли уходят в кассу и на счёт отдельными проводками). */}
          <PayMethodPicker
            total={numAmount}
            method={method}
            onMethod={setMethod}
            cash={cashPart}
            onCash={setCashPart}
            touch={isTouchPrimary()}
          />

          {/* Аллокация переплаты — как в банке: сократить срок или уменьшить остаток */}
          {overpay && (
            <div className="mt-5">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                Сумма больше планового платежа — как зачесть?
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAllocate("term")}
                  className={`flex flex-col items-start rounded-[12px] border p-3 text-left ${
                    allocate === "term" ? "border-ink bg-ink text-white" : "border-border hover:border-ink"
                  }`}
                >
                  <span className="text-[13.5px] font-semibold">Сначала ближайшие</span>
                  <span className={`text-[11px] ${allocate === "term" ? "text-white/60" : "text-muted"}`}>
                    остаток пойдёт на ближайшие взносы
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setAllocate("total")}
                  className={`flex flex-col items-start rounded-[12px] border p-3 text-left ${
                    allocate === "total" ? "border-ink bg-ink text-white" : "border-border hover:border-ink"
                  }`}
                >
                  <span className="text-[13.5px] font-semibold">Сначала последние</span>
                  <span className={`text-[11px] ${allocate === "total" ? "text-white/60" : "text-muted"}`}>
                    остаток пойдёт с конца графика
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {invalid || recordPay.isError ? (
          <div role="alert" className="p-5 font-semibold text-red-700">
            {recordPay.isError ? "Проверьте историю платежей перед повторной оплатой." : invalid}
          </div>
        ) : (
          <>
            <div className="border-t border-emerald-100 bg-gradient-to-br from-emerald-50 to-[#F7FEFA] p-7 pt-5">
              <div className="mb-2.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-emerald-700">
                ↓ что произойдёт
              </div>
              <div className="space-y-1 text-[13.5px]">
                <div className="flex justify-between">
                  <span className="text-muted">Погашено</span>
                  <b className="font-mono text-ink">
                    {fmtNum(afterPaid)} / {fmtNum(q.data.totalAmount)} ₽
                  </b>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Прогресс</span>
                  <b className="font-mono text-ink">
                    {afterPct}% · было {q.data.progressPercent}%
                  </b>
                </div>
                {nextPlanned && numAmount < nextPlanned.scheduledAmount && (
                  <div className="flex justify-between">
                    <span>Остаток за {pretty(nextPlanned.scheduledDate)}</span>
                    <b>{money(nextPlanned.scheduledAmount - numAmount)}</b>
                  </div>
                )}
                {(q.data.overdueDays > 0 || lateAfter > 0) && (
                  <div className="flex justify-between">
                    <span className="text-muted">Просрочка</span>
                    <b className={lateAfter ? "text-red-700" : "text-emerald-700"}>
                      {lateAfter ? "останется " + money(lateAfter) : "погашена"}
                    </b>
                  </div>
                )}
                <div className="mt-1 flex justify-between border-t border-emerald-100 pt-2 text-[14px] font-semibold">
                  <span className="text-ink-2">Статус дела</span>
                  <b className="font-display text-[18px] font-bold text-emerald-700">
                    {willClose
                      ? "закроется"
                      : lateAfter
                        ? "есть просрочка"
                        : "останется " + money(remaining - numAmount)}
                  </b>
                </div>
              </div>
            </div>
          </>
        )}
        <footer className="flex items-center gap-2.5 border-t border-border bg-surface-soft p-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"
          >
            <ArrowLeft size={13} />
            Отмена
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!!invalid || recordPay.isPending || recordPay.isError}
            className="ml-auto inline-flex h-12 items-center gap-2 rounded-[12px] bg-ink px-6 text-[15px] font-semibold text-white shadow-[0_12px_20px_-8px_rgba(11,18,32,0.35)] disabled:opacity-40"
          >
            {recordPay.isPending ? "Сохраняю…" : invalid ? "Принять платёж" : "Принять " + money(numAmount)}
          </button>
        </footer>
      </div>
    </section>
  );
}
