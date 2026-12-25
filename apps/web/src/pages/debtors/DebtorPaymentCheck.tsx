import { day } from "./account";
import { WalletMethods, useWallet, walletError } from "../rentals/DepositChoice";
/**
 * Партия 23.10 — оплата ущерба по акту.
 *
 *  • «Ждём оплату до …» — срок из акта ещё не наступил: звонить рано.
 *    Можно отметить, что деньги уже пришли, или перенести срок.
 *  • Срок прошёл — «Пришла ли оплата?»: Да (вся) / Частично (сумма + сколько
 *    дней ждать остаток — CRM спросит снова) / Нет (дело — в прозвон).
 *  • Пеня по п. 5.7 договора — 1 000 ₽ за каждый день неоплаты ущерба.
 *    По умолчанию выключена: решает менеджер.
 */
import { useState } from "react";
import { parseRubles } from "./paymentTimeline";
import { CalendarClock, Check, Clock, HelpCircle, Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePatchDebtor, usePaymentCheck } from "@/lib/api/debtors";
import {
  formatRub,
  isAwaitingPayment,
  isClosed,
  needsPaymentCheck,
  ruDate,
  type DebtorDetail,
  type PaymentMethod,
} from "@/lib/debtors/types";

import { toast } from "@/lib/toast";
import { isTouchPrimary } from "@/lib/useIsMobile";
import { splitByMethod } from "@/components/PayMethodPicker";

const H = isTouchPrimary() ? "h-12" : "h-10";

type Answer = "yes" | "partial" | "no";

export function DebtorPaymentCheck({
  d,
  part = "all",
}: {
  d: DebtorDetail;
  /** check — только «Ждём / Пришла ли оплата?», penalty — только пеня. */
  part?: "all" | "check" | "penalty";
}) {
  const check = usePaymentCheck();
  const patch = usePatchDebtor();
  const [requestId, newId] = useState(()=>crypto.randomUUID());
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [cashPart, setCashPart] = useState(0);
  const [amountStr, setAmountStr] = useState("");
  const [days, setDays] = useState(3);
  const [moving, setMoving] = useState(false);
  const [newDue, setNewDue] = useState<string | null>(d.paymentDueDate);


  if (part === "penalty")
    return !isClosed(d.stage) && d.type === "damage" && d.damageReport ? <PenaltyToggle d={d} /> : null;
  const awaiting = isAwaitingPayment(d, day());
  const due = needsPaymentCheck(d, day());
  const amount = parseRubles(amountStr);
  const wallet=useWallet(d.clientId,answer==="no"?0:answer==="partial"?amount:d.remaining,"debt");
  const invalidSplit = answer !== "no" && walletError(wallet,method,cashPart);

  const submit = async () => {
    if (!answer || check.isPending || invalidSplit || (answer === "partial" && !partialOk)) return;
    try {
      await check.mutateAsync({
        id: d.id,
        requestId,
        expectedRemaining: answer === "no" ? undefined : d.remaining,
        expectedSchedule: d.scheduleKey,
        answer,
        wallet:wallet.payload,method:wallet.due?method:"cash",
        cashAmount:
          method === "mixed"
            ? splitByMethod(wallet.due, "mixed", cashPart).cash
            : undefined,
        amount: answer === "partial" ? amount : undefined,
        days: answer === "partial" ? days : undefined,
      });
      toast.success(
        answer === "yes"
          ? "Оплата принята — дело закрыто"
          : answer === "partial"
            ? "Частичная оплата принята"
            : "Дело в работе",
        answer === "partial"
          ? `Остаток ${formatRub(d.remaining - amount)} — спросим через ${days} дн`
          : answer === "no"
            ? "Клиент появится в «Прозвоне»"
            : undefined,
      );
      setAnswer(null);
      setAmountStr("");
      newId(crypto.randomUUID());
    } catch (e) {
      setAnswer(null);
      setAmountStr("");
      toast.error("Проверьте поступления по делу", (e as Error).message);
    }
  };

  const saveDue = async () => {
    if (!newDue||newDue<day()) return;
    try {
      await patch.mutateAsync({ id: d.id, patch: { paymentDueDate: newDue } });
      toast.success("Срок перенесён", `Ждём оплату до ${ruDate(newDue)}`);
      setMoving(false);
    } catch (e) {
      toast.error("Не сохранено", (e as Error).message);
    }
  };

  const partialOk = amount > 0 && amount < d.remaining;

  if (isClosed(d.stage)) return null;
  return (
    <>
      {(awaiting || due) && (
        <div
          data-payment-check={due ? "due" : "awaiting"}
          data-editing={answer != null || moving || undefined}
          className={cn(
            "overflow-hidden rounded-2xl border bg-surface shadow-card-sm",
            due ? "border-red-200" : "border-blue-100",
          )}
        >
          <div
            className={cn(
              "border-l-[3px] p-5",
              due ? "border-red-500" : "border-blue-500",
            )}
          >
            <div className="flex items-start gap-3">
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                  due ? "bg-red-soft text-red-ink" : "bg-blue-50 text-blue-700",
                )}
              >
                {due ? <HelpCircle size={18} /> : <Clock size={18} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-[17px] font-bold leading-tight text-ink">
                  {due ? "Пришла ли оплата?" : d.damageReportId ? "Оплата по акту" : "Срок оплаты"}
                </div>
                <div className="mt-1 text-[12.5px] leading-snug text-muted">
                  {due
                    ? `Срок оплаты истёк ${ruDate(d.paymentDueDate)}`
                    : `Срок оплаты до ${ruDate(d.paymentDueDate)}`}
                </div>
              </div>
            </div>

            {/* Ответ: три варианта (на «ждём» — только «уже пришла») */}
            <div
              className={cn(
                "mt-4 grid gap-2",
                due ? "grid-cols-3" : "grid-cols-2",
              )}
            >
              <AnswerBtn
                active={answer === "yes"}
                tone="green"
                onClick={() => {setMoving(false);setAnswer(answer === "yes" ? null : "yes")}}
              >
                {due ? "Да" : "Уже пришла"}
              </AnswerBtn>
              {due ? (
                <>
                  <AnswerBtn
                    active={answer === "partial"}
                    tone="blue"
                    onClick={() =>
                      setAnswer(answer === "partial" ? null : "partial")
                    }
                  >
                    Частично
                  </AnswerBtn>
                  <AnswerBtn
                    active={answer === "no"}
                    tone="red"
                    onClick={() => setAnswer(answer === "no" ? null : "no")}
                  >
                    Нет
                  </AnswerBtn>
                </>
              ) : (
                <AnswerBtn
                  active={moving}
                  tone="ink"
                  onClick={() => {
                    setMoving((v) => !v);
                    setAnswer(null);
                  }}
                >
                  <CalendarClock size={14} /> Другой срок
                </AnswerBtn>
              )}
            </div>

            {moving && !due && (
              <div className="mt-3 flex flex-wrap items-end gap-2 rounded-[12px] bg-surface-soft p-3">
                <div>
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-2">
                    Ждём оплату до
                  </div>
                  <input className="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-border bg-white px-3 text-base" aria-label="Новый срок" type="date" min={day()} value={newDue??""} onChange={e=>setNewDue(e.target.value)}/>{newDue&&newDue<day()&&<small role="alert">Выберите сегодня или более позднюю дату</small>}
                </div>
                <button
                  type="button"
                  onClick={saveDue}
                  disabled={!newDue || newDue<day() || patch.isPending}
                  className={cn(
                    H,
                    "inline-flex items-center gap-1.5 rounded-[10px] bg-ink px-4 text-[13px] font-semibold text-white disabled:opacity-40",
                  )}
                >
                  <Check size={14} /> Сохранить
                </button>
              </div>
            )}

            {answer && (
              <div className="mt-3 flex flex-col gap-3 rounded-[12px] bg-surface-soft p-3">
                {answer === "no" ? (
                  <div className="text-[13px] leading-snug text-ink-2">
                    Дело уйдёт в работу: клиент появится в «Прозвоне», дальше —
                    звонки, график или досудебка.
                  </div>
                ) : (
                  <>
                    {answer === "partial" && (
                      <div>
                        <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-2">
                          Сколько пришло
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            aria-label="Сколько пришло" inputMode="numeric"
                            aria-invalid={!!amountStr && !partialOk}
                            autoFocus
                            value={amountStr}
                            onChange={(e) =>
                              setAmountStr(e.target.value)
                            }
                            placeholder="0"
                            className={cn(
                              H,
                              "min-w-0 w-36 rounded-[10px] border border-border bg-white px-3 text-right font-display text-[17px] font-bold tabular-nums text-ink outline-none focus:border-primary aria-invalid:border-red-600",
                            )}
                          />
                          <span className="text-[13px] text-muted">
                            ₽ из {formatRub(d.remaining)}
                          </span>
                        </div>
                        {!!amountStr && !partialOk && (
                          <p role="alert" className="mt-2 text-sm text-red-700">
                            {amount === d.remaining
                              ? "Для оплаты всего долга выберите «Да»."
                              : amount > d.remaining
                                ? "Сумма больше долга на " + formatRub(amount - d.remaining)
                                : "Введите целую сумму в рублях от 1 ₽."}
                          </p>
                        )}
                      </div>
                    )}
                    {answer === "yes" && (
                      <div className="text-[13px] text-ink-2">
                        Принимаем <b className="text-ink">{formatRub(d.remaining)}</b>{" "}
                        — после оплаты дело закроется.
                      </div>
                    )}
                    <div>
                      <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-2">
                        Как пришли деньги
                      </div>
                      <WalletMethods wallet={wallet} method={method} cash={cashPart} onMethod={setMethod} onCash={setCashPart}/>
                    </div>
                    {answer === "partial" && (
                      <div>
                        <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-2">
                          Остаток ждём ещё
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {[3, 7, 14].map((n) => (
                            <Chip
                              key={n}
                              active={days === n}
                              onClick={() => setDays(n)}
                            >
                              {n} дн
                            </Chip>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
                {invalidSplit && <small role="alert">Укажите обе части смешанной оплаты</small>}
                <button
                  type="button"
                  onClick={submit}
                  disabled={check.isPending || invalidSplit || (answer === "partial" && !partialOk)}
                  className={cn(
                    H,
                    "inline-flex items-center justify-center gap-2 rounded-[12px] bg-ink px-5 text-[14px] font-semibold text-white disabled:opacity-40",
                  )}
                >
                  <Check size={15} />
                  {answer === "no" ? "В работу" : "Подтвердить"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {part === "all" && d.type === "damage" && d.damageReport && (
        <PenaltyToggle d={d} />
      )}
    </>
  );
}

/** Пеня по п. 5.7 договора — тумблер (по умолчанию выкл). */
function PenaltyToggle({ d }: { d: DebtorDetail }) {
  const patch = usePatchDebtor();
  const on = d.penaltyEnabled;
  const toggle = async () => {
    try {
      await patch.mutateAsync({ id: d.id, patch: { penaltyEnabled: !on } });
      toast.success(on ? "Пеня не считается" : "Пеня считается", "п. 5.7 договора");
    } catch (e) {
      toast.error("Не сохранено", (e as Error).message);
    }
  };
  return (
    <div
      data-penalty={on ? "on" : "off"}
      className="rounded-2xl border border-border bg-surface p-4 shadow-card-sm"
    >
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={toggle}
        disabled={patch.isPending}
        className="flex w-full items-start gap-3 text-left disabled:opacity-60"
      >
        <Scale size={17} className="mt-0.5 shrink-0 text-muted-2" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold text-ink">
            Пеня по п. 5.7 договора
          </span>
          <span className="mt-0.5 block text-[12px] leading-snug text-muted">
            +{d.penaltyPerDay.toLocaleString("ru-RU")} ₽ за каждый день неоплаты
            ущерба
            {on && d.penaltyFrom
              ? ` · с ${ruDate(d.penaltyFrom)}${d.penaltyUntil ? ` по ${ruDate(d.penaltyUntil)}` : ""}`
              : ""}
          </span>
        </span>
        <span
          className={cn(
            "relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors",
            on ? "bg-red-500" : "bg-border",
          )}
        >
          <span
            className={cn(
              "absolute h-5 w-5 rounded-full bg-white shadow transition-transform",
              on ? "translate-x-6" : "translate-x-1",
            )}
          />
        </span>
      </button>
      {on && (
        <div className="mt-3 flex items-center justify-between rounded-[10px] bg-red-soft/40 px-3 py-2 text-[12.5px]">
          <span className="text-ink-2">
            Начислено за {d.penaltyDays} дн
          </span>
          <b className="font-display text-[15px] tabular-nums text-red-ink">
            {formatRub(d.penalty)}
          </b>
        </div>
      )}
    </div>
  );
}

function AnswerBtn({
  active,
  tone,
  onClick,
  children,
}: {
  active: boolean;
  tone: "green" | "blue" | "red" | "ink";
  onClick: () => void;
  children: React.ReactNode;
}) {
  const idle = {
    green: "border-emerald-100 bg-emerald-50 text-emerald-700 hover:border-emerald-300",
    blue: "border-blue-100 bg-blue-50 text-blue-700 hover:border-blue-300",
    red: "border-red-100 bg-red-50 text-red-700 hover:border-red-300",
    ink: "border-border bg-white text-ink-2 hover:border-ink",
  }[tone];
  const act = {
    green: "border-emerald-700 bg-emerald-700 text-white",
    blue: "border-blue-700 bg-blue-700 text-white",
    red: "border-red-700 bg-red-700 text-white",
    ink: "border-ink bg-ink text-white",
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        H,
        "inline-flex items-center justify-center gap-1.5 rounded-[10px] border text-[13.5px] font-semibold transition-colors",
        active ? act : idle,
      )}
    >
      {children}
    </button>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        isTouchPrimary() ? "h-11" : "h-9",
        "inline-flex items-center rounded-full border px-4 text-[13px] font-semibold transition-colors",
        active
          ? "border-ink bg-ink text-white"
          : "border-border bg-white text-ink-2 hover:border-ink",
      )}
    >
      {children}
    </button>
  );
}
