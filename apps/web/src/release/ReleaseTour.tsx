import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2, X } from "lucide-react";
import logoUrl from "@/assets/hulk-logo.png";
import type { RouteId } from "@/app/route";
import { useMe } from "@/lib/api/auth";
import { usePerms } from "@/lib/permissions";
import {
  useMyReleaseViews,
  useReleaseAction,
  type ReleaseView,
} from "@/lib/api/releases";
import {
  NEW_LABEL_DAYS,
  RELEASE_TOUR,
  RELEASE_TOURS,
  newSectionRoutes,
  type ReleaseTourConfig,
  type TourAnchor,
  type TourDevice,
  type TourItem,
} from "./tour";
import "./release-tour.css";

/**
 * Показ обновления (15.09): титул большой версии → карточки «Что изменилось»
 * → подсказки на месте. Концепт и правила — release/tour.ts.
 *
 * Монтируется в App внутри оболочки (компьютер и телефон). Конвейер
 * скриншотов отключает показ флагом localStorage `hulk-release-tour-skip`.
 */

const MAX_POSTPONES = 3;
const SKIP_KEY = "hulk-release-tour-skip";
const laterKey = (v: string) => `hulk-release-tour-later:${v}`;
const resumeHiddenKey = (v: string) => `hulk-release-tour-resume-hidden:${v}`;

function readSession(key: string): boolean {
  try {
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function writeSession(key: string) {
  try {
    sessionStorage.setItem(key, "1");
  } catch {
    /* приватный режим — показ просто вернётся при перезагрузке */
  }
}
function tourSkipped(): boolean {
  try {
    return localStorage.getItem(SKIP_KEY) === "1";
  } catch {
    return false;
  }
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

const reduceMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Карточки для человека и устройства (не больше шести, если выпуск не задал своё). */
export function tourCards(
  device: TourDevice,
  isManager: boolean,
  cfg: ReleaseTourConfig = RELEASE_TOUR,
): TourItem[] {
  return cfg.items
    .filter((i) => i.devices.includes(device))
    .filter((i) =>
      i.audience === "all" ? true : i.audience === "managers" ? isManager : !isManager,
    )
    .slice(0, cfg.maxCards ?? 6);
}

/**
 * Слайды, добавленные в выпуск после того, как человек его досмотрел
 * (`addedAt` позже `completedAt`). Для недосмотренного выпуска — пусто.
 */
export function lateCards(
  device: TourDevice,
  isManager: boolean,
  cfg: ReleaseTourConfig,
  view: ReleaseView | undefined,
): TourItem[] {
  if (view?.status !== "completed" || !view.completedAt) return [];
  const done = Date.parse(view.completedAt);
  return tourCards(device, isManager, cfg).filter(
    (i) => !!i.addedAt && Date.parse(i.addedAt) > done,
  );
}

type QueuedHint = {
  /** Выпуск, в чей прогресс пишется «понятно». */
  version: string;
  anchor: TourAnchor;
  title: string;
  text: string;
  eyebrow: string;
  /** Ключ «понятно» на сервере; у подсказки «где найти» его нет. */
  key: string | null;
  /** «Понятно» у подсказки «где найти» открывает раздел. */
  open?: RouteId;
};

export function ReleaseTour({
  route,
  onSelect,
  isMobile,
}: {
  route: RouteId;
  onSelect: (id: RouteId) => void;
  isMobile: boolean;
}) {
  const { data: me } = useMe();
  const perms = usePerms();
  const skip = tourSkipped();
  const viewsQ = useMyReleaseViews(!!me && !skip);
  const act = useReleaseAction();
  const device: TourDevice = isMobile ? "phone" : "desktop";
  const isManager = me?.role === "creator" || me?.role === "director";
  const viewOf = useCallback(
    (version: string): ReleaseView | undefined =>
      viewsQ.data?.views.find((v) => v.version === version),
    [viewsQ.data],
  );
  const newStaff = viewsQ.data?.staffKind === "new";
  const createdDay = (viewsQ.data?.accountCreatedAt ?? "").slice(0, 10);

  // Выпуски, которые человеку ещё показать, — от старого к новому. Новому
  // сотруднику — только вышедшие после того, как завели его аккаунт.
  // Досмотренный выпуск возвращается, если в него добавили слайды.
  const pending = useMemo(
    () =>
      RELEASE_TOURS.filter((r) => {
        if (tourCards(device, isManager, r).length === 0) return false;
        if (newStaff && (!createdDay || r.date <= createdDay)) return false;
        const v = viewOf(r.version);
        if (v?.status === "completed") return lateCards(device, isManager, r, v).length > 0;
        return (v?.postponedCount ?? 0) < MAX_POSTPONES;
      }),
    [device, isManager, newStaff, createdDay, viewOf],
  );
  /** Что показать по выпуску: все слайды или только добавленные после просмотра. */
  const cardsFor = useCallback(
    (r: ReleaseTourConfig) => {
      const v = viewOf(r.version);
      return v?.status === "completed"
        ? lateCards(device, isManager, r, v)
        : tourCards(device, isManager, r);
    },
    [device, isManager, viewOf],
  );
  // «Позже» у любого выпуска — откладывает показ целиком до следующего входа.
  const laterNow =
    readSession(laterKey("all")) || pending.some((r) => readSession(laterKey(r.version)));
  const cfg: ReleaseTourConfig = pending[0] ?? RELEASE_TOUR;
  const view = viewOf(cfg.version);
  // «Дополнение»: выпуск досмотрен, показываем только новые слайды. Состав
  // фиксируется на старте — отметка «досмотрел» не должна убрать слайд с экрана.
  const [extraFor, setExtraFor] = useState<{ version: string; cards: TourItem[] } | null>(null);
  const extra = extraFor?.version === cfg.version ? extraFor : null;
  const cards = useMemo(
    () => extra?.cards ?? (view?.status === "completed" ? cardsFor(cfg) : tourCards(device, isManager, cfg)),
    [extra, view?.status, cardsFor, cfg, device, isManager],
  );
  const completed = pending.length === 0;

  const [phase, setPhase] = useState<"none" | "intro" | "cards" | "hint">("none");
  const [cardIdx, setCardIdx] = useState(0);
  const [entering, setEntering] = useState(false);
  const [queue, setQueue] = useState<QueuedHint[]>([]);
  const [qi, setQi] = useState(0);
  const [resumeHidden, setResumeHidden] = useState(() => readSession(resumeHiddenKey("all")));
  /** Выпуск, для которого уже решали, показывать ли его сейчас. */
  const started = useRef<string | null>(null);
  /**
   * Сплошной показ (16.09, заказчик): кто не видел 2.0, смотрит 2.0 и сразу
   * дальше 2.0.1 — одной презентацией, с общим счётом карточек. Состав
   * фиксируется на старте, чтобы счёт не сбрасывался, когда выпуск досмотрен.
   */
  const [chain, setChain] = useState<{ version: string; count: number }[] | null>(null);
  const chaining = useRef(false);
  // То же в состоянии — чтобы кнопка «Продолжить» появилась и тогда, когда
  // показ отложен и больше ничего не перерисовывается (после F5).
  const [startedFor, setStartedFor] = useState<string | null>(null);

  const record = act.mutate;

  // ── Автостарт при входе; досмотрел выпуск — следом следующий ──
  useEffect(() => {
    if (skip || !me || !viewsQ.data || completed) return;
    if (started.current === cfg.version || phase !== "none") return;
    started.current = cfg.version;
    setStartedFor(cfg.version);
    if (laterNow) return;
    if (!chain || !chain.some((c) => c.version === cfg.version)) {
      setChain(pending.map((r) => ({ version: r.version, count: cardsFor(r).length })));
    }
    if (view?.status === "completed") {
      // Дополнение — с первого нового слайда, без титула.
      setExtraFor({ version: cfg.version, cards });
      setCardIdx(0);
      setEntering(!reduceMotion() && !chaining.current);
      chaining.current = false;
      setPhase("cards");
      return;
    }
    // Продолжаем с последней ПОКАЗАННОЙ карточки: отметка ставится при показе,
    // а не при прочтении, и повторная отрисовка не должна её пропускать.
    const seen = Math.min(Math.max(0, (view?.cardsSeen ?? 0) - 1), cards.length - 1);
    if (cfg.major && (view?.cardsSeen ?? 0) === 0) setPhase("intro");
    else {
      setCardIdx(Math.max(0, seen));
      // Следующий выпуск в той же презентации — без «влёта» листа заново.
      setEntering(!reduceMotion() && !chaining.current);
      chaining.current = false;
      setPhase("cards");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skip, me, viewsQ.data, completed, cfg.version, phase, laterNow]);

  const chainList = chain ?? [{ version: cfg.version, count: cards.length }];
  const chainCfgs = chainList
    .map((c) => RELEASE_TOURS.find((r) => r.version === c.version))
    .filter((r): r is ReleaseTourConfig => !!r);
  const chainAt = Math.max(0, chainCfgs.findIndex((r) => r.version === cfg.version));
  // Счёт — по составу на старте: досмотренный выпуск не должен обнулить его.
  const cardsOf = (r: ReleaseTourConfig) =>
    chainList.find((c) => c.version === r.version)?.count ?? cardsFor(r).length;
  const chainOffset = chainCfgs.slice(0, chainAt).reduce((s, r) => s + cardsOf(r), 0);
  const chainTotal = Math.max(
    chainOffset + cards.length,
    chainCfgs.reduce((s, r) => s + cardsOf(r), 0),
  );
  const nextInChain = chainCfgs[chainAt + 1] ?? null;

  // ── Карточка на экране — отметка «посмотрел N карточек» ──
  useEffect(() => {
    if (phase !== "cards" || extra) return;
    if ((view?.cardsSeen ?? 0) < cardIdx + 1) {
      record({ version: cfg.version, action: "card", cardsSeen: cardIdx + 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, cardIdx]);

  const postpone = useCallback(() => {
    // «Позже» — до следующего входа для всех выпусков сразу: иначе следом
    // выскочил бы показ следующей версии.
    writeSession(laterKey("all"));
    writeSession(laterKey(cfg.version));
    record({ version: cfg.version, action: "postpone" });
    setPhase("none");
  }, [cfg.version, record]);

  const finishCards = useCallback(() => {
    // В дополнении «досмотрел» — все слайды выпуска, не только новые.
    const all = extra ? tourCards(device, isManager, cfg).length : cards.length;
    record({ version: cfg.version, action: "complete", cardsSeen: all });
    // Дальше в этой же презентации — следующий выпуск, без паузы и «влёта».
    if (pending.length > 1) chaining.current = true;
    setPhase("none");
  }, [cfg, record, cards.length, pending.length, extra, device, isManager]);

  const startHints = useCallback(
    (item: TourItem, withPath: boolean, version: string) => {
      const done = new Set(viewOf(version)?.hintsDone ?? []);
      const q: QueuedHint[] = [];
      const path = item.path?.[device];
      if (withPath && path && item.route && item.route !== route) {
        q.push({
          version,
          anchor: path.anchor,
          title: `Где найти «${item.title}»`,
          text: path.text,
          eyebrow: item.kind === "new" ? "Новый раздел" : "Изменилось",
          key: null,
          open: item.route,
        });
      }
      (item.hints?.[device] ?? []).forEach((h, i) => {
        const key = `${item.id}:${device}:${i}`;
        if (done.has(key)) return;
        q.push({ ...h, version, eyebrow: `Новое · ${item.title}`, key });
      });
      if (q.length === 0) return false;
      if (!q[0]!.open && item.route && item.route !== route) onSelect(item.route);
      setQueue(q);
      setQi(0);
      setPhase("hint");
      return true;
    },
    [device, onSelect, route, viewOf],
  );

  // ── Первый заход в раздел: метка «новое» гаснет, подсказки на месте ──
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const visitRecorded = useRef(new Set<string>());
  const hintsTried = useRef(new Set<string>());
  useEffect(() => {
    if (skip || !viewsQ.data) return;
    if (!visitRecorded.current.has(route)) {
      visitRecorded.current.add(route);
      for (const r of RELEASE_TOURS) {
        const visited = new Set(viewOf(r.version)?.sectionsVisited ?? []);
        if (!visited.has(route) && newSectionRoutes(r).includes(route)) {
          record({ version: r.version, action: "visit", section: route });
        }
      }
    }
    // Пока открыт титул или карточки — подсказок нет. Таймер снимается, если
    // в этот же момент открылся показ: иначе подсказка перебила бы титул.
    if (phase !== "none" || hintsTried.current.has(route)) return;
    // «Посмотрю позже» — и подсказки ждут следующего входа.
    if (laterNow) return;
    // Подсказки на месте — из любого выпуска, у кого они ещё не закрыты.
    let found: { item: TourItem; version: string } | null = null;
    for (const r of RELEASE_TOURS) {
      if (newStaff && (!createdDay || r.date <= createdDay)) continue;
      const done = new Set(viewOf(r.version)?.hintsDone ?? []);
      const item = tourCards(device, isManager, r).find(
        (i) =>
          i.route === route &&
          (i.hints?.[device] ?? []).some((_, k) => !done.has(`${i.id}:${device}:${k}`)),
      );
      if (item) {
        found = { item, version: r.version };
        break;
      }
    }
    if (!found) return;
    const hit = found;
    const t = window.setTimeout(() => {
      if (phaseRef.current !== "none") return;
      hintsTried.current.add(route);
      startHints(hit.item, false, hit.version);
    }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, phase, viewsQ.data, laterNow]);

  const hintOk = () => {
    const h = queue[qi];
    if (!h) return;
    if (h.key) record({ version: h.version, action: "hint", hint: h.key });
    if (h.open) onSelect(h.open);
    if (qi + 1 >= queue.length) {
      setQueue([]);
      setPhase("none");
    } else setQi(qi + 1);
  };
  const hintSkip = () => {
    setQueue([]);
    setPhase("none");
  };

  const showWhere = () => {
    const item = cards[cardIdx];
    if (!item) return;
    const nextIdx = Math.min(cardIdx + 1, cards.length - 1);
    record({ version: cfg.version, action: "card", cardsSeen: Math.max(cardIdx + 1, view?.cardsSeen ?? 0) });
    setCardIdx(nextIdx);
    if (!startHints(item, true, cfg.version)) setPhase("none");
  };

  const resume = () => {
    const idx = Math.min(Math.max(0, (view?.cardsSeen ?? 0) - 1), cards.length - 1);
    setCardIdx(Math.max(0, idx));
    setEntering(!reduceMotion());
    setPhase("cards");
  };

  if (skip || !me) return null;

  const showResume =
    phase === "none" &&
    !!viewsQ.data &&
    startedFor != null &&
    !completed &&
    !resumeHidden &&
    cards.length > 0;

  return (
    <>
      {phase === "intro" && (
        <IntroScreen
          label={cfg.label}
          subtitle={cfg.subtitle}
          count={chainTotal}
          onWatch={() => {
            setCardIdx(0);
            setEntering(!reduceMotion());
            setPhase("cards");
          }}
          onLater={postpone}
        />
      )}

      {phase === "cards" && cards[cardIdx] && (
        <CardsScreen
          item={cards[cardIdx]!}
          index={chainOffset + cardIdx}
          total={chainTotal}
          nextLabel={cardIdx >= cards.length - 1 && nextInChain ? nextInChain.label : null}
          device={device}
          label={cfg.label}
          major={cfg.major}
          extra={!!extra}
          perms={perms}
          isManager={isManager}
          entering={entering}
          onEntered={() => setEntering(false)}
          onNext={() => (cardIdx >= cards.length - 1 ? finishCards() : setCardIdx(cardIdx + 1))}
          onPrev={cardIdx > 0 ? () => setCardIdx(cardIdx - 1) : undefined}
          onShow={cards[cardIdx]!.hints?.[device]?.length || cards[cardIdx]!.path?.[device] ? showWhere : undefined}
          onLater={postpone}
        />
      )}

      {phase === "hint" && queue[qi] && (
        <HintLayer
          key={`${qi}:${queue[qi]!.title}`}
          hint={queue[qi]!}
          step={qi + 1}
          total={queue.length}
          onOk={hintOk}
          onSkip={hintSkip}
        />
      )}

      {showResume && route === "analytics" ? (
        <AnalyticsResume key={device} label={cfg.label} resume={resume} hide={() => {
          writeSession(resumeHiddenKey("all"));
          setResumeHidden(true);
        }} />
      ) : showResume && (
        <button type="button" className="rt-resume" onClick={resume}>
          Продолжить знакомство с {cfg.label}
          <span
            role="button"
            aria-label="Скрыть до следующего входа"
            className="rt-resume-close"
            onClick={(e) => {
              e.stopPropagation();
              writeSession(resumeHiddenKey("all"));
              setResumeHidden(true);
            }}
          >
            <X size={14} />
          </span>
        </button>
      )}
    </>
  );
}

/* ───────────────────────── титул большой версии ───────────────────────── */

function IntroScreen({
  label,
  subtitle,
  count,
  onWatch,
  onLater,
}: {
  label: string;
  subtitle: string;
  count: number;
  onWatch: () => void;
  onLater: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [diving, setDiving] = useState(false);

  useEffect(() => {
    if (reduceMotion() || !canvasRef.current) return;
    return confetti(canvasRef.current, 1850);
  }, []);

  const watch = () => {
    if (reduceMotion()) {
      onWatch();
      return;
    }
    setDiving(true);
    window.setTimeout(onWatch, 720);
  };

  return (
    <div className="rt-root">
      <div
        className={`rt-intro${diving ? " diving" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={`Халк Байк CRM, версия ${label}`}
      >
        <div className="rt-rays" aria-hidden="true" />
        <div className="rt-glow" aria-hidden="true" />
        <canvas ref={canvasRef} className="rt-confetti" aria-hidden="true" />
        <div className="rt-content">
          <div className="rt-logo-scene" aria-hidden="true">
            <div className="rt-logo-float">
              <div className="rt-logo-bob">
                <div className="rt-logo-tile">
                  <div className="rt-logo-face front">
                    <img src={logoUrl} alt="" />
                    <span className="rt-logo-sheen" />
                  </div>
                  <div className="rt-logo-face back">{label}</div>
                </div>
              </div>
            </div>
            <div className="rt-logo-floor" />
          </div>
          <div className="rt-intro-text">
            <div className="rt-kicker">Халк Байк · CRM</div>
            <h2 className="rt-title">
              Версия <span>{label}</span>
            </h2>
            <p className="rt-sub">{subtitle}</p>
            <div className="rt-actions">
              <button type="button" className="rt-watch" onClick={watch} autoFocus>
                Смотреть, что нового
              </button>
              <button type="button" className="rt-later" onClick={onLater}>
                Позже
              </button>
            </div>
            <div className="rt-meta">
              {count} {plural(count, "перемена", "перемены", "перемен")} · около{" "}
              {Math.max(2, Math.ceil((count * 20) / 60))}{" "}
              {plural(Math.max(2, Math.ceil((count * 20) / 60)), "минуты", "минут", "минут")}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Праздничная россыпь из центра логотипа. Возвращает остановку. */
function confetti(canvas: HTMLCanvasElement, delay: number): () => void {
  const box = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = box.width * dpr;
  canvas.height = box.height * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  ctx.scale(dpr, dpr);
  const colors = ["#6CAD2F", "#a6e36b", "#ffffff", "#2563EB", "#F0A500"];
  const cx = box.width / 2;
  const cy = box.height * 0.36;
  const parts = Array.from({ length: 140 }, () => {
    const a = Math.random() * Math.PI * 2;
    const sp = (0.35 + Math.random() * 0.9) * box.width * 0.012;
    return {
      x: cx,
      y: cy,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - box.height * 0.006,
      w: 3 + Math.random() * 5,
      h: 6 + Math.random() * 8,
      r: Math.random() * 6,
      vr: (Math.random() - 0.5) * 0.3,
      c: colors[(Math.random() * colors.length) | 0]!,
    };
  });
  const t0 = performance.now() + delay;
  let raf = 0;
  const life = 2600;
  const frame = (now: number) => {
    const t = now - t0;
    if (t < 0) {
      raf = requestAnimationFrame(frame);
      return;
    }
    ctx.clearRect(0, 0, box.width, box.height);
    for (const p of parts) {
      p.vy += box.height * 0.00032;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t / life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
      ctx.restore();
    }
    if (t < life) raf = requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, box.width, box.height);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

/* ───────────────────────── «Что изменилось» ───────────────────────── */

function CardsScreen({
  item,
  index,
  total,
  nextLabel,
  device,
  label,
  major,
  extra,
  perms,
  isManager,
  entering,
  onEntered,
  onNext,
  onPrev,
  onShow,
  onLater,
}: {
  item: TourItem;
  index: number;
  total: number;
  /** Последняя карточка выпуска, дальше — следующий: подпись кнопки. */
  nextLabel: string | null;
  device: TourDevice;
  label: string;
  major: boolean;
  /** Дополнение к досмотренному выпуску — только новые слайды. */
  extra: boolean;
  perms: Record<string, boolean>;
  isManager: boolean;
  entering: boolean;
  onEntered: () => void;
  onNext: () => void;
  onPrev?: () => void;
  onShow?: () => void;
  onLater: () => void;
}) {
  const last = index === total - 1 && !nextLabel;
  const [zoom, setZoom] = useState(false);
  const after = item.img[device] ?? item.img.desktop ?? item.img.phone ?? "";
  const before = item.before?.[device];
  const [oldFrame, setOldFrame] = useState<string>();
  const showBefore = !!before && oldFrame === item.id;
  const kit = item.id === "kit-220";
  const frame = device === "phone" ? phoneFrames[item.id]?.[showBefore ? "before" : "after"] : undefined;
  const points = item.points
    .map((p) =>
      typeof p === "string"
        ? p
        : (p.perm && !perms[p.perm]) || (p.managers && !isManager)
          ? null
          : p.text,
    )
    .filter((p): p is string => !!p);
  const zoomSrc = item.zoom?.[device] ?? { before, after };

  useEffect(() => {
    if (!entering) return;
    const t = window.setTimeout(onEntered, 650);
    return () => window.clearTimeout(t);
  }, [entering, onEntered]);

  useEffect(() => {
    if (zoom) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onLater();
      if (e.key === "ArrowRight") onNext();
      if (e.key === "ArrowLeft") onPrev?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onLater, onNext, onPrev, zoom]);

  return (
    <div className="rt-root">
      <div className="rt-takeover">
        <div className="rt-scrim" />
        <div
          className={`rt-sheet${entering ? " enter" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-label="Что изменилось в CRM"
        >
          <div className="rt-media">
            {kit ? <KitExample /> : frame ? (
              <svg key={showBefore ? before : after} role="img" aria-label={item.title} className="rt-focus" viewBox={`0 ${frame.y} ${frame.width} ${frame.height}`}>
                <clipPath id="slide-fragment"><rect y={frame.y} width={frame.width} height={frame.height} /></clipPath>
                <image href={showBefore ? before : after} width={frame.width} height={frame.full} clipPath="url(#slide-fragment)" />
              </svg>
            ) : <img key={showBefore ? before : after} src={showBefore ? before : after} alt={item.title} />}
            {before && <div className="rt-compare">
              <button type="button" aria-pressed={showBefore} onClick={() => setOldFrame(item.id)}>Было</button>
              <button type="button" aria-pressed={!showBefore} onClick={() => setOldFrame(undefined)}>Стало</button>
            </div>}
            <button type="button" className="rt-zoom-btn" onClick={() => setZoom(true)}>
              <Maximize2 size={15} /> Крупно
            </button>
          </div>
          <div key={item.id} className="rt-body">
            <div className="rt-top">
              <div className="rt-top-row">
                <span className="rt-brand">
                  <img src={logoUrl} alt="" />
                  {extra ? "Дополнение к" : major ? "Халк Байк CRM" : "Обновление"} <b>{label}</b>
                </span>
                <button type="button" className="rt-later-link" onClick={onLater}>
                  Посмотрю позже
                </button>
              </div>
              <div className="rt-progress" aria-hidden="true">
                {Array.from({ length: total }, (_, i) => (
                  <span key={i} className={i <= index ? "on" : ""} />
                ))}
              </div>
            </div>
            <span className={`rt-kind ${item.kind}`}>
              {item.kind === "new" ? (item.path ? "Новый раздел" : "Новое") : "Изменилось"}
            </span>
            <h2 className="rt-card-title">{item.title}</h2>
            <p className="rt-headline">{item.headline}</p>
            {item.why && (
              <p className="rt-why">
                <b>Зачем.</b> {item.why}
              </p>
            )}
            <ul className="rt-points">
              {points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <div className="rt-card-actions">
              {onShow && (
                <button type="button" className="rt-btn rt-show" onClick={onShow}>
                  Показать где
                </button>
              )}
              {onPrev && device === "desktop" && (
                <button type="button" className="rt-btn rt-next" onClick={onPrev}>
                  Назад
                </button>
              )}
              <button type="button" className={`rt-btn rt-next${last || nextLabel ? " primary" : ""}`} onClick={onNext}>
                {last ? "Готово" : nextLabel ? `Дальше — ${nextLabel}` : "Дальше"}
              </button>
              <span className="rt-count">
                {index + 1} из {total}
              </span>
            </div>
          </div>
        </div>
        {/* Вне листа: у листа при появлении есть transform. */}
        {zoom && (
          <ZoomView
            kit={kit}
            after={showBefore && zoomSrc.before ? zoomSrc.before : zoomSrc.after}
            title={item.title}
            onClose={() => setZoom(false)}
          />
        )}
      </div>
    </div>
  );
}

// На телефоне читаемый фрагмент между границами блоков. В увеличении — исходный снимок.
type PhoneFrame = { y:number; height:number; width:number; full:number };
const phoneFrames: Record<string, { before?: PhoneFrame; after: PhoneFrame }> = {
  "debtors-220": {
    before: { y:57, height:276, width:390, full:844 },
    after: { y:113, height:284, width:390, full:844 },
  },
  "warehouse-220": { after: { y:155, height:262, width:390, full:844 } },
  "finance-220": {
    before: { y:228, height:228, width:390, full:844 },
    after: { y:104, height:256, width:390, full:844 },
  },
  "profile-220": {
    before: { y:0, height:229, width:460, full:455 },
    after: { y:216, height:244, width:460, full:700 },
  },
};

// Фрагмент договора в двух вариантах. На узком экране строки переносятся.
function KitExample() {
  return (
    <div className="rt-kit">
      <article>
        <h3>С экипировкой</h3>
        <p>…Арендатор принял следующие запасные части, аксессуары, дополнительное оборудование: <mark>Шлем, Держатель телефона, Цепь, Багажник, Муфты</mark>.</p>
      </article>
      <article>
        <h3>Без экипировки</h3>
        <p>Дополнительное оборудование не выдавалось.</p>
      </article>
    </div>
  );
}

function ZoomView({
  kit,
  after,
  title,
  onClose,
}: {
  kit: boolean;
  after: string;
  title: string;
  onClose: () => void;
}) {
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    const img = new Image();
    img.onload = () => setRatio(img.naturalWidth / Math.max(1, img.naturalHeight));
    img.src = after;
  }, [after]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="rt-zoom" role="dialog" aria-modal="true" aria-label={`${title}: крупно`} onClick={onClose}>
      <button type="button" className="rt-zoom-close" autoFocus onClick={onClose}>
        <X size={16} /> Закрыть
      </button>
      {kit ? <KitExample /> : ratio && (
        <div
          className="rt-zoom-box"
          style={{ aspectRatio: String(ratio), ["--r" as string]: String(ratio) }}
          onClick={(e) => e.stopPropagation()}
        >
          <img src={after} alt={title} />
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── подсказка на месте ───────────────────────── */

function findAnchor(a: TourAnchor): HTMLElement | null {
  const visible = (el: Element | null | undefined): el is HTMLElement => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  for (const t of a.tour ?? []) {
    const el = [...document.querySelectorAll(`[data-tour="${t}"]`)].find(visible);
    if (el) return el as HTMLElement;
  }
  if (a.placeholder) {
    const el = [...document.querySelectorAll("input")].find(
      (i) => visible(i) && (i.getAttribute("placeholder") ?? "").startsWith(a.placeholder!),
    );
    if (el) return el;
  }
  if (a.text) {
    const want = a.text.toLowerCase();
    const els = [...document.querySelectorAll("button, a, [role=tab]")]
      .filter(visible)
      .filter((el) => {
        const t = (el.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
        return t.startsWith(want) && t.length <= want.length + 8;
      })
      .sort((x, y) => (x.textContent ?? "").length - (y.textContent ?? "").length);
    return (els[0] as HTMLElement | undefined) ?? null;
  }
  return null;
}

type Rect = { top: number; left: number; width: number; height: number };

function HintLayer({
  hint,
  step,
  total,
  onOk,
  onSkip,
}: {
  hint: QueuedHint;
  step: number;
  total: number;
  onOk: () => void;
  onSkip: () => void;
}) {
  const [rect, setRect] = useState<Rect | null>(null);
  const [lost, setLost] = useState(false);
  const scrolled = useRef(false);

  // Раздел может ещё рисоваться: ищем якорь до трёх секунд, потом следим за
  // его положением (прокрутка, раскрытие меню).
  useEffect(() => {
    let alive = true;
    const t0 = Date.now();
    const tick = () => {
      if (!alive) return;
      const el = findAnchor(hint.anchor);
      if (el) {
        if (!scrolled.current) {
          scrolled.current = true;
          const r0 = el.getBoundingClientRect();
          if (r0.top < 60 || r0.bottom > window.innerHeight - 60) {
            el.scrollIntoView({ block: "center", behavior: "smooth" });
          }
        }
        const r = el.getBoundingClientRect();
        setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
        setLost(false);
      } else if (Date.now() - t0 > 3000) {
        setRect(null);
        setLost(true);
      }
      window.setTimeout(tick, 250);
    };
    tick();
    return () => {
      alive = false;
    };
  }, [hint]);

  const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const popW = Math.min(280, vw - 32);
  const pad = 6;
  let popStyle: React.CSSProperties;
  if (rect) {
    const below = rect.top + rect.height + 14;
    const placeBelow = below + 190 < vh || rect.top < 220;
    const top = placeBelow ? below : Math.max(12, rect.top - 14 - 190);
    const left = Math.min(Math.max(16, rect.left + rect.width / 2 - popW / 2), vw - popW - 16);
    popStyle = { top, left, width: popW };
  } else {
    popStyle = { top: vh / 2 - 90, left: vw / 2 - popW / 2, width: popW };
  }

  if (!rect && !lost) return null;

  return (
    <div className="rt-hint-layer">
      {rect && (
        <div
          className="rt-spot"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
          }}
        />
      )}
      <div className="rt-pop" style={popStyle} role="dialog" aria-label={hint.title}>
        <div className="rt-pop-eyebrow">{hint.eyebrow}</div>
        <div className="rt-pop-title">{hint.title}</div>
        <p className="rt-pop-text">{hint.text}</p>
        <div className="rt-pop-foot">
          {total > 1 && (
            <span className="rt-pop-step">
              {step} из {total}
            </span>
          )}
          <button type="button" className="rt-btn rt-pop-skip" onClick={onSkip}>
            Пропустить
          </button>
          <button type="button" className="rt-btn rt-pop-ok" onClick={onOk}>
            {hint.open ? "Открыть" : "Понятно"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── метка «новое» в меню ───────────────────────── */

/**
 * Разделы с меткой «новое»: новые разделы релиза, пока человек в них не
 * заходил и не прошло 7 дней с выкладки.
 */
export function useNewSections(): (id: string) => boolean {
  const { data: me } = useMe();
  const q = useMyReleaseViews(!!me && !tourSkipped());
  return useMemo(() => {
    if (!q.data) return () => false;
    const fresh = new Set<RouteId>();
    for (const r of RELEASE_TOURS) {
      const until = new Date(`${r.date}T00:00:00`).getTime() + NEW_LABEL_DAYS * 86_400_000;
      if (Date.now() > until) continue;
      const v = q.data.views.find((x) => x.version === r.version);
      const visited = new Set(v?.sectionsVisited ?? []);
      for (const id of newSectionRoutes(r)) if (!visited.has(id)) fresh.add(id);
    }
    return (id: string) => fresh.has(id as RouteId);
  }, [q.data]);
}

// На аналитике фиксированная кнопка закрывала нижнюю навигацию и уезжала за край телефона.
function AnalyticsResume({label, resume, hide}: {label: string; resume: () => void; hide: () => void}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById("analytics-release-notice")); }, []);
  return slot ? createPortal(
    <div className="flex items-center rounded-xl bg-surface shadow-card-sm">
      <button type="button" className="min-h-11 flex-1 px-3 text-left text-[13px] font-semibold text-blue-700" onClick={resume}>
        Продолжить знакомство с {label}
      </button>
      <button type="button" aria-label="Скрыть до следующего входа" className="an-tool shrink-0" onClick={hide}>
        <X size={15}/>
      </button>
    </div>, slot) : null;
}
