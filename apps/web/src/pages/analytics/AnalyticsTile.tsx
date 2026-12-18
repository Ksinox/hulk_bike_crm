import { MetricPeriods } from "./MetricPeriods";
import { useState } from "react";
import {
  Bike,
  Gift,
  GripVertical,
  Receipt,
  Target,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Sensitive } from "@/components/Sensitive";
import { useSensitiveRevealed } from "@/lib/sensitive";
import type { BoardPeriod, BoardTile } from "./board";
import { METRIC_GROUP_UI, type MetricDef, type MetricValue } from "./metrics";
import { planState, planTail, STATUS_UI } from "./status";
import { DoneBadge, HalfRing, PlanBarThick } from "./Gauge";
import { ResizeHandle } from "./ResizeHandle";

/**
 * Плитка показателя (07.09, четвёртая правка — «с десяти метров непонятно»).
 *
 * Схема, по которой собрана плитка:
 *  1. Заголовок читается ПЕРВЫМ: обычный регистр, жирный, крупный (около
 *     40% от цифры), слева иконка направления в цветном квадратике —
 *     «это про продажи» видно раньше, чем прочитано слово.
 *  2. Один тип визуала на один тип показателя:
 *       • процент (загрузка парка)     → радиальный гейдж до нормы 100%;
 *       • показатель с планом          → огромная цифра + толстая шкала + %;
 *       • показатель без плана         → огромная цифра + подпись.
 *  3. Цифра заполняет плитку: кегль считается от высоты плитки И от длины
 *     числа, поэтому «4» выходит гигантской, а «274 000 ₽» — во всю ширину.
 *  4. Всё в единицах контейнера (cqh/cqw) — ничего не обрезается ни на
 *     ноутбуке, ни на мониторе под потолком.
 */

const GROUP_ICON = {
  bike: Bike,
  wallet: Wallet,
  wrench: Wrench,
  receipt: Receipt,
  target: Target,
} as const;

export function AnalyticsTile({
  def,
  value,
  tile,
  period,
  wall = false,
  compact = false,
  cols = 4,
  primary = false,
  editing = false,
  onResize,
  onRemove,
  onPlan,
  onDragStart,
  ghost,
  index,
}: {
  def: MetricDef;
  value: MetricValue | undefined;
  tile: BoardTile;
  period: BoardPeriod;
  wall?: boolean;
  /** Телефон: одна колонка, высота по содержимому. */
  compact?: boolean;
  cols?: number;
  /** Единственный тёмный блок-герой на светлой доске. */
  primary?: boolean;
  editing?: boolean;
  onResize?: (w: number, h: number) => void;
  onRemove?: () => void;
  onPlan?: (plan: number | null, bonus?: number | null) => void;
  onDragStart?: (e: React.PointerEvent) => void;
  ghost?: boolean;
  index?: number;
}) {
  const [planOpen, setPlanOpen] = useState(false);
  const [planDraft, setPlanDraft] = useState(
    tile.plan != null ? String(tile.plan) : "",
  );
  const [bonusDraft, setBonusDraft] = useState(
    tile.bonus != null && tile.bonus > 0 ? String(tile.bonus) : "",
  );
  const w = Math.min(tile.w, cols);
  const h = compact ? 1 : tile.h;
  const hero = primary && !wall;
  const dark = hero || wall;
  const revealed = useSensitiveRevealed();
  const hidden = !!def.sensitive && !revealed;

  const planValue =
    !def.comingSoon && tile.plan != null && tile.plan > 0 ? tile.plan : null;
  const state =
    planValue != null
      ? planState(value?.value ?? 0, planValue, !!def.periodic, period)
      : null;
  const tone = value?.tone ?? "neutral";
  const ui = state ? STATUS_UI[state.status] : null;
  // Правки 7.0 (п.12): премия за выполнение плана — видна в самой плитке.
  const bonus = planValue != null && tile.bonus != null && tile.bonus > 0 ? tile.bonus : null;
  const group = METRIC_GROUP_UI[def.group];
  const GroupIcon = GROUP_ICON[group.icon];

  // Загрузка парка: дуга рисует сам показатель, засечка — план.
  const gaugeMode = !!def.percentValue && state != null && !compact;
  const gaugeState =
    gaugeMode && state
      ? {
          ...state,
          pct: Math.round(value?.value ?? 0),
          expectedPct: Math.min(100, planValue!),
        }
      : null;

  const spanStyle = {
    gridColumn: `span ${w}`,
    gridRow: `span ${h}`,
  };

  if (ghost) {
    return (
      <div
        data-tile-index={index}
        data-flip-key={def.id}
        style={{ ...spanStyle, borderRadius: 22 }}
        className={cn(
          "border-2 border-dashed",
          wall ? "border-white/25 bg-white/[0.03]" : "border-ink/20 bg-ink/[0.03]",
        )}
      />
    );
  }

  const display = value?.display ?? "—";
  const numberTone = dark
    ? tone === "bad"
      ? "text-red-400"
      : "text-white"
    : tone === "bad"
      ? "text-red-ink"
      : "text-ink";

  return (
    <div
      data-tile-index={index}
      data-flip-key={def.id}
      style={{
        ...spanStyle,
        // Контейнер — сама плитка; cq-единицы внутри считаются от неё.
        // На самой плитке cq-единицы использовать нельзя (считались бы
        // от окна), поэтому отступы — на внутренней обёртке ниже.
        containerType: compact ? "inline-size" : "size",
        borderRadius: 22,
        minHeight: compact ? 150 : undefined,
      }}
      className={cn(
        "group/tile relative min-h-0 min-w-0 overflow-hidden",
        hero
          ? "bg-ink"
          : wall
            ? "bg-white/[0.035] ring-1 ring-inset ring-white/[0.07]"
            : "bg-surface ring-1 ring-inset ring-black/[0.05]",
        editing && "select-none",
      )}
    >
      {hero && <HeroTexture />}

      <div
        style={{ padding: compact ? 16 : "clamp(10px, 4.5cqmin, 40px)" }}
        className={cn("flex min-h-0 min-w-0 flex-col", !compact && "absolute inset-0")}
      >
      {/* ---- Заголовок: иконка направления + название ---- */}
      <div className="relative flex shrink-0 items-center justify-between gap-2">
        <div
          style={{ fontSize: titleSize(compact) }}
          className={cn(
            "flex min-w-0 items-center gap-[0.5em] font-bold leading-tight",
            dark ? "text-white/85" : "text-ink",
          )}
        >
          <span
            className={cn(
              "flex h-[1.5em] w-[1.5em] shrink-0 items-center justify-center rounded-[0.4em]",
              dark ? group.chipDark : group.chip,
            )}
          >
            <GroupIcon className="h-[0.95em] w-[0.95em]" />
          </span>
          <span className="truncate">{def.title}</span>
          {state?.done && !hidden && (
            <DoneBadge wall={dark} withText={false} className="ml-[0.2em]" />
          )}
        </div>
        {editing && (
          <div
            className={cn(
              "absolute -right-1 -top-1 z-10 flex shrink-0 items-center gap-0.5 rounded-lg px-1 transition-opacity",
              dark ? "bg-ink/80" : "bg-surface/90",
              compact ? "opacity-100" : "opacity-0 group-hover/tile:opacity-100",
            )}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span
              title="Перетащить"
              onPointerDown={onDragStart}
              className={cn(
                "flex h-7 w-7 cursor-grab items-center justify-center rounded-md active:cursor-grabbing",
                dark
                  ? "text-white/50 hover:bg-white/15 hover:text-white"
                  : "text-muted-2 hover:bg-surface-soft hover:text-ink",
              )}
            >
              <GripVertical size={16} />
            </span>
            {def.planable && !def.comingSoon && (
              <button
                type="button"
                title="План"
                onClick={() => setPlanOpen((v) => !v)}
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-md",
                  dark
                    ? "text-white/50 hover:bg-white/15 hover:text-white"
                    : planValue != null
                      ? "text-blue-600 hover:bg-surface-soft"
                      : "text-muted-2 hover:bg-surface-soft hover:text-ink",
                )}
              >
                <Target size={14} />
              </button>
            )}
            <button
              type="button"
              title="Убрать с доски"
              onClick={onRemove}
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-md",
                dark
                  ? "text-white/50 hover:bg-red-500/30 hover:text-white"
                  : "text-muted-2 hover:bg-red-soft hover:text-red-ink",
              )}
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>

      {/* ---- Тело ---- */}
      {value?.periods && (!planValue || value.periods.some(p => p.primary)) ? (
        <MetricPeriods periods={value.periods} dark={dark} compact={compact} plan={planValue} />
      ) : gaugeMode && gaugeState ? (
        /* Процент: гейдж до нормы занимает всё, что осталось */
        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center">
          <div className="flex min-h-0 w-full flex-1 items-center justify-center py-[1cqh]">
            <HalfRing state={gaugeState} wall={dark} hidden={hidden} showLabels fill />
          </div>
          {value?.caption && (
            <div
              style={{ fontSize: captionSize(compact) }}
              className={cn(
                "a-hide-xs w-full truncate text-center font-semibold",
                dark ? "text-white/60" : "text-muted",
              )}
            >
              {value.caption}
              {value.extra ? ` · ${value.extra}` : ""}
              {planValue != null ? ` · норма ${def.format(planValue)}` : ""}
            </div>
          )}
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col justify-center overflow-hidden">
          <div
            style={{ fontSize: numberSize(planValue != null ? `${display} /${planTail(display, def.format(planValue))}` : display, !!state, compact), lineHeight: 1 }}
            className={cn(
              "truncate font-display font-extrabold leading-[0.95] tracking-[-0.035em] tabular-nums",
              // Правки 7.0: «факт / план» и есть чипс — горит цветом статуса.
              state && !hidden ? (dark ? ui!.inkWall : ui!.ink) : numberTone,
            )}
            data-plan-fact={state ? state.status : undefined}
          >
            {def.sensitive ? <Sensitive dark={dark}>{display}</Sensitive> : display}
            {planValue != null && (
              // План сразу за цифрой: «4 /50» читается как «4 из 50» с одного взгляда.
              <span className={cn("ml-[0.12em] font-bold", dark ? "text-white/40" : "text-muted-2")} style={{ fontSize: "0.46em" }}>
                /{planTail(display, def.format(planValue))}
              </span>
            )}
          </div>
          {value?.caption && (
            <div
              style={{ fontSize: captionSize(compact), marginTop: "0.9cqh" }}
              className={cn(
                "a-hide-xs truncate",
                dark ? "text-white/55" : "text-muted",
              )}
            >
              {value.caption}
              {value.extra && <span className="a-hide-sm"> · {value.extra}</span>}
            </div>
          )}
        </div>
      )}

      {/* ---- План: толстая шкала до нормы; правки 7.0 — без процента,
             вместо него премия за выполнение («выполнишь план — получишь»). ---- */}
      {state && !gaugeMode && (
        <footer className="relative flex shrink-0 flex-col" style={{ gap: "1.1cqh" }}>
          <PlanBarThick state={state} wall={dark} hidden={hidden} className="w-full" />
          {bonus != null && (
            <div
              style={{ fontSize: captionSize(compact) }}
              className={cn(
                "flex min-w-0 items-center gap-[0.4em] truncate font-bold",
                state.done ? (dark ? "text-emerald-300" : "text-emerald-700") : dark ? "text-amber-200" : "text-amber-700",
              )}
              data-plan-bonus
            >
              <Gift className="h-[1.1em] w-[1.1em] shrink-0" />
              <span className="truncate">
                {/* На узкой плитке остаётся «🎁 5 000 ₽» — фраза не обрезается. */}
                <span className="a-hide-narrow">
                  {state.done ? "План выполнен — премия " : "Выполнишь план — получишь "}
                </span>
                {fmtRub(bonus)}
              </span>
            </div>
          )}
        </footer>
      )}

      </div>

      {editing && onResize && !compact && (
        <ResizeHandle w={tile.w} h={tile.h} cols={cols} onChange={onResize} dark={dark} />
      )}

      {editing && planOpen && (
        <div
          className="absolute inset-x-3 bottom-3 z-20 flex flex-col gap-1.5 rounded-xl border border-border bg-surface p-2.5 shadow-card"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="text-[11.5px] leading-snug text-muted">
            <b className="text-ink">План — {planHint(def)}.</b>{" "}
            {def.id === "sales.urgent" || def.id === "buyout.new" ? "За текущий месяц." :
              def.periodic ? "Сколько должно быть за выбранный период." : "Сколько должно быть сейчас."}
          </div>
          <div className="relative">
            <input
              inputMode="numeric"
              value={bonusDraft}
              onChange={(e) => setBonusDraft(e.target.value.replace(/[^\d]/g, "").slice(0, 8))}
              placeholder="Премия за 100% — необязательно"
              aria-label="Премия за выполнение плана"
              className="h-8 w-full rounded-lg border border-border bg-surface pl-2 pr-9 text-[13px] font-bold tabular-nums outline-none focus:border-blue-600"
            />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[12px] font-bold text-muted-2">₽</span>
          </div>
          <div className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <input
              autoFocus
              inputMode="numeric"
              aria-label={"План · " + def.title}
              value={planDraft}
              onChange={(e) => {
                let v = e.target.value.replace(/[^\d]/g, "");
                if (def.percentValue && Number(v) > 100) v = "100";
                setPlanDraft(v);
              }}
              placeholder={def.percentValue ? "например, 90" : def.format(1).includes("₽") ? "например, 300000" : "например, 10"}
              className="h-8 w-full rounded-lg border border-border bg-surface pl-2 pr-9 text-[13px] font-bold tabular-nums outline-none focus:border-blue-600"
            />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[12px] font-bold text-muted-2">
              {planUnit(def)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const plan = planDraft ? Number(planDraft) : null;
              onPlan?.(plan, plan != null && bonusDraft ? Number(bonusDraft) : null);
              setPlanOpen(false);
            }}
            className="h-8 rounded-lg bg-ink px-3 text-[12px] font-bold text-white"
          >
            ОК
          </button>
          {planValue != null && (
            <button
              type="button"
              title="Убрать план"
              onClick={() => {
                setPlanDraft("");
                setBonusDraft("");
                onPlan?.(null, null);
                setPlanOpen(false);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-2 hover:bg-red-soft hover:text-red-ink"
            >
              <X size={13} />
            </button>
          )}
          </div>
        </div>
      )}
    </div>
  );
}

const fmtRub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`;

/** Единица плана: %, ₽ или штуки — чтобы было понятно, что вбивать. */
function planUnit(def: MetricDef): string {
  if (def.percentValue) return "%";
  if (def.format(1).includes("₽")) return "₽";
  return "шт";
}

function planHint(def: MetricDef): string {
  if (def.percentValue) return "в процентах, норма загрузки (например, 90)";
  if (def.format(1).includes("₽")) return "сумма в рублях";
  return "количество, штук";
}

/* ------------------------------------------------------------------ */

/** Заголовок ≈ 13% высоты плитки, но не шире плитки. */
function titleSize(compact: boolean): string {
  return compact ? "17px" : "max(12px, min(11cqh, 6.2cqw, 34px))";
}

function captionSize(compact: boolean): string {
  return compact ? "13px" : "max(10px, min(8.5cqh, 5cqw, 26px))";
}

/**
 * Цифра во всю ширину: ширина знака у дисплейного шрифта ≈ 0.6em, значит
 * кегль ≤ 92cqw / (0.6 × знаков). Сверху ограничиваем высотой — чтобы
 * с толстой шкалой и подписью всё влезло.
 */
function numberSize(display: string, withPlan: boolean, compact: boolean): string {
  if (compact) return "40px";
  const [main, tail] = display.split(" /");
  const chars =
    Math.max(1, main!.replace(/\s/g, "").length + (main!.includes(" ") ? 0.4 : 0)) +
    (tail ? (tail.replace(/\s/g, "").length + 1) * 0.46 : 0);
  const byWidth = (86 / (0.6 * chars)).toFixed(1);
  // По высоте: заголовок ~12%, отступы ~18%, подвал с планом ~24% —
  // цифре остаётся треть плитки, без плана — почти половина.
  const byHeight = withPlan ? 26 : 40;
  return `max(20px, min(${byHeight}cqh, ${byWidth}cqw))`;
}

/** Диагональная штриховка под радиальной маской — из образца заказчика. */
function HeroTexture() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 opacity-30"
      style={{
        backgroundImage:
          "repeating-linear-gradient(45deg, #808080 0px 1px, transparent 1px 10px)",
        WebkitMaskImage:
          "radial-gradient(ellipse 80% 50% at 100% 0%, #000 70%, transparent 110%)",
        maskImage:
          "radial-gradient(ellipse 80% 50% at 100% 0%, #000 70%, transparent 110%)",
      }}
    />
  );
}
