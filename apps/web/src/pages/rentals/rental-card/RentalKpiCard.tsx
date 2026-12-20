import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {ChevronDown,ShieldAlert,X} from "lucide-react";
import {cn} from "@/lib/utils";
import {useIsMobile} from "@/lib/useIsMobile";
import {MobileBottomSheet} from "@/mobile/BottomSheet";

export type KpiAccent = "default" | "blue" | "red" | "muted";

export function KpiCard({
  label,
  value,
  hint,
  hintIcon: HintIcon,
  badgeIcon: BadgeIcon,
  accent = "default",
  popover,
  depositAlert,
}: {
  label: string;
  value: string;
  hint?: string;
  hintIcon?: React.ComponentType<{ size?: number | string; className?: string }>;
  badgeIcon?: React.ComponentType<{ size?: number | string; className?: string }>;
  accent?: KpiAccent;
  /** v0.7.8: детальный состав при наведении (hover). Показывается поповером
   *  снизу плашки. Если не передан — плашка ведёт себя как раньше. */
  popover?: React.ReactNode;
  /** Красный флажок «залог неполный» в углу плашки. Клик → пополнить залог
   *  (тот же диалог). stopPropagation — не задевает тап/поповер плашки. */
  depositAlert?: { onClick: () => void; title: string };
}) {
  const isMobile = useIsMobile();
  const [sheetOpen, setSheetOpen] = useState(false);
  // R3: десктоп-поповер рендерим ПОРТАЛОМ (fixed), чтобы его не обрезал
  // скроллящийся контейнер карточки (раньше absolute-блок клипался справа).
  const cardRef = useRef<HTMLDivElement>(null);
  const [popOpen, setPopOpen] = useState(false);
  const [popPos, setPopPos] = useState<{ top?: number; bottom?: number; left: number; maxHeight: number } | null>(
    null,
  );
  // Hover-intent: чтобы можно было увести курсор С плашки НА поповер (между
  // ними зазор 6px), не закрываем мгновенно — даём задержку. Вход в поповер
  // отменяет закрытие; уход с поповера — снова закрывает с задержкой.
  const closeTimer = useRef<number | null>(null);
  const cancelClose = () => {
    if (closeTimer.current != null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setPopOpen(false), 250);
  };
  useEffect(() => () => cancelClose(), []);
  const showPop = () => {
    cancelClose();
    const r = cardRef.current?.getBoundingClientRect();
    if (r) {
      const vw = window.innerWidth;
      const left = Math.max(8, Math.min(r.left, vw - 344));
      const below = window.innerHeight - r.bottom;
      const above = below < 340 && r.top > below;
      setPopPos({
        left, maxHeight: Math.max(100, (above ? r.top : below) - 16),
        ...(above ? {bottom: window.innerHeight - r.top + 6} : {top: r.bottom + 6}),
      });
    }
    setPopOpen(true);
  };
  // На мобиле расшифровку убираем из плашки (чисто заголовок + значение) и
  // показываем в нижнем сниппете по тапу. Контент сниппета — popover, а если
  // его нет, но есть hint — сам hint.
  const detail = popover ?? (hint ? <div>{hint}</div> : null);
  const tappable = isMobile && !!detail;

  const valueColor =
    accent === "blue"
      ? "text-blue-600"
      : accent === "red"
        ? "text-red-ink"
        : accent === "muted"
          ? "text-muted"
          : "text-ink";

  const inner = (
    <>
      {BadgeIcon && (
        <BadgeIcon
          size={18}
          className={cn(
            "absolute right-3 top-3 shrink-0",
            accent === "blue" ? "text-blue-600" : "text-muted-2",
          )}
        />
      )}
      {/* Красный флажок «залог неполный» поверх плашки — клик ведёт в пополнение
          залога (stopPropagation, чтобы не сработал тап/поповер плашки). */}
      {depositAlert && (
        <span
          role="button"
          tabIndex={0}
          title={depositAlert.title}
          aria-label={depositAlert.title}
          onClick={(e) => {
            e.stopPropagation();
            depositAlert.onClick();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              depositAlert.onClick();
            }
          }}
          className="absolute right-2 top-2 z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-red-soft text-red-ink transition-colors hover:bg-red-100"
        >
          <ShieldAlert size={14} />
        </span>
      )}
      {/* На мобиле — намёк, что по тапу раскроются подробности. */}
      {tappable && !BadgeIcon && !depositAlert && (
        <ChevronDown
          size={15}
          className="absolute right-2.5 top-3 text-muted-2"
        />
      )}
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
        {label}
      </div>
      <div
        className={cn(
          "mt-1 flex items-center gap-1.5 font-display text-[20px] font-extrabold leading-tight tabular-nums",
          valueColor,
        )}
      >
        {value}
      </div>
      {/* Инлайн-расшифровка — только на десктопе; на мобиле она в сниппете. */}
      {hint && !tappable && (
        <div
          className={cn(
            "mt-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider",
            accent === "blue"
              ? "text-blue-600"
              : accent === "red"
                ? "text-red-ink"
                : "text-muted-2",
          )}
        >
          {HintIcon && <HintIcon size={12} className="shrink-0" />}
          {hint}
        </div>
      )}
    </>
  );

  const baseCls = cn(
    "relative rounded-[14px] border px-4 py-3 shadow-card-sm text-left",
    popover && !isMobile && "group",
    accent === "muted"
      ? "border-border bg-surface-soft/60"
      : accent === "red"
        ? "border-red-soft bg-surface shadow-[0_0_16px_-2px_hsl(var(--red-ink)/0.35),0_0_0_1px_hsl(var(--red-soft))]"
        : "border-border bg-surface",
  );

  if (tappable) {
    return (
      <>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className={cn(baseCls, "w-full active:scale-[0.98]")}
        >
          {inner}
        </button>
        {sheetOpen && (
          <KpiDetailSheet
            label={label}
            value={value}
            accent={accent}
            onClose={() => setSheetOpen(false)}
          >
            {detail}
          </KpiDetailSheet>
        )}
      </>
    );
  }

  return (
    <div
      ref={cardRef}
      className={baseCls}
      tabIndex={popover && !isMobile ? 0 : undefined}
      onFocus={popover && !isMobile ? showPop : undefined}
      onBlur={popover && !isMobile ? scheduleClose : undefined}
      onKeyDown={popover && !isMobile ? (event) => {
        if (event.key === "Escape" && popOpen) {
          event.stopPropagation();
          setPopOpen(false);
        } else if (event.key === "Enter" && event.target === event.currentTarget) showPop();
      } : undefined}
      onMouseEnter={popover && !isMobile ? showPop : undefined}
      onMouseLeave={popover && !isMobile ? scheduleClose : undefined}
    >
      {inner}
      {popover &&
        !isMobile &&
        popOpen &&
        popPos &&
        createPortal(
          <div
            style={{
              position: "fixed",
              ...popPos,
              width: "min(336px, calc(100vw - 16px))",
              overflowY: "auto",
              overscrollBehavior: "contain",
              zIndex: 1000,
            }}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            onClick={(e) => {
              // Клик по строке-кнопке с [data-dismiss-sheet] (напр.
              // «ущерб → к акту») закрывает поповер, чтобы он не висел над
              // блоком, к которому проскроллили.
              if (
                (e.target as HTMLElement).closest?.("[data-dismiss-sheet]")
              ) {
                cancelClose();
                setPopOpen(false);
              }
            }}
            className="rounded-xl bg-surface p-3 text-[12px] leading-relaxed text-ink-2 shadow-card-lg ring-1 ring-border"
          >
            {popover}
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Нижний сниппет (bottom-sheet) с подробностями KPI-плашки — для мобилки. */
function KpiDetailSheet({
  label,
  value,
  accent,
  onClose,
  children,
}: {
  label: string;
  value: string;
  accent: KpiAccent;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const valueColor =
    accent === "blue"
      ? "text-blue-600"
      : accent === "red"
        ? "text-red-ink"
        : accent === "muted"
          ? "text-muted"
          : "text-ink";
  return (
    <MobileBottomSheet onClose={onClose} z={80} panelClassName="px-5">
      {({ close }) => (
        <>
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted-2">
                {label}
              </div>
              <div
                className={cn(
                  "font-display text-[26px] font-extrabold leading-tight tabular-nums",
                  valueColor,
                )}
              >
                {value}
              </div>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Закрыть"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-soft text-muted-2 active:scale-90"
            >
              <X size={18} />
            </button>
          </div>
          <div
            onClick={(e) => {
              // Строки-кнопки с [data-dismiss-sheet] (напр. «ущерб → к акту»)
              // закрывают sheet, чтобы стал виден блок, к которому скроллим.
              if ((e.target as HTMLElement).closest?.("[data-dismiss-sheet]"))
                close();
            }}
            className="space-y-1 text-[14px] leading-relaxed text-ink-2 [&_b]:font-bold [&_b]:text-ink"
          >
            {children}
          </div>
        </>
      )}
    </MobileBottomSheet>
  );
}
