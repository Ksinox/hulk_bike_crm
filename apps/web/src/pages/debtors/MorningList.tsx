import { useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Clock3,
  CheckCheck,
  Phone,
  PhoneCall,
  Wallet,
  Search,
  X,
  CalendarCheck2,
} from "lucide-react";
import { day, missedLabel, money, type Account } from "./account";
import { sections, type Task, type View, type morning } from "./morning";
import { PromiseStatus } from "./PromiseStatus";
import "./morning.css";

const filters = [
  ["calls", "Позвонить", PhoneCall],
  ["promises", "Обещали", Wallet],
  ["overdue", "Просрочка", Clock3],
] as const;
const names = {
  plan: "План на сегодня",
  calls: "Кому звонить",
  promises: "Обещали сегодня",
  overdue: "С просрочкой",
  done: "Разобрано сегодня",
};

function TaskRow({ row, view, select, log }: { row: Task; view: View; select: () => void; log: () => void }) {
  const { a, caption, sum, late, calls, section, callable } = row;
  const showPhone = calls && view !== "done" && section !== "later";
  const progress = a.promise && (a.promise.missed || a.promise.paid > 0) ? a.promise : null;
  const agreement =
    section === "due" ? "Взнос " + money(sum) : section === "agree" ? "Уточнить срок" : row.detail;
  const amountLate = caption === "Просрочено";
  let detail = row.detail;
  if (section === "promised") {
    detail =
      view === "overdue"
        ? "Обещал сегодня " + money(a.promise!.amount)
        : late
          ? "Просрочено " + money(a.overdue)
          : "Без просрочки";
  } else if (section === "missing") detail = "Нет телефона · " + detail;
  else if (section === "review" && view !== "plan") detail = "К юристу · " + detail;
  return (
    <div className="mq-item" data-section={section} data-late={late || undefined}>
      <button
        className="mq-client"
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          select();
        }}
      >
        <span className="mq-person">
          <span className="mq-face" aria-hidden>
            {a.name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((s) => s[0])
              .join("")}
          </span>
          <span>
            <b>{a.name}</b>
            <small>{callable ? a.phone : "Нет телефона"}</small>
          </span>
        </span>
        <span className="mq-action">
          <span className="mq-summary">
            {progress ? (
              <PromiseStatus promise={progress} amountShown={sum === progress.amount} />
            ) : (
              <>
                {row.at > 0 && <Clock3 size={15} />}
                <span className="mq-full">{agreement}</span>
                <span
                  className={
                    "mq-mini" + (late && section === "promised" && view !== "overdue" ? " mq-red" : "")
                  }
                >
                  {detail}
                </span>
              </>
            )}
            {a.promises.missed > 0 && <span className="db-missed">{missedLabel(a.promises.missed)}</span>}
          </span>
        </span>
        <span className={"mq-age mq-full" + (late ? " mq-red" : "")}>
          {late ? (
            <>
              <b>{row.lateDays} дн.</b>
              {a.overdue !== a.total && <small>{money(a.overdue)}</small>}
            </>
          ) : (
            <span aria-label="Без просрочки">—</span>
          )}
        </span>
        <span className={"mq-value mq-mini" + (amountLate ? " mq-red" : "")}>
          <b>{money(sum)}</b>
          <small>{progress && !amountLate ? "Осталось" : caption}</small>
        </span>
        <span className="mq-total">{money(a.total)}</span>
        <ChevronRight className="mq-arrow" size={17} />
      </button>
      {showPhone && (
        <div className="mq-contact">
          <a
            href={"tel:" + a.phone!.replace(/[^+\d]/g, "")}
            aria-label={"Позвонить · " + a.name}
            title={"Позвонить " + a.phone}
          >
            <Phone size={18} />
          </a>
          <button onClick={log} aria-label={"Итог звонка · " + a.name}>
            Итог звонка
          </button>
        </div>
      )}
    </div>
  );
}
type Props = {
  groups: ReturnType<typeof morning>;
  view: View;
  setView: (v: View) => void;
  rows: Task[];
  query: string;
  search: (q: string) => void;
  select: (a: Account) => void;
  log: (a: Account) => void;
  all: () => void;
};
export function MorningList({ groups, view, setView, rows, query, search, select, log, all }: Props) {
  const [searchOpen, setOpen] = useState(false);
  const title = new Date(day()).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Moscow",
  });
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.section, (counts.get(row.section) ?? 0) + 1);
  const sectionName = (r: Task) => sections[r.section];
  return (
    <section className="mq" aria-label="План на сегодня">
      <div className="mq-top">
        <h2>
          {names[view]} <span>{title}</span>
        </h2>
        <div className="mq-tools">
          <button
            className="mq-search"
            aria-label="Найти в плане"
            aria-pressed={searchOpen}
            onClick={() => {
              setOpen(!searchOpen);
              search("");
            }}
          >
            {searchOpen ? <X size={18} /> : <Search size={18} />}
          </button>
          {view === "plan" ? (
            <button className="mq-done" onClick={() => setView("done")}>
              <CheckCheck size={18} />
              Разобрано {groups.done.length}
            </button>
          ) : (
            <button className="mq-reset" onClick={() => setView("plan")}>
              <ArrowLeft size={16} />
              Весь план
            </button>
          )}
        </div>
      </div>
      {(searchOpen || query) && (
        <input
          autoFocus
          type="search"
          aria-label="Поиск по плану"
          placeholder="Клиент, телефон или дело"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              search("");
              setOpen(false);
            }
          }}
        />
      )}
      <div className="mq-filters" role="group" aria-label="Быстрые фильтры">
        {filters.map(([id, label, Icon]) => (
          <button
            key={id}
            data-view={id}
            data-alert={(id === "overdue" && groups.overdue.length > 0) || undefined}
            aria-pressed={view === id}
            onClick={() => setView(view === id ? "plan" : id)}
          >
            <span>
              <Icon size={20} />
            </span>
            <b>{groups[id].length}</b>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="mq-board">
        <div className="mq-head" aria-hidden="true">
          <span>Клиент</span>
          <span>Срок и действие</span>
          <span className="mq-full">Просрочка</span>
          <span className="mq-mini">Сумма</span>
          <span className="mq-full">Общий долг</span>
        </div>
        {rows.map((r, i) => (
          <div key={r.a.key}>
            {view !== "promises" && view !== "done" && rows[i - 1]?.section !== r.section && (
              <h3>
                {sectionName(r)} <span>{counts.get(r.section)}</span>
              </h3>
            )}
            <TaskRow row={r} view={view} select={() => select(r.a)} log={() => log(r.a)} />
          </div>
        ))}
        {!rows.length && (
          <div className="db-empty">
            <CalendarCheck2 size={26} />
            {query
              ? "В этом списке ничего не найдено"
              : {
                  plan: "На сегодня всё разобрано",
                  calls: "На сегодня звонков нет",
                  promises: "На сегодня обещаний нет",
                  overdue: "Нет просроченных взносов",
                  done: "Пока нет разобранных дел",
                }[view]}
            <button onClick={query ? () => search("") : view !== "plan" ? () => setView("plan") : all}>
              {query ? "Очистить поиск" : view !== "plan" ? "Весь план" : "Все дела"}{" "}
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
