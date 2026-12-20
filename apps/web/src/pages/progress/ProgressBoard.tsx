import { useEffect, useState } from "react";
import { PaymentComparison } from "./PaymentComparison";
import { DevelopmentStudio } from "./DevelopmentStudio";
import { Check, ChevronDown, Download, Loader2, Maximize2, X } from "lucide-react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import {
  completedStages,
  currentStage,
  progressGroups,
  stageItems,
  type ProgressStage,
  type ProgressItem,
  type ProgressStatus,
  type ProgressStep,
  type StoryImage,
} from "@/data/progress";

/**
 * Кадры пересъёмок живут под теми же именами файлов, из-за чего браузер
 * показывал старые версии из кэша (заказчик ловил «противоречие»: текст
 * новый — картинка старая). ?v=<билд> заставляет браузер перечитать
 * картинки после каждого деплоя; между деплоями кэш работает как обычно.
 */
function shotSrc(src: string): string {
  return `${src}?v=${__BUILD_VERSION__}`;
}

const MONTHS_RU = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];
function fmtDate(iso: string, withYear = false): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_RU[(m ?? 1) - 1]}${withYear ? ` ${y}` : ""}`;
}
/** Если этап переходит через Новый год, указываем год у обеих дат. */
function stagePeriod(st: ProgressStage): string {
  const crossYear = st.from.slice(0, 4) !== st.to?.slice(0, 4);
  return st.to ? `${fmtDate(st.from, crossYear)} — ${fmtDate(st.to, true)}` : `с ${fmtDate(st.from, true)}`;
}
function pluralRu(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

const STATUS_META: Record<
  ProgressStatus,
  { label: string; pill: string; dot: string; ring: string }
> = {
  live: {
    label: "Выпущено",
    pill: "bg-green-soft text-green-ink",
    dot: "bg-green-ink",
    ring: "ring-green-soft",
  },
  accepted: {
    label: "Принято",
    pill: "bg-green-soft text-green-ink",
    dot: "bg-green-ink",
    ring: "ring-green-soft",
  },
  done: {
    label: "Готово, на проверке",
    pill: "bg-blue-50 text-blue-700",
    dot: "bg-blue-600",
    ring: "ring-blue-100",
  },
  in_progress: {
    label: "В разработке",
    pill: "bg-amber-100 text-amber-800",
    dot: "bg-amber-500",
    ring: "ring-amber-100",
  },
  planned: {
    label: "Запланировано",
    pill: "bg-surface-soft text-muted",
    dot: "bg-muted-2/40",
    ring: "ring-border",
  },
};

function useProgressCards() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  // Лайтбокс: клик по скриншоту → полный экран.
  const [zoom, setZoom] = useState<StoryImage | null>(null);
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const renderItem = (it: ProgressItem) => (
    <ItemCard
      key={it.id}
      item={it}
      expanded={open.has(it.id)}
      fresh={false}
      onToggle={() => {
        toggle(it.id);
      }}
      onZoom={setZoom}
    />
  );
  const lightbox = zoom && <Lightbox img={zoom} onClose={() => setZoom(null)} />;
  return { renderItem, setOpen, lightbox };
}

export function ProgressBoard() {
  return <DevelopmentStudio period={stagePeriod(currentStage)} status={item => STATUS_META[item.status].label} />;
}

/** На вкладке «Что уже сделано» открываем историю по этапам, отдельно от выпусков. */
export function CompletedStages() {
  const [archiveOpen, setArchiveOpen] = useState<Set<string>>(new Set());
  const { renderItem, lightbox } = useProgressCards();
  return (
    <section aria-label="Завершённые этапы">
      <h2 className="font-display text-[18px] font-bold text-ink">Завершённые этапы</h2>
      <PaymentComparison />
      {completedStages.map((st) => {
        const items = stageItems(st);
        const opened = archiveOpen.has(st.key);
        return (
          <section key={st.key} className="mt-3">
            <button
              type="button"
              onClick={() =>
                setArchiveOpen((prev) => {
                  const next = new Set(prev);
                  if (next.has(st.key)) next.delete(st.key);
                  else next.add(st.key);
                  return next;
                })
              }
              aria-expanded={opened}
              className="flex w-full items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-4 text-left shadow-card-sm transition-colors hover:border-border-strong sm:px-6 sm:py-5"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green-soft text-green-ink">
                <Check size={20} strokeWidth={2.6} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[10.5px] font-bold uppercase tracking-[0.22em] text-muted-2">
                  {st.eyebrow} · завершён
                </span>
                <span className="mt-0.5 block font-display text-[19px] font-extrabold leading-tight text-ink sm:text-[22px]">
                  {st.title[0]} {st.title[1]}
                </span>
                <span className="mt-0.5 block text-[13px] text-muted">
                  {stagePeriod(st)}
                  <span className="hidden sm:inline"> · </span>
                  <span className="block whitespace-nowrap sm:inline">
                    {items.length} {pluralRu(items.length, "пункт", "пункта", "пунктов")}
                  </span>
                </span>
              </span>
              <span className="hidden shrink-0 text-[13px] font-semibold text-blue-600 sm:inline">
                {opened ? "Свернуть" : "Развернуть"}
              </span>
              <ChevronDown
                size={20}
                className={cn("shrink-0 text-muted-2 transition-transform", opened && "rotate-180")}
              />
            </button>

            {opened && (
              <StageChapters stage={st} entries={items} renderItem={renderItem} />
            )}
          </section>
        );
      })}
      {lightbox}
    </section>
  );
}

function StageChapters({ stage, entries, renderItem }: {
  stage: ProgressStage;
  entries: ProgressItem[];
  renderItem: (item: ProgressItem) => React.ReactNode;
}) {
  return (
    <div className="mt-9 flex flex-col gap-12">
      {progressGroups
        .filter((g) => stage.groups.includes(g.key))
        .map((g, gi) => {
          const items = entries.filter((i) => i.group === g.key);
          if (items.length === 0) return null;
          const acc = items.filter((i) => i.status === "accepted" || i.status === "live").length;
          return (
            <section
              key={g.key}
              style={{
                animation: "wnFadeUp .5s ease-out both",
                animationDelay: `${Math.min(140 + gi * 70, 450)}ms`,
              }}
            >
              {/* Шапка главы */}
              <div className="flex items-start gap-4 sm:gap-6">
                <span className="select-none font-display text-[40px] font-extrabold leading-none text-border-strong sm:text-[54px]">
                  {String(gi + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0 flex-1 pt-1">
                  <h2 className="font-display text-[19px] font-extrabold leading-tight text-ink sm:text-[23px]">
                    {g.title}
                  </h2>
                  {g.hint && (
                    <p className="mt-1 text-[13px] leading-snug text-muted">
                      {g.hint}
                    </p>
                  )}
                </div>
                <span className="shrink-0 rounded-full bg-surface-soft px-3 py-1 text-[12px] font-bold tabular-nums text-muted">
                  {acc}<span className="text-muted-2">/{items.length}</span>
                </span>
              </div>

              {/* Трек: линия времени + пункты */}
              <div className="relative mt-5 pl-7 sm:pl-9">
                <span className="absolute bottom-3 left-[9px] top-3 w-px bg-border sm:left-[11px]" />
                <div className="flex flex-col gap-2">{items.map(renderItem)}</div>
              </div>
            </section>
          );
        })}
    </div>
  );
}

/* ─────────────── Лайтбокс скриншота ─────────────── */

function Lightbox({ img, onClose }: { img: StoryImage; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    // Блокируем прокрутку страницы под оверлеем.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex cursor-zoom-out flex-col items-center justify-center gap-3 bg-ink/90 p-4 backdrop-blur-sm sm:p-8"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Закрыть"
        className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/25"
      >
        <X size={20} />
      </button>
      <img
        src={shotSrc(img.src)}
        alt={img.label ?? "скриншот"}
        className="max-h-[86vh] max-w-full rounded-xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      />
      {img.label && (
        <div className="max-w-2xl text-center text-[13px] leading-snug text-white/80">
          {img.label}
        </div>
      )}
    </div>,
    document.body,
  );
}

function ItemCard({
  item,
  expanded,
  fresh,
  onToggle,
  onZoom,
}: {
  item: ProgressItem;
  expanded: boolean;
  /** Пункт меняли после того, как его последний раз открывали. */
  fresh: boolean;
  onToggle: () => void;
  onZoom: (img: StoryImage) => void;
}) {
  const meta = STATUS_META[item.status];
  const hasDetail = !!(
    item.quote ||
    item.note ||
    item.shots?.length ||
    item.story?.length
  );
  return (
    <div className="relative" id={`progress-item-${item.id}`}>
      {/* Маркер на линии времени.
          Правка 31.08 (заказчик): точек было две — статусная и «свежее».
          Оставили одну: жёлтая — в пункте есть изменения с прошлого
          просмотра, серая — уже смотрели. Статус и так виден пилюлей. */}
      <span
        title={
          fresh ? "Есть изменения с прошлого просмотра" : "Просмотрено"
        }
        className={cn(
          "absolute -left-7 top-[18px] h-[9px] w-[9px] rounded-full ring-4 ring-surface transition-colors sm:-left-9",
          fresh ? "bg-amber-500" : "bg-muted-2/40",
        )}
      />

      <div
        className={cn(
          "overflow-hidden rounded-2xl border bg-surface transition-all duration-200",
          expanded
            ? "border-blue-200 shadow-card-sm"
            : "border-border hover:border-blue-200/70 hover:shadow-card-sm",
        )}
      >
        <button
          type="button"
          onClick={hasDetail ? onToggle : undefined}
          aria-expanded={expanded}
          disabled={!hasDetail}
          className="flex w-full items-center gap-3 px-3.5 py-3.5 text-left sm:gap-4 sm:px-5"
        >
          <span className="w-7 shrink-0 font-display text-[13px] font-extrabold tabular-nums text-muted-2 sm:w-8 sm:text-[14px]">
            {item.num ?? item.id}
          </span>

          <span className="min-w-0 flex-1 text-[13.5px] font-bold leading-snug text-ink sm:text-[14.5px]">
            {item.title}
          </span>

          <span
            className={cn(
              "hidden shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold sm:inline-flex",
              meta.pill,
            )}
          >
            {item.status === "in_progress" ? (
              <Loader2 size={12} className="animate-spin" />
            ) : item.status === "planned" ? null : (
              <Check size={12} />
            )}
            {meta.label}
          </span>

          {hasDetail && (
            <ChevronDown
              size={17}
              className={cn(
                "shrink-0 text-muted-2 transition-transform duration-200",
                expanded && "rotate-180",
              )}
            />
          )}
        </button>

        {expanded && hasDetail && (
          <div className="border-t border-border px-3.5 pb-4 pt-3.5 sm:px-5">
            {/* На мобиле статус пилюлей внутри — в шапке его нет */}
            <span
              className={cn(
                "mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold sm:hidden",
                meta.pill,
              )}
            >
              {item.status === "in_progress" ? (
                <Loader2 size={12} className="animate-spin" />
              ) : item.status === "planned" ? null : (
                <Check size={12} />
              )}
              {meta.label}
            </span>

            {item.quote && (
              <blockquote className="border-l-2 border-blue-200 pl-4 text-[13px] italic leading-relaxed text-muted">
                {item.quote}
              </blockquote>
            )}

            {item.note && (
              <p className="mt-3 rounded-xl bg-blue-50/70 px-4 py-3 text-[12.5px] leading-relaxed text-ink-2">
                {item.note}
              </p>
            )}

            {/* Пошаговая история: контекст → действие → проблема → исправление */}
            {item.story && item.story.length > 0 && (
              <div className="mt-4 flex flex-col">
                {item.story.map((st, i) => (
                  <StoryStepRow
                    key={i}
                    step={st}
                    n={i + 1}
                    last={i === item.story!.length - 1}
                    onZoom={onZoom}
                  />
                ))}
              </div>
            )}

            {item.shots?.map((sh, i) => (
              <figure key={i} className="mt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  {sh.before && (
                    <Shot
                      src={sh.before}
                      label="Было"
                      tone="muted"
                      onZoom={onZoom}
                    />
                  )}
                  {sh.after && (
                    <Shot
                      src={sh.after}
                      label="Стало"
                      tone="green"
                      onZoom={onZoom}
                    />
                  )}
                </div>
                {sh.caption && (
                  <figcaption className="mt-2 text-[11.5px] text-muted-2">
                    {sh.caption}
                  </figcaption>
                )}
              </figure>
            ))}

            {/* Заказчик отдельно подтверждает приёмку и выпуск. */}
            {item.status === "done" && (
              <div className="mt-4 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                  <Check size={13} strokeWidth={3} />
                </span>
                <p className="text-[12.5px] leading-relaxed text-ink-2">
                  <b>Готово к вашей проверке.</b> Повторите шаги на превью.
                  Если всё устраивает, напишите в чат «Пункт {item.num ?? item.id} принял».
                  Выпуск в рабочую систему согласуем отдельно.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ─────────────── Шаг истории ─────────────── */

const STEP_TAG = {
  bug: {
    label: "Проблема",
    badge: "bg-red-soft text-red-ink",
    ring: "bg-red-ink text-white",
  },
  fix: {
    label: "После исправления",
    badge: "bg-green-soft text-green-ink",
    ring: "bg-green-ink text-white",
  },
} as const;

function StoryStepRow({
  step,
  n,
  last,
  onZoom,
}: {
  step: ProgressStep;
  n: number;
  last: boolean;
  onZoom: (img: StoryImage) => void;
}) {
  const tag = step.tag ? STEP_TAG[step.tag] : null;
  return (
    <div className="relative flex gap-3 pb-5 sm:gap-4">
      {/* Нумерация шага на собственной мини-линии */}
      <div className="flex flex-col items-center">
        <span
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12.5px] font-extrabold",
            tag ? tag.ring : "bg-ink text-white",
          )}
        >
          {n}
        </span>
        {!last && <span className="w-px flex-1 bg-border" />}
      </div>

      <div className="min-w-0 flex-1 pt-0.5">
        {tag && (
          <span
            className={cn(
              "mb-1.5 inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide",
              tag.badge,
            )}
          >
            {tag.label}
          </span>
        )}
        <p className="text-[13px] leading-relaxed text-ink-2">{step.text}</p>

        {step.link && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <a
              href={step.link.href}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[12.5px] font-bold text-white transition-colors hover:bg-blue-600"
            >
              <Download size={14} />
              {step.link.label}
            </a>
            {step.link.hint && (
              <span className="text-[11.5px] text-muted-2">{step.link.hint}</span>
            )}
          </div>
        )}

        {step.imgs && step.imgs.length > 0 && (
          <div
            className={cn(
              "mt-2.5 grid gap-2.5",
              step.imgs.length > 1 && "sm:grid-cols-2",
            )}
          >
            {step.imgs.map((img) => (
              <figure key={img.src} className="min-w-0">
                <button
                  type="button"
                  onClick={() => onZoom(img)}
                  title="Открыть на весь экран"
                  className="group relative block w-full cursor-zoom-in overflow-hidden rounded-xl border border-border bg-surface shadow-card-sm transition-shadow hover:shadow-card"
                >
                  <img
                    src={shotSrc(img.src)}
                    alt={img.label ?? ""}
                    loading="lazy"
                    className="max-h-[300px] w-full bg-surface object-contain"
                  />
                  <span className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg bg-ink/60 text-white opacity-0 transition-opacity group-hover:opacity-100">
                    <Maximize2 size={14} />
                  </span>
                </button>
                {img.label && (
                  <figcaption className="mt-1 text-[11px] leading-snug text-muted-2">
                    {img.label}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Shot({
  src,
  label,
  tone,
  onZoom,
}: {
  src: string;
  label: string;
  tone: "muted" | "green";
  onZoom: (img: StoryImage) => void;
}) {
  return (
    <div>
      <div
        className={cn(
          "mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em]",
          tone === "green" ? "text-green-ink" : "text-muted-2",
        )}
      >
        {label}
      </div>
      <button
        type="button"
        onClick={() => onZoom({ src, label })}
        title="Открыть на весь экран"
        className="group relative block w-full cursor-zoom-in overflow-hidden rounded-xl border border-border bg-surface shadow-card-sm"
      >
        <img src={shotSrc(src)} alt={label} loading="lazy" className="w-full" />
        <span className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg bg-ink/60 text-white opacity-0 transition-opacity group-hover:opacity-100">
          <Maximize2 size={14} />
        </span>
      </button>
    </div>
  );
}
