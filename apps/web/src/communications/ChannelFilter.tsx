import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import {
  Avatar,
  label,
  Source,
  channels,
  type Account,
  type Channel,
} from "./data";

export function ChannelFilter({
  provider,
  profiles,
  account,
  choose,
}: {
  provider: Channel;
  profiles: Account[];
  account: string;
  choose: (id: string) => void;
}) {
  const selected = profiles.find((a) => a.id === account);
  const unread = profiles.reduce((sum, a) => sum + a.unread, 0);
  const count = selected?.unread ?? unread;
  const multiple = profiles.length > 1;
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const start = useRef<{ x: number; y: number }>();
  const suppress = useRef(false);
  const name = selected && multiple ? label(selected) : channels[provider];
  const title =
    selected && multiple
      ? channels[provider] + " · " + name
      : channels[provider];
  function cancel() {
    window.clearTimeout(timer.current);
    start.current = undefined;
  }
  function show() {
    cancel();
    setOpen(true);
  }
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      window.removeEventListener("blur", cancel);
    };
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    const el = menu.current,
      button = trigger.current;
    if (!el || !button || !multiple) {
      setOpen(false);
      return;
    }
    function place() {
      if (!el || !button) return;
      const bounds = button.getBoundingClientRect();
      const parent = button.closest(".im-switcher")!.getBoundingClientRect();
      const center = bounds.left + bounds.width / 2 - parent.left;
      const left = Math.max(
        8,
        Math.min(
          center - el.offsetWidth / 2,
          parent.width - el.offsetWidth - 8,
        ),
      );
      el.style.left = left + "px";
      el.style.transformOrigin = center - left + "px top";
    }
    function outside(e: Event) {
      if (
        e.target instanceof Node &&
        !button?.contains(e.target) &&
        !el?.contains(e.target)
      )
        setOpen(false);
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(button);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    const rail = button.parentElement!;
    rail.addEventListener("scroll", place);
    const option =
      el.querySelector<HTMLButtonElement>("[aria-checked=true]") ??
      el.querySelector("button");
    option?.focus({ preventScroll: true });
    if (option) el.scrollTop = option.offsetTop - el.clientHeight / 2;
    return () => {
      observer.disconnect();
      rail.removeEventListener("scroll", place);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open, multiple]);
  return (
    <>
      <button
        ref={trigger}
        className={"im-channel im-" + provider}
        title={title + (multiple ? " — удерживайте для выбора профиля" : "")}
        aria-label={title + ", непрочитанных сообщений " + count}
        aria-pressed={account === provider || !!selected}
        aria-haspopup={multiple ? "menu" : undefined}
        aria-expanded={multiple ? open : undefined}
        aria-controls={multiple ? id : undefined}
        onPointerDown={(e) => {
          cancel();
          suppress.current = false;
          if (!multiple || e.button !== 0 || !e.isPrimary) return;
          start.current = { x: e.clientX, y: e.clientY };
          timer.current = window.setTimeout(() => {
            suppress.current = true;
            show();
          }, 420);
        }}
        onPointerMove={(e) => {
          const point = start.current;
          if (
            point &&
            Math.hypot(e.clientX - point.x, e.clientY - point.y) > 10
          ) {
            cancel();
            suppress.current = true;
          }
        }}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onPointerUp={cancel}
        onContextMenu={(e) => {
          if (!multiple) return;
          e.preventDefault();
          suppress.current = true;
          show();
        }}
        onKeyDown={(e) => {
          if (
            multiple &&
            (e.key === "ArrowDown" ||
              e.key === "ContextMenu" ||
              (e.key === "F10" && e.shiftKey))
          ) {
            e.preventDefault();
            e.stopPropagation();
            show();
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            close();
          }
        }}
        onClick={(e) => {
          if (suppress.current && e.detail !== 0) {
            suppress.current = false;
            return;
          }
          setOpen(false);
          choose(provider);
        }}
      >
        <span className="im-orb">
          {selected && multiple && <Avatar name={name} url={selected.avatar} />}
          <Source provider={provider} />
          {count > 0 && <strong>{count > 99 ? "99+" : count}</strong>}
        </span>
        <span>{name}</span>
      </button>
      {multiple && (
        <div
          ref={menu}
          className="im-menu im-profiles"
          id={id}
          role="menu"
          aria-label={"Профили " + channels[provider]}
          data-open={open}
          aria-hidden={!open}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") {
              e.preventDefault();
              close();
              return;
            }
            const options = Array.from(
              e.currentTarget.querySelectorAll("button"),
            );
            const i = options.indexOf(e.target as HTMLButtonElement),
              n = options.length;
            const next = (
              {
                ArrowUp: (i + n - 1) % n,
                ArrowDown: (i + 1) % n,
                Home: 0,
                End: n - 1,
              } as Record<string, number>
            )[e.key];
            if (next !== undefined) {
              e.preventDefault();
              options[next]?.focus();
            }
          }}
        >
          {[null, ...profiles].map((a) => {
            const key = a?.id ?? provider,
              checked = a ? selected?.id === a.id : !selected;
            return (
              <button
                key={key}
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={-1}
                onClick={() => {
                  choose(key);
                  close();
                }}
              >
                {a ? (
                  <Avatar name={label(a)} url={a.avatar} />
                ) : (
                  <Source provider={provider} />
                )}
                <span>{a ? label(a) : "Все профили"}</span>
                <small>{(a?.unread ?? unread) || ""}</small>
                {checked ? <Check /> : <i />}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
