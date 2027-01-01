import { useLayoutEffect, useRef, useState } from "react";
import {
  Check,
  ListFilter,
  MessagesSquare,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { Avatar, Source, channels, label, type Account } from "./data";

import { AvitoFilter } from "./AvitoFilter";
const filters: Record<string, string> = {
  all: "Все диалоги",
  unread: "Непрочитанные",
  waiting: "Ждут ответа",
  star: "Избранные",
  mine: "Мои",
  free: "Без ответственного",
  archive: "Архив",
};
const priority = { avito: 0, max: 1, telegram: 2, whatsapp: 3 };
export function InboxHeader({
  accounts,
  account,
  choose,
  filter,
  change,
  q,
  search,
  setup,
}: {
  accounts: Account[];
  account: string;
  choose: (id: string) => void;
  filter: string;
  change: (id: string) => void;
  q: string;
  search: (value: string) => void;
  setup?: () => void;
}) {
  const [finding, find] = useState(!!q);
  const [menu, toggle] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    magnifier = useRef<HTMLButtonElement>(null),
    rail = useRef<HTMLDivElement>(null);
  const options = [
    null,
    ...accounts
      .slice()
      .sort(
        (a, b) =>
          priority[a.provider] - priority[b.provider] ||
          label(a).localeCompare(label(b), "ru"),
      ),
  ];
  const profiles = accounts
    .filter((a) => a.provider === "avito")
    .sort((a, b) => label(a).localeCompare(label(b), "ru"));
  const total = accounts.reduce((v, a) => v + a.unread, 0);
  function closeSearch() {
    find(false);
    search("");
    magnifier.current?.focus();
  }
  function closeMenu() {
    toggle(false);
    trigger.current?.focus();
  }
  useLayoutEffect(() => {
    if (finding) input.current?.focus();
  }, [finding]);
  useLayoutEffect(() => {
    const el = rail.current;
    const active = el?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!el || !active) return;
    const reveal = () => {
      const r = active.getBoundingClientRect(),
        box = el.getBoundingClientRect();
      if (r.left < box.left) el.scrollLeft += r.left - box.left - 4;
      else if (r.right > box.right) el.scrollLeft += r.right - box.right + 4;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(el);
    return () => observer.disconnect();
  }, [account, accounts.length]);
  return (
    <>
      <header
        className="im-top"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (menu) closeMenu();
            else if (finding) closeSearch();
          }
        }}
      >
        {finding ? (
          <input
            ref={input}
            type="search"
            maxLength={100}
            placeholder="Поиск по диалогам"
            aria-label="Поиск по диалогам"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        ) : (
          <h2>Сообщения</h2>
        )}
        <button
          ref={magnifier}
          aria-label={finding ? "Закрыть поиск" : "Поиск"}
          title={finding ? "Закрыть поиск" : "Поиск"}
          onClick={() => (finding ? closeSearch() : find(true))}
        >
          {finding ? <X /> : <Search />}
        </button>
        <div
          className="im-tool im-extras"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
          }}
        >
          <button
            ref={trigger}
            title="Фильтры и аккаунты"
            aria-label="Фильтры и аккаунты"
            aria-expanded={menu}
            onClick={() => toggle(!menu)}
          >
            <ListFilter />
          </button>
          <div className="im-menu" data-open={menu} aria-hidden={!menu}>
            {Object.entries(filters).map(([v, name]) => (
              <button
                tabIndex={menu ? 0 : -1}
                key={v}
                aria-pressed={filter === v}
                onClick={() => {
                  change(v);
                  closeMenu();
                }}
              >
                {name}
                {filter === v && <Check />}
              </button>
            ))}
            {setup && (
              <button
                tabIndex={menu ? 0 : -1}
                aria-label="Аккаунты"
                onClick={() => {
                  closeMenu();
                  setup();
                }}
              >
                <Settings2 />
                Аккаунты
              </button>
            )}
          </div>
        </div>
      </header>
      {accounts.length > 1 && (
        <div className="im-switcher">
          <div
            className="im-rail"
            role="group"
            aria-label="Аккаунты"
            ref={rail}
            onKeyDown={(e) => {
              const buttons = Array.from(
                e.currentTarget.querySelectorAll<HTMLButtonElement>(
                  ":scope > button",
                ),
              );
              const i = buttons.indexOf(e.target as HTMLButtonElement);
              const n = buttons.length;
              const next = (
                {
                  ArrowRight: (i + 1) % n,
                  ArrowLeft: (i + n - 1) % n,
                  Home: 0,
                  End: n - 1,
                } as Record<string, number>
              )[e.key];
              if (next !== undefined) {
                e.preventDefault();
                buttons[next]?.focus();
                buttons[next]?.click();
              }
            }}
          >
            {options.map((a) => {
              if (a?.provider === "avito")
                return a.id === profiles[0]?.id ? (
                  <AvitoFilter
                    key="avito"
                    profiles={profiles}
                    account={account}
                    choose={choose}
                  />
                ) : null;
              const id = a?.id || "",
                count = a ? a.unread : total,
                name = a ? label(a) : "Все",
                title = a
                  ? channels[a.provider] +
                    " · " +
                    name +
                    (a.test ? " · Тест" : "")
                  : "Все аккаунты";
              return (
                <button
                  key={id}
                  title={title}
                  aria-label={title + ", непрочитанных сообщений " + count}
                  aria-pressed={account === id}
                  onClick={() => choose(id)}
                >
                  <span className="im-orb">
                    {!a ? (
                      <MessagesSquare />
                    ) : a.avatar ? (
                      <>
                        <Avatar name={name} url={a.avatar} />
                        <Source provider={a.provider} />
                      </>
                    ) : (
                      <Source provider={a.provider} />
                    )}
                    {count > 0 && <strong>{count > 99 ? "99+" : count}</strong>}
                  </span>
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {filter !== "all" && (
        <button
          className="im-clear"
          aria-label={"Сбросить фильтр «" + filters[filter] + "»"}
          onClick={() => change("all")}
        >
          {filters[filter]}
          <X />
        </button>
      )}
    </>
  );
}
