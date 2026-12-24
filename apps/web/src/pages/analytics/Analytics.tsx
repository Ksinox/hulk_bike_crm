import { useTabScroll } from "@/lib/useTabScroll";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BottomTabs } from "@/mobile/BottomTabs";
import {
  Check,
  ChevronDown,
  CalendarDays, RefreshCw, Target, Eye,
  LayoutGrid,
  MonitorUp,
  Plus,
  RotateCcw,
  Settings2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { useMe } from "@/lib/api/auth";
import { Topbar } from "@/pages/dashboard/Topbar";
import { useIsMobile, useIsTabletScreen } from "@/lib/useIsMobile";
import { SensitiveToggle } from "@/components/Sensitive";
import {
  DEFAULT_BOARD,
  PERIOD_LABEL,
  useAnalyticsBoard,
  useSaveAnalyticsBoard,
  type Board,
  type BoardPeriod,
  type BoardTile,
} from "./board";
import {
  METRICS,
  METRIC_BY_ID,
  METRIC_GROUP_LABEL,
  fixedMonth, periodRange,
  useMetricAllowed,
  useMetricValues,
  type MetricGroup,
} from "./metrics";
import { AnalyticsTile } from "./AnalyticsTile";
import { PlanSummaryTile } from "./PlanSummaryTile";
import { Plans, GoalEditor } from "./Plans";
import "./analytics.css";
import { Overview } from "./Overview";
import { MobileBoardEditor } from "./MobileBoardEditor";
import { useFlip } from "./useFlip";
import { useFitLayout } from "./useFitLayout";
import { useTileDrag } from "./useTileDrag";

const PERIODS: BoardPeriod[] = ["today", "week", "month", "billing", "year"];

/** Канал к окну второго монитора: оно показывает период, выбранный здесь. */
export const WALL_PERIOD_CHANNEL = "hulk-analytics-wall-period";
type Section = "overview" | "plans" | "setup";

export function Analytics() {
  const isMobile = useIsMobile();
  // Планшет (07.09): оболочка десктопная, но экран узкий и работают пальцем.
  // Такой экран получает поточную раскладку — как на телефоне, только в две
  // колонки; плотная сетка «обзора» на нём обрезала половину заголовков.
  const isTablet = useIsTabletScreen() && !isMobile;
  const flow = isMobile || isTablet;
  const { data: me } = useMe();
  const canEdit = me?.role === "director" || me?.role === "creator" || me?.role === "admin";
  const boardQ = useAnalyticsBoard();
  const save = useSaveAnalyticsBoard();

  const [section, setSection] = useState<Section>("overview");
  const sectionScroll = useTabScroll(section,setSection);
  const [draft, setDraft] = useState<Board | null>(null);
  // 14.09: плиток без права нет ни на миниатюре, ни в раскладке — соседние
  // занимают их место. При сохранении они возвращаются в доску, чтобы не
  // пропасть у директора.
  const allowed = useMetricAllowed();
  const serverBoard = boardQ.data?.board ?? DEFAULT_BOARD;
  const hiddenTiles = useMemo(
    () => serverBoard.tiles.filter((t) => !allowed(t.metric)),
    [serverBoard, allowed],
  );
  const visibleBoard = useMemo(
    () => ({ ...serverBoard, tiles: serverBoard.tiles.filter((t) => allowed(t.metric)) }),
    [serverBoard, allowed],
  );
  const [direction, setDirection] = useState(0);
  const [picked, setPicked] = useState<BoardPeriod | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [list, setList] = useState(false);
  const [search, setSearch] = useState("");
  const [syncing, setSyncing] = useState(false);
  const editing = section === "setup";
  const asList = flow || list;
  const board = useMemo(() => editing ? draft ?? visibleBoard
    : section === "overview" && picked ? {...visibleBoard, period: picked} : visibleBoard,
    [draft, editing, picked, section, visibleBoard]);

  const periodOf = useMemo(() => {
    const map = new Map(board.tiles.map((t) => [t.metric, t.period ?? null]));
    return (metricId: string): BoardPeriod =>
      fixedMonth(metricId) ? "month" : (section === "overview" ? board.period : map.get(metricId) ?? board.period);
  }, [board, section]);
  const report = useMetricValues(periodOf);
  const { values } = report;

  const boardRef = useRef(board);
  boardRef.current = board;

  const patchTile = (index: number, patch: Partial<BoardTile>) =>
    setDraft((prev) => {
      const base = prev ?? boardRef.current;
      return { ...base, tiles: base.tiles.map((t, i) => (i === index ? { ...t, ...patch } : t)) };
    });
  const removeTile = (index: number) =>
    setDraft((prev) => {
      const base = prev ?? boardRef.current;
      return { ...base, tiles: base.tiles.filter((_, i) => i !== index) };
    });
  const addTile = (metric: string) =>
    setDraft((prev) => {
      const base = prev ?? boardRef.current;
      if (base.tiles.some((t) => t.metric === metric)) return base;
      const def = METRIC_BY_ID.get(metric);
      const big = def?.group === "plan" || def?.percentValue;
      return {
        ...base,
        tiles: [
          ...base.tiles,
          { metric, w: big ? 2 : 1, h: big ? 2 : 1, plan: null, period: def?.defaultPeriod ?? null },
        ],
      };
    });

  /* ---- перетаскивание ---- */
  const gridRef = useRef<HTMLDivElement>(null);
  const move = useCallback((from: number, to: number) => {
    setDraft((prev) => {
      const base = prev ?? boardRef.current;
      const tiles = [...base.tiles];
      const [moved] = tiles.splice(from, 1);
      if (!moved) return base;
      tiles.splice(to, 0, moved);
      return { ...base, tiles };
    });
  }, []);
  const { drag, start: startDrag } = useTileDrag(move);
  const spans = useMemo(() => board.tiles.map((t) => ({ w: t.w, h: t.h })), [board.tiles]);
  // Конструктор — стена в миниатюре: раскладку считаем от размера ЭКРАНА,
  // как её посчитает второй монитор, а рисуем в уменьшенном боксе той же
  // пропорции. Что настроил — то и увидишь.
  const [win, setWin] = useState(() => ({
    w: typeof window === "undefined" ? 1920 : window.innerWidth,
    h: typeof window === "undefined" ? 1080 : window.innerHeight,
  }));
  useEffect(() => {
    const onResize = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  // Планшет в телефонном слое (15.09): места хватает, поэтому кнопки шапки
  // переносятся на вторую строку, а не уезжают в прокрутку за край.
  const tabletLayer = isMobile && win.w >= 768;
  const phone = isMobile && !tabletLayer;
  const wallBox = useMemo(() => {
    // На телефоне окно вертикальное, а второй монитор — горизонтальный.
    // Считать миниатюру по форме телефона было бы враньём, поэтому там
    // берём обычный монитор 16:9.
    if (flow) return { w: 1600, h: 780 };
    const vmin = Math.min(win.w, win.h) / 100;
    return { w: win.w - 3.2 * vmin, h: win.h - 3.2 * vmin - 11 * vmin };
  }, [win, flow]);
  const fit = useFitLayout(gridRef, spans, { gap: 14, minCellH: 130, box: wallBox });
  // Колонки берём из раскладки стены и на телефоне тоже: миниатюра должна
  // показывать ровно то, что окажется на втором мониторе.
  const cols = fit.cols;
  const flipKey = board.tiles.map((t) => `${t.metric}:${t.w}x${t.h}`).join("|");
  useFlip(gridRef, flipKey, editing);

  const onSave = async (next: Board) => {
    if (save.isPending || !canEdit || !boardQ.isSuccess) return;
    try {
      await save.mutateAsync({ ...next, tiles: [...next.tiles, ...hiddenTiles] });
      if (editing) { setDraft(null); setPicked(null); }
      setGoal(null);
      toast.success(goal ? "План сохранён" : "Настройки сохранены");
    } catch {
      toast.error("Не удалось сохранить доску");
    }
  };

  // 15.09: второй монитор показывает период, выбранный на этом экране, — и
  // переключается следом, если его поменять при открытой стене.
  useEffect(() => {
    if (section === "plans" || typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(WALL_PERIOD_CHANNEL);
    ch.postMessage({ period: board.period });
    return () => ch.close();
  }, [board.period, section]);

  const openWall = () => {
    const url = `${window.location.pathname}?screen=analytics-wall&period=${board.period}`;
    const win = window.open(url, "hulk-analytics-wall");
    win?.focus?.();
    if (!win)
      toast.error("Браузер заблокировал окно", "Разрешите всплывающие окна для CRM.");
  };

  const range = periodRange(board.period);
  const fmt = (d: Date) => d.toLocaleDateString("ru-RU", {day:"numeric",month:"short", timeZone:"Europe/Moscow"}).replace(".", "");
  const dates = fmt(range.from) === fmt(range.to) ? fmt(range.from) : fmt(range.from) + " – " + fmt(range.to);
  const hidden = METRICS.filter(
    (m) => allowed(m.id) && m.title.toLowerCase().includes(search.trim().toLowerCase()) && !board.tiles.some((t) => t.metric === m.id),
  );

  return (
    <main ref={sectionScroll.ref}
      className={cn(
        "an-root flex min-w-0 flex-1 flex-col gap-3",
        // Экран помещается в окно целиком: корень — ровно высота окна.
        // На телефоне и планшете высоту не фиксируем: там страница
        // прокручивается, иначе блоки сплющиваются в нечитаемую кашу.
        !flow && "h-[100dvh] overflow-hidden p-[18px]",
        isTablet && "min-h-[100dvh] p-[18px]",
      )}
    >
      {!isMobile && <Topbar />}

      <header className="an-controls">
        {!isMobile && <h1 className="font-display text-[30px] font-extrabold leading-none text-ink">Аналитика</h1>}
        <BottomTabs phone>
          <div className="an-nav an-switch" role="group" aria-label="Раздел аналитики">
            <SectionTab active={section === "overview"} onClick={() => sectionScroll.open("overview")} icon={<Eye size={16}/>}>Обзор</SectionTab>
            <SectionTab active={section === "plans"} onClick={() => sectionScroll.open("plans")} icon={<Target size={16}/>}>План и факт</SectionTab>
            {canEdit && <SectionTab active={editing} onClick={() => sectionScroll.open("setup")} icon={<Settings2 size={16}/>}>{draft ? "Экран •" : "Экран"}</SectionTab>}
          </div>
        </BottomTabs>
        <div className="an-tools">
          {section === "plans" && phone && <b className="mr-auto text-base">Цели команды</b>}
          {section !== "plans" && <label className="an-select">
            <CalendarDays size={16}/><span>{phone && board.period === "billing" ? "Расчёт" : PERIOD_LABEL[board.period]}</span>
            <span className="text-muted">{dates}</span><ChevronDown size={14}/>
            <select aria-label="Период аналитики" value={board.period} onChange={event => {
              const period = event.currentTarget.value as BoardPeriod;
              if (editing) setDraft({...board, period});
              else setPicked(period);
            }}>
              {PERIODS.map(p => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
            </select>
          </label>}
          <SensitiveToggle compact className="shrink-0" />
          <button type="button" className="an-tool" aria-label="Обновить показатели" title="Обновить показатели" disabled={syncing}
            onClick={async () => { setSyncing(true); try { await Promise.all([report.refresh(),boardQ.refetch()]); } finally {setSyncing(false);} }}>
            <RefreshCw className={syncing ? "motion-safe:animate-spin" : ""} size={16}/>
          </button>
          {!isMobile && <button type="button" onClick={openWall} className="an-tool" title="На второй монитор" aria-label="На второй монитор">
            <MonitorUp size={17}/>{!flow && <span>На монитор</span>}
          </button>}
        </div>
      </header>
      <div id="analytics-release-notice" className="empty:hidden shrink-0" />
      {section === "overview" && canEdit && picked && picked !== serverBoard.period && !draft && (
        <button className="an-link self-end" disabled={save.isPending || !boardQ.isSuccess} onClick={() => onSave(board)}>Сделать период основным</button>
      )}
      {editing && <div className="an-actions">
        {!flow && <div className="an-switch mr-auto">
          <button aria-pressed={!asList} onClick={() => setList(false)}>Макет</button>
          <button aria-pressed={asList} onClick={() => setList(true)}>Списком</button>
        </div>}
        <button className="an-tool" disabled={!draft || save.isPending} onClick={() => setDraft(null)}><RotateCcw size={15}/><span>Отменить</span></button>
        <button className="an-primary" disabled={!draft || save.isPending || !boardQ.isSuccess} onClick={() => draft && onSave(draft)}><Check size={16}/>Сохранить</button>
      </div>}
      {(report.failed || boardQ.isError) && <div className="an-warning" role="alert">Часть данных недоступна. Обновите показатели.</div>}
      {goal && <GoalEditor key={goal} board={board} id={goal} close={() => setGoal(null)}
        setup={editing} saving={save.isPending} apply={next => {
          if (editing) { setDraft(next); setGoal(null); } else void onSave(next);
        }}/>}
      {report.pending || boardQ.isPending ? (
        <div className="an-panel flex flex-1 items-center justify-center" role="status"><RefreshCw className="motion-safe:animate-spin text-blue-600" aria-label="Получаем показатели"/></div>
      ) : section === "overview" ? (
        <div className={cn("min-w-0", !flow && "min-h-0 overflow-y-auto")}>
          <Overview active={direction} setActive={setDirection} key={me?.id} board={board} values={values} periodOf={periodOf} user={String(me?.id)} openPlans={() => setSection("plans")}/>
        </div>
      ) : section === "plans" ? (
        <div className={cn("min-w-0", !flow && "min-h-0 overflow-y-auto")}>
          {draft && <p className="an-warning">Сохраните изменения экрана, чтобы редактировать планы.</p>}
          <Plans board={board} values={values} periodOf={periodOf} edit={canEdit && !draft && boardQ.isSuccess ? setGoal : undefined}/>
        </div>
      ) : (
        <div className={cn("flex min-h-0 flex-1 gap-3", flow ? "flex-col" : "flex-row")}>
          <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col gap-2", asList && !flow && "overflow-y-auto")}>
            {!flow && !list && <p className="text-[13px] text-muted">Меняйте порядок за ручку и размер за нижний угол. Нажмите на мишень, чтобы задать план.</p>}
            {/* Тёмный бокс пропорций экрана — стена как она есть, только меньше */}
            <div
              className={cn(
                "flex min-h-0 items-start justify-center",
                asList ? "shrink-0" : "flex-1", list && !flow && "hidden", flow && "an-mini",
              )}
            >
            <div
              ref={gridRef}
              data-grid
              className="grid max-h-full max-w-full gap-[0.7vmin] rounded-[18px] bg-[#070b14] p-[0.8vmin]"
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${fit.rows}, minmax(0, 1fr))`,
                aspectRatio: `${wallBox.w} / ${wallBox.h}`,
                width: flow ? 1600 : "100%",
                ...(flow ? {maxWidth: "none", flexShrink: 0, zoom: Math.min(1, (win.w - 48) / 1600)} : {}),
                gridAutoFlow: "row dense",
              }}
            >
              {board.tiles.map((tile, i) => {
                const def = METRIC_BY_ID.get(tile.metric);
                if (!def) return null;
                const shared = {
                  index: i,
                  cols,
                  wall: true,
                  editing: !asList,
                  onRemove: () => removeTile(i),
                  onResize: (w: number, h: number) => patchTile(i, { w, h }),
                  onDragStart: (e: React.PointerEvent) => startDrag(i, e),
                  ghost: drag?.index === i,
                };
                if (def.group === "plan") {
                  return (
                    <PlanSummaryTile
                      key={tile.metric}
                      tile={tile}
                      tiles={board.tiles}
                      values={values}
                      periodOf={periodOf}
                      {...shared}
                    />
                  );
                }
                return (
                  <AnalyticsTile
                    key={tile.metric}
                    def={def}
                    value={values[tile.metric]}
                    tile={tile}
                    period={periodOf(tile.metric)}
                    onPlan={() => setGoal(tile.metric)}
                    {...shared}
                  />
                );
              })}
            </div>
            </div>

            {/* На телефоне доску правим списком — пальцем это надёжнее,
                чем тянуть уголки в миниатюре. */}
            {asList && (
              <MobileBoardEditor
                board={board}
                cols={cols}
                onMove={(from, to) => move(from, to)}
                onResize={(i, w, h) => patchTile(i, { w, h })}
                onPlan={setGoal}
                onRemove={(i) => removeTile(i)}
              />
            )}
          </div>

          {/* Каталог показателей */}
          <details open={!flow} className={cn("min-h-0 shrink-0 rounded-[20px] bg-surface shadow-card-sm", flow ? "an-catalog" : "w-[296px] overflow-y-auto")}>
            <summary className="flex cursor-pointer items-center justify-between p-4 text-sm font-bold"><LayoutGrid size={16}/>Добавить показатель<ChevronDown size={16}/></summary>
            <aside
            className={cn(
              "flex w-full shrink-0 flex-col gap-3 px-4 pb-4",
              !flow && "overflow-y-auto",
            )}
          >
            <input type="search" className="an-search" placeholder="Поиск показателя" aria-label="Поиск показателя" value={search} onChange={e => setSearch(e.target.value)}/>
            {hidden.length === 0 ? (
              <div className="text-[12.5px] text-muted">{search ? "Нет совпадений среди доступных показателей." : "Все показатели уже на доске."}</div>
            ) : (
              (["rent", "sales", "service", "buyout", "plan"] as MetricGroup[]).map((g) => {
                const items = hidden.filter((m) => m.group === g);
                if (items.length === 0) return null;
                return (
                  <div key={g} className="flex flex-col gap-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-2">
                      {METRIC_GROUP_LABEL[g]}
                    </div>
                    {items.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => { addTile(m.id); setSearch(""); toast.success("Добавлено на экран", m.title); }}
                        className="flex items-start gap-2 rounded-xl bg-surface-soft p-2.5 text-left transition-colors hover:bg-blue-50"
                      >
                        <Plus size={13} className="mt-0.5 shrink-0 text-blue-600" />
                        <span className="min-w-0">
                          <span className="block text-[13px] font-bold text-ink">
                            {m.title}
                            {m.comingSoon && (
                              <span className="ml-1.5 rounded-full bg-surface px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-muted-2">
                                скоро
                              </span>
                            )}
                          </span>
                          <span className="block text-[11.5px] leading-snug text-muted">{m.about}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })
            )}
          </aside></details>
        </div>
      )}

      {/* Плитка «в руке» при перетаскивании */}
      {drag && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[9999]"
          style={{
            left: drag.x - drag.offsetX,
            top: drag.y - drag.offsetY,
            width: drag.width,
            height: drag.height,
            transform: "rotate(-1.5deg) scale(1.03)",
            filter: "drop-shadow(0 24px 48px rgba(15,23,42,0.28))",
          }}
          dangerouslySetInnerHTML={{ __html: drag.html }}
        />
      )}
    </main>
  );
}

function SectionTab({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
    >
      {icon}
      {children}
    </button>
  );
}
