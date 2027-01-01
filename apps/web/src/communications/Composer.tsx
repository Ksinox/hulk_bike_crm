import { useRef, useState, useEffect, useLayoutEffect } from "react";
import { Smile, Paperclip, Send, StickyNote, Zap, X } from "lucide-react";
import {
  useAction,
  Notice,
  type Account,
  type Host,
  type Thread,
} from "./data";
const snippets = [
  "Здравствуйте! На какие даты нужен скутер?",
  "Подскажите, пожалуйста, на какой срок планируете аренду?",
  "Уточню наличие и вернусь с ответом.",
  "Спасибо за обращение!",
];
export function Composer({
  host: h,
  t,
  account,
  down,
}: {
  host: Host;
  t: Thread;
  account: Account;
  down: () => void;
}) {
  const [note, setNote] = useState(false);
  const key = "inbox:" + h.user + ":" + t.id;
  const [texts, set] = useState(() => [
    sessionStorage.getItem(key + ":out") || "",
    sessionStorage.getItem(key + ":note") || "",
  ]);
  const text = texts[+note]!;
  const action = useAction(h);
  const [error, warn] = useState("");
  const [menu, show] = useState("");
  const [file, attach] = useState<{ name: string; image: string }>();
  const editor = useRef<HTMLTextAreaElement>(null),
    input = useRef<HTMLInputElement>(null),
    box = useRef<HTMLDivElement>(null);
  const draftKey = key + (note ? ":note" : ":out");
  const change = (v: string) => {
    const updated = texts.slice();
    updated[+note] = v;
    set(updated);
    sessionStorage.setItem(key + (note ? ":note" : ":out"), v);
    sessionStorage.removeItem(draftKey + ":id");
  };
  useLayoutEffect(() => {
    const e = editor.current!;
    e.style.height = "auto";
    e.style.height = Math.min(142, e.scrollHeight) + "px";
  }, [text]);
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!box.current?.contains(e.target as Node)) show("");
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  const ready =
    !!(text.trim() || (!note && file)) &&
    !action.isPending &&
    (note || account.capabilities.text) &&
    account.enabled;
  function submit() {
    if (!ready) return;
    show("");
    const nonce =
      sessionStorage.getItem(draftKey + ":id") || crypto.randomUUID();
    sessionStorage.setItem(draftKey + ":id", nonce);
    action.mutate(
      {
        path: "threads/" + t.id + "/messages",
        body: {
          account: t.account,
          kind: note ? "note" : "out",
          body: text,
          nonce,
          image: note ? undefined : file?.image,
        },
      },
      {
        onSuccess: () => {
          change("");
          if (!note) attach(undefined);
          down();
          requestAnimationFrame(() => editor.current?.focus());
        },
      },
    );
  }
  const tools = (name: string, icon: React.ReactNode, items: string[]) => (
    <div className="im-tool">
      <button
        aria-expanded={menu === name}
        aria-label={name}
        title={name}
        onClick={() => show(menu === name ? "" : name)}
      >
        {icon}
      </button>
      <div
        className={"im-menu " + (name === "Эмодзи" ? "im-emoji" : "")}
        data-open={menu === name}
      >
        {items.map((x) => (
          <button
            key={x}
            onClick={() => {
              change((text + x).slice(0, 4000));
              show("");
              editor.current?.focus();
            }}
          >
            {x}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div
      ref={box}
      className="im-compose"
      data-note={note}
      onKeyDown={(e) => {
        if (e.key === "Escape" && menu) {
          e.stopPropagation();
          box.current
            ?.querySelector<HTMLButtonElement>("[aria-expanded=true]")
            ?.focus();
          show("");
        }
      }}
    >
      {action.error && <Notice error={action.error} />}
      {error && (
        <div role="alert" className="im-error">
          {error}
        </div>
      )}
      <div className="im-tools">
        <button
          aria-pressed={!note}
          disabled={action.isPending}
          onClick={() => {
            setNote(false);
            show("");
          }}
        >
          Ответ
        </button>
        <button
          aria-pressed={note}
          disabled={action.isPending}
          onClick={() => {
            setNote(true);
            show("");
          }}
        >
          <StickyNote />
          Заметка
        </button>
        <span style={{ flex: 1 }} />
        {!note && account.capabilities.images && (
          <>
            <input
              ref={input}
              hidden
              type="file"
              accept="image/png,image/webp,image/jpeg"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (f.size > 2e6) return warn("Выберите фото до 2 МБ");
                const reader = new FileReader();
                reader.onload = () => {
                  warn("");
                  sessionStorage.removeItem(draftKey + ":id");
                  attach({
                    name: f.name,
                    image: String(reader.result).split(",")[1]!,
                  });
                };
                reader.readAsDataURL(f);
              }}
            />
            <button
              aria-label="Прикрепить фото"
              onClick={() => input.current?.click()}
            >
              <Paperclip />
            </button>
          </>
        )}
        {tools("Шаблоны", <Zap />, snippets)}
        {tools("Эмодзи", <Smile />, [
          "🙂",
          "😊",
          "👍",
          "🤝",
          "🔥",
          "👏",
          "🛵",
          "✅",
          "👋",
          "🙏",
          "❤️",
          "👌",
        ])}
      </div>
      {note ? (
        <b>Только для сотрудников</b>
      ) : (
        file && (
          <button
            onClick={() => {
              sessionStorage.removeItem(draftKey + ":id");
              attach(undefined);
            }}
          >
            {file.name}
            <X />
          </button>
        )
      )}
      <div className="im-input">
        <textarea
          disabled={action.isPending}
          aria-label={note ? "Внутренняя заметка" : "Ответ клиенту"}
          rows={1}
          placeholder={note ? "Добавить заметку…" : "Написать сообщение…"}
          maxLength={4000}
          ref={editor}
          value={text}
          onChange={(e) => change(e.target.value)}
          onFocus={() => show("")}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button
          className="im-primary"
          disabled={!ready}
          onClick={submit}
          aria-label={note ? "Сохранить заметку" : "Отправить"}
        >
          {note ? <StickyNote /> : <Send />}
        </button>
      </div>
      {action.isPending && (
        <small>{note ? "Сохраняем…" : "Передаём в очередь…"}</small>
      )}
    </div>
  );
}
