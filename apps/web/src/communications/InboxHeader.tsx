import { useLayoutEffect, useRef, useState } from "react";
import {
  Check,
  ListFilter,
  MessagesSquare,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { channels, label, type Account, type Channel } from "./data";

import { ChannelFilter } from "./ChannelFilter";
const filters: Record<string, string> = {
  all: "Все диалоги",
  unread: "Непрочитанные",
  waiting: "Ждут ответа",
  star: "Избранные",
  mine: "Мои",
  free: "Без ответственного",
  archive: "Архив",
};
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
  const providers = Object.keys(channels) as Channel[];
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
            <button
              title="Все аккаунты"
              aria-label={"Все аккаунты, непрочитанных сообщений " + total}
              aria-pressed={!account}
              onClick={() => choose("")}
            >
              <span className="im-orb">
                <MessagesSquare />
                {total > 0 && <strong>{total > 99 ? "99+" : total}</strong>}
              </span>
              <span>Все</span>
            </button>
            {providers.map((provider) => {
              const profiles = accounts
                .filter((a) => a.provider === provider)
                .sort((a, b) => label(a).localeCompare(label(b), "ru"));
              return profiles.length ? (
                <ChannelFilter
                  key={provider}
                  provider={provider}
                  profiles={profiles}
                  account={account}
                  choose={choose}
                />
              ) : null;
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
