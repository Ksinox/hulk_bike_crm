import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { MessagesSquare, Plus, Search, Settings2, Star } from "lucide-react";
import {
  Avatar,
  clock,
  date,
  label,
  Notice,
  Source,
  fresh,
  prefix,
  root,
  useDelay,
  useSummary,
  type Host,
  type Thread,
} from "./data";
import { Accounts } from "./Accounts";
import { Conversation } from "./Conversation";
import "./inbox.css";
const filters = {
  all: "Все диалоги",
  unread: "Непрочитанные",
  mine: "Мои",
  free: "Без ответственного",
  waiting: "Ждут ответа",
  star: "Избранные",
  archive: "Архив",
};
const rowHeight = 94;
export function Inbox({ host: h }: { host: Host }) {
  const saved = "im:" + h.user + ":";
  const get = (k: string) => sessionStorage.getItem(saved + k) || "";
  function state(k: string, v: string) {
    sessionStorage.setItem(saved + k, v);
  }
  const summary = useSummary(h),
    data = summary.data;
  const [account, setAccount] = useState(get("account")),
    [filter, setFilter] = useState(get("filter") || "all"),
    [q, setQ] = useState(get("q"));
  const query = useDelay(q);
  const [top, scroll] = useState(+get("top")),
    [height, size] = useState(1000);
  const [id, select] = useState(get("id")),
    [settings, manage] = useState(false),
    [info, show] = useState(false);
  const [online, status] = useState(navigator.onLine);
  const list = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLDivElement>(null),
    focus = useRef(""),
    last = useRef(""),
    ghost = useRef<HTMLElement>();
  const [ready, setReady] = useState("");
  const [origin, remember] = useState<DOMRect>();
  const path =
    root +
    "threads?" +
    new URLSearchParams({ filter, q: query, ...(account ? { account } : {}) });
  const lookup = useInfiniteQuery({
    queryKey: [...prefix(h), path],
    enabled: !!data?.accounts.length && h.enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => h.get<Thread[]>(path + "&offset=" + pageParam),
    getNextPageParam: (p, pages) =>
      p.length === 60 ? pages.length * 60 : undefined,
    retry: false,
    refetchInterval: 30000,
  });
  const items = Array.from(
    new Map(lookup.data?.pages.flat().map((t) => [t.id, t])).values(),
  );
  const start = Math.max(0, Math.floor(top / rowHeight) - 4);
  const end = Math.min(items.length, Math.ceil((top + height) / rowHeight) + 4);
  const row = (id: string) =>
    list.current?.querySelector<HTMLButtonElement>('[data-key="' + id + '"]');
  const rect = (id: string) => {
    const el = row(id)?.querySelector(".im-avatar"),
      r = el?.getBoundingClientRect(),
      area = list.current?.getBoundingClientRect();
    return r && area && r.top >= area.top && r.bottom <= area.bottom
      ? r
      : undefined;
  };
  const setThread = (next: string) => {
    if (!next) {
      focus.current = id;
      last.current = id;
      remember(
        frame.current
          ?.querySelector(".im-name .im-avatar")
          ?.getBoundingClientRect(),
      );
    } else {
      remember(rect(next));
      last.current = "";
    }
    setReady("");
    select(next);
    state("id", next);
    show(false);
  };
  function open(next: string) {
    if (!id) history.pushState({ im: "thread" }, "");
    setThread(next);
  }
  function back() {
    if (history.state?.im === "thread") history.back();
    else setThread("");
  }
  function toggle() {
    if (innerWidth < 1200) {
      if (info && history.state?.im === "context") {
        history.back();
        return;
      }
      if (!info) history.pushState({ im: "context" }, "");
    }
    show(!info);
  }
  function reset() {
    scroll(0);
    state("top", "0");
    if (list.current) list.current.scrollTop = 0;
  }
  useEffect(() => {
    const change = () => status(navigator.onLine);
    const pop = () => {
      if (settings) manage(false);
      else if (info && innerWidth < 1200) show(false);
      else setThread("");
    };
    const jump = () => setThread(get("id"));
    const resize = () => {
      const v = visualViewport;
      if (frame.current && v)
        frame.current.style.setProperty("--im-height", v.height + "px");
    };
    resize();
    window.addEventListener("popstate", pop);
    window.addEventListener("im-open", jump);
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    visualViewport?.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("popstate", pop);
      window.removeEventListener("im-open", jump);
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
      visualViewport?.removeEventListener("resize", resize);
    };
  });
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (items.length) el.scrollTop = +get("top");
    const observer = new ResizeObserver(() => {
      if (el.clientHeight) size(el.clientHeight);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [!!items.length, settings, !!data, id]);
  useLayoutEffect(() => {
    if (!id && focus.current) {
      row(focus.current)?.focus({ preventScroll: true });
      focus.current = "";
    }
    if (
      !origin ||
      !origin.width ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const target = id
      ? frame.current?.querySelector<HTMLElement>(".im-name .im-avatar")
      : row(last.current)?.querySelector<HTMLElement>(".im-avatar");
    if (!target || (id && ready !== id) || (!id && !rect(last.current))) return;
    const dest = target.getBoundingClientRect();
    if (!dest.width) return;
    const from = ghost.current?.getBoundingClientRect() ?? origin;
    ghost.current?.remove();
    const el = target.cloneNode(true) as HTMLElement;
    Object.assign(el.style, {
      position: "fixed",
      margin: 0,
      left: dest.left + "px",
      top: dest.top + "px",
      zIndex: 50,
      pointerEvents: "none",
    });
    frame.current?.append(el);
    ghost.current = el;
    const anim = el.animate(
      [
        {
          transform: `translate(${from.left - dest.left}px,${from.top - dest.top}px)`,
        },
        { transform: "translate(0,0)" },
      ],
      { duration: 140, easing: "ease-out" },
    );
    target.style.visibility = "hidden";
    anim.onfinish = () => {
      el.remove();
      target.style.visibility = "";
      if (ghost.current === el) ghost.current = undefined;
    };
    return () => {
      target.style.visibility = "";
    };
  }, [id, origin, ready]);
  useEffect(() => {
    if (lookup.hasNextPage && !lookup.isFetching && end >= items.length - 2)
      void lookup.fetchNextPage();
  }, [end, items.length, lookup.hasNextPage, lookup.isFetching]);
  if (!h.enabled)
    return (
      <div className="im-center">
        Нет доступа к переписке. Обратитесь к директору.
      </div>
    );
  if (summary.error)
    return (
      <Notice error={summary.error} retry={() => void summary.refetch()} />
    );
  if (!data) return <div className="im-center">Загружаем аккаунты…</div>;
  const accounts = data.accounts.filter((a) => a.enabled);
  const setup = () => {
    history.pushState({ im: "settings" }, "");
    manage(true);
  };
  return (
    <div
      ref={frame}
      className="im-root"
      data-active={!!id}
      data-info={info}
      data-settings={settings}
    >
      {!online && (
        <div className="im-error" role="status">
          Нет сети. Черновики сохранены.
        </div>
      )}
      {settings ? (
        <Accounts
          data={data}
          host={h}
          back={() =>
            history.state?.im === "settings" ? history.back() : manage(false)
          }
        />
      ) : !accounts.length ? (
        <div className="im-center">
          <MessagesSquare />
          <h2>Сообщения</h2>
          <p>
            {data.manage
              ? "Подключите профиль Авито, чтобы получить диалоги."
              : "Нет доступных аккаунтов. Обратитесь к директору."}
          </p>
          {data.manage && (
            <button className="im-primary" onClick={setup}>
              <Plus />
              Подключить аккаунт
            </button>
          )}
        </div>
      ) : (
        <div className="im-grid">
          <section className="im-list">
            <header>
              <h2>Сообщения</h2>
              {accounts.some((a) => a.test) && (
                <small
                  title="Тестовый источник, ответы не уходят покупателям"
                  className="im-lab"
                >
                  Стенд
                </small>
              )}
              {data.manage && (
                <button aria-label="Аккаунты" title="Аккаунты" onClick={setup}>
                  <Settings2 />
                </button>
              )}
            </header>
            <label className="im-search">
              <Search />
              <input
                type="search"
                maxLength={100}
                placeholder="Поиск по диалогам"
                aria-label="Поиск по диалогам"
                value={q}
                onChange={(e) => {
                  reset();
                  state("q", e.target.value);
                  setQ(e.target.value);
                }}
              />
            </label>
            <div className="im-filters">
              <select
                aria-label="Аккаунт"
                value={account}
                onChange={(e) => {
                  reset();
                  state("account", e.target.value);
                  setAccount(e.target.value);
                }}
              >
                <option value="">Все аккаунты</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {label(a)} · {a.unread}
                  </option>
                ))}
              </select>
              <select
                aria-label="Фильтр"
                value={filter}
                onChange={(e) => {
                  reset();
                  state("filter", e.target.value);
                  setFilter(e.target.value);
                }}
              >
                {Object.entries(filters).map(([v, x]) => (
                  <option key={v} value={v}>
                    {x}
                  </option>
                ))}
              </select>
            </div>
            {accounts
              .filter((a) => a.error || !a.synced)
              .map((a) => (
                <small className="im-error" key={a.id}>
                  {label(a)} · {a.error || "Получаем диалоги…"}
                </small>
              ))}
            {lookup.error && (
              <Notice
                error={lookup.error}
                retry={() => void lookup.refetch()}
              />
            )}
            <div
              className="im-scroll"
              ref={list}
              onScroll={(e) => {
                if (!e.currentTarget.clientHeight || !items.length) return;
                scroll(e.currentTarget.scrollTop);
                state("top", String(e.currentTarget.scrollTop));
              }}
            >
              {!items.length && (
                <p className="im-empty">
                  {lookup.isLoading
                    ? "Загружаем диалоги…"
                    : q
                      ? "Ничего не найдено"
                      : "Здесь пока нет диалогов"}
                </p>
              )}
              <div
                style={{
                  height: items.length * rowHeight,
                  paddingTop: start * rowHeight,
                }}
              >
                {items.slice(start, end).map((t) => {
                  const a = accounts.find((a) => a.id === t.account);
                  if (!a) return null;
                  return (
                    <button
                      key={t.id}
                      data-key={t.id}
                      className="im-row"
                      style={{ height: rowHeight }}
                      aria-current={id === t.id}
                      onClick={() => open(t.id)}
                    >
                      <span className="im-source">
                        <Avatar name={t.name} url={t.avatar} />
                        <Source />
                      </span>
                      <span className="im-text">
                        <span>
                          <b>{t.name}</b>
                          {fresh(t) && <em>Новый</em>}
                          {t.starred && <Star size={14} />}
                          <time>
                            {date(t.updated) === date(String(Date.now()))
                              ? clock(t.updated)
                              : date(t.updated)}
                          </time>
                        </span>
                        <small>
                          {label(a)} · {t.item.title || "Без объявления"}
                        </small>
                        <span className="im-preview">
                          <span>{t.preview || "Нет сообщений"}</span>
                          {!!t.unread && <strong>{t.unread}</strong>}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {lookup.isFetchingNextPage && <small>Загружаем ещё…</small>}
            </div>
          </section>
          {id ? (
            <Conversation
              key={id}
              host={h}
              data={data}
              id={id}
              info={info}
              toggle={toggle}
              ready={setReady}
              back={back}
            />
          ) : (
            <div className="im-center im-hint">
              <MessagesSquare />
              <h2>Переписка</h2>
              <p>Выберите собеседника слева, чтобы прочитать сообщения.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
