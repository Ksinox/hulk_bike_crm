import { ChevronRight, Clock3, CircleCheck, CalendarDays, PhoneCall, Wallet } from "lucide-react";
import { day, source, missedLabel, money, pretty, type Account } from "./account";
import type { Panel } from "./AccountDialog";
import { PromiseStatus } from "./PromiseStatus";
import { paymentFocus, dayCount, elapsedDays } from "./paymentTimeline";

function Lines() {
  return (
    <svg
      className="db-engraving"
      aria-hidden="true"
      viewBox="0 0 640 220"
      preserveAspectRatio="none"
      fill="none"
    >
      {Array.from({ length: 34 }, (_, i) => (
        <path
          key={i}
          stroke="currentColor"
          strokeWidth={i % 6 === 0 ? 1.1 : 0.7}
          d={`M -15 ${231 + i * 3} C 246 ${224 - i * 4}, 348 ${225 + i * 3}, 450 ${101 - i * 3} S 541 ${-28 + i * 3}, 690 ${-15 + i * 3}`}
        />
      ))}
    </svg>
  );
}

export function Operations({ dialog }: { dialog: (p: Panel) => void }) {
  return (
    <>
      <button className="db-btn db-primary" onClick={() => dialog("pay")}>
        <Wallet size={18} />
        Принять платёж
      </button>
      <button className="db-btn" onClick={() => dialog("call")}>
        <PhoneCall size={17} />
        Итог звонка
      </button>
    </>
  );
}

export function Balance({
  a,
  dialog,
  showSources,
  showPromises,
}: {
  a: Account;
  dialog: (p: Panel) => void;
  showSources: () => void;
  showPromises: () => void;
}) {
  const today = day();
  const focus = paymentFocus(a, today);
  const closed = !a.total;
  const follow = a.action === "Перезвонить" || a.action === "Проверить обещание";
  const missed = a.promises.missed;
  const needsAction =
    follow || (a.active.length > 1 && (a.action === "Обсудить с юристом" || a.action === "Согласовать срок"));
  const label = closed
    ? "Долг закрыт"
    : focus.kind === "overdue"
      ? (a.plan.some((x) => x.date && x.date < today && x.date !== focus.date)
          ? "Первая просрочка с "
          : "Просрочено с ") + pretty(focus.date)
      : focus.kind === "undated"
        ? a.all.length === 1 && a.head.buyoutDealId
          ? "К взысканию по выкупу"
          : "Без срока оплаты"
        : focus.kind === "today"
          ? "К оплате сегодня"
          : "Ближайший взнос · " + pretty(focus.date);
  const Icon = closed ? CircleCheck : a.overdue ? Clock3 : CalendarDays;
  return (
    <>
      <section className="db-balance" data-kind={focus.kind} aria-label="Сумма к оплате">
        <Lines />
        <div className="db-figures">
          <span>
            <Icon size={17} />
            {label}
          </span>
          <div className="db-value" data-long={focus.amount >= 1000000 || undefined}>
            <strong>{money(focus.amount)}</strong>
            {focus.kind === "overdue" && <span>{dayCount(elapsedDays(focus.date, today))}</span>}
          </div>
          <button onClick={showSources}>
            {a.all.length === 1 ? source(a.head) : closed ? "Закрытые дела" : "Состав долга"}
            {!closed && a.total !== focus.amount && <span> · всего {money(a.total)}</span>}
            <ChevronRight size={17} />
          </button>
        </div>
        {!closed && (
          <div className="db-actions">
            <Operations dialog={dialog} />
          </div>
        )}
      </section>
      {missed > 0 ? (
        <button
          className="db-follow db-review"
          onClick={showPromises}
          aria-label={"История обещаний. " + missedLabel(missed)}
        >
          <Clock3 size={16} />
          <span>
            {a.promise && (a.promise.missed || a.promise.paid > 0) ? (
              <PromiseStatus promise={a.promise} />
            ) : a.promise ? (
              <b>{a.hint}</b>
            ) : (
              <b>Обещания клиента</b>
            )}
            <span className="db-missed">{missedLabel(missed)}</span>
          </span>
          <ChevronRight size={16} />
        </button>
      ) : null}
      {!closed && needsAction && !(missed && a.promise) && (
        <button
          className="db-follow"
          onClick={() => dialog(follow || a.action === "Согласовать срок" ? "call" : "details")}
        >
          <Clock3 size={16} />
          {a.promise && (a.promise.missed || a.promise.paid > 0) ? (
            <PromiseStatus promise={a.promise} />
          ) : follow ? (
            a.hint
          ) : (
            a.action
          )}
          <ChevronRight size={16} />
        </button>
      )}
    </>
  );
}
