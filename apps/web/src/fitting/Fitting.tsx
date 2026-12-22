import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileUp,
  Images,
  Layers,
  Link2Off,
  Expand,
  Focus,
  Shrink,
  Pencil,
  Save,
  Share2,
  SplitSquareHorizontal,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import {
  clean,
  createViewer,
  hydrate,
  ids,
  label,
  makePrint,
  palette,
  preset,
  sheets,
  slots,
  swatch,
  titles,
  wraps,
  type Layout,
  type Sheet,
  type Viewer,
} from "./engine";
import icons from "./parts.json";
import "./fitting.css";

type PublicDesign = { title: string; config: Layout };
type Row = PublicDesign & {
  id: string;
  token: string | null;
  thumb: string;
  createdAt: string;
};
type Props = { user?: number };
const endpoint = "/api/fitting/";
const photos: Record<string, string> = icons;
const short = [
  "Верх",
  "Центр",
  "Надпись",
  "Левая грань",
  "Правая грань",
  "Над фарой",
  "Зеркало Л",
  "Борт Л",
  "Вставка Л",
  "Порог Л",
  "Зеркало П",
  "Борт П",
  "Вставка П",
  "Порог П",
  "Брызговик",
];
function decode(source: string) {
  if (!source || source.length > 12000) throw Error("Некорректная ссылка");
  return clean(
    JSON.parse(atob(source.replaceAll("-", "+").replaceAll("_", "/"))),
  );
}
function Modal({
  title,
  children,
  dismiss,
}: {
  title: string;
  children: ReactNode;
  dismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={dialog}
      onCancel={dismiss}
      onClick={(e) => {
        if (e.target === dialog.current) dismiss();
      }}
    >
      <div>
        <div className="fit-line">
          <h2>{title}</h2>
          <button aria-label="Закрыть" onClick={dismiss}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export default function Fitting(props: Props) {
  const [, , mode, source] = location.hash.split("/");
  const shared = useQuery({
    queryKey: ["fitting-public", mode, source],
    enabled: props.user == null,
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      if (mode === "show")
        return { title: "Yamaha Jog", config: decode(source) };
      if (!/^[a-f0-9-]{36}$/i.test(source)) throw Error("Неверная ссылка");
      return api.get<PublicDesign>("/api/public/fitting/" + source);
    },
  });
  if (props.user == null && !shared.data)
    return (
      <div className="fit-wait">
        {shared.isError ? (
          <>
            <b>
              {shared.error instanceof ApiError && shared.error.status === 404
                ? "Макет удалён или ссылка отключена"
                : "Не удалось открыть макет"}
            </b>
            <button onClick={() => shared.refetch()}>Повторить</button>
          </>
        ) : (
          "Открываем макет…"
        )}
      </div>
    );
  return (
    <Studio
      {...props}
      shared={shared.data}
      transfer={mode === "new" ? source : undefined}
    />
  );
}

function Studio({
  user,
  shared,
  transfer,
}: Props & { shared?: PublicDesign; transfer?: string }) {
  const cache = useQueryClient();
  const key = ["fitting", user];
  const draft = "jog-draft-1-" + user;
  const [config, setConfig] = useState<Layout>(() => {
    if (shared) return shared.config;
    try {
      return clean(JSON.parse(localStorage.getItem(draft) || "null"));
    } catch {
      return preset(0);
    }
  });
  const root = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const screenLabel = expanded ? "Выйти из полноэкранного режима" : "На весь экран";
  useEffect(() => {
    const sync = () => setExpanded(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  async function toggleScreen() {
    const node = root.current;
    if (!node) return;
    if (expanded) {
      if (document.fullscreenElement === node) await document.exitFullscreen();
      else setExpanded(false);
      return;
    }
    // На телефонах без Fullscreen API занимаем доступное окно поверх навигации.
    if (document.fullscreenEnabled && node.requestFullscreen) {
      try {
        await node.requestFullscreen();
        return;
      } catch {
        // Встроенный браузер может запретить системный полноэкранный режим.
      }
    }
    setExpanded(true);
  }
  const [viewer, setViewer] = useState<Viewer>();
  const [loadError, setLoadError] = useState(false);
  const [zone, setZone] = useState("");
  const [panel, setPanel] = useState<
    "parts" | "sets" | "print" | "gallery" | "closed"
  >(shared ? "print" : "parts");
  const [selected, setSelected] = useState<Row>();
  const [last, setLast] = useState<Row>();
  const [link, setLink] = useState<Row>();
  const [remove, setRemove] = useState<Row>();
  const [sheet, setSheet] = useState<Sheet>();
  const [pages, setPages] = useState<Sheet[]>([]);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [dual, setDual] = useState(false);
  const [past, setPast] = useState<Layout[]>([]);
  const place = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null);
  const timeout = useRef(0);
  const gallery = useQuery({
    queryKey: key,
    queryFn: () => api.get<Row[]>(endpoint),
    enabled: !shared,
  });
  const showing = shared ?? selected;
  const current = showing?.config ?? config;
  const active = selected ?? last;
  const comparing = dual && !showing && panel !== "print";
  const [mobile, setMobile] = useState(
    () => matchMedia("(max-width: 760px)").matches,
  );
  useEffect(() => {
    const mq = matchMedia("(max-width: 760px)");
    const resize = () => setMobile(mq.matches);
    mq.addEventListener("change", resize);
    return () => mq.removeEventListener("change", resize);
  }, []);
  const showPages =
    panel === "print" || (!!selected && panel === "gallery" && !mobile);
  const origin =
    location.protocol === "file:" ? "https://crm.hulkbike.ru" : location.origin;
  const url = origin + "/#/fitting/view/" + link?.token;
  function notify(s: string) {
    clearTimeout(timeout.current);
    setNotice(s);
    timeout.current = window.setTimeout(() => setNotice(""), 3500);
  }
  function change(c: Layout) {
    setPast((p) => [...p.slice(-20), config]);
    setConfig(c);
    setLast(undefined);
  }
  useEffect(() => {
    if (shared) return;
    try {
      localStorage.setItem(draft, JSON.stringify(config));
    } catch {
      notify("Локальный черновик недоступен. Сохраните макет в галерею.");
    }
  }, [draft, shared, config]);
  useEffect(() => {
    if (!transfer || shared) return;
    try {
      change(decode(transfer));
      notify("Проект загружен. Сохраните его в галерею.");
    } catch {
      notify("Не удалось перенести макет");
    }
    history.replaceState(null, "", "#/fitting");
  }, [transfer, shared]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      createViewer(place.current!, controller.signal, !!shared)
        .then((v) => {
          if (!controller.signal.aborted) setViewer(v);
        })
        .catch((e) => {
          if (!controller.signal.aborted) {
            console.error(e);
            setLoadError(true);
          }
        });
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
      clearTimeout(timeout.current);
    };
  }, []);
  const compared = useRef(false);
  useEffect(() => {
    if (!viewer) return;
    if (compared.current !== comparing)
      viewer.compare(comparing, hydrate(current));
    else viewer.update(hydrate(current));
    compared.current = comparing;
    if (showPages) setPages(sheets(viewer, current));
  }, [viewer, current, showPages, comparing]);
  function focus(id: string) {
    setZone(id);
    setPanel("parts");
    if (id) viewer?.view(slots[id].view, id);
    else viewer?.view("Общий");
  }
  function back() {
    if (selected) {
      setSelected(undefined);
      setPanel("gallery");
    } else if (zone || panel !== "parts") focus("");
  }
  useEffect(() => {
    const el = place.current!;
    const onPick = (e: Event) => {
      if (!showing && !printing) focus((e as CustomEvent).detail.id);
    };
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        document.querySelector("dialog[open], [aria-modal=true]") ||
        printing
      )
        return;
      if (expanded) {
        void toggleScreen();
        return;
      }
      if (shared) setPanel("closed");
      else back();
    };
    el.addEventListener("zonepick", onPick);
    window.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("zonepick", onPick);
      window.removeEventListener("keydown", onKey);
    };
  });
  const save = useMutation({
    mutationFn: async (action: "share" | "save" | "revoke" | "delete") => {
      const row =
        action === "delete" ? remove : action === "revoke" ? link : active;
      if (action === "delete") {
        await api.delete(endpoint + row!.id);
        return null;
      }
      const item =
        row ??
        (await api.post<Row>(endpoint, {
          config: current,
          thumb: viewer!.cover(),
          title:
            "Jog · " +
            new Date().toLocaleString("ru-RU", {
              day: "2-digit",
              month: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            }),
        }));
      return action === "save"
        ? item
        : api.patch<Row>(endpoint + item.id, { shared: action === "share" });
    },
    onSuccess: (row, action) => {
      if (!row) {
        if (last?.id === remove?.id) setLast(undefined);
        setRemove(undefined);
        setSelected(undefined);
        setPanel("gallery");
        notify("Макет удалён");
      } else {
        if (selected) setSelected(row);
        if (!selected || last?.id === row.id) setLast(row);
        if (action === "share") {
          setCopied(false);
          setLink(row);
        }
        if (action === "save") {
          setZone("");
          viewer?.view("Общий");
          setSelected(row);
          setPanel(mobile ? "print" : "gallery");
          notify("Сохранено в галерее");
        }
        if (action === "revoke") {
          setLink(undefined);
          notify("Ссылка отключена");
        }
      }
      cache.invalidateQueries({ queryKey: key });
    },
    onError: (e) =>
      notify(
        e instanceof ApiError
          ? e.message
          : "Не удалось сохранить. Проверьте подключение.",
      ),
  });
  const busy = save.isPending || printing;
  function apply(n?: number) {
    const art = { ...config.art },
      under = { ...config.under };
    delete under[zone];
    if (n === undefined) delete art[zone];
    else art[zone] = { wrap: n, x: 0, y: 0, size: 100, angle: 0 };
    change({ ...config, art, under });
  }
  async function download() {
    setPrinting(true);
    try {
      const data = await makePrint(hydrate(current), viewer!);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(data);
      a.download = "Hulk-Bike-Jog-" + current.number + ".zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch {
      notify("Не удалось собрать архив. Проверьте оклейку и повторите.");
    } finally {
      setPrinting(false);
    }
  }
  const galleryButton = (
    <button
      title="Галерея"
      aria-label="Галерея"
      aria-pressed={panel === "gallery"}
      onClick={() => {
        setZone("");
        viewer?.view("Общий");
        setPanel(
          panel === "gallery" ? (selected ? "closed" : "parts") : "gallery",
        );
      }}
    >
      <Images />
      <span>Галерея</span>
    </button>
  );
  const printButton = (
    <button
      title="Развёртки"
      aria-label="Развёртки"
      aria-pressed={panel === "print"}
      onClick={() => setPanel(panel === "print" ? "closed" : "print")}
    >
      <Layers />
      <span>Развёртки</span>
    </button>
  );
  const editor = !showing && (panel === "parts" || panel === "sets");
  return (
    <section
      ref={root}
      className={shared ? "fit" : expanded ? "fit fit-expanded" : "fit fit-embedded"}
      aria-label={shared ? "Просмотр макета" : "Примерка"}
      aria-busy={busy}
    >
      <header {...(busy ? { inert: "" } : {})}>
        {selected && (
          <button title="Назад" aria-label="Назад" onClick={back}>
            <ArrowLeft />
          </button>
        )}
        {(shared || expanded) && <strong>HULK <em>BIKE</em></strong>}
        <h1>{showing?.title ?? "Примерка"}</h1>
        <div className="fit-spacer" />
        {!shared && (
          <button
            className="fit-expand"
            title={screenLabel}
            aria-label={screenLabel}
            onClick={toggleScreen}
          >
            {expanded ? <Shrink /> : <Expand />}
            <span>{expanded ? "Свернуть" : "На весь экран"}</span>
          </button>
        )}
        {!shared && galleryButton}
        {printButton}
        {!shared && (
          <>
            {!selected && (
              <button
                disabled={!viewer || busy}
                onClick={() => save.mutate("save")}
              >
                <Save />
                Сохранить
              </button>
            )}
            <button
              className="fit-primary"
              disabled={!viewer || busy}
              onClick={() => save.mutate("share")}
            >
              <Share2 />
              Поделиться
            </button>
          </>
        )}
      </header>
      <div className="fit-main" {...(busy ? { inert: "" } : {})}>
        {panel === "gallery" && (
          <aside className="fit-gallery">
            <div className="fit-line">
              <h2>Мои макеты</h2>
              <button
                aria-label="В редактор"
                onClick={() => {
                  setSelected(undefined);
                  focus("");
                }}
              >
                <X />
              </button>
            </div>
            <div className="fit-scroll">
              {gallery.isPending ? (
                "Загружаем…"
              ) : gallery.isError ? (
                <button onClick={() => gallery.refetch()}>
                  Повторить загрузку
                </button>
              ) : !gallery.data.length ? (
                <p>
                  Соберите дизайн и нажмите «Сохранить». Здесь появятся ваши
                  скутеры.
                </p>
              ) : (
                gallery.data.map((row) => (
                  <button
                    key={row.id}
                    aria-pressed={selected?.id === row.id}
                    onClick={() => {
                      setSelected(row);
                      viewer?.view("Общий");
                      if (mobile) setPanel("print");
                    }}
                  >
                    <img src={row.thumb} alt="" />
                    {row.title}
                    {row.token && <Share2 />}
                  </button>
                ))
              )}
            </div>
            <button onClick={() => file.current?.click()}>
              <FileUp />
              Открыть проект JSON
            </button>
            <input
              type="file"
              hidden
              ref={file}
              accept=".json,application/json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  if (f.size > 150000)
                    throw Error("Доступны только проекты со штатной оклейкой");
                  change(clean(JSON.parse(await f.text())));
                  setSelected(undefined);
                  focus("");
                  notify("Проект перенесён");
                } catch (err) {
                  notify(
                    err instanceof Error && !(err instanceof SyntaxError)
                      ? err.message
                      : "Нужен JSON из студии Jog",
                  );
                }
              }}
            />
          </aside>
        )}
        <section id="stage">
          <div
            className="fit-model"
            ref={place}
            role="application"
            aria-label="Скутер. Стрелки вращают, плюс и минус меняют масштаб. Home возвращает общий вид."
            tabIndex={0}
          />
          {!viewer && (
            <div className="fit-status">
              {loadError ? (
                <button onClick={() => location.reload()}>
                  Не удалось запустить 3D · Повторить
                </button>
              ) : (
                "Загружаем Yamaha Jog…"
              )}
            </div>
          )}
          {viewer && (
            <div className="fit-tools">
              <button
                title="Весь скутер"
                aria-label="Весь скутер"
                onClick={() => viewer.view("Общий")}
              >
                <Focus />
              </button>
              {editor && (
                <>
                  <button
                    title="Сравнить светлый и тёмный"
                    aria-label="Сравнить светлый и тёмный"
                    aria-pressed={dual}
                    onClick={() => setDual(!dual)}
                  >
                    <SplitSquareHorizontal />
                  </button>
                  <button
                    title="Отменить"
                    aria-label="Отменить"
                    disabled={!past.length}
                    onClick={() => {
                      setConfig(past.at(-1)!);
                      setPast(past.slice(0, -1));
                      setLast(undefined);
                    }}
                  >
                    <Undo2 />
                  </button>
                </>
              )}
            </div>
          )}
          {editor && !zone && !comparing && (
            <div className="fit-paints">
              {Object.entries(palette).map(([name, value]) => (
                <button
                  key={name}
                  title={name}
                  aria-label={name}
                  style={{ background: value }}
                  aria-pressed={value === config.paint}
                  onClick={() => change({ ...config, paint: value })}
                />
              ))}
            </div>
          )}
          {selected && (
            <div className="fit-actions">
              <button
                onClick={() => {
                  change(selected.config);
                  setLast(selected);
                  setSelected(undefined);
                  setDual(false);
                  focus("");
                }}
              >
                <Pencil />
                Изменить копию
              </button>
              <button
                aria-label="Удалить макет"
                onClick={() => setRemove(selected)}
              >
                <Trash2 />
              </button>
            </div>
          )}
        </section>
        {showPages && (
          <aside className="fit-proof">
            <div className="fit-line">
              <h2>
                Развёртки <small>{pages.length}</small>
              </h2>
              <button
                aria-label="Скрыть развёртки"
                onClick={() => setPanel("closed")}
              >
                <X />
              </button>
            </div>
            <div className="fit-scroll">
              {pages.length === 0 && (
                <p>Выберите оклейку хотя бы для одной детали.</p>
              )}
              {pages.map((page) => (
                <button key={page.id} onClick={() => setSheet(page)}>
                  <img src={page.src} alt="" />
                  {page.title}
                  <small>
                    ≈ {page.w} × {page.h} мм
                  </small>
                </button>
              ))}
            </div>
            <p>Для отрисовки. Перед резкой сверьте размеры с пластиком.</p>
            <button
              disabled={!pages.length || printing}
              className="fit-primary"
              onClick={download}
            >
              <Download />
              Скачать макет · ZIP
            </button>
          </aside>
        )}
      </div>
      {!showing && panel !== "gallery" && (
        <footer id="parts" {...(busy ? { inert: "" } : {})}>
          <div className="fit-line">
            {zone && editor ? (
              <button onClick={() => focus("")}>
                <ArrowLeft />
                {slots[zone].name}
              </button>
            ) : (
              <>
                <button
                  aria-pressed={panel === "parts"}
                  onClick={() => focus("")}
                >
                  Детали
                </button>
                <button
                  aria-pressed={panel === "sets"}
                  onClick={() => {
                    setZone("");
                    setPanel("sets");
                    viewer?.view("Общий");
                  }}
                >
                  Готовые дизайны
                </button>
              </>
            )}
            <div className="fit-spacer" />
            <button
              aria-label={editor ? "Скрыть панель" : "Показать панель"}
              onClick={() => setPanel(editor ? "closed" : "parts")}
            >
              {editor ? <ChevronDown /> : <ChevronUp />}
            </button>
          </div>
          {editor && (
            <div
              className="fit-strip"
              key={zone || panel}
              onWheel={(e) => {
                if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
              }}
            >
              {zone ? (
                <>
                  <button
                    aria-pressed={!config.art[zone]}
                    onClick={() => apply()}
                  >
                    <Ban />
                    Пусто
                  </button>
                  {wraps.map((n) => (
                    <button
                      key={n}
                      aria-pressed={config.art[zone]?.wrap === n}
                      onClick={() => apply(n)}
                    >
                      <img alt="" src={swatch(zone, n, config.paint)} />
                      {label(zone, n)}
                    </button>
                  ))}
                </>
              ) : panel === "sets" ? (
                titles.map((title, n) => (
                  <button
                    key={title}
                    aria-pressed={
                      JSON.stringify(config) ===
                      JSON.stringify(preset(n, config.paint))
                    }
                    onClick={() => change(preset(n, config.paint))}
                  >
                    <img alt="" src={swatch("Left", n, config.paint)} />
                    {title}
                  </button>
                ))
              ) : (
                ids.map((id, i) => (
                  <button
                    key={id}
                    title={slots[id].name}
                    onClick={() => focus(id)}
                    onMouseEnter={() =>
                      place.current?.dispatchEvent(
                        new CustomEvent("previewpart", { detail: id }),
                      )
                    }
                    onMouseLeave={() =>
                      place.current?.dispatchEvent(
                        new CustomEvent("previewpart"),
                      )
                    }
                  >
                    <img
                      alt=""
                      className={
                        id === "Word"
                          ? "fit-word"
                          : id === "Right" || /^(Rail|Lower)R$/.test(id)
                            ? "fit-flip"
                            : ""
                      }
                      src={
                        photos[
                          id === "Right"
                            ? "Left"
                            : id === "Word"
                              ? "Number"
                              : id.replace(/^(Mirror|Rail|Lower)[LR]$/, "$1")
                        ]
                      }
                    />
                    {short[i]}
                    {config.art[id] && <i />}
                  </button>
                ))
              )}
            </div>
          )}
        </footer>
      )}
      {busy && (
        <div className="fit-status">
          {printing ? "Собираем архив…" : "Сохраняем…"}
        </div>
      )}
      {link && (
        <Modal title="Поделиться макетом" dismiss={() => setLink(undefined)}>
          <p>
            Любой, у кого есть ссылка, сможет посмотреть этот скутер и скачать
            развёртки. Доступа к CRM и другим макетам у него не будет.
          </p>
          <input
            aria-label="Ссылка на макет"
            readOnly
            value={url}
            onFocus={(e) => e.target.select()}
          />
          <div className="fit-line">
            <button
              className="fit-primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied(true);
                } catch {
                  document
                    .querySelector<HTMLInputElement>(".fit dialog input")
                    ?.select();
                  setCopied(document.execCommand("copy"));
                }
              }}
            >
              {copied ? <Check /> : <Copy />}
              {copied ? "Скопировано" : "Скопировать"}
            </button>
            {typeof navigator.share === "function" && (
              <button
                onClick={() =>
                  navigator.share({ title: link.title, url }).catch(() => {})
                }
              >
                <Share2 />
                Отправить
              </button>
            )}
          </div>
          <button disabled={busy} onClick={() => save.mutate("revoke")}>
            <Link2Off />
            Отключить ссылку
          </button>
        </Modal>
      )}
      {remove && (
        <Modal title="Удалить макет?" dismiss={() => setRemove(undefined)}>
          <p>
            {remove.title} исчезнет из галереи, ссылка на него перестанет
            открываться.
          </p>
          <div className="fit-line">
            <button onClick={() => setRemove(undefined)}>Отмена</button>
            <button disabled={busy} onClick={() => save.mutate("delete")}>
              <Trash2 />
              Удалить
            </button>
          </div>
        </Modal>
      )}
      {sheet && (
        <Modal title={sheet.title} dismiss={() => setSheet(undefined)}>
          <img src={sheet.src} alt={sheet.title} />
          <p>
            Ориентировочно {sheet.w} × {sheet.h} мм. Проверьте по лекалам до
            печати.
          </p>
        </Modal>
      )}
      {notice && <output role="status">{notice}</output>}
    </section>
  );
}
