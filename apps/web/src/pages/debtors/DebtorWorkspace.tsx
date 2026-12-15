import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Ellipsis,
  FolderOpen,
  ListChecks,
  MessageSquareText,
  Phone,
  PhoneCall,
  Plus,
  Wallet,
} from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { navigate } from "@/app/navigationStore";
import { toast } from "@/lib/toast";
import { STAGE_LABEL } from "@/lib/debtors/types";
import {
  accounts,
  day,
  money,
  pretty,
  reason,
  shift,
  source,
  time,
  type RecordCase,
  type Staff,
  type Account,
} from "./account";
import { AccountDialog, Basis, openRental, type Panel } from "./AccountDialog";
import "./account.css";

const modes = ["Сегодня", "Календарь", "Контроль", "Все дела"] as const;
const icons = [ListChecks, CalendarDays, ChartNoAxesCombined, FolderOpen];
type Mode = (typeof modes)[number];
const storageKey = "debtors:desk";
export function DebtorWorkspace({
  focus,
  onNew,
  open,
  embedded,
}: {
  focus: { id: number } | null;
  onNew: () => void;
  open: (id: number) => void;
  embedded: boolean;
}) {
  const me = useMe().data;
  const director = me?.role === "creator" || me?.role === "director";
  const q = useQuery({
    queryKey: ["debtors", "workspace"],
    queryFn: () => api.get<{ items: RecordCase[]; staff?: Staff }>("/api/debtors?closed=1&workspace=1"),
    refetchInterval: 60000,
  });
  const [mode, change] = useState<Mode>(() => (sessionStorage.getItem(storageKey) ? "Все дела" : "Сегодня"));
  const [filter, setFilter] = useState<number>(0);
  const [date, setDate] = useState(day());
  const [query, search] = useState("");
  const [owner, choose] = useState(0);
  const [key, select] = useState(() => sessionStorage.getItem(storageKey) || "");
  const [show, toggle] = useState(!!key);
  const [panel, set] = useState<Panel | null>(null);
  const [snapshot, snap] = useState<Account | null>(null);
  const today = day();
  const data = accounts(q.data?.items ?? [], today);
  const staff = q.data?.staff ?? [];
  const active = data.filter((a) => a.total);
  const done = data.filter(
    (a) => a.handled || (!a.total && a.all.some((d) => d.closedAt && day(d.closedAt) === today)),
  );
  const todo = active.filter((a) => !a.handled && a.due <= today);
  function switchMode(m: Mode) {
    change(m);
    setFilter(0);
    search("");
    select("");
    toggle(false);
    choose(0);
    sessionStorage.removeItem(storageKey);
  }
  function showAccount(a: Account) {
    select(a.key);
    toggle(true);
    sessionStorage.setItem(storageKey, a.key);
  }
  const lastFocus = useRef<typeof focus>(null);
  useEffect(() => {
    if (!focus || lastFocus.current === focus) return;
    const target = data.find((a) => a.all.some((d) => d.id === focus.id));
    if (!target) return;
    lastFocus.current = focus;
    switchMode("Все дела");
    setFilter(target.total ? 0 : 1);
    showAccount(target);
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
  const groups =
    mode === "Сегодня"
      ? [todo, done]
      : mode === "Контроль"
        ? [
            controlled.filter((a) => a.urgent || a.overdue),
            controlled.filter((a) => !a.owner || a.plan.some((p) => !p.date)),
            controlled,
          ]
        : [active, data.filter((a) => !a.total)];
  const labels =
    mode === "Сегодня"
      ? ["Осталось", "Разобрано"]
      : mode === "Контроль"
        ? ["Срочно", "Без плана", "Все"]
        : ["Открытые", "Закрытые"];
  const list =
    mode === "Календарь" ? active.filter((a) => events(a, date)) : (groups[filter] ?? []).filter(match);
  const current = data.find((a) => a.key === key) ?? list[0];
  useEffect(() => {
    if (mode === "Все дела" && key && current?.key === key) setFilter(current.total ? 0 : 1);
  }, [mode, key, current?.total]);
  useEffect(() => {
    if (show && key && window.matchMedia("(max-width:920px)").matches)
      document.querySelector(".db-show article")?.scrollIntoView({ block: "start" });
  }, [show, key]);
  const next = list[list.indexOf(current!) + 1] ?? list.find((a) => a.key !== current?.key);
  const start = shift(date, -((new Date(date).getUTCDay() + 6) % 7));
  const title = {
    Сегодня: "План на день",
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
    sessionStorage.removeItem(storageKey);
  };
  if (q.isLoading)
    return (
      <div role="status" className="p-6">
        Загружаю дела…
      </div>
    );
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
        <button className="db-btn db-primary" aria-label="Новое дело" onClick={onNew}>
          <Plus size={18} />
          Дело
        </button>
      </nav>
      {q.isError && (
        <button className="db-red" onClick={() => q.refetch()}>
          Не удалось обновить остатки. Попробовать ещё раз
        </button>
      )}
      <div className="db-main">
        <aside>
          <h2>{title}</h2>
          {mode === "Сегодня" && (
            <small>
              {new Date(today).toLocaleDateString("ru-RU", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </small>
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
          )}
          {!list.length && (
            <div className="db-empty">
              {query
                ? "По запросу ничего не найдено"
                : mode === "Сегодня"
                  ? filter
                    ? "Пока нет разобранных дел"
                    : "На сегодня всё разобрано"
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
              {mode === "Сегодня" && !filter && (i === 0 || list[i - 1]?.urgent !== a.urgent) && (
                <small className="db-label">{a.urgent ? "Срочно" : "По плану"}</small>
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
                <span className={a.urgent ? "db-red" : ""}>
                  {a.action}
                  <ChevronRight size={15} />
                </span>
                <small>
                  {mode === "Календарь" && a.due !== date
                    ? pretty(date) +
                      " · " +
                      money(a.plan.filter((p) => p.date === date).reduce((s, p) => s + p.amount, 0))
                    : a.hint}
                </small>
              </button>
            </div>
          ))}
        </aside>
        {current ? (
          <Card
            a={current}
            key={current.key}
            staff={staff}
            director={director}
            open={open}
            back={back}
            title={title}
            next={next ? () => showAccount(next) : undefined}
            dialog={(p) => {
              snap(current);
              set(p);
            }}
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
            open(id);
          }}
        />
      )}
    </div>
  );
}
function Card({
  a,
  staff,
  director,
  open,
  back,
  next,
  dialog,
  title,
}: {
  a: Account;
  staff: Staff;
  director: boolean;
  open: (id: number) => void;
  back: () => void;
  next?: () => void;
  dialog: (p: Panel) => void;
  title: string;
}) {
  const [tab, go] = useState(0);
  const qc = useQueryClient();
  const assign = useMutation({
    mutationFn: (id: number) =>
      api.post("/api/debtors/assign", { ids: a.active.map((d) => d.id), userId: id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["debtors"] }),
    onError: (e) => toast.error("Не удалось назначить", e.message),
  });
  const actor = (id?: number | null) => staff.find((s) => s.id === id)?.name;
  const history = [
    ...a.calls.map((c) => ({
      date: c.createdAt,
      title:
        { promised: "Обещал внести", no_answer: "Не ответил", answered: "Перезвонить", refused: "Отказался" }[
          c.outcome
        ] +
        (c.promisedAmount ? " " + money(c.promisedAmount) : "") +
        (c.promisedDate ? " к " + pretty(c.promisedDate) : "") +
        (c.followUpAt ? " · " + pretty(c.followUpAt) + " в " + time(c.followUpAt) : ""),
      text: [c.note, actor(c.userId)].filter(Boolean).join(" · "),
    })),
    ...a.all.flatMap((d) => [
      ...d.memo.map((m) => ({ date: m.createdAt, title: actor(m.userId) || "Заметка", text: m.text })),
      ...d.events.map((e) => ({
        date: e.createdAt,
        title: STAGE_LABEL[e.toStage] + " · " + d.caseNumber,
        text: e.reason,
      })),
    ]),
    ...a.receipts.map((p) => ({
      date: p.at,
      title: "Принято " + money(p.amount),
      text: p.method + "\n" + p.breakdown,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const actions = (
    <>
      <button className="db-btn db-primary" onClick={() => dialog("call")}>
        <PhoneCall size={16} />
        Итог звонка
      </button>
      <button className="db-btn" onClick={() => dialog("pay")}>
        <Wallet size={16} />
        Принять платёж
      </button>
    </>
  );
  const nextBtn = next && (
    <button className="db-btn db-next" onClick={next}>
      Следующий <ArrowRight size={16} />
    </button>
  );
  return (
    <article>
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
        {nextBtn}
        <button className="db-btn" aria-label="Дела и документы" onClick={() => dialog("details")}>
          <Ellipsis size={18} />
        </button>
      </header>
      <section className="db-summary">
        <div className="db-total">
          <span>{a.total ? "Общий долг" : "Долг закрыт"}</span>
          <b>{money(a.total)}</b>
          {!!a.overdue && <div className="db-red">Из них просрочено {money(a.overdue)}</div>}
          {!!a.total && (
            <button onClick={() => dialog("explain")}>
              <MessageSquareText size={16} />
              Как объяснить долг
            </button>
          )}
        </div>
        <div className="db-sources">
          {(a.total ? a.active : a.all).map((d) => (
            <button
              key={d.id}
              onClick={() =>
                d.relatedRentalId && !d.damageReportId ? openRental(d.relatedRentalId) : open(d.id)
              }
            >
              <div>
                <b>{source(d)}</b>
                <small>{reason(d)}</small>
              </div>
              <b>{a.total ? money(d.remaining) : STAGE_LABEL[d.stage]}</b>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      </section>
      {!!a.total && (
        <section className="db-step">
          <div>
            <strong>{a.action}</strong>
            <small>{a.hint}</small>
          </div>
          <div className="db-actions">{actions}</div>
        </section>
      )}
      <div className="db-tabs">
        {["График", "Расчёт", "История"].map((t, i) => (
          <button aria-pressed={i === tab} key={t} onClick={() => go(i)}>
            {t}
          </button>
        ))}
        <button onClick={() => dialog("note")}>
          <Plus size={15} />
          Заметка
        </button>
      </div>
      <div className="db-tab" key={tab}>
        {tab === 0 && (
          <>
            {a.plan.map((p, i) => (
              <button
                key={i}
                className={"db-row " + (p.date && p.date < day() ? "db-late" : "")}
                onClick={() => open(p.d.id)}
              >
                <span>
                  {p.date ? p.date.slice(-2) : "—"}
                  <small>{p.date ? pretty(p.date).split(" ")[1] : ""}</small>
                </span>
                <div>
                  <b>{source(p.d)}</b>
                  <small>{p.label}</small>
                </div>
                <span>
                  {p.date && p.date < day() ? (
                    <>
                      <Clock3 size={15} />
                      Просрочено
                    </>
                  ) : p.date ? (
                    <>
                      <CalendarDays size={15} />
                      {p.date === day() ? "Сегодня" : "По плану"}
                    </>
                  ) : (
                    "Назначить срок"
                  )}
                </span>
                <b>{money(p.amount)}</b>
                <ChevronRight size={15} />
              </button>
            ))}
            {!!a.paid.length && <small className="db-label">Оплачено</small>}
            {a.receipts.map((p) => (
              <button key={p.id} className="db-row db-paid" onClick={() => go(2)}>
                <span>
                  {day(p.at).slice(-2)}
                  <small>{pretty(p.at).split(" ")[1]}</small>
                </span>
                <div>
                  <b>{p.lines.length > 1 ? "Общий платёж" : source(p.lines[0]!.d)}</b>
                  <small>{p.method}</small>
                </div>
                <span>
                  <CheckCircle2 size={15} />
                  Оплачено
                </span>
                <b>{money(p.amount)}</b>
                <ChevronRight size={15} />
              </button>
            ))}
            {!a.plan.length && !a.paid.length && <p className="db-empty">Нет платежей по делу</p>}
          </>
        )}
        {tab === 1 && a.all.map((d) => <Basis key={d.id} d={d} open={open} />)}
        {tab === 2 &&
          history.map((h, i) => (
            <section className="db-basis" key={i}>
              <small>
                {pretty(h.date)} · {time(h.date)}
              </small>
              <b>{h.title}</b>
              <p>{h.text}</p>
            </section>
          ))}
      </div>
      {!!a.total && <div className="db-dock">{actions}</div>}
    </article>
  );
}
