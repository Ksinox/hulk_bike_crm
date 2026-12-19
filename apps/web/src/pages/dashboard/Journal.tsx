import { SectionLoader } from "@/components/SectionLoader";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  History,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
  UserRound,
  Bike,
  SearchX,
} from "lucide-react";
import {
  activityKeys,
  fetchActivityPage,
  type ApiActivityItem,
  type ActivityFilters,
} from "@/lib/api/activity";
import {
  type ActivityContextParts,
  EVENT_TONE_CLASS,
} from "@/components/ActivityEventRow";
import { InlineRangeCalendar } from "@/components/ui/date-picker";
import { SubjectPicker } from "./JournalSubjectPicker";
import { EventDetails } from "./JournalDetail";
import { journalNumber as num, type JournalSubject } from "./journalSearch";
import {
  journalDay,
  journalTime,
  displayDate,
  recentDays,
} from "./journalModel";
import { journalLine, categories as allCategories, roleOptions, actorName } from "./journalLine";
import { useJournalAccess, visibleAction } from "./journalPrivacy";
import { dealIdOf, vehicle, type DealInfo } from "./dealJournalModel";
import "./journal.css";
import "./dealJournal.css";

type Filters = ActivityFilters & { name?: string };
type Scope = { filters: Filters; subject?: JournalSubject };
type Panel = "dates" | "filters" | "search";
type Format = (item: ApiActivityItem) => ActivityContextParts | undefined;
const presets = [
  [0, "Всё время"],
  [1, "Сегодня"],
  [7, "7 дней"],
  [30, "30 дней"],
] as const;
const pageSize = 25;
function period(f: Filters) {
  if (!f.from) return "Всё время";
  for (const [d, title] of presets)
    if (d && recentDays(d).from === f.from && f.to === journalDay())
      return title;
  return (
    displayDate(f.from, true) +
    (f.to && f.from !== f.to ? " – " + displayDate(f.to, true) : "")
  );
}
function Modal({
  children,
  close,
  name,
  style,
}: {
  children: ReactNode;
  close: () => void;
  name: string;
  style: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!,
      previous = document.activeElement,
      overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el.showModal();
    return () => {
      el.close();
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <dialog
      className={"jr " + style}
      ref={ref}
      aria-label={name}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.stopPropagation();
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}
function sectionCategories(section: ActivityFilters["section"]) {
  if (!section) return allCategories;
  const keys = ["", "payment", "documents", section === "sales" ? "rollback" : "approved",
    section === "sales" ? "approved" : "rollback", "created", "changes", "scooter", "deposit"];
  if (section === "buyout") keys.push("complete", "damage");
  return keys.map(k => allCategories.find(c => c[0] === k)!);
}

function EditFilters({
  section,
  panel,
  value,
  apply,
  close,
}: {
  section?: ActivityFilters["section"];
  panel: "dates" | "filters";
  value: Filters;
  apply: (f: Filters) => void;
  close: () => void;
}) {
  const categories = sectionCategories(section);
  const [draft, set] = useState(value);
  const dates = panel === "dates",
    title = dates ? "Период журнала" : "Фильтры";
  return (
    <Modal
      name={title}
      style={"jr-layer " + (dates ? "jr-dates" : "")}
      close={close}
    >
      <div className="jr-wrap">
        <header>
          <h2>{title}</h2>
          <button
            className="jr-btn"
            aria-label="Закрыть панель"
            onClick={close}
          >
            <X size={20} />
          </button>
        </header>
        <div className="jr-optscroll">
          {dates ? (
            <>
              <div className="jr-presets">
                {presets.map(([days, label]) => (
                  <button
                    key={days}
                    aria-pressed={period(draft) === label}
                    onClick={() =>
                      set({
                        ...draft,
                        ...(days
                          ? recentDays(days)
                          : { from: undefined, to: undefined }),
                      })
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
              <InlineRangeCalendar
                ariaLabel="Выбор периода журнала"
                from={draft.from || null}
                to={draft.to || null}
                onChange={(d) => set({ ...draft, ...d })}
              />
            </>
          ) : (
            <>
              <label className="jr-role">
                Исполнитель
                <select
                  aria-label="Роль сотрудника"
                  value={draft.actor ? "actor" : (draft.role ?? "")}
                  onChange={(e) =>
                    set({
                      ...draft,
                      role: e.target.value || undefined,
                      name: undefined,
                      actor: undefined,
                    })
                  }
                >
                  {draft.actor && <option value="actor">{draft.name}</option>}
                  {roleOptions.map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset>
                <legend>Тип действия</legend>
                <div className="jr-options">
                  {categories.map(([k, label]) => (
                    <button
                      key={k}
                      aria-pressed={(draft.category ?? "") === k}
                      onClick={() =>
                        set({ ...draft, category: k || undefined })
                      }
                    >
                      {label}
                      {(draft.category ?? "") === k && <Check size={16} />}
                    </button>
                  ))}
                </div>
              </fieldset>
            </>
          )}
        </div>
        <footer>
          <button
            className="jr-clear"
            onClick={() =>
              set(
                dates
                  ? { ...draft, from: undefined, to: undefined }
                  : {
                      ...draft,
                      category: undefined,
                      role: undefined,
                      actor: undefined,
                      name: undefined,
                    },
              )
            }
          >
            Сбросить
          </button>
          <button
            className="jr-primary"
            disabled={dates && !!draft.from !== !!draft.to}
            onClick={() => apply(draft)}
          >
            {dates
              ? draft.from && !draft.to
                ? "Выберите конец"
                : period(draft)
              : "Применить"}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
export function Row({
  item,
  selected,
  open,
  parts,
  subject,
  section,
  deal,
}: {
  section?: ActivityFilters["section"];
  deal?: DealInfo;
  item: ApiActivityItem;
  selected: boolean;
  open: () => void;
  parts?: ActivityContextParts;
  subject?: JournalSubject;
}) {
  const line = journalLine(item),
    Icon = line.icon;
  const person =
    subject ||
    (item.summary.includes(parts?.client?.name ?? "") &&
      line.title.includes(parts?.client?.name ?? ""))
      ? null
      : parts?.client?.name;
  const rental = parts?.rental;
  const label =
    rental && !(subject?.kind === "rental" && subject.id === rental.id)
      ? "Аренда " + num(rental.id)
      : "";
  const id = section && dealIdOf(item, section);
  const context = section
    ? [id && subject?.kind !== "deal" ? num(id) : "",
        subject?.kind !== "deal" && vehicle(deal),
        subject?.kind !== "client" && parts?.client?.name].filter(Boolean)
    : [line.subtitle || label, person, actorName(item)].filter(Boolean);
  return (
    <button
      className="jr-row"
      aria-pressed={selected}
      data-event={item.id}
      onClick={open}
    >
      <span className={"jr-icon " + EVENT_TONE_CLASS[line.tone]}>
        <Icon size={20} />
      </span>
      <span className="jr-record">
        <span className="jr-main">
          <b>{line.title}</b>
          {line.amount && (
            <strong data-tone={line.amount.tone}>{line.amount.text}</strong>
          )}
        </span>
        <span className="jr-sub">
          <span>{context.join(" · ")}{section && (
            <span className={context.length > 2 ? "jr-actor-optional" : undefined}>
              {context.length > 0 && " · "}{actorName(item)}
            </span>
          )}</span>
          <time dateTime={item.createdAt}>{journalTime(item.createdAt)}</time>
        </span>
      </span>
      <ChevronRight className="jr-chevron" size={16} />
    </button>
  );
}
export function Journal({
  section,
  deals,
  resolveContext,
  onClose,
}: {
  resolveContext: Format;
  deals?: DealInfo[];
  section?: ActivityFilters["section"];
  onClose: () => void;
}) {
  const title = section === "sales" ? "Журнал продаж" : section === "buyout" ? "Журнал выкупов" : "Журнал действий";
  const categories = sectionCategories(section);
  const shortcuts = categories.slice(0, section ? 4 : 5);
  const directory = useMemo(() => new Map(deals?.map(d => [d.id,d])), [deals]);
  const dealFor = (item: ApiActivityItem) => section ? directory.get(dealIdOf(item, section) ?? 0) : undefined;
  const [state, setState] = useState<Scope>({ filters: {} });
  const { filters: f, subject } = state;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [selected, setSelected] = useState<number>();
  const [expanded, expand] = useState(false);
  const [reading, read] = useState(false);
  const [version, renew] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const last = useRef<HTMLButtonElement | null>(null);
  const back = useRef<(Scope & { at:number; event?:number })[]>([]);
  const restore = useRef<{at:number;event?:number} | null>(null);
  const today = journalDay(),
    yesterday = recentDays(2).from;
  const reset = () => {
    restore.current = null;
    setPanel(null);
    read(false);
    setSelected(undefined);
    list.current?.scrollTo(0, 0);
  };
  const update = (filters: Filters, sub = subject) => {
    reset();
    setState({ filters, subject: filters.subject ? sub : undefined });
  };
  const pick = (s: JournalSubject, drill = false) => {
    if (drill) back.current.push({...state, at:list.current?.scrollTop ?? 0, event:selected});
    else back.current = [];
    update({ ...(drill ? {} : f), subject: s.kind, subjectId: s.id }, s);
  };
  const prev = () => {
    const v = back.current.pop();
    if (v) {
      update(v.filters, v.subject);
      restore.current = v;
      setSelected(v.event);
    }
  };
  const closeDetail = () => {
    read(false);
    requestAnimationFrame(() => last.current?.focus({ preventScroll: true }));
  };
  const data = useInfiniteQuery({
    queryKey: [...activityKeys.all, "journal-v2", section, f, version],
    initialPageParam: { offset: 0, through: undefined as number | undefined },
    queryFn: ({ pageParam }) =>
      fetchActivityPage(pageSize, pageParam.offset, {
        ...f, section,
        through: pageParam.through,
      }),
    getNextPageParam: (p, _all, last) =>
      p.items.length && last.offset + p.items.length < p.total
        ? { offset: last.offset + p.items.length, through: p.through }
        : undefined,
    refetchOnWindowFocus: false,
    staleTime: 15000,
    gcTime: 60000,
  });
  const revealed = useJournalAccess();
  const items = useMemo(
    () =>
      data.data?.pages.flatMap((p) =>
        p.items.map((row) => visibleAction(row, revealed)),
      ) ?? [],
    [data.data, revealed],
  );
  useEffect(() => {
    const saved = restore.current;
    if (saved && !data.isPending && list.current) {
      list.current.scrollTop = saved.at;
      restore.current = null;
    }
  }, [f, data.isPending]);
  const active = items.find((row) => row.id === selected) ?? items[0];
  const total = data.data?.pages[0]?.total;
  const role = roleOptions.find((r) => r[0] === f.role)?.[1],
    cat = categories.find((c) => c[0] === f.category)?.[1];
  const n = [f.category, f.role, f.actor].filter(Boolean).length;
  const highlights: [string | undefined, () => void][] = [
    [
      f.category && !shortcuts.some((c) => c[0] === f.category)
        ? cat
        : undefined,
      () => update({ ...f, category: undefined }),
    ],
    [role, () => update({ ...f, role: undefined })],
    [f.name, () => update({ ...f, actor: undefined, name: undefined })],
  ];
  const onlyScope = () =>
    update({ subject: subject?.kind, subjectId: subject?.id });
  const clear = () => {
    back.current = [];
    update({});
  };
  const refresh = () => {
    reset();
    renew((v) => v + 1);
  };
  const listName = total != null ? total.toLocaleString("ru-RU") : "…";
  function go(item: ApiActivityItem) {
    last.current =
      list.current?.querySelector<HTMLButtonElement>(
        '[data-event="' + item.id + '"]',
      ) ?? null;
    setSelected(item.id);
    read(true);
    if (matchMedia("(max-width: 899px)").matches)
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLButtonElement>(".jr-go-back")
          ?.focus({ preventScroll: true }),
      );
  }
  const header = (
    <header className="jr-toolbar">
      <div className="jr-heading">
        <button
          onClick={onClose}
          className="jr-btn jr-mobile"
          aria-label="Закрыть журнал"
        >
          <ChevronLeft size={24} />
        </button>
        <h1>{title}</h1>
        <span className="jr-total" aria-live="polite">
          {listName}
        </span>
        <button
          className="jr-btn"
          aria-label="Обновить журнал"
          title="Обновить"
          onClick={refresh}
        >
          <RefreshCw
            size={17}
            className={
              data.isFetching ? "animate-spin motion-reduce:animate-none" : ""
            }
          />
        </button>
      </div>
      <div className="jr-searchbar">
        <button
          className="jr-search"
          aria-label={section ? "Найти клиента или сделку" : "Найти клиента или аренду"}
          onClick={() => setPanel("search")}
        >
          <Search size={19} />
          <span>{section ? "Сделка, клиент, VIN" : "Имя, телефон или № аренды"}</span>
        </button>
        <button
          className="jr-filter"
          data-active={n > 0}
          aria-label="Фильтры"
          onClick={() => setPanel("filters")}
        >
          <SlidersHorizontal size={18} />
          <span>Фильтры</span>
          {n > 0 && <b>{n}</b>}
        </button>
      </div>
      <div className="jr-desktop">
        <button
          className="jr-btn"
          title="Изменить размер"
          aria-label={expanded ? "Свернуть" : "На весь экран"}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
        </button>
        <button
          className="jr-btn"
          aria-label="Закрыть журнал"
          onClick={onClose}
        >
          <X size={22} />
        </button>
      </div>
    </header>
  );
  return (
    <Modal
      name={title}
      style={"jr-log" + (expanded ? " jr-full" : "")}
      close={() => {
        if (panel) setPanel(null);
        else if (reading && matchMedia("(max-width: 899px)").matches)
          closeDetail();
        else onClose();
      }}
    >
      <div
        className="jr-frame"
        data-section={section}
        data-reading={!!active && reading}
        onKeyDown={(e) => {
          if (panel) return;
          if (
            e.key === "Escape" &&
            reading &&
            matchMedia("(max-width: 899px)").matches
          ) {
            e.preventDefault();
            closeDetail();
          }
          if (
            (e.key === "ArrowDown" || e.key === "ArrowUp") &&
            items.length &&
            e.target instanceof HTMLElement &&
            e.target.closest(".jr-row")
          ) {
            const idx = items.findIndex(
              (i) =>
                i.id ===
                Number(
                  (e.target as HTMLElement).closest<HTMLElement>(".jr-row")
                    ?.dataset.event,
                ),
            );
            const next = items[idx + (e.key === "ArrowDown" ? 1 : -1)];
            if (next) {
              e.preventDefault();
              list.current
                ?.querySelector<HTMLButtonElement>(
                  '[data-event="' + next.id + '"]',
                )
                ?.focus();
              if (matchMedia("(min-width: 900px)").matches) go(next);
            }
          }
        }}
      >
        {header}
        <div className="jr-layout">
          <section className="jr-left">
            <div className="jr-controls">
              {subject && (
                <div className="jr-scope" data-journal-subject>
                  {back.current.length > 0 && (
                    <button
                      className="jr-btn"
                      onClick={prev}
                      aria-label="Назад к истории"
                    >
                      <ChevronLeft size={18} />
                    </button>
                  )}
                  <button
                    className="jr-change"
                    onClick={() => setPanel("search")}
                  >
                    {subject.kind === "client" ? (
                      <UserRound size={17} />
                    ) : (
                      <Bike size={18} />
                    )}
                    <span>{subject.label}</span>
                  </button>
                  <button
                    className="jr-btn"
                    aria-label="Убрать поиск"
                    onClick={() => {
                      back.current = [];
                      update({
                        ...f,
                        subject: undefined,
                        subjectId: undefined,
                      });
                    }}
                  >
                    <X size={17} />
                  </button>
                </div>
              )}
              <div className="jr-range">
                <button
                  data-active={!!f.from}
                  aria-label="Выбрать даты"
                  onClick={() => setPanel("dates")}
                >
                  <CalendarDays size={16} />
                  {period(f)}
                </button>
                {(n > 0 || f.from) && (
                  <button className="jr-clear" onClick={onlyScope}>
                    Сбросить
                  </button>
                )}
                <button
                  aria-label="Изменить порядок"
                  data-reversed={f.order === "asc"}
                  title={f.order === "asc" ? "Сначала старые" : "Сначала новые"}
                  onClick={() =>
                    update({ ...f, order: f.order === "asc" ? "desc" : "asc" })
                  }
                >
                  {f.order === "asc" ? (
                    <ArrowUpWideNarrow size={16} />
                  ) : (
                    <ArrowDownWideNarrow size={16} />
                  )}
                  <span>
                    {f.order === "asc" ? "Сначала старые" : "Сначала новые"}
                  </span>
                </button>
              </div>
              <div className="jr-shortcuts">
                {shortcuts.map(([v, label]) => (
                  <button
                    key={v}
                    aria-pressed={(f.category ?? "") === v}
                    onClick={() => update({ ...f, category: v || undefined })}
                  >
                    {section && v === "rollback" ? "Отмены" : v === "rollback" ? "Откаты" : v ? label : "Все"}
                  </button>
                ))}
              </div>
              {highlights.some(([k]) => k) && (
                <div className="jr-applied">
                  {highlights.map(
                    ([name, remove], i) =>
                      name && (
                        <button
                          key={i}
                          onClick={remove}
                          aria-label={"Убрать фильтр " + name}
                        >
                          {name}
                          <X size={14} />
                        </button>
                      ),
                  )}
                </div>
              )}
            </div>
            <div ref={list} data-journal-list className="jr-list">
              {items.map((item, i) => {
                const day = journalDay(item.createdAt);
                return (
                  <div key={item.id}>
                    {(!i || day !== journalDay(items[i - 1].createdAt)) && (
                      <h3>
                        {day === today
                          ? "Сегодня"
                          : day === yesterday
                            ? "Вчера"
                            : displayDate(day)}
                        {(day === today || day === yesterday) && (
                          <span>{displayDate(day)}</span>
                        )}
                      </h3>
                    )}
                    <Row
                      section={section}
                      deal={dealFor(item)}
                      item={item}
                      selected={active?.id === item.id}
                      parts={resolveContext(item)}
                      subject={subject}
                      open={() => go(item)}
                    />
                  </div>
                );
              })}
              {data.isLoading ? (
                <SectionLoader label="Загружаем действия…"/>
              ) : data.isError ? (
                <button
                  className="jr-next"
                  onClick={() =>
                    void (data.isFetchNextPageError
                      ? data.fetchNextPage()
                      : data.refetch())
                  }
                >
                  Не удалось загрузить. Повторить
                </button>
              ) : !items.length ? (
                <div className="jr-empty">
                  <SearchX size={30} />
                  <b>Действий не найдено</b>
                  {subject && (n || f.from) ? (
                    <button onClick={onlyScope}>Вся история</button>
                  ) : null}
                  <button onClick={clear}>Показать все действия</button>
                </div>
              ) : (
                data.hasNextPage && (
                  <button
                    className="jr-next"
                    disabled={data.isFetchingNextPage}
                    onClick={() => void data.fetchNextPage()}
                  >
                    {data.isFetchingNextPage ? "Загружаем…" : "Показать ещё"} ·{" "}
                    {items.length} из {listName}
                  </button>
                )
              )}
            </div>
          </section>
          <aside className="jr-aside">
            {active ? (
              <>
                <header>
                  <button
                    className="jr-go-back jr-btn"
                    aria-label="Вернуться в журнал"
                    onClick={closeDetail}
                  >
                    <ChevronLeft size={23} />
                  </button>
                  <h3>Детали действия</h3>
                  <div>
                    {[-1, 1].map((delta) => {
                      const next = items[items.indexOf(active) + delta];
                      return (
                        <button
                          key={delta}
                          className="jr-btn"
                          disabled={!next}
                          aria-label={
                            delta < 0
                              ? "Предыдущее действие"
                              : "Следующее действие"
                          }
                          onClick={() => {
                            if (next) {
                              go(next);
                              list.current
                                ?.querySelector(
                                  '[data-event="' + next.id + '"]',
                                )
                                ?.scrollIntoView({ block: "nearest" });
                            }
                          }}
                        >
                          {delta < 0 ? (
                            <ChevronLeft size={19} />
                          ) : (
                            <ChevronRight size={19} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </header>
                <EventDetails
                  key={active.id}
                  item={active}
                  section={section}
                  deal={dealFor(active)}
                  parts={resolveContext(active)}
                  scope={n || f.from ? undefined : subject}
                  subject={(s) => pick(s, true)}
                  actor={(actor, name) =>
                    update({ ...f, actor, name, role: undefined })
                  }
                  exit={onClose}
                />
              </>
            ) : (
              <div className="jr-empty">
                <History size={32} />
                Здесь появятся детали действия
              </div>
            )}
          </aside>
        </div>
        {panel === "search" ? (
          <SubjectPicker section={section} deals={deals} close={() => setPanel(null)} choose={(s) => pick(s)} />
        ) : (
          panel && (
            <EditFilters
              section={section}
              panel={panel}
              value={f}
              close={() => setPanel(null)}
              apply={(v) => update(v)}
            />
          )
        )}
      </div>
    </Modal>
  );
}
