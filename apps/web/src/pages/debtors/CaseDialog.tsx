import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X, Phone, PhoneOff, Ban, CalendarClock, ChevronRight } from "lucide-react";
import {
  useLogCall,
  useAddNote,
  useLawyerUpdate,
  useTransitionDebtor,
  useRemoveDebtor,
  useTransferLawyer,
} from "@/lib/api/debtors";
import { STAGE_LABEL, type Stage, type DebtorDetail, type CallOutcome } from "@/lib/debtors/types";
import { toast } from "@/lib/toast";
import { day, money } from "./account";
import { parseRubles } from "./paymentTimeline";
import { casePlan } from "./caseSteps";

export type CaseAction = "call" | "note" | "actions" | "update" | "remove" | Stage;
export function CaseDialog({
  title,
  subtitle,
  close,
  busy,
  children,
}: {
  title: string;
  subtitle: string;
  close: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trigger = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    return () => {
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div className="dc-shade">
      <div
        className="dc-sheet"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={title}
        ref={ref}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            if (!busy) close();
          }
          if (e.key !== "Tab") return;
          const buttons = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>(
              "button:enabled,input:enabled,textarea:enabled,select:enabled,a[href]",
            ),
          ).filter((n) => n.getClientRects().length);
          const first = buttons[0],
            last = buttons.at(-1);
          if (!first) {
            e.preventDefault();
            return;
          }
          if (e.shiftKey && (e.target === first || e.target === ref.current)) {
            e.preventDefault();
            last?.focus();
          }
          if (!e.shiftKey && e.target === last) {
            e.preventDefault();
            first.focus();
          }
        }}
      >
        <header>
          <div>
            <h2>{title}</h2>
            <small>{subtitle}</small>
          </div>
          <button aria-label="Закрыть" onClick={close} disabled={busy}>
            <X size={19} />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}
const outcomes = [
  ["answered", "Ответил", Phone],
  ["no_answer", "Не дозвонился", PhoneOff],
  ["promised", "Обещал оплатить", CalendarClock],
  ["refused", "Отказался", Ban],
] as const;
export function CaseActionDialog({
  d,
  action,
  close,
  back,
}: {
  d: DebtorDetail;
  action: CaseAction;
  close: () => void;
  back: () => void;
}) {
  const [initial] = useState(() => ({ stage: d.stage, remaining: d.remaining }));
  const changed = initial.stage !== d.stage || initial.remaining !== d.remaining;
  const [mode, setMode] = useState(action);
  const [note, setNote] = useState("");
  const [lawyer, setLawyer] = useState(d.lawyerName ?? "");
  const [outcome, setOutcome] = useState<CallOutcome>();
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const call = useLogCall(),
    memo = useAddNote(),
    step = useTransitionDebtor(),
    remove = useRemoveDebtor(),
    transfer = useTransferLawyer(),
    update = useLawyerUpdate();
  const busy = [call, memo, step, remove, transfer, update].some((m) => m.isPending);
  const { actions, remaining } = casePlan(d);
  const { id } = d;
  const titles = {
    call: "Итог звонка",
    note: "Новая заметка",
    actions: "Ход дела",
    update: "Новости от юриста",
    remove: "Убрать из «Должников»",
  };
  const target = actions.find((a) => a.to === mode);
  const danger = mode === "remove" || (mode.startsWith("closed_") && mode !== "closed_paid");
  const title =
    mode === "lawyer"
      ? "Передать юристу"
      : (target?.label ?? (mode in titles ? titles[mode as keyof typeof titles] : "Подтвердить этап"));
  const promise = mode === "call" && outcome === "promised";
  const invalidAmount = promise && amount !== "" && (!parseRubles(amount) || parseRubles(amount) > remaining);
  const required = danger || mode === "note" || mode === "update";
  const invalid =
    changed ||
    (mode === "call" && !outcome) ||
    (promise && (!date || date < day() || invalidAmount)) ||
    (required && note.trim().length < (danger ? 3 : 1)) ||
    (mode === "lawyer" && !lawyer.trim());
  const reason = note.trim() || undefined;
  const change = (next: CaseAction) => {
    setMode(next);
    setNote("");
    setError("");
  };
  const goBack = () => (action === "actions" && mode !== "actions" ? change("actions") : close());
  const save = async () => {
    if (busy || invalid || mode === "actions") return;
    setError("");
    try {
      if (mode === "call" && outcome)
        await call.mutateAsync({
          id,
          outcome,
          note: reason,
          promisedDate: promise ? date : undefined,
          promisedAmount: promise && amount ? parseRubles(amount) : undefined,
        });
      else if (mode === "note") await memo.mutateAsync({ id, text: note.trim() });
      else if (mode === "update") await update.mutateAsync({ id, note: note.trim() });
      else if (mode === "remove") await remove.mutateAsync({ id, reason: note.trim() });
      else if (mode === "lawyer") await transfer.mutateAsync({ id, lawyerName: lawyer.trim(), reason });
      else if (target) await step.mutateAsync({ id, toStage: target.to, reason });
      else return;
      toast.success(
        mode === "call"
          ? "Звонок записан"
          : mode === "note"
            ? "Заметка добавлена"
            : mode === "remove"
              ? "Дело убрано"
              : "Дело обновлено",
        d.caseNumber,
      );
      if (mode === "remove") back();
      else close();
    } catch (e) {
      setError((e as Error).message || "Не удалось сохранить. Проверьте соединение.");
    }
  };
  return (
    <CaseDialog
      key={mode}
      title={title}
      subtitle={d.caseNumber + " · " + d.displayName}
      close={goBack}
      busy={busy}
    >
      {mode === "actions" ? (
        <div className="dc-body dc-choices">
          <small>Текущий этап · {STAGE_LABEL[d.stage]}</small>
          {actions
            .filter((x) => !x.to.startsWith("closed_") || x.to === "closed_paid")
            .map((x) => (
              <button key={x.to} onClick={() => change(x.to)}>
                {x.to === "lawyer" ? "Передать юристу" : x.label}
                <ChevronRight size={17} />
              </button>
            ))}
          {d.stage === "lawyer" && (
            <button onClick={() => change("update")}>
              Записать ответ юриста
              <ChevronRight size={17} />
            </button>
          )}
          <small>Завершить без поступления денег</small>
          {actions
            .filter((x) => x.to.startsWith("closed_") && x.to !== "closed_paid")
            .map((x) => (
              <button key={x.to} onClick={() => change(x.to)}>
                {x.label}
                <ChevronRight size={17} />
              </button>
            ))}
          <button data-remove-debtor className="dc-negative" onClick={() => change("remove")}>
            Убрать из «Должников»
            <ChevronRight size={17} />
          </button>
        </div>
      ) : (
        <>
          <div className="dc-body">
            {mode === "call" && (
              <div className="dc-options">
                {outcomes.map(([key, label, Icon]) => (
                  <button key={key} aria-pressed={outcome === key} onClick={() => setOutcome(key)}>
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
              </div>
            )}
            {promise && (
              <>
                <label>
                  Когда ждём оплату
                  <input type="date" min={day()} value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
                {date && date < day() && <p role="alert">Выберите сегодня или более позднюю дату</p>}
                <label>
                  Обещанная сумма, ₽ <small>Необязательно</small>
                  <input
                    inputMode="numeric"
                    placeholder={money(remaining)}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                {invalidAmount && <p role="alert">Укажите от 1 ₽ до {money(remaining)} целыми рублями</p>}
              </>
            )}
            {mode === "lawyer" && (
              <label>
                Имя юриста
                <input maxLength={200} value={lawyer} onChange={(e) => setLawyer(e.target.value)} />
              </label>
            )}
            {target && (
              <p className="dc-explain">
                {STAGE_LABEL[d.stage]} → <b>{STAGE_LABEL[target.to]}</b>
              </p>
            )}
            {danger && (
              <p className="dc-explain">
                {mode === "remove"
                  ? d.damageReportId || d.relatedRentalId || d.buyoutDealId
                    ? "Связанное дело закроется как списанное."
                    : "Ручное дело будет удалено."
                  : "Дело уйдёт в архив."}{" "}
                Остаток {money(remaining)} больше не будет взыскиваться по делу. Поступление денег не
                создаётся.
              </p>
            )}
            <label>
              {danger
                ? "Причина решения"
                : mode === "call"
                  ? "Что сказал клиент"
                  : mode === "note"
                    ? "Заметка по делу"
                    : mode === "update"
                      ? "Что сообщил юрист"
                      : "Комментарий"}
              {!required && <small>Необязательно</small>}
              <textarea
                rows={3}
                value={note}
                maxLength={mode === "call" || mode === "update" ? 1000 : 500}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            {danger && note.trim().length < 3 && <small>Укажите причину, минимум 3 символа</small>}
            {changed && <p role="alert">Дело изменилось. Проверьте сумму и этап перед повтором.</p>}
            {error && <p role="alert">{error}</p>}
          </div>
          <footer>
            <button disabled={busy} onClick={goBack}>
              Отмена
            </button>
            <button className={danger ? "dc-danger" : "dc-main"} disabled={busy || !!invalid} onClick={save}>
              {busy
                ? "Сохраняем…"
                : mode === "remove"
                  ? "Убрать дело"
                  : danger
                    ? "Закрыть дело"
                    : mode === "call"
                      ? "Сохранить звонок"
                      : mode === "note"
                        ? "Добавить заметку"
                        : "Подтвердить"}
            </button>
          </footer>
        </>
      )}
    </CaseDialog>
  );
}
