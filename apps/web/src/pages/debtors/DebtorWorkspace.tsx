import { useTabScroll } from "@/lib/useTabScroll";
import { ResidenceButton } from "@/pages/clients/ClientResidence";
import { SectionLoader } from "@/components/SectionLoader";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  FolderOpen,
  ListChecks,
  MessageSquareText,
  Phone,
  Plus,
} from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { navigate } from "@/app/navigationStore";
import { toast } from "@/lib/toast";
import { STAGE_LABEL, ruDate } from "@/lib/debtors/types";
import {
  accounts,
  accountScope,
  day,
  money,
  pretty,
  shift,
  source,
  time,
  type PromiseResult,
  type RecordCase,
  type Staff,
  type Account,
} from "./account";
import { Balance, Operations } from "./Balance";
import { AccountDialog, Basis, type Panel } from "./AccountDialog";
import "./account.css";
import { AdjustmentButton } from "./DebtAdjustment";
import { morning, type View } from "./morning";
import { MorningList } from "./MorningList";
import { PaymentChart } from "./PaymentChart";
import { CaseIntro, CaseBasis, Materials } from "./CaseSections";
import { useDebtor } from "@/lib/api/debtors";
import { CaseDialog, CaseActionDialog, type CaseAction } from "./CaseDialog";
import { DebtorPaymentScreen } from "./DebtorPaymentScreen";
import { DebtorPaymentCheck } from "./DebtorPaymentCheck";
import { casePlan } from "./caseSteps";

const modes = ["Сегодня", "Календарь", "Контроль", "Все дела"] as const;
const icons = [ListChecks, CalendarDays, ChartNoAxesCombined, FolderOpen];
type Mode = (typeof modes)[number];
const storageKey = "debtors:desk";
const savedKey = () =>
  sessionStorage.getItem(storageKey + ":date") === day() ? sessionStorage.getItem(storageKey) || "" : "";
export function DebtorWorkspace({
  focus,
  onNew,
  embedded,
}: {
  focus: { id: number } | null;
  onNew: () => void;
  embedded: boolean;
}) {
  const me = useMe().data;
  const director = me?.role === "creator" || me?.role === "director";
  const q = useQuery({
    queryKey: ["debtors", "workspace"],
    queryFn: () => api.get<{ items: RecordCase[]; staff?: Staff }>("/api/debtors?closed=1&workspace=1"),
    refetchInterval: 60000,
  });
  const [savedView] = useState(() => {
    const value = sessionStorage.getItem(storageKey + ":queue");
    return savedKey() && value && ["plan", "calls", "promises", "overdue", "done"].includes(value)
      ? (value as View)
      : null;
  });
  const [mode, change] = useState<Mode>(() => (savedKey() && !savedView ? "Все дела" : "Сегодня"));
  const [filter, setFilter] = useState<number>(0);
  const [date, setDate] = useState(day());
  const [query, search] = useState("");
  const [owner, choose] = useState(0);
  const [key, select] = useState(savedKey);
  const [show, toggle] = useState(!!key);
  const [panel, set] = useState<Panel | null>(null);
  const [snapshot, snap] = useState<Account | null>(null);
  const [now, tick] = useState(Date.now);
  const [view, setView] = useState<View>(savedView ?? "plan");
  useEffect(() => {
    const update = () => tick(Date.now());
    const clock = window.setInterval(update, 15000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(clock);
      window.removeEventListener("focus", update);
    };
  }, []);
  const today = day(now);
  const data = useMemo(() => accounts(q.data?.items ?? [], today), [q.data?.items, today]);
  const staff = q.data?.staff ?? [];
  const active = data.filter((a) => a.total);
  const queues = useMemo(() => morning(data, now), [data, now]);
  const returnTo = useRef<HTMLElement | null>(null);
  function switchMode(m: Mode) {
    change(m);
    setView("plan");
    tick(Date.now());
    returnTo.current = null;
    setFilter(0);
    search("");
    select("");
    toggle(false);
    choose(0);
    sessionStorage.removeItem(storageKey);
  }
  function showAccount(a: Account, sourceMode: Mode = mode) {
    if (sourceMode === "Сегодня" && !show) returnTo.current = document.activeElement as HTMLElement;
    if (sourceMode === "Сегодня") sessionStorage.setItem(storageKey + ":queue", view);
    else sessionStorage.removeItem(storageKey + ":queue");
    directTo(undefined);
    select(a.key);
    toggle(true);
    sessionStorage.setItem(storageKey, a.key);
    sessionStorage.setItem(storageKey + ":date", today);
  }
  const [direct, directTo] = useState<{ key: string; id?: number; call?: boolean; revision: number }>();
  const lastFocus = useRef<typeof focus>(null);
  useEffect(() => {
    if (!focus || lastFocus.current === focus) return;
    const target = data.find((a) => a.all.some((d) => d.id === focus.id));
    if (!target) return;
    lastFocus.current = focus;
    switchMode("Все дела");
    setFilter(target.total ? 0 : 1);
    showAccount(target, "Все дела");
    directTo({ key: target.key, id: focus.id, revision: Date.now() });
  }, [focus, q.data]);
  const match = (a: Account) => {
    const text = [
      a.name,
      a.phone,
      ...a.all.flatMap((d) => [source(d), d.caseNumber, d.comment, d.relatedRentalId, d.damageReportId]),
    ]
      .join(" ")
      .toLowerCase();
    const digits = query.replace(/\D/g, "");
    return (
      text.includes(query.trim().toLowerCase()) ||
      !!(digits.length >= 4 && a.phone?.replace(/\D/g, "").includes(digits))
    );
  };
  const events = (a: Account, d: string) => a.due === d || a.plan.some((p) => p.date === d);
  const controlled = active.filter((a) => !owner || a.owner === owner);
  const tasks = query ? queues[view].filter((r) => match(r.a)) : queues[view];
  const groups =
    mode === "Контроль"
      ? [
          controlled.filter((a) => a.urgent || a.overdue),
          controlled.filter((a) => !a.owner || a.plan.some((p) => !p.date)),
          controlled,
        ]
      : [active, data.filter((a) => !a.total)];
  const labels = mode === "Контроль" ? ["Срочно", "Без плана", "Все"] : ["Открытые", "Закрытые"];
  const list =
    mode === "Сегодня"
      ? tasks.map((r) => r.a)
      : mode === "Календарь"
        ? active.filter((a) => events(a, date))
        : (groups[filter] ?? []).filter(match);
  const current = data.find((a) => a.key === key) ?? list[0];
  useEffect(() => {
    if (mode === "Все дела" && key && current?.key === key) setFilter(current.total ? 0 : 1);
  }, [mode, key, current?.total]);
  useLayoutEffect(() => {
    if (show && key && (mode === "Сегодня" || window.matchMedia("(max-width:920px)").matches)) {
      const pane = document.querySelector<HTMLElement>(".db-show article");
      pane?.scrollIntoView({ block: "start", behavior: "instant" });
      pane?.focus({ preventScroll: true });
    } else if (!show && returnTo.current) {
      returnTo.current.focus({ preventScroll: true });
      returnTo.current.scrollIntoView({ block: "nearest", behavior: "instant" });
      returnTo.current = null;
    }
  }, [show, key, mode]);
  const next = list[list.indexOf(current!) + 1] ?? list.find((a) => a.key !== current?.key);
  const landing = mode === "Сегодня" && (!show || !current);
  const start = shift(date, -((new Date(date).getUTCDay() + 6) % 7));
  const title = {
    Сегодня: "План на сегодня",
    Календарь: "Календарь",
    Контроль: "Контроль",
    "Все дела": "Все дела",
  }[mode];
  const reset = () => {
    select("");
    toggle(false);
    sessionStorage.removeItem(storageKey);
  };
  const back = () => {
    toggle(false);
    if (mode === "Сегодня") select("");
    sessionStorage.removeItem(storageKey);
  };
  if (q.isLoading) return <SectionLoader label="Загружаю дела…" />;
  if (q.isError && !q.data)
    return (
      <button className="p-6" onClick={() => q.refetch()}>
        Не удалось загрузить дела · Повторить
      </button>
    );
  return (
    <div className={"db-ui db-desk " + (show && current ? "db-show " : "") + (embedded ? "db-embedded" : "")}>
      <nav>
        {modes.map((m, i) => {
          if (m === "Контроль" && !director) return null;
          const Icon = icons[i]!;
          return (
            <button key={m} aria-pressed={mode === m} onClick={() => switchMode(m)}>
              <Icon size={17} />
              {m}
            </button>
          );
        })}
        <div className="ml-auto flex items-center gap-1">
          <AdjustmentButton />
          <button className="db-btn db-primary" aria-label="Новое дело" onClick={onNew}>
            <Plus size={18} />
            <span>Дело</span>
          </button>
        </div>
      </nav>
      {q.isError && (
        <button className="db-red" onClick={() => q.refetch()}>
          Не удалось обновить остатки. Попробовать ещё раз
        </button>
      )}
      {mode === "Сегодня" && (
        <div hidden={!landing}>
          <MorningList
            groups={queues}
            view={view}
            setView={setView}
            query={query}
            search={search}
            rows={tasks}
            select={showAccount}
            log={(a) => {
              if (a.active.length > 1) {
                showAccount(a);
                directTo({ key: a.key, call: true, revision: Date.now() });
                return;
              }
              snap(accountScope(a));
              set("call");
            }}
            all={() => switchMode("Все дела")}
          />
        </div>
      )}
      {!landing && (
        <div className="db-main">
          <aside>
            {mode === "Сегодня" ? (
              <button className="mq-back" onClick={back}>
                <ArrowLeft size={17} />К плану на сегодня
              </button>
            ) : (
              <h2>{title}</h2>
            )}
            {mode === "Все дела" && (
              <input
                type="search"
                aria-label="Поиск дел"
                placeholder="Клиент, телефон, дело, аренда или акт"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  reset();
                }}
              />
            )}
            {mode === "Контроль" && (
              <>
                <small>
                  {controlled.length} в работе · {money(controlled.reduce((s, a) => s + a.total, 0))}
                </small>
                <select
                  aria-label="Ответственный"
                  value={owner}
                  onChange={(e) => {
                    choose(+e.target.value);
                    reset();
                  }}
                >
                  <option value={0}>Все сотрудники</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {active.filter((a) => a.owner === s.id).length}
                    </option>
                  ))}
                </select>
              </>
            )}
            {mode === "Календарь" ? (
              <>
                <div className="db-week">
                  <button
                    aria-label="Предыдущая неделя"
                    onClick={() => {
                      setDate(shift(date, -7));
                      reset();
                    }}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    onClick={() => {
                      setDate(today);
                      reset();
                    }}
                  >
                    {pretty(start)} – {pretty(shift(start, 6))}
                  </button>
                  <button
                    aria-label="Следующая неделя"
                    onClick={() => {
                      setDate(shift(date, 7));
                      reset();
                    }}
                  >
                    <ChevronRight />
                  </button>
                </div>
                <div className="db-days">
                  {Array.from({ length: 7 }, (_, i) => {
                    const d = shift(start, i),
                      count = active.filter((a) => events(a, d)).length;
                    return (
                      <button
                        key={d}
                        aria-pressed={date === d}
                        onClick={() => {
                          setDate(d);
                          reset();
                        }}
                      >
                        <small>{["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"][i]}</small>
                        <b>{d.slice(-2)}</b>
                        <small>{count || "—"}</small>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              mode !== "Сегодня" && (
                <div className="db-switch">
                  {labels.map((l, i) => (
                    <button
                      key={l}
                      aria-pressed={filter === i}
                      onClick={() => {
                        setFilter(i);
                        reset();
                      }}
                    >
                      {l} <span>{groups[i]?.filter(match).length}</span>
                    </button>
                  ))}
                </div>
              )
            )}
            {!list.length && (
              <div className="db-empty">
                {query
                  ? "По запросу ничего не найдено"
                  : mode === "Сегодня"
                    ? "В этой группе больше нет задач"
                    : mode === "Календарь"
                      ? "На эту дату нет задач"
                      : "Здесь пока нет дел"}
                {mode !== "Все дела" && (
                  <button onClick={() => switchMode("Все дела")}>
                    Посмотреть все дела <ArrowRight size={16} />
                  </button>
                )}
              </div>
            )}
            {list.map((a, i) => (
              <div key={a.key}>
                {mode === "Сегодня" && i === 0 && (
                  <small className="db-label">В очереди · {list.length}</small>
                )}
                <button
                  className="db-person"
                  aria-current={current?.key === a.key}
                  onClick={() => showAccount(a)}
                >
                  <span>
                    <b>{a.name}</b>
                    <b>{money(a.total)}</b>
                  </span>
                  <small className={a.urgent ? "db-alert" : ""}>
                    {mode === "Сегодня"
                      ? tasks[i]?.detail
                      : mode === "Календарь" && a.due !== date
                        ? pretty(date) +
                          " · " +
                          money(a.plan.filter((p) => p.date === date).reduce((s, p) => s + p.amount, 0))
                        : a.action === "Обсудить с юристом"
                          ? a.action
                          : a.hint}
                  </small>
                </button>
              </div>
            ))}
          </aside>
          {current ? (
            <AccountCard
              a={current}
              key={current.key + ":" + direct?.revision}
              initialCall={direct?.key === current.key && direct.call}
              initialId={direct?.key === current.key ? direct.id : undefined}
              staff={staff}
              director={director}
              back={back}
              title={title}
              next={next ? () => showAccount(next) : undefined}
            />
          ) : (
            <article className="db-empty">
              <h2>
                {query ? "Измените запрос" : mode === "Сегодня" ? "План на сегодня пуст" : "Выберите дело"}
              </h2>
              <button onClick={onNew}>
                Создать дело <Plus size={16} />
              </button>
            </article>
          )}
        </div>
      )}
      {panel && snapshot && (
        <AccountDialog
          panel={panel}
          a={snapshot}
          onClose={() => {
            set(null);
            snap(null);
          }}
          open={(id) => {
            set(null);
            showAccount(snapshot);
            directTo({ key: snapshot.key, id, revision: Date.now() });
          }}
        />
      )}
    </div>
  );
}
function promiseOutcome(result: PromiseResult, amount?: number) {
  switch (result.status) {
    case "kept":
      return "Выполнено в срок";
    case "changed":
      return "Передоговорились до срока";
    case "missed":
      return result.paid && amount
        ? "К сроку внёс " + money(result.paid) + " из " + money(amount)
        : "К сроку оплаты не было";
    case "pending":
      return result.paid && amount
        ? "Внёс " + money(result.paid) + " · осталось " + money(amount - result.paid)
        : "Ждём оплату";
    case "unknown":
      return "Недостаточно данных";
  }
}

export function AccountCard({
  a: whole,
  staff,
  director,
  initialCall,
  initialId,
  back,
  next,
  title,
}: {
  a: Account;
  staff: Staff;
  director: boolean;
  initialCall?: boolean;
  initialId?: number;
  back: () => void;
  next?: () => void;

  title: string;
}) {
  const [selected, select] = useState<number | undefined>(initialId);
  const [initialPoint, setInitialPoint] = useState<string>();
  const a = useMemo(() => accountScope(whole, selected), [whole, selected]);
  const single = a.all.length === 1;
  const id = single ? a.head.id : null;
  const q = useDebtor(id);
  const d = q.data?.id === id ? q.data : undefined;
  const [tab, go] = useState(initialId ? 1 : 0);
  const ledger = useTabScroll(tab, go, { mode: "sticky-card", scope: whole.key + ":" + id });
  const [onlyPromises, filterPromises] = useState(false);
  const [sheet, setSheet] = useState<{ p: Panel; a: Account }>();
  const [action, act] = useState<CaseAction>();
  const [paying, pay] = useState<{ n?: number }>();
  const [choose, ask] = useState<"actions" | "call" | "note" | undefined>(initialCall ? "call" : undefined);
  const target = useRef<HTMLDivElement>(null);
  const [jump, setJump] = useState(0);
  useLayoutEffect(() => {
    if (!jump) return;
    target.current?.focus({ preventScroll: true });
    target.current?.scrollIntoView({
      block: window.innerWidth <= 920 ? "start" : "nearest",
      behavior: "instant",
    });
  }, [jump]);
  function switchCase(value?: number, section = tab, point?: string) {
    setInitialPoint(point);
    filterPromises(false);
    select(value);
    go(section);
  }
  function changeTab(n: number, link = false) {
    filterPromises(false);
    ledger.open(n, link);
    if (link) setJump((x) => x + 1);
  }
  const open = (value: number) => {
    if (id === value) changeTab(1, true);
    else {
      switchCase(value, 1);
      setJump((x) => x + 1);
    }
  };
  const showPromises = () => {
    changeTab(2, true);
    filterPromises(true);
  };
  const dialog = (p: Panel) => {
    if (p === "call" || p === "note") {
      if (!single) {
        ask(p);
        return;
      }
    }
    if (p === "pay" && single) {
      if (q.isError) {
        void q.refetch();
        toast.error("Обновляем сведения. Повторите после загрузки.");
        return;
      }
      pay({});
      return;
    }
    setSheet({ p, a });
  };
  const onStep = (target: CaseAction | "payments" | "basis" | "contacts" | "history") => {
    if (target === "payments") changeTab(0, true);
    else if (target === "basis") changeTab(1, true);
    else if (target === "history") changeTab(2, true);
    else if (target === "contacts") {
      if (a.promise || a.callback) changeTab(2, true);
      else dialog("call");
    } else act(target);
  };
  const available = whole.active.length ? whole.active : whole.all;
  const hasArchive = whole.all.length > available.length;
  const [archive, showArchive] = useState(false);
  const workflow = () => (single ? act("actions") : ask("actions"));
  const ready = !single || !!d;
  const qc = useQueryClient();
  const assign = useMutation({
    mutationFn: (id: number) =>
      api.post("/api/debtors/assign", { ids: a.active.map((d) => d.id), userId: id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["debtors"] }),
    onError: (e) => toast.error("Не удалось назначить", e.message),
  });
  const actor = (id?: number | null) => staff.find((s) => s.id === id)?.name;
  const history: {
    date: string;
    title: string;
    paymentSource?: string;
    text?: string | null;
    result?: PromiseResult;
    amount?: number;
  }[] = [
    ...a.calls.map((c) => ({
      date: c.createdAt,
      result: a.promises.results.get(c),
      amount: c.promisedAmount,
      title:
        { promised: "Обещал внести", no_answer: "Не ответил", answered: "Ответил", refused: "Отказался" }[
          c.outcome
        ] +
        (c.promisedAmount ? " " + money(c.promisedAmount) : "") +
        (c.promisedDate ? " к " + pretty(c.promisedDate) : "") +
        (c.followUpAt ? " · " + pretty(c.followUpAt) + " в " + time(c.followUpAt) : ""),
      text: [c.d.caseNumber, c.note, actor(c.userId)].filter(Boolean).join(" · "),
    })),
    ...a.all.flatMap((d) => [
      ...d.memo.map((m) => ({
        date: m.createdAt,
        title: actor(m.userId) || "Заметка",
        text: d.caseNumber + " · " + m.text,
      })),
      ...d.events.map((e) => ({
        date: e.createdAt,
        title: STAGE_LABEL[e.toStage] + " · " + d.caseNumber,
        text: [actor(e.userId), e.reason].filter(Boolean).join(" · "),
      })),
    ]),
    ...a.receipts.map((p) => ({
      date: p.at,
      title: "Принято " + money(p.amount),
      paymentSource: [...new Set(p.lines.map((line) => source(line.d)))].join(", "),
      text: [
        p.method,
        p.breakdown,
        ...p.lines.flatMap((line) => [
          actor(line.paidByUserId),
          line.note,
          ...(line.scheduleAllocations ?? []).map((row) =>
            row.dueDate ? "За " + ruDate(row.dueDate) + " · " + money(row.amount) : "",
          ),
        ]),
      ]
        .filter(Boolean)
        .join("\n"),
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const nextBtn = next && (
    <button className="db-btn db-next" onClick={next}>
      Следующий <ArrowRight size={16} />
    </button>
  );
  return (
    <article className="db-account" tabIndex={-1} aria-label={a.name}>
      <div className="db-back">
        <button onClick={back}>
          <ArrowLeft size={18} />
          {title}
        </button>
        {nextBtn}
      </div>
      <header>
        <span className="db-face">
          {a.name
            .split(" ")
            .slice(0, 2)
            .map((w) => w[0])
            .join("")}
        </span>
        <div className="db-name">
          <button
            disabled={!a.head.clientId}
            onClick={() =>
              navigate({ route: "clients", clientId: a.head.clientId!, from: { route: "debtors" } })
            }
          >
            {a.name}
            {a.head.clientId && <ArrowUpRight size={16} />}
          </button>
          {director && a.total > 0 ? (
            <select
              aria-label="Ведёт дело"
              disabled={assign.isPending}
              value={a.owner ?? ""}
              onChange={(e) => assign.mutate(+e.target.value)}
            >
              <option value="" disabled>
                Назначить сотрудника
              </option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  Ведёт {s.name}
                </option>
              ))}
            </select>
          ) : (
            <small>{actor(a.owner) ? "Ведёт " + actor(a.owner) : a.head.caseNumber}</small>
          )}
        </div>
        {a.phone && (
          <a
            className="db-btn db-phone"
            aria-label={"Позвонить " + a.phone}
            title={a.phone}
            href={"tel:" + a.phone.replace(/[^\d+]/g, "")}
          >
            <Phone size={16} />
            <span>Позвонить</span>
          </a>
        )}
        {a.head.clientId && <ResidenceButton id={a.head.clientId} compact />}
        {nextBtn}
        <button
          className="db-btn db-flow"
          title={a.total ? "Действия по делу" : "Дела и документы"}
          aria-label={a.total ? "Действия по делу" : "Дела и документы"}
          disabled={!!a.total && !ready}
          onClick={a.total ? workflow : () => setSheet({ p: "details", a: whole })}
        >
          <Ellipsis size={18} />
        </button>
      </header>
      {(available.length > 1 || (hasArchive && !a.total)) && (
        <div className="db-scopes" role="group" aria-label="Выберите дело">
          {available.length > 1 && (
            <button aria-pressed={!single} onClick={() => switchCase()}>
              Все дела <span>{available.length}</span>
            </button>
          )}
          {available.map((row) => (
            <button
              key={row.id}
              aria-pressed={id === row.id}
              onClick={(e) => {
                switchCase(row.id);
                e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
            >
              {available.filter((x) => x.type === row.type).length === 1 &&
              (row.damageReportId || row.buyoutDealId || row.relatedRentalId)
                ? row.damageReportId
                  ? "Ущерб"
                  : row.buyoutDealId
                    ? "Выкуп"
                    : "Аренда"
                : source(row).replace(" · акт ", " ")}
              {available.some((x) => x.id !== row.id && source(x) === source(row))
                ? " · " + row.caseNumber
                : ""}
            </button>
          ))}
          {hasArchive && !a.total && (
            <button aria-pressed="true" onClick={() => showArchive(true)}>
              Закрыто · {a.head.caseNumber}
            </button>
          )}
        </div>
      )}
      <Balance a={a} dialog={dialog} showSources={() => changeTab(1, true)} showPromises={showPromises} />
      <section ref={ledger.ref} className="db-ledger">
        <div ref={target} tabIndex={-1} className="db-tabs" role="group" aria-label="Разделы клиента">
          {["График", single ? "Основание" : "Основания", "История", "Файлы"].map((t, i) => (
            <button
              type="button"
              key={t}
              data-section={i}
              aria-pressed={i === tab}
              onClick={() => changeTab(i)}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="db-section" key={id ?? "all"}>
          {single && q.isError && (
            <button className="db-btn" onClick={() => q.refetch()}>
              Повторить загрузку дела
            </button>
          )}
          <div className="db-tab" hidden={tab !== 0}>
            {d && casePlan(d).hasDeadline && <DebtorPaymentCheck d={d} part="check" />}
            <PaymentChart
              a={a}
              initialPoint={initialPoint}
              showSchedule={(caseId, point) => {
                switchCase(caseId, 0, point);
                if (!point) setJump((x) => x + 1);
              }}
              open={open}
              history={() => changeTab(2, true)}
              canSchedule={!!d && casePlan(d).canSchedule}
              pay={d ? (n) => pay({ n }) : undefined}
            />
          </div>
          {tab === 1 && (
            <>
              {!single && <CaseIntro a={a} open={open} onStep={onStep} />}
              <div className="db-tab-head">
                <strong>
                  {single
                    ? a.head.caseNumber + " · " + STAGE_LABEL[a.head.stage]
                    : "Общий долг · " + money(a.total)}
                </strong>
                {!!a.total && (
                  <button onClick={() => dialog("explain")}>
                    <MessageSquareText size={16} />
                    Как объяснить долг
                  </button>
                )}
              </div>
              {single && (
                <>
                  {!a.head.damageReportId && <Basis d={a.head} />}
                  {d ? (
                    <>
                      <CaseBasis d={d} />
                      <CaseIntro a={a} detail={d} open={open} onStep={onStep} />
                    </>
                  ) : q.isLoading ? (
                    <SectionLoader label="Открываем основание…" />
                  ) : null}
                </>
              )}
            </>
          )}
          {tab === 3 &&
            (a.total ? a.active : a.all).map((row) => <Materials key={row.id} record={row} open={open} />)}
          {tab === 2 && (
            <>
              <div className="db-tab-head">
                {a.promises.results.size ? (
                  <div className="db-history-views" role="group" aria-label="Фильтр истории">
                    <button aria-pressed={!onlyPromises} onClick={() => filterPromises(false)}>
                      Все
                    </button>
                    <button aria-pressed={onlyPromises} onClick={() => filterPromises(true)}>
                      Обещания · {a.promises.results.size}
                    </button>
                  </div>
                ) : (
                  <strong>События</strong>
                )}
                {!!a.total && (
                  <button onClick={() => dialog("note")}>
                    <Plus size={16} />
                    Заметка
                  </button>
                )}
              </div>
              {hasArchive && (
                <button className="db-btn" onClick={() => showArchive(true)}>
                  Закрытые дела · {whole.all.length - whole.active.length}
                </button>
              )}
              {!history.length && <p className="db-empty">Событий пока нет</p>}
              {history.map((h, i) => {
                const result = h.result;
                if (onlyPromises && !result) return null;
                return (
                  <details className="db-event" key={h.date + h.title + i}>
                    <summary>
                      <span>
                        <b>{h.title}</b>
                        {result && (
                          <span className="db-promise-outcome" data-status={result.status}>
                            {promiseOutcome(result, h.amount)}
                          </span>
                        )}
                        <small>
                          {pretty(h.date)} · {time(h.date)}{h.paymentSource && " · " + h.paymentSource}
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </summary>
                    <p>{h.text || "Без комментария"}</p>
                  </details>
                );
              })}
            </>
          )}
        </div>
      </section>
      {!!a.total && (
        <div className="db-dock">
          <Operations dialog={dialog} />
        </div>
      )}
      {sheet && (
        <AccountDialog
          panel={sheet.p}
          a={sheet.a}
          onClose={() => setSheet(undefined)}
          open={(value) => {
            setSheet(undefined);
            open(value);
          }}
        />
      )}
      {choose && (
        <CaseDialog
          title={
            choose === "call"
              ? "По какому делу звонили?"
              : choose === "note"
                ? "К какому делу добавить заметку?"
                : "Выберите дело"
          }
          subtitle={a.name}
          close={() => ask(undefined)}
          busy={false}
        >
          <div className="dc-body dc-choices">
            {a.active.map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  const p = choose;
                  ask(undefined);
                  switchCase(r.id);
                  if (p === "actions") act("actions");
                  else setSheet({ p, a: accountScope(a, r.id) });
                }}
              >
                {source(r)} · {money(r.remaining)}
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </CaseDialog>
      )}
      {archive && (
        <CaseDialog title="Закрытые дела" subtitle={whole.name} close={() => showArchive(false)} busy={false}>
          <div className="dc-body dc-choices">
            {whole.all
              .filter((r) => !whole.active.includes(r))
              .map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    showArchive(false);
                    switchCase(r.id, 1);
                  }}
                >
                  {source(r)} · {r.caseNumber}
                  <ChevronRight size={16} />
                </button>
              ))}
          </div>
        </CaseDialog>
      )}
      {action && d && (
        <CaseActionDialog
          key={d.id}
          d={d}
          action={action}
          close={() => act(undefined)}
          back={() => {
            act(undefined);
            back();
          }}
        />
      )}
      {(action || paying) && !d && single && (
        <CaseDialog
          title="Открываем дело"
          subtitle={a.head.caseNumber}
          busy={false}
          close={() => {
            act(undefined);
            pay(undefined);
          }}
        >
          {q.isError ? (
            <button className="db-btn" onClick={() => q.refetch()}>
              Повторить загрузку
            </button>
          ) : (
            <SectionLoader label="Загружаем данные…" />
          )}
        </CaseDialog>
      )}
      {paying && d && (
        <DebtorPaymentScreen
          id={d.id}
          paymentN={paying.n}
          onClose={() => pay(undefined)}
          onHistory={() => {
            pay(undefined);
            changeTab(2, true);
          }}
        />
      )}
    </article>
  );
}
