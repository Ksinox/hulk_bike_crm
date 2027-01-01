import { Fragment, useState, useRef, useLayoutEffect, useEffect } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeft,
  Archive,
  ArchiveRestore,
  Copy,
  Ellipsis,
  ChevronRight,
  Check,
  CheckCheck,
  Clock3,
  ShoppingBag,
  Star,
  X,
} from "lucide-react";
import {
  Avatar,
  clock,
  date,
  label,
  Notice,
  person,
  Source,
  channels,
  fresh,
  prefix,
  root,
  useAction,
  type Detail,
  type Host,
  type Summary,
} from "./data";
import { Listing } from "./Listing";
import { Context } from "./Context";
import { Composer } from "./Composer";
const states: Record<string, string> = {
  queued: "В очереди",
  sending: "Отправляется",
  sent: "Отправлено",
  delivered: "Доставлено",
  read: "Прочитано",
  failed: "Ошибка отправки",
};
export function Conversation({
  host: h,
  id,
  data,
  back,
  info,
  toggle,
  ready,
}: {
  host: Host;
  id: string;
  data: Summary;
  back: () => void;
  info: boolean;
  toggle: () => void;
  ready: (id: string) => void;
}) {
  const [panel, panelType] = useState<"listing" | "crm">("listing");
  const [more, setMore] = useState(false);
  const drawer = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const open = (kind: "listing" | "crm", el: HTMLElement) => {
    setMore(false);
    if (info && panel === kind) {
      toggle();
      return;
    }
    trigger.current = el;
    panelType(kind);
    if (!info) toggle();
  };
  useLayoutEffect(() => {
    const responsive = matchMedia("(max-width:1199px)");
    const update = () => {
      if (threadRef.current)
        threadRef.current.inert = info && responsive.matches;
      if (drawer.current) drawer.current.inert = !info;
    };
    update();
    responsive.addEventListener("change", update);
    if (info)
      drawer.current
        ?.querySelector<HTMLButtonElement>("header button")
        ?.focus({ preventScroll: true });
    else if (trigger.current) trigger.current.focus({ preventScroll: true });
    return () => responsive.removeEventListener("change", update);
  }, [info, panel, !!drawer.current]);
  const path = "threads/" + id;
  const query = useInfiniteQuery({
    queryKey: [...prefix(h), "thread", id],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      h.get<Detail>(root + path + (pageParam ? "?before=" + pageParam : "")),
    getNextPageParam: (last) => {
      const tail = last.messages.at(-1);
      return last.messages.length === 60 || !last.thread.complete
        ? tail?.id
        : undefined;
    },
    retry: false,
    refetchInterval: 30000,
  });
  const detail = query.data?.pages[0],
    t = detail?.thread;
  const account = data.accounts.find((x) => x.id === t?.account);
  useLayoutEffect(() => {
    if (detail) ready(id);
  }, [!!detail, id]);
  const travelling = useRef<HTMLElement>();
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    const source = trigger.current?.querySelector<HTMLImageElement>("img");
    const rail = drawer.current;
    const toPhoto = rail?.querySelector<HTMLImageElement>(".im-gallery img");
    const previous = wasOpen.current;
    wasOpen.current = info;
    if (
      !source ||
      !rail ||
      !toPhoto ||
      panel !== "listing" ||
      previous === info ||
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      source.src !== toPhoto.src
    )
      return;
    const area = rail.parentElement!.getBoundingClientRect();
    const preview = source.getBoundingClientRect();
    const bounds = toPhoto.getBoundingClientRect();
    const frame = rail.getBoundingClientRect();
    if (
      !bounds.width ||
      !preview.width ||
      bounds.top < frame.top ||
      toPhoto.parentElement!.scrollLeft > 5
    )
      return;
    const full = {
      left: area.right - rail.offsetWidth + bounds.left - frame.left,
      top: bounds.top,
      width: bounds.width,
      height: bounds.height,
    };
    const from =
      travelling.current?.getBoundingClientRect() ?? (info ? preview : full);
    const to = info ? full : preview;
    const clone = source.cloneNode(true) as HTMLImageElement;
    const scale = from.width / to.width;
    Object.assign(clone.style, {
      position: "fixed",
      objectFit: "contain",
      width: to.width + "px",
      height: to.height + "px",
      left: to.left + "px",
      top: to.top + "px",
      zIndex: 65,
      pointerEvents: "none",
      transformOrigin: "center",
    });
    travelling.current?.remove();
    travelling.current = clone;
    rail.parentElement!.append(clone);
    toPhoto.style.opacity = "0";
    source.style.opacity = "0";
    const dx = from.left + from.width / 2 - to.left - to.width / 2;
    const dy = from.top + from.height / 2 - to.top - to.height / 2;
    const animation = clone.animate(
      [
        {
          transform:
            "translate(" + dx + "px," + dy + "px) scale(" + scale + ")",
          borderRadius: info ? "12px" : "0px",
        },
        { transform: "none", borderRadius: info ? "0px" : "9px" },
      ],
      { duration: 240, easing: "cubic-bezier(.23,1,.32,1)" },
    );
    animation.onfinish = () => {
      clone.remove();
      if (travelling.current === clone) {
        travelling.current = undefined;
        toPhoto.style.opacity = "";
        source.style.opacity = "";
      }
    };
    return () => {
      source.style.opacity = "";
      toPhoto.style.opacity = "";
    };
  }, [info, panel]);
  const action = useAction(h);
  const read = useAction(h);
  const history = useRef<HTMLDivElement>(null);
  const visible = useRef<{ id: number; top: number }>();
  const anchor = useRef<{ id: number; top: number }>();
  const [away, setAway] = useState(false),
    [count, setCount] = useState(0),
    [photo, view] = useState(""),
    [menu, select] = useState(0);
  const [copy, setCopy] = useState("");
  const last = useRef(0),
    divider = useRef(0),
    stick = useRef(true);
  const storage = "im:scroll:" + h.user + ":" + id;
  const messages = Array.from(
    new Map(
      query.data?.pages.flatMap((p) => p.messages).map((m) => [m.id, m]),
    ).values(),
  ).reverse();
  const latest = messages.at(-1)?.id ?? 0;
  const unread = messages.filter((m) => m.unread);
  const through = Math.max(0, ...unread.map((m) => m.id));
  if (!divider.current && unread[0]) divider.current = unread[0].id;
  const down = () => {
    stick.current = true;
    setAway(false);
    setCount(0);
    const el = history.current;
    if (el) el.scrollTop = el.scrollHeight;
    sessionStorage.removeItem(storage);
  };
  useLayoutEffect(() => {
    const el = history.current;
    if (!el || !latest) return;
    if (anchor.current) {
      const item = el.querySelector('[data-mid="' + anchor.current.id + '"]');
      if (item) {
        el.scrollTop += item.getBoundingClientRect().top - anchor.current.top;
        anchor.current = undefined;
      }
    } else if (!last.current && sessionStorage.getItem(storage)) {
      el.scrollTop = Number(sessionStorage.getItem(storage));
      stick.current = false;
      setAway(true);
    } else if (stick.current) down();
    else if (last.current !== latest) {
      const pin = visible.current;
      const row = pin && el.querySelector('[data-mid="' + pin.id + '"]');
      if (row && pin) el.scrollTop += row.getBoundingClientRect().top - pin.top;
      setCount((n) => n + 1);
    }
    last.current = latest;
  }, [latest, messages.length]);
  useLayoutEffect(() => {
    const el = history.current;
    if (!el) return;
    const resize = new ResizeObserver(() => {
      if (stick.current && el.clientHeight) el.scrollTop = el.scrollHeight;
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [!!detail]);
  useEffect(() => {
    if (
      (info && innerWidth < 1200) ||
      !through ||
      !stick.current ||
      away ||
      document.hidden ||
      photo ||
      !history.current?.clientHeight
    )
      return;
    read.mutate({ path: path + "/read", body: { through } });
  }, [through, away, photo, info]);
  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        if (photo) view("");
        else if (more) setMore(false);
        else if (menu) select(0);
        else if (info) toggle();
        else back();
      }
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  });
  if (query.error || !h.enabled || (detail && !account))
    return (
      <section className="im-center">
        <button onClick={back}>К списку</button>
        <Notice
          error={query.error || new Error("Доступ к аккаунту закрыт")}
          retry={() => void query.refetch()}
        />
      </section>
    );
  if (!t || !account || !detail)
    return (
      <section className="im-center">
        <p>Загружаем историю…</p>
        <button onClick={back}>К списку</button>
      </section>
    );
  const update = (body: unknown) =>
    action.mutate({ path: path + "/change", body });
  async function older() {
    const el = history.current,
      first = messages[0];
    if (!el || !first) return;
    const target = el.querySelector('[data-mid="' + first.id + '"]');
    if (target)
      anchor.current = {
        id: first.id,
        top: target.getBoundingClientRect().top,
      };
    try {
      const tail = query.data!.pages.at(-1)!;
      if (!tail.thread.complete && tail.messages.length < 60) {
        await h.post(root + path + "/older", {});
        await query.refetch();
      } else await query.fetchNextPage();
    } catch {
      setCopy("Не удалось загрузить историю. Попробуйте ещё раз.");
    } finally {
      requestAnimationFrame(() => {
        anchor.current = undefined;
      });
    }
  }
  const changeScroll = () => {
    const el = history.current!;
    const far = el.scrollHeight - el.scrollTop - el.clientHeight > 70;
    stick.current = !far;
    setAway(far);
    if (!el.clientHeight) return;
    if (far) {
      const y = el.getBoundingClientRect().top;
      const row = Array.from(
        el.querySelectorAll<HTMLElement>("[data-mid]"),
      ).find((r) => r.getBoundingClientRect().top >= y);
      if (row)
        visible.current = {
          id: Number(row.dataset.mid),
          top: row.getBoundingClientRect().top,
        };
      sessionStorage.setItem(storage, String(el.scrollTop));
    } else {
      setCount(0);
      sessionStorage.removeItem(storage);
    }
  };
  return (
    <div className="im-workspace" data-open={info}>
      <section className="im-thread" ref={threadRef}>
        <header>
          <button className="im-back" aria-label="К диалогам" onClick={back}>
            <ArrowLeft />
          </button>
          <button
            className="im-name"
            onClick={(e) => open("crm", e.currentTarget)}
            aria-label="О клиенте"
          >
            <Avatar name={t.name} url={t.avatar} />
            <span>
              <b>
                {t.name} {fresh(t) && <em>Новый клиент</em>}
              </b>
              <small>
                <Source provider={account.provider} />{" "}
                {account.provider === "avito" ? (
                  <>
                    <Avatar name={label(account)} url={account.avatar} />
                    <span title={label(account)}>{label(account)}</span>
                  </>
                ) : (
                  <span>
                    {channels[account.provider]}
                    {data.accounts.filter(
                      (a) => a.enabled && a.provider === account.provider,
                    ).length > 1
                      ? " · " + label(account)
                      : ""}
                  </span>
                )}
                {account.test ? " · Тест" : ""}
              </small>
            </span>
          </button>
          <div
            className="im-tool im-extras"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setMore(false);
            }}
          >
            <button
              aria-expanded={more}
              aria-label="Действия с диалогом"
              onClick={() => setMore(!more)}
            >
              <Ellipsis />
            </button>
            <div className="im-menu" data-open={more}>
              <button
                onClick={(e) =>
                  open(
                    "crm",
                    e.currentTarget
                      .closest("header")!
                      .querySelector(".im-name")!,
                  )
                }
              >
                Клиент и сделка
              </button>
              <button
                onClick={() => {
                  update({ starred: !t.starred });
                  setMore(false);
                }}
              >
                <Star />
                {t.starred ? "Убрать из избранного" : "В избранное"}
              </button>
              <button
                onClick={() => {
                  update({ archived: !t.archived });
                  setMore(false);
                }}
              >
                {t.archived ? <ArchiveRestore /> : <Archive />}
                {t.archived ? "Восстановить" : "В архив"}
              </button>
            </div>
          </div>
        </header>
        {account.error && <div className="im-error">{account.error}</div>}
        {action.error && <Notice error={action.error} />}
        {account.provider === "avito" && (
          <button
            className="im-item"
            aria-expanded={info && panel === "listing"}
            onClick={(e) => open("listing", e.currentTarget)}
          >
            {t.item.photo ? (
              <img alt="" src={t.item.photo} referrerPolicy="no-referrer" />
            ) : (
              <ShoppingBag />
            )}
            <span>
              <small>Объявление</small>
              <b>{t.item.title || "Объявление недоступно"}</b>
            </span>
            <b>{t.item.price}</b>
            <ChevronRight />
          </button>
        )}
        <div
          className="im-scroll im-history"
          ref={history}
          onScroll={changeScroll}
          onClick={() => select(0)}
        >
          {query.hasNextPage && (
            <button
              className="im-older"
              disabled={query.isFetching}
              onClick={older}
            >
              {query.isFetching ? "Загружаем…" : "Загрузить предыдущие"}
            </button>
          )}
          {!messages.length && <p>В этом диалоге пока нет сообщений</p>}
          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const split = !prev || date(prev.stamp) !== date(m.stamp);
            const group =
              !split &&
              prev?.kind === m.kind &&
              prev.author === m.author &&
              Number(m.stamp) - Number(prev.stamp) < 300000;
            return (
              <Fragment key={m.id}>
                {split && (
                  <div className="im-date">
                    {date(m.stamp) === date(String(Date.now()))
                      ? "Сегодня"
                      : date(m.stamp)}
                  </div>
                )}
                {divider.current === m.id && (
                  <div className="im-divider">Непрочитанные сообщения</div>
                )}
                <div
                  className="im-bubble"
                  data-mid={m.id}
                  data-kind={m.kind}
                  data-group={group}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    select(m.id);
                  }}
                >
                  {m.kind === "note" && (
                    <b>Заметка · {person(data, m.author)}</b>
                  )}
                  {m.picture && (
                    <button onClick={() => view(m.picture!)}>
                      <img
                        alt="Открыть фото"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        src={m.picture}
                      />
                    </button>
                  )}
                  <p>{m.body}</p>
                  <footer>
                    <button
                      className="im-copy-trigger"
                      aria-label="Действия с сообщением"
                      onClick={(e) => {
                        e.stopPropagation();
                        select(menu === m.id ? 0 : m.id);
                      }}
                    >
                      <Copy size={13} />
                    </button>
                    {m.kind === "out" && (
                      <span
                        title={states[m.state]}
                        aria-label={states[m.state]}
                        data-error={m.state === "failed"}
                        data-state={m.state}
                      >
                        {m.state === "sent" ? (
                          <Check />
                        ) : m.state === "delivered" || m.state === "read" ? (
                          <CheckCheck />
                        ) : m.state === "failed" ? (
                          states[m.state]
                        ) : (
                          <Clock3 />
                        )}
                      </span>
                    )}
                    <time>{clock(m.stamp)}</time>
                  </footer>
                  {m.failure && <small>{m.failure}</small>}
                  {menu === m.id && (
                    <button
                      className="im-copy"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(m.body);
                          setCopy("Скопировано");
                        } catch {
                          setCopy("Выделите текст для копирования");
                        }
                        setTimeout(() => setCopy(""), 1800);
                      }}
                    >
                      Копировать текст
                    </button>
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
        {copy && <small role="status">{copy}</small>}
        {away && (
          <button
            className="im-down"
            aria-label="К последнему сообщению"
            onClick={down}
          >
            <ArrowDown />
            {count > 0 ? "Новые сообщения" : ""}
          </button>
        )}
        <Composer host={h} t={t} account={account} down={down} />
        {photo && (
          <dialog
            className="im-viewer"
            ref={(el) => {
              if (el && !el.open) el.showModal();
            }}
            onClose={() => view("")}
          >
            <button aria-label="Закрыть фото" onClick={() => view("")}>
              <X />
            </button>
            <img src={photo} alt="Фото" referrerPolicy="no-referrer" />
          </dialog>
        )}
      </section>
      <div
        ref={drawer}
        className="im-drawer"
        data-open={info}
        aria-hidden={!info}
        data-origin={panel}
      >
        {panel === "listing" && account.provider === "avito" ? (
          <Listing host={h} t={t} active={info} close={toggle} />
        ) : (
          <Context host={h} data={data} detail={detail} close={toggle} />
        )}
      </div>
    </div>
  );
}
