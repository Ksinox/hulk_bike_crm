import { WalletMethods, useWallet, walletError } from "../rentals/DepositChoice";
import { SectionLoader } from "@/components/SectionLoader";
/**
 * Фокус-экран «Платёж». Один шаг — сумма + способ + live-предпросмотр.
 */
import { useState } from "react";
import { parseRubles, remainingLate } from "./paymentTimeline";
import { money, pretty } from "./account";
import { CaseDialog } from "./CaseDialog";
import { casePlan } from "./caseSteps";
import { useDebtor, useRecordPayment } from "@/lib/api/debtors";
import type { PaymentMethod } from "@/lib/debtors/types";
import { splitByMethod } from "@/components/PayMethodPicker";
import { toast } from "@/lib/toast";

export function DebtorPaymentScreen({
  id,
  paymentN,
  onHistory,
  onClose,
}: {
  id: number;
  paymentN?: number;
  onHistory: () => void;
  onClose: () => void;
}) {
  const q = useDebtor(id);
  const recordPay = useRecordPayment();
  const [view] = useState(() => ({ schedule: q.data?.scheduleKey, remaining: q.data?.remaining }));
  const changed =
    view.remaining != null && (view.remaining !== q.data?.remaining || view.schedule !== q.data?.scheduleKey);
  const [requestId] = useState(() => crypto.randomUUID());

  // Целевой платёж: либо указанная строка графика, либо ближайший плановый.
  const plan = q.data && casePlan(q.data);
  const target = paymentN != null ? plan?.due.find((p) => p.n === paymentN) : undefined;
  const nextPlanned = paymentN != null ? target : plan?.next;
  // 23.10: остаток считает сервер (у дела ущерба — по акту + пеня).
  const remaining = q.data ? (q.data.remaining ?? q.data.totalAmount - q.data.paid) : 0;

  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("transfer");
  const [cashPart, setCashPart] = useState(0);
  // Как зачесть переплату, если сумма больше планового платежа.
  const [allocate, setAllocate] = useState<"term" | "total">("term");

  const value = amount ?? String(nextPlanned?.scheduledAmount ?? remaining);
  const numAmount = parseRubles(value);
  const wallet = useWallet(q.data?.clientId, numAmount, "debt");
  const invalid = changed
    ? "Остаток или график изменился. Откройте платёж заново."
    : plan?.closed
      ? "Дело уже закрыто"
      : paymentN != null && !target
        ? "Этот взнос уже оплачен или график изменился"
        : !numAmount || numAmount > remaining
          ? "Введите целую сумму от 1 ₽ до " + money(remaining)
          : walletError(wallet, method, cashPart)
            ? wallet.invalid
              ? "Проверьте сумму с депозита"
              : "Укажите обе части платежа"
            : "";
  const lateAfter = remainingLate(
    q.data?.payments ?? [],
    remaining,
    numAmount,
    nextPlanned?.n,
    numAmount === remaining ? "term" : allocate,
    q.data?.paymentDueDate,
  );
  const willClose = numAmount === remaining;
  const overpay = nextPlanned != null && numAmount > nextPlanned.scheduledAmount && !willClose;
  const submit = async () => {
    if (!q.data || invalid || recordPay.isPending || recordPay.isError) return;
    try {
      await recordPay.mutateAsync({
        id,
        requestId,
        expectedRemaining: remaining,
        expectedSchedule: q.data.scheduleKey,
        amount: numAmount,
        wallet: wallet.payload,
        method: wallet.due ? method : "cash",
        cashAmount: method === "mixed" ? splitByMethod(wallet.due, "mixed", cashPart).cash : undefined,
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

  if (q.isLoading) return <SectionLoader label="Открываем платёж…" />;
  if (!q.data) return <button onClick={onClose}>Дело недоступно · вернуться</button>;
  return (
    <CaseDialog
      title="Принять платёж"
      subtitle={q.data.caseNumber + " · " + q.data.displayName}
      close={onClose}
      busy={recordPay.isPending}
    >
      <div className="dc-body">
        <label>
          Получено, ₽
          <input
            aria-label="Получено, ₽"
            className="dc-sum"
            inputMode="numeric"
            value={value}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <div className="dc-shortcuts">
          {nextPlanned && nextPlanned.scheduledAmount < remaining && (
            <button onClick={() => setAmount(String(nextPlanned.scheduledAmount))}>
              За {pretty(nextPlanned.scheduledDate)} · {money(nextPlanned.scheduledAmount)}
            </button>
          )}
          <button onClick={() => setAmount(String(remaining))}>Весь остаток · {money(remaining)}</button>
        </div>
        <WalletMethods
          wallet={wallet}
          method={method}
          cash={cashPart}
          onMethod={setMethod}
          onCash={setCashPart}
          busy={recordPay.isPending}
        />
        {overpay && numAmount < remaining && (
          <>
            <p>
              Куда зачесть {money(numAmount - nextPlanned.scheduledAmount)} сверх взноса за{" "}
              {pretty(nextPlanned.scheduledDate)}?
            </p>
            <div className="dc-options">
              <button aria-pressed={allocate === "term"} onClick={() => setAllocate("term")}>
                На ближайшие
              </button>
              <button aria-pressed={allocate === "total"} onClick={() => setAllocate("total")}>
                На последние
              </button>
            </div>
          </>
        )}
        {invalid || recordPay.isError ? (
          <p role="alert">
            {recordPay.isError
              ? changed
                ? "Данные дела изменились. Сверьте поступления перед повторной оплатой."
                : "Проверьте историю платежей перед повторной оплатой."
              : invalid}
          </p>
        ) : (
          <dl className="dc-explain" aria-live="polite">
            {nextPlanned && (
              <>
                <dt>За {pretty(nextPlanned.scheduledDate)}</dt>
                <dd>{money(Math.min(nextPlanned.scheduledAmount, numAmount))}</dd>
              </>
            )}
            {nextPlanned && numAmount < nextPlanned.scheduledAmount && (
              <>
                <dt>Останется по взносу</dt>
                <dd>{money(nextPlanned.scheduledAmount - numAmount)}</dd>
              </>
            )}
            {(q.data.overdueDays > 0 || lateAfter > 0) && (
              <>
                <dt>Просрочка после оплаты</dt>
                <dd>{money(lateAfter)}</dd>
              </>
            )}
            <dt>Остаток по делу</dt>
            <dd>{willClose ? "0 ₽ · дело закроется" : money(remaining - numAmount)}</dd>
          </dl>
        )}
      </div>
      <footer>
        <button onClick={onClose} disabled={recordPay.isPending}>
          Отмена
        </button>
        {recordPay.isError || (changed && !recordPay.isPending) ? (
          <button className="dc-main" onClick={onHistory}>Открыть историю</button>
        ) : (
          <button onClick={submit} className="dc-main" disabled={!!invalid || recordPay.isPending}>
            {recordPay.isPending ? "Сохраняем…" : invalid ? "Принять платёж" : "Принять " + money(numAmount)}
          </button>
        )}
      </footer>
    </CaseDialog>
  );
}
