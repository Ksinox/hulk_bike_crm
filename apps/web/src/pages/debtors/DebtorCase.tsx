import { useState, useRef, useLayoutEffect } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarRange,
  Check,
  ChevronRight,
  Clock3,
  FileText,
  NotebookPen,
  Phone,
  PhoneCall,
  Plus,
  Wallet,
  Workflow,
} from "lucide-react";
import { SectionLoader } from "@/components/SectionLoader";
import { useDebtor } from "@/lib/api/debtors";
import {
  STAGE_LABEL,
  TYPE_LABEL,
  formatRub,
  ruDate,
  type CallOutcome,
  type DebtorDetail,
} from "@/lib/debtors/types";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fileUrl } from "@/lib/files";
import { navigate } from "@/app/navigationStore";
import { useTabScroll } from "@/lib/useTabScroll";
import { AdjustmentButton } from "./DebtAdjustment";
import { DamageDebtorActSection } from "./DamageDebtorActSection";
import { RentalDebtDocuments } from "./RentalDebtDocuments";
import { DebtorPaymentCheck } from "./DebtorPaymentCheck";
import { DebtorPaymentScreen } from "./DebtorPaymentScreen";
import { ScheduleBuilderDialog } from "./ScheduleBuilderDialog";
import { CaseBrief } from "./CaseOverview";
import { nextStep, sections, type Section } from "./caseBrief";
import { useDamageReports } from "@/lib/api/damage-reports";
import { DamageGallery } from "@/pages/rentals/rental-card/DamageActBlock";
import type { Staff, RecordCase } from "./account";
import { CaseDialog, CaseActionDialog, type CaseAction } from "./CaseDialog";
import { casePlan } from "./caseSteps";
import { day, money } from "./account";
import "./debtorCase.css";

export function DebtorCase({ id, onBack }: { id: number; onBack: () => void }) {
  const q = useDebtor(id);
  if (q.isLoading) return <SectionLoader label="Открываем дело…" />;
  if (!q.data)
    return (
      <div className="dc dc-missing">
        <button onClick={onBack}>
          <ArrowLeft size={17} /> Все дела
        </button>
        <p>Не удалось открыть дело.</p>
        <button className="dc-link" onClick={() => q.refetch()}>
          Повторить
        </button>
      </div>
    );
  return <CaseWorkspace key={id} d={q.data} back={onBack} />;
}

function CaseWorkspace({ d, back }: { d: DebtorDetail; back: () => void }) {
  const [action, act] = useState<CaseAction>();
  const [schedule, setSchedule] = useState(false);
  const [payment, pay] = useState<{ n?: number }>();
  const [tab, select] = useState<Section>("overview");
  const [detailKey, showEntry] = useState<string>();
  const { data: staff } = useQuery({
    queryKey: ["debtors", "workspace"],
    queryFn: () => api.get<{ items: RecordCase[]; staff?: Staff }>("/api/debtors?closed=1&workspace=1"),
    select: (data) => data.staff,
    staleTime: 60000,
  });
  const actor = (id?: number | null) => staff?.find((user) => user.id === id)?.name;
  const reports = useDamageReports(
    d.damageReportId ? (d.relatedRentalId ?? d.damageReport?.rentalId ?? null) : null,
  );
  const report = reports.data?.find((r) => r.id === d.damageReportId);
  const step = nextStep(d);
  const pane = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = root.current!;
    const scroller = el.parentElement?.closest(".overflow-y-auto");
    const measure = () => {
      // На планшете шапка расположена внутри страницы, на телефоне — вне области прокрутки.
      const offset =
        el.getBoundingClientRect().top -
        (scroller?.getBoundingClientRect().top ?? 0) +
        (scroller?.scrollTop ?? window.scrollY);
      const height = (scroller?.clientHeight ?? window.innerHeight) - offset - (scroller ? 24 : 16);
      el.style.setProperty("--case-height", height + "px");
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (scroller) observer.observe(scroller);
    const header = el.parentElement?.firstElementChild;
    if (header && header !== el) observer.observe(header);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, []);
  const tabs = useTabScroll(tab, select, { scope: d.id, mode: "pane", container: pane });
  const {
    promise,
    hasDeadline,
    due,
    receipts,
    remaining,
    closed,
    canSchedule,
    actions,

    attention,
  } = casePlan(d);
  const hasPlan = due.length > 0;
  const canPay = remaining > 0;
  const basis = d.damageReportId
    ? "Акт №" + String(d.damageReportId).padStart(4, "0")
    : d.buyoutDealId
      ? "Выкуп №" + d.buyoutDealId
      : d.relatedRentalId
        ? "Аренда №" + d.relatedRentalId
        : TYPE_LABEL[d.type];
  const events = historyOf(d, actor);
  const current = events.find((e) => e.key === detailKey);
  function open(section: Section) {
    tabs.open(section, true);
    pane.current?.focus({ preventScroll: true });
  }
  const go = () => {
    const target = step.target;
    if (target === "payments" || target === "history" || target === "basis" || target === "contacts")
      open(target);
    else act(target);
  };
  const stage = actions.find((a) => a.primary);
  const activeStage = STAGE_LABEL[d.stage];
  const phone = d.displayPhone && /\d/.test(d.displayPhone);
  const history = (short: boolean, items = events) => (
    <ol className="dc-log">
      {items.slice(0, short ? 3 : undefined).map((e) => (
        <li key={e.key}>
          <i className={e.tone} />
          <button className="dc-record" onClick={() => showEntry(e.key)}>
            <span>
              {e.text}
              <small>
                {ruDateTime(e.at)}
                {e.who && " · " + e.who}
              </small>
            </span>
            <ChevronRight size={15} />
          </button>
        </li>
      ))}
      {!items.length && <li>Записей пока нет</li>}
    </ol>
  );
  const links = (
    <>
      {d.clientId != null && (
        <button
          data-open-client
          onClick={() => navigate({ route: "clients", clientId: d.clientId!, from: { route: "debtors" } })}
        >
          Клиент
          <ArrowUpRight size={14} />
        </button>
      )}
      {d.relatedRentalId != null && (
        <button
          onClick={() =>
            navigate({ route: "rentals", rentalId: d.relatedRentalId!, from: { route: "debtors" } })
          }
        >
          Аренда №{String(d.relatedRentalId).padStart(4, "0")}
          <ArrowUpRight size={14} />
        </button>
      )}
    </>
  );
  const nextBlock = (
    <div className={"dc-next" + (attention ? " dc-attention" : "")}>
      <div>
        <span className="dc-hint">{closed ? "Итог дела" : "Следующий шаг"}</span>
        <h2>{step.title}</h2>
        {step.detail && <p>{step.detail}</p>}
      </div>
      {tab !== step.target && (
        <button className="dc-link" onClick={go}>
          {step.label}
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  );
  const headerActions = !closed && (
    <div className="dc-tools">
      <button className="dc-alt" onClick={() => act("call")}>
        <PhoneCall size={17} />
        Итог звонка
      </button>
      {canPay && (
        <button className="dc-main" onClick={() => pay({})}>
          <Wallet size={17} />
          Принять платёж
        </button>
      )}
    </div>
  );
  return (
    <section className="dc" ref={root} aria-label={"Дело " + d.caseNumber}>
      <nav className="dc-path">
        <button onClick={back}>
          <ArrowLeft size={17} />
          Все дела
        </button>
        <span>/</span>
        <strong>{d.caseNumber}</strong>
        {!closed && (
          <button className="dc-step" onClick={() => act("actions")}>
            <Workflow size={16} />
            Ход дела
            <ChevronRight size={14} />
          </button>
        )}
      </nav>
      <div className="dc-summary">
        <div className="dc-person">
          <CaseAvatar name={d.displayName} photoKey={d.clientPhotoKey ?? null} />
          <div>
            <div className="dc-type">
              {TYPE_LABEL[d.type]}
              <span>{activeStage}</span>
            </div>
            <h1>{d.displayName}</h1>
            <div className="dc-contact">
              {phone && (
                <a
                  aria-label={"Позвонить " + d.displayPhone}
                  href={"tel:" + d.displayPhone.replace(/[^+\d]/g, "")}
                >
                  <Phone size={15} />
                  {d.displayPhone}
                </a>
              )}
              {links}
            </div>
          </div>
        </div>
        <div className="dc-balance">
          <div>
            <span>{closed ? "Получено по делу" : "Осталось взыскать"}</span>
            <strong className={closed ? "" : attention ? "dc-negative" : ""}>
              {money(closed ? d.paid : remaining)}
            </strong>
          </div>
          <progress
            value={Math.min(d.paid, d.totalAmount)}
            max={d.totalAmount || 1}
            aria-label="Доля оплаты"
          />
          <div>
            <small>{closed ? "Сумма дела" : "Внесено " + money(d.paid)}</small>
            <small>
              {!closed && "из "}
              {money(d.totalAmount)}
            </small>
          </div>
        </div>
        {headerActions}
      </div>
      <div className="dc-work">
        <div className="dc-primary">
          <nav className="dc-tabs" aria-label="Раздел дела">
            {(Object.keys(sections) as Section[]).map((key) => (
              <button key={key} data-case-tab={key} aria-pressed={tab === key} onClick={() => tabs.open(key)}>
                {sections[key]}
              </button>
            ))}
          </nav>
          <div ref={pane} className="dc-pane" tabIndex={0} role="region" aria-label={sections[tab]}>
            {tab === "overview" ? (
              <CaseBrief
                d={d}
                owner={actor(d.assignedUserId)}
                report={report}
                loading={reports.isLoading}
                open={open}
                step={nextBlock}
                basis={basis}
              />
            ) : tab === "contacts" ? (
              <>
                <div className="dc-title">
                  <h2>Связь с клиентом</h2>
                  {!closed && (
                    <button onClick={() => act("note")}>
                      <Plus size={16} />
                      Заметка
                    </button>
                  )}
                </div>
                <div className="dc-contact">
                  {phone ? (
                    <a
                      aria-label={"Позвонить " + d.displayPhone}
                      href={"tel:" + d.displayPhone.replace(/[^+\d]/g, "")}
                    >
                      <Phone size={16} />
                      {d.displayPhone}
                    </a>
                  ) : (
                    <p>Телефон не указан</p>
                  )}
                  {links}
                </div>
                {d.lawyerName && <p>Юрист · {d.lawyerName}</p>}
                {d.insuranceCompany && <p>Страховая · {d.insuranceCompany}</p>}
                {!closed && canSchedule && !hasPlan && (
                  <button className="dc-link" onClick={() => setSchedule(true)}>
                    <CalendarRange size={16} />
                    Создать график
                  </button>
                )}
                <div className="dc-title">
                  <h2>Звонки и заметки</h2>
                </div>
                {history(
                  false,
                  events.filter((e) => e.key.startsWith("c") || e.key.startsWith("n")),
                )}
              </>
            ) : tab === "files" ? (
              <div className="dc-files">
                <h2>Материалы дела</h2>
                <button className="dc-fact" onClick={() => open("basis")}>
                  <FileText size={18} />
                  <span>
                    <b>{basis}</b>
                    <small>
                      {d.damageReportId && !closed
                        ? "Открыть акт и печать претензии"
                        : d.type === "rental_overdue" && !closed
                          ? "Основание и доступные документы"
                          : "Открыть основание"}
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
                {report ? (
                  <DamageGallery reports={[report]} />
                ) : d.damageReportId ? (
                  reports.isLoading ? (
                    <p>Загружаем файлы…</p>
                  ) : (
                    <button className="dc-link" onClick={() => reports.refetch()}>
                      Повторить загрузку акта
                    </button>
                  )
                ) : (
                  <p>Акт с фото или видео к делу не привязан.</p>
                )}
                <div className="dc-contact">{links}</div>
              </div>
            ) : tab === "payments" ? (
              <div className="dc-ledger">
                {!hasDeadline &&
                  (!hasPlan || attention || stage || d.stage === "lawyer" || closed || promise) && (
                    <div className="dc-compact">{nextBlock}</div>
                  )}
                {!closed && hasDeadline && <DebtorPaymentCheck d={d} part="check" />}
                {!closed && hasPlan && (
                  <div className="dc-title">
                    <h2>Ожидаемые взносы</h2>
                    {canSchedule && (
                      <button onClick={() => setSchedule(true)}>
                        <CalendarRange size={16} />
                        Изменить график
                      </button>
                    )}
                  </div>
                )}
                {canSchedule && !hasPlan && (
                  <div className="dc-empty">
                    <CalendarRange size={25} />
                    <div>
                      <h2>Сроки взносов не заданы</h2>
                      <p>Если клиент платит частями, согласуйте суммы и даты.</p>
                    </div>
                    <button onClick={() => setSchedule(true)}>
                      <Plus size={17} />
                      Создать график
                    </button>
                  </div>
                )}
                {!closed &&
                  due.map((p) => (
                    <button key={p.id} disabled={!canPay} className="dc-row" onClick={() => pay({ n: p.n })}>
                      <Clock3 size={18} />
                      <span>
                        <b>{ruDate(p.scheduledDate)}</b>
                        <small className={p.scheduledDate < day() ? "dc-negative" : ""}>
                          {p.scheduledDate < day()
                            ? "Просрочен"
                            : p.scheduledDate === day()
                              ? "Сегодня"
                              : "По графику"}
                        </small>
                      </span>
                      <strong>{money(p.scheduledAmount)}</strong>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                <div className="dc-title">
                  <h2>Поступления</h2>
                  {!!receipts.length && <span>{receipts.length}</span>}
                </div>
                {receipts.length === 0 && (
                  <p>
                    {d.paid
                      ? "Сумма учтена в основании дела. Отдельных поступлений здесь нет."
                      : "По этому делу поступлений пока нет."}
                  </p>
                )}
                {receipts.map((p) => (
                  <div key={p.id} className="dc-row dc-received">
                    <Check size={18} />
                    <span>
                      <b>{ruDateTime(p.paidAt!)}</b>
                      <small>{methodLabel(p)}</small>
                      {p.scheduleAllocations?.map(
                        (a, i) =>
                          a.dueDate && (
                            <small key={i}>
                              За {ruDate(a.dueDate)} · {money(a.amount)}
                              {a.remainingAfter ? " · частично" : ""}
                            </small>
                          ),
                      )}
                      {p.note && <small>{p.note}</small>}
                    </span>
                    <strong>+{money(p.paidAmount ?? 0)}</strong>
                  </div>
                ))}
              </div>
            ) : tab === "basis" ? (
              <>
                <div className="dc-compact dc-contact">{links}</div>
                <Basis d={d} />
              </>
            ) : (
              <>
                <div className="dc-title">
                  <h2>История дела</h2>
                  {!closed && (
                    <button onClick={() => act("note")}>
                      <Plus size={16} />
                      Заметка
                    </button>
                  )}
                </div>
                {history(false)}
              </>
            )}
          </div>
        </div>
        <aside className="dc-rail">
          {!(tab === "payments" && hasDeadline) && !(closed && tab === "history") && nextBlock}
          {tab !== "history" && (
            <div className="dc-recent">
              <div className="dc-title">
                <h2>Последние события</h2>
                {!closed && (
                  <button onClick={() => act("note")}>
                    <NotebookPen size={16} />
                    Заметка
                  </button>
                )}
              </div>
              {history(true)}
              {events.length > 3 && (
                <button
                  className="dc-link"
                  onClick={() => {
                    tabs.open("history", true);
                    pane.current?.focus({ preventScroll: true });
                    pane.current?.parentElement?.scrollIntoView({ block: "nearest" });
                  }}
                >
                  Вся история
                  <ChevronRight size={15} />
                </button>
              )}
            </div>
          )}
          {tab !== "basis" && tab !== "overview" && tab !== "files" && (
            <button
              className="dc-source"
              onClick={() => {
                tabs.open("basis", true);
                pane.current?.parentElement?.scrollIntoView({ block: "nearest" });
              }}
            >
              <FileText size={17} />
              {basis}
              <ChevronRight size={16} />
            </button>
          )}
        </aside>
      </div>
      {current && (
        <CaseDialog
          title={current.label}
          subtitle={d.caseNumber + " · " + d.displayName}
          close={() => showEntry(undefined)}
          busy={false}
        >
          <div className="dc-body dc-event">
            <p>
              {ruDateTime(current.at)}
              {current.who && " · " + current.who}
            </p>
            <div>{current.text}</div>
            {current.more}
          </div>
        </CaseDialog>
      )}
      {schedule && canSchedule && (
        <ScheduleBuilderDialog
          debtorId={d.id}
          caseNumber={d.caseNumber}
          basis={basis}
          expectedSchedule={d.scheduleKey}
          editing={hasPlan}
          remaining={remaining}
          onClose={() => setSchedule(false)}
          onCreated={() => setSchedule(false)}
        />
      )}
      {action && !closed && (
        <CaseActionDialog d={d} action={action} close={() => act(undefined)} back={back} />
      )}
      {payment && (
        <DebtorPaymentScreen
          id={d.id}
          paymentN={payment.n}
          onClose={() => pay(undefined)}
          onHistory={() => {
            pay(undefined);
            tabs.open("history", true);
            requestAnimationFrame(() => pane.current?.focus({ preventScroll: true }));
          }}
        />
      )}
    </section>
  );
}

function Basis({ d }: { d: DebtorDetail }) {
  const { closed, remaining } = casePlan(d);
  const rentalId = d.relatedRentalId,
    bd = d.buyoutDeal;
  const rental = useQuery({
    queryKey: ["rentals", "debt-docs", rentalId],
    queryFn: () => api.get<{ status: string }>("/api/rentals/" + rentalId),
    enabled: !!rentalId && d.type === "rental_overdue" && !closed,
  });
  return (
    <div className="dc-basis">
      {d.comment && !d.comment.startsWith("Ущерб по акту о повреждениях · аренда") && <p>{d.comment}</p>}
      {d.damageReportId != null && (
        <DamageDebtorActSection
          closed={closed}
          rentalId={rentalId ?? d.damageReport?.rentalId ?? null}
          reportId={d.damageReportId}
        />
      )}
      {d.penalty > 0 && (
        <dl>
          <dt>
            Пеня · {d.penaltyDays} дн. × {money(d.penaltyPerDay)}
          </dt>
          <dd>{money(d.penalty)}</dd>
        </dl>
      )}
      {d.damageReport && <DebtorPaymentCheck d={d} part="penalty" />}
      {d.type === "rental_overdue" && rentalId && !closed && (
        <>
          {rental.isPending ? (
            <SectionLoader label="Проверяем аренду…" />
          ) : rental.isError ? (
            <button onClick={() => rental.refetch()}>Повторить загрузку аренды</button>
          ) : rental.data.status === "completed" ? (
            <RentalDebtDocuments caseId={d.id} rentalId={rentalId} remaining={remaining} />
          ) : rental.data.status === "active" ? (
            <AdjustmentButton rentalId={rentalId} />
          ) : null}
        </>
      )}
      {bd && (
        <>
          <h2>
            Выкуп №{bd.id} · {bd.scooterName}
          </h2>
          <p>
            {closed
              ? "Дело закрыто. Ниже — текущее состояние договора."
              : bd.status === "defaulted"
                ? "К взысканию весь остаток сделки."
                : "Дело закроется после погашения просроченных взносов."}
          </p>
          <dl>
            <dt>Просрочено · {bd.overdueDays} дн.</dt>
            <dd>{money(bd.overdueAmount)}</dd>
            <dt>Внесено взносов</dt>
            <dd>
              {bd.paidCount} из {bd.count}
            </dd>
            <dt>Осталось по договору</dt>
            <dd>
              {money(bd.left)} из {money(bd.total)}
            </dd>
            <dt>Следующий взнос</dt>
            <dd>{ruDate(bd.nextDue)}</dd>
          </dl>
          <button className="dc-link" onClick={() => navigate({ route: "rassrochki", buyoutDealId: bd.id })}>
            Открыть выкуп
            <ArrowUpRight size={16} />
          </button>
        </>
      )}
      {!bd && !d.damageReportId && (
        <dl>
          <dt>Причина</dt>
          <dd>{TYPE_LABEL[d.type]}</dd>
          <dt>Дело открыто</dt>
          <dd>{ruDate(d.createdAt)}</dd>
          {d.lawyerName && (
            <>
              <dt>Юрист</dt>
              <dd>{d.lawyerName}</dd>
            </>
          )}
          {d.insuranceCompany && (
            <>
              <dt>Страховая</dt>
              <dd>{d.insuranceCompany}</dd>
            </>
          )}
        </dl>
      )}
      {d.forecast && (
        <>
          <h2>Финансовый прогноз</h2>
          <dl>
            {(
              [
                ["Оценка страховой", d.forecast.estimate],
                ["Выплата", d.forecast.payout],
                ["Ремонт", d.forecast.repairCost],
                ["Результат", d.forecast.profit],
              ] as const
            ).map(([key, v]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{v == null ? "—" : money(v)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}

function historyOf(d: DebtorDetail, actor: (id?: number | null) => string | undefined) {
  type Ev = {
    label: string;
    who?: string;
    more?: React.ReactNode;
    at: string;
    key: string;
    tone: string;
    text: React.ReactNode;
  };
  const events: Ev[] = [
    ...(!d.stageEvents.some((e) => !e.fromStage && e.toStage === "created")
      ? [
          {
            key: "open",
            at: d.createdAt,
            tone: "bg-slate-400",
            label: "Дело открыто",
            text: TYPE_LABEL[d.type] + " · " + d.caseNumber,
          },
        ]
      : []),
    ...d.stageEvents.map((e) => ({
      at: e.createdAt,
      label: "Этап дела",
      who: actor(e.userId),
      key: `s${e.id}`,
      tone: "bg-amber-400",
      text: (
        <>
          {e.fromStage ? `${STAGE_LABEL[e.fromStage]} → ` : ""}
          <b className="text-ink">{STAGE_LABEL[e.toStage]}</b>
          {e.reason && <span className="text-muted"> · {e.reason}</span>}
        </>
      ),
    })),
    ...d.calls.map((c) => ({
      at: c.createdAt,
      label: "Итог звонка",
      who: actor(c.userId),
      key: `c${c.id}`,
      tone: "bg-blue-500",
      text: (
        <>
          Звонок — <b className="text-ink">{OUTCOME_SHORT[c.outcome]}</b>
          {c.promisedDate && <> · обещал к {ruDate(c.promisedDate)}</>}
          {c.promisedAmount ? " · " + money(c.promisedAmount) : null}
          {c.note && <span className="text-muted"> · {c.note}</span>}
        </>
      ),
    })),
    ...d.notes.map((n) => ({
      at: n.createdAt,
      label: "Заметка по делу",
      who: actor(n.userId),
      key: `n${n.id}`,
      tone: "bg-slate-400",
      text: <>{n.text}</>,
    })),
    ...d.payments
      .filter((p) => p.paidAt)
      .map((p) => ({
        at: p.paidAt!,
        label: "Платёж №" + p.id,
        who: actor(p.paidByUserId),
        more: (
          <>
            {p.scheduleAllocations?.map((row, i) => (
              <p key={i}>
                {row.dueDate ? "За " + ruDate(row.dueDate) : "В счёт долга"} · {money(row.amount)}
                {row.remainingAfter ? " · остаток взноса " + money(row.remainingAfter) : ""}
              </p>
            ))}
            {p.createdAt && <p>Запись создана {ruDateTime(p.createdAt)}</p>}
          </>
        ),
        key: `p${p.id}`,
        tone: "bg-emerald-500",
        text: (
          <>
            Платёж <b className="text-emerald-700">{formatRub(p.paidAmount ?? 0)}</b> · {methodLabel(p)}
            {p.note && <span className="text-muted"> · {p.note}</span>}
          </>
        ),
      })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return events;
}
function methodLabel(p: {
  depositSpent?: number;
  paidMethod: string | null;
  cashAmount?: number | null;
  transferAmount?: number | null;
}) {
  if (p.depositSpent)
    return [
      "С депозита " + formatRub(p.depositSpent),
      p.cashAmount ? formatRub(p.cashAmount) + " наличными" : "",
      p.transferAmount ? formatRub(p.transferAmount) + " переводом" : "",
    ]
      .filter(Boolean)
      .join(" · ");
  if (p.paidMethod === "mixed")
    return `смешанно: нал ${formatRub(p.cashAmount ?? 0)} + перевод ${formatRub(p.transferAmount ?? 0)}`;
  if (!p.paidMethod) return "способ оплаты не указан";
  return p.paidMethod === "cash" ? "наличные" : "перевод";
}

const OUTCOME_SHORT: Record<CallOutcome, string> = {
  answered: "ответил",
  no_answer: "не дозвонился",
  promised: "обещал заплатить",
  refused: "отказался",
};

function ruDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Аватар дела — фото из карточки клиента (23.10), иначе инициалы. */
function CaseAvatar({ name, photoKey }: { name: string; photoKey: string | null }) {
  const [broken, setBroken] = useState(false);
  const initials =
    (name || "?")
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?";
  if (photoKey && !broken)
    return (
      <img
        src={fileUrl(photoKey, { variant: "thumb" }) ?? undefined}
        alt=""
        data-case-avatar="photo"
        onError={() => setBroken(true)}
        className="h-14 w-14 shrink-0 rounded-2xl object-cover shadow-card-sm"
      />
    );
  return (
    <div
      data-case-avatar="initials"
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-50 to-surface-soft text-[17px] font-bold text-blue-700"
    >
      {initials}
    </div>
  );
}
