import { SubjectButton, ChosenSubject } from "./JournalSubjectPicker";
import type { JournalSubject } from "./journalSearch";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft, ArrowUpRight, Bike, CalendarDays, Check, ChevronLeft, ChevronRight,
  CircleCheck, CircleX, KeyRound, SlidersHorizontal, X,
} from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { activityKeys, fetchActivityPage, type ActivityFilters, type ApiActivityItem } from "@/lib/api/activity";
import { cn } from "@/lib/utils";
import {
  EVENT_TONE_CLASS, eventVisual, formatActivitySummary, type ActivityContextParts,
} from "@/components/ActivityEventRow";
import { ParkingFacts } from "@/components/ParkingFacts";
import { InlineRangeCalendar } from "@/components/ui/date-picker";
import { MobileBottomSheet } from "@/mobile/BottomSheet";
import { displayDate, journalDay, journalSections, journalTime, recentDays, type JournalEntry } from "./journalModel";

type Option = { key: string; label: string };
type Props = {
  onClose: () => void;
  categories: Option[];
  roles: Option[];
  resolveContext: (item: ApiActivityItem) => ActivityContextParts | undefined;
};
type Panel = "filters" | "dates" | JournalEntry;
const periods = [[0,"Все"],[1,"Сегодня"],[7,"7 дней"],[30,"30 дней"]] as const;
const pageSize = 25;
const money = (v: number) => v.toLocaleString("ru-RU") + " ₽";
const numberOf = (id: number) => "№" + String(id).padStart(4, "0");
const labelClass = "text-[13px] font-medium text-muted";
const confirmClass = "h-12 w-full rounded-2xl bg-blue-600 px-4 font-bold text-white active:bg-blue-700 disabled:opacity-40";
const iconClass = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-surface-soft";
const selectedClass = "bg-blue-50 text-blue-700";

function journalLine(item: ApiActivityItem) {
  const view = formatActivitySummary(item);
  const meta = (item.meta ?? {}) as { amount?: number; settlement?: { reduction?: number }; buyoutId?: number };
  const id = item.entityId ? numberOf(item.entityId) : "";
  const visual = eventVisual(item.action, item.entity);
  const line = { title: view.title, subtitle: "", icon: visual.icon, tone: visual.tone, amount: view.headline };
  if (item.action === "document_downloaded" && item.entity === "rental") {
    const name = item.summary.match(/«([^»]+)»/)?.[1];
    if (name) {
      line.title = name === "Акт приёма-передачи и замены скутера" ? "Акт замены скутера" :
        name === "Договор + Акт приёма-передачи" ? "Договор и акт выдачи" :
        name === "Акт приёма-передачи (выдача)" ? "Акт выдачи" : name;
      line.subtitle = item.summary.includes("(Word)") ? "Скачан файл Word" : "Файл скачан";
    }
  } else if (item.entity === "approval") {
    const ok = item.action === "approval_approved";
    const no = item.action === "approval_rejected";
    const subject = item.summary.replace(/^[^:]+:\s*/, "");
    const deal = /^(?:Досрочный )?Выкуп(?: по договорённости)? №(\d+)/i.exec(subject);
    line.title = ok ? "Согласовано" : no ? "Отказано" : item.action === "approval_created" ? "Запрос директору" : view.title;
    line.subtitle = deal ? "Выкуп " + numberOf(Number(deal[1])) : subject.split(" · ")[0];
    line.icon = ok ? CircleCheck : no ? CircleX : KeyRound;
    line.tone = ok ? "green" : no ? "red" : "blue";
  } else if (item.entity === "buyout") {
    const closed = item.action === "closed";
    if (closed || item.action === "payment") {
      line.title = closed ? "Выкуп закрыт" : "Платёж за выкуп";
      line.subtitle = id + (meta.settlement?.reduction ? " · скидка " + money(meta.settlement.reduction) : "");
      if (meta.amount) line.amount = { text: "+" + money(meta.amount), tone: "green" };
    } else if (item.action === "created" || item.action === "signed") {
      line.title = item.action === "signed" ? "Договор подписан" : "Оформлен выкуп";
      line.subtitle = "Выкуп " + id;
    }
  } else if (item.entity === "scooter" && item.action === "status_changed") {
    line.title = meta.buyoutId && item.summary.includes("«Продан»") ? "Скутер продан" : "Статус скутера изменён";
    line.subtitle = item.summary.match(/^Статус (.+?): /)?.[1] ?? id;
    line.icon = Bike;
  } else if (item.entity === "finance" && ["created","updated","deleted"].includes(item.action) && /расход|приход/i.test(item.summary)) {
    const expense = /расход/i.test(item.summary);
    const kind = expense ? "Расход" : "Приход";
    line.title = kind + (item.action === "deleted" ? " удалён" : item.action === "created" ? " добавлен" : " изменён");
    line.subtitle = item.summary.match(/«([^»]+)»/)?.[1] ?? "Финансы";
    line.icon = expense ? ArrowUpRight : ArrowDownLeft;
    line.tone = item.action !== "created" ? "ink" : expense ? "red" : "green";
    const sum = item.summary.match(/([\d\s]+₽)$/)?.[1]?.trim();
    if (sum && item.action === "created") line.amount = { text: (expense ? "−" : "+") + sum, tone: expense ? "red" : "green" };
  }
  return line;
}

function ActionRow({ entry, parts, open, subjectFilter }: {
  subjectFilter?: JournalSubject;
  entry: JournalEntry; parts?: ActivityContextParts; open: () => void;
}) {
  const item = entry.item;
  const { title, subtitle, icon: Icon, tone, amount } = journalLine(item);
  const rental = parts?.rental;
  const scopedLabel = rental && (subjectFilter?.kind === "client" || rental.id !== subjectFilter?.id)
    ? "Аренда " + numberOf(rental.id) : "";
  const subject = item.action === "document_downloaded" && subjectFilter && scopedLabel
    ? scopedLabel + " · файл скачан"
    : subtitle || (subjectFilter ? scopedLabel : parts?.client?.name || rental?.label);
  return (
    <button type="button" className="flex w-full items-center gap-3 text-left transition-colors active:bg-surface-soft" onClick={open}>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", EVENT_TONE_CLASS[tone])}>
        <Icon size={20} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 border-b border-border py-3.5">
        <span className="flex items-start justify-between gap-2">
          <span className="line-clamp-2 text-[15px] font-bold leading-5 text-ink [overflow-wrap:anywhere]">{title}</span>
          {amount ? <span className={cn("shrink-0 whitespace-nowrap text-[15px] font-bold leading-5 tabular-nums",
            amount.tone === "green" ? "text-green-ink" : amount.tone === "red" ? "text-red-ink" : "text-ink")}>{amount.text}</span>
            : <ChevronRight className="mt-0.5 shrink-0 text-muted-2" size={16} aria-hidden />}
        </span>
        <span className="mt-1 flex items-center justify-between gap-2 text-[13px] leading-[18px] text-muted">
          <span className="flex max-h-[18px] min-w-0 flex-wrap gap-x-1 overflow-hidden">
            {subject && <span className="max-w-full truncate">{subject}</span>}
            {item.userName && <span className="max-w-full truncate">{subject && "· "}{item.userName}</span>}
          </span>
          <time className="shrink-0 tabular-nums" dateTime={item.createdAt}>{journalTime(item.createdAt)}</time>
        </span>
      </span>
    </button>
  );
}

function targetOf(item: ApiActivityItem, parts?: ActivityContextParts) {
  const id = item.entityId;
  if (id) {
    if (item.entity === "buyout") return { label: "Открыть выкуп", go: () => navigate({ route: "rassrochki", buyoutDealId: id }) };
    if (item.entity === "debtor") return { label: "Открыть дело", go: () => navigate({ route: "debtors", debtorId: id }) };
    if (item.entity === "scooter") return { label: "Открыть скутер", go: () => navigate({ route: "fleet", scooterId: id }) };
    if (item.entity === "client") return { label: "Открыть клиента", go: () => navigate({ route: "clients", clientId: id }) };
  }
  const rentalId = item.entity === "rental" ? id : parts?.rental?.id;
  if (rentalId) return { label: "Открыть аренду", go: () => navigate({ route: "rentals", rentalId }) };
}

function detailTitle(item: ApiActivityItem) {
  const title = journalLine(item).title;
  if (title.length < 45 && title !== item.summary) return title;
  return ({rental:"Аренда", client:"Клиент", debtor:"Дело должника", scooter:"Скутер", buyout:"Выкуп"} as Record<string,string>)[item.entity] || "Запись журнала";
}

function Details({ entry, parts, onExit }: { entry: JournalEntry; parts?: ActivityContextParts; onExit: () => void }) {
  const { item, request } = entry;
  const line = journalLine(item);
  const view = formatActivitySummary(item);
  const target = targetOf(item, parts);
  const approval = item.entity === "approval";
  const subject = item.summary.replace(/^[^:]+:\s*/, "");
  const actor = (event: ApiActivityItem) => (
    <span className="text-[13px] text-muted">{event.userName} · {journalTime(event.createdAt)}</span>
  );
  return (
    <>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-3 [overflow-wrap:anywhere]">
        <div className={labelClass}>{displayDate(journalDay(item.createdAt))}</div>
        {approval ? <>
          <div className="mb-5 mt-1 text-[17px] font-bold">{subject}</div>
          <ol>
            {request && <li className="flex gap-3 pb-4">
              <KeyRound size={20} className="mt-0.5 shrink-0 text-blue-600" />
              <div><p className="font-semibold">Запрос директору</p>{actor(request)}</div>
            </li>}
            <li className="flex gap-3">
              <line.icon size={20} className={cn("mt-0.5 shrink-0 rounded-full", EVENT_TONE_CLASS[line.tone])} />
              <div><p className="font-semibold">{line.title}</p>{actor(item)}</div>
            </li>
          </ol>
        </> : <>
          <div className="mb-3 mt-1 text-sm text-ink-2">{actor(item)}</div>
          {parts?.client && <p className="mb-2 font-semibold">{parts.client.name}</p>}
          {view.parkingFacts ? <>
            {view.buyoutDiscount && <div className="mb-2">
              <div className="font-display text-[30px] font-extrabold tabular-nums text-green-ink">{line.amount?.text}</div>
              <p className="text-sm font-semibold">Выкуп {numberOf(item.entityId!)} · по договорённости</p>
            </div>}
            <ParkingFacts facts={view.buyoutDiscount ? view.parkingFacts.filter(f=>f.label!=="Принято") : view.parkingFacts} />
          </> : <div className="space-y-2 text-[15px] leading-relaxed">
            <p>{item.summary}</p>
            {view.extras.filter(t => t && !item.summary.includes(t)).map((t,i) => <p key={i} className="text-sm text-ink-2">{t}</p>)}
          </div>}
        </>}
      </div>
      {target && <div className="px-5 pt-2"><button type="button" className={confirmClass}
        onClick={() => { onExit(); target.go(); }}>{target.label}</button></div>}
    </>
  );
}

function Choices({ label, options, value, choose }: {
  label: string; options: Option[]; value?: string; choose: (v: string) => void;
}) {
  return (
    <fieldset className="mb-5">
      <legend className="mb-2 text-sm font-bold">{label}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {options.map(o => {
          const selected = (value || "") === o.key;
          return <button type="button" key={o.key} aria-pressed={selected} onClick={() => choose(o.key)}
            className={cn("flex min-h-11 items-center justify-between gap-1 rounded-xl px-3 py-2 text-left text-[13px] font-semibold",
              selected ? selectedClass : "bg-surface-soft text-ink-2")}>
            {o.label}{selected && <Check size={16} aria-hidden className="shrink-0"/>}
          </button>;
        })}
      </div>
    </fieldset>
  );
}

function Filters({ categories, roles, value, apply }: Pick<Props, "categories"|"roles"> & {
  value: ActivityFilters; apply: (next: ActivityFilters) => void;
}) {
  const [draft, setDraft] = useState(value);
  return <>
    <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pt-1">
      <Choices label="Действие" options={categories} value={draft.category} choose={category => setDraft({ ...draft, category: category || undefined })} />
      <Choices label="Исполнитель" options={roles} value={draft.role} choose={role => setDraft({ ...draft, role: role || undefined })} />
    </div>
    <div className="flex items-center gap-3 border-t border-border px-5 pt-3">
      <button type="button" className="h-12 px-2 font-semibold text-blue-700" onClick={()=>setDraft({ ...value, role: undefined, category: undefined })}>Сбросить</button>
      <button type="button" className={confirmClass} onClick={()=>apply(draft)}>Применить</button>
    </div>
  </>;
}

function Dates({ value, apply }: { value: ActivityFilters; apply: (v: ActivityFilters) => void }) {
  const [range, setRange] = useState({ from: value.from ?? "", to: value.to ?? "" });
  return <>
    <div className="min-h-0 overflow-y-auto overscroll-contain pb-2">
      <InlineRangeCalendar ariaLabel="Выбор периода журнала" from={range.from || null} to={range.to || null} onChange={setRange} />
    </div>
    <div className="px-5 pt-2">
      <button type="button" disabled={!range.from || !range.to} className={confirmClass} onClick={() => apply({ ...value, ...range })}>
        {range.from && range.to ? "Показать " + displayDate(range.from,true) + (range.from !== range.to ? " – " + displayDate(range.to,true) : "") : "Выберите даты"}
      </button>
    </div>
  </>;
}

function Sheet({ title, children, dismiss }: { title: string; children: ReactNode; dismiss: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titleRef.current?.focus({preventScroll:true}); }, []);
  return (
    <MobileBottomSheet z={165} onClose={dismiss} panelClassName="flex max-h-[94dvh] flex-col !max-w-[550px] overflow-hidden">
      {({close}) => <>
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2">
          <h2 ref={titleRef} tabIndex={-1} className="text-xl font-display font-extrabold outline-none">{title}</h2>
          <button type="button" className={iconClass} onClick={close} aria-label="Закрыть панель"><X size={21}/></button>
        </div>
        {children}
      </>}
    </MobileBottomSheet>
  );
}

export function MobileJournal({ onClose, categories, roles, resolveContext }: Props) {
  const [subject,setSubject] = useState<JournalSubject>();
  const [filters,setFilters] = useState<ActivityFilters>({});
  const [panel,setPanel] = useState<Panel | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const today = journalDay();
  const yesterday = recentDays(2).from;
  const list = useInfiniteQuery({
    queryKey: [...activityKeys.all, "mobile-journal", filters],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchActivityPage(pageSize, pageParam, filters),
    getNextPageParam: (last, _all, offset) =>
      last.items.length > 0 && offset + last.items.length < last.total ? offset + last.items.length : undefined,
  });
  const sections = useMemo(() => journalSections(list.data?.pages.flatMap(p => p.items) ?? []), [list.data]);
  const count = list.data?.pages[0]?.total;
  const active = [categories.find(c=>c.key === filters.category),roles.find(r=>r.key === filters.role)];
  const n = active.filter(Boolean).length;
  const custom = !!filters.from && !periods.some(([days]) => days && recentDays(days).from === filters.from && today === filters.to);

  useEffect(() => {
    const opener = document.activeElement;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    heading.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = original;
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  const open = (next: Panel) => {
    previous.current = document.activeElement as HTMLElement | null;
    setPanel(next);
  };
  const dismiss = () => {
    setPanel(null);
    requestAnimationFrame(() => (previous.current?.isConnected ? previous.current : back.current)?.focus({ preventScroll: true }));
  };
  const apply = (next: ActivityFilters) => {
    scroll.current?.scrollTo(0,0);
    setFilters(next);
    if (!next.subject) setSubject(undefined);
    if (panel) dismiss();
  };
  const dates = filters.from && filters.to && (displayDate(filters.from,true) +
    (filters.to !== filters.from ? " – " + displayDate(filters.to,true) : ""));

  return createPortal(
    <div className="fixed inset-0 z-[160] flex flex-col bg-surface-soft text-ink" role="dialog" aria-modal aria-label="Журнал действий"
      onKeyDown={e => {
        if (e.key === "Escape") { e.stopPropagation(); panel ? dismiss() : onClose(); }
        if (e.key !== "Tab") return;
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),[tabindex='0']"))
          .filter(b => !b.closest("[inert]") && b.getBoundingClientRect().width);
        const first = buttons[0], last = buttons.at(-1);
        if (first && last && document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault(); (e.shiftKey ? last : first).focus();
        }
      }}>
      <div ref={node=>{ if (node) node.inert = !!panel; }} className="flex min-h-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-border bg-surface pt-[env(safe-area-inset-top)]">
          <div className="mx-auto max-w-[740px] px-4 pb-3">
            <div className="flex h-[60px] items-center gap-2">
              <button ref={back} type="button" aria-label="Закрыть журнал" onClick={onClose} className={cn(iconClass,"-ml-3")}><ChevronLeft size={25}/></button>
              <h1 ref={heading} tabIndex={-1} className="outline-none font-display text-[22px] font-extrabold tracking-tight">Журнал</h1>
              <span className="text-sm font-semibold tabular-nums text-muted" aria-live="polite">{count?.toLocaleString("ru-RU")}</span>
              <div className="ml-auto flex items-center gap-2 max-[359px]:gap-0">
                <SubjectButton onSelect={value=>{
                  apply({subject:value.kind,subjectId:value.id});
                  setSubject(value);
                }} />
              <button type="button" onClick={()=>open("filters")} aria-label="Фильтры"
                className="ml-auto flex h-11 items-center gap-2 text-sm font-bold text-blue-700">
                <SlidersHorizontal size={18}/><span className="max-[359px]:hidden">Фильтры</span>{n ? <span className="grid size-5 place-items-center rounded-full bg-blue-50 text-xs">{n}</span> : null}
              </button>
              </div>
            </div>
            <div className="flex gap-2">
              <div role="group" aria-label="Период" className="flex flex-1 rounded-2xl bg-surface-soft p-1">
                {periods.map(([days,label])=>{
                  const current = days ? recentDays(days).from === filters.from && today === filters.to : !filters.from;
                  return <button type="button" key={days} aria-pressed={current}
                    className={cn("h-10 flex-1 whitespace-nowrap rounded-xl px-1 text-[13px] font-semibold transition-colors max-[359px]:text-xs",
                      current ? "bg-surface text-blue-700 shadow-sm" : "text-muted")}
                    onClick={()=>apply({ ...filters, ...(days ? recentDays(days) : {from:undefined,to:undefined}) })}>{label}</button>;
                })}
              </div>
              <button className={cn("grid w-12 place-items-center rounded-2xl",custom ? selectedClass : "bg-surface-soft text-ink-2")}
                aria-label="Выбрать даты" aria-pressed={custom} type="button" onClick={()=>open("dates")}><CalendarDays size={20}/></button>
            </div>
            {subject && <ChosenSubject value={subject} clear={()=>apply({...filters,subject:undefined,subjectId:undefined})} />}
            {(n>0 || custom) && <div className="mt-1 flex flex-wrap items-center gap-x-3">
              {[active[0]?.label,active[1]?.label,custom && dates].map((label,i)=>label &&
                <button type="button" key={i} aria-label={"Убрать фильтр "+label} onClick={()=>apply({ ...filters,
                  ...(i===0?{category:undefined}:i===1?{role:undefined}:{from:undefined,to:undefined}) })}
                  className="flex min-h-10 items-center gap-1 text-[13px] font-semibold text-blue-700">{label}<X size={15}/></button>)}
            </div>}
          </div>
        </header>
        <div ref={scroll} data-journal-list className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(24px,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-[740px] px-3">
            {sections.map(({ date,entries }) => (
              <section key={date}>
                <h2 className="flex items-baseline gap-2 px-2 pb-2 pt-5 font-display text-[17px] font-bold">
                  {date === today || date === yesterday ?
                    <>{date === today?"Сегодня":"Вчера"}<span className="text-[13px] font-medium text-muted">{displayDate(date)}</span></> :
                    displayDate(date)}
                </h2>
                <div className="overflow-hidden rounded-[22px] bg-surface px-3.5 [&>button:last-child>span]:border-0">
                  {entries.map(entry=><ActionRow key={entry.item.id} entry={entry} subjectFilter={subject} parts={resolveContext(entry.item)} open={()=>open(entry)} />)}
                </div>
              </section>
            ))}
            {list.isLoading ? <div className="pt-12 text-center text-muted">Загрузка…</div> :
              list.isError ? <button className="my-4 min-h-12 w-full font-bold text-blue-700" type="button"
                onClick={()=>void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch())}>Не удалось загрузить. Повторить</button> :
              !sections.length ? <div className="py-16 text-center">
                <p className="text-lg font-bold">{subject && !filters.from && !n ? "Связанных записей нет" : "Нет записей по выбранным условиям"}</p>
                {subject && (filters.from || n>0) && <button className="block h-12 w-full font-bold text-blue-700" type="button" onClick={()=>apply({subject:subject.kind,subjectId:subject.id})}>Вся история</button>}
                <button type="button" className="mt-3 h-12 px-4 font-bold text-blue-700" onClick={()=>apply({})}>Показать все действия</button>
              </div> : list.hasNextPage && <button type="button" className="mt-3 min-h-12 w-full rounded-2xl bg-surface font-bold text-blue-700"
                disabled={list.isFetchingNextPage} onClick={()=>void list.fetchNextPage()}>{list.isFetchingNextPage?"Загрузка…":"Показать ещё"}</button>}
          </div>
        </div>
      </div>
      {panel && <Sheet dismiss={dismiss} title={panel==="filters"?"Фильтры":panel==="dates"?"Период":panel.item.entity==="approval"?"Согласование":detailTitle(panel.item)}>
        {panel==="filters"?<Filters categories={categories} roles={roles} value={filters} apply={apply}/> :
          panel==="dates"?<Dates value={filters} apply={apply}/> :
            <Details entry={panel} parts={resolveContext(panel.item)} onExit={onClose}/>}
      </Sheet>}
    </div>,
    document.body,
  );
}
