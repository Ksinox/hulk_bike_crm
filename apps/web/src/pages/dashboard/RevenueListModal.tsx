import { SalesInPeriod } from "@/pages/dashboard/SalesInPeriod";
import { useEffect, useMemo, useState } from "react";
import { Maximize2, Minimize2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  RevenueRentalsList,
  resolveRevenueWindow,
  billingPeriodLabel,
  REVENUE_TYPE_LABEL,
  type RevenuePeriod,
  type MethodFilter,
  type RevenueScope,
  type RevenueTypeKey,
} from "./RevenueRentalsList";
import { useDashboardDrawer } from "./DashboardDrawer";
import { DateRangePicker } from "@/components/ui/date-picker";
import { useRevenueAnalytics } from "@/lib/useRevenueAnalytics";
import { useBillingPeriodAnchors } from "@/lib/api/billing-period";
import { RevenueDashboard } from "./RevenueDashboard";

const TABS: { id: RevenuePeriod; label: string }[] = [
  { id: "day", label: "День" },
  { id: "week", label: "Неделя" },
  { id: "month", label: "Месяц" },
];

const METHOD_TABS: { id: MethodFilter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "cash", label: "Наличные" },
  { id: "cashless", label: "Безнал" },
];

// Мультивыбор видов операций (пустой набор = все). «Новые аренды» и
// «Продление» — отдельные чипы; можно выбрать несколько (напр. оба вместе).
const TYPE_CHIPS: RevenueTypeKey[] = [
  "rent",
  "extend",
  "fine",
  "damage",
  "equipment_fee",
  "swap_fee",
  "parking",
  "refund",
];

/**
 * Полноэкранный список ПЛАТЕЖЕЙ за период — для сверки бухгалтерии.
 * Период: день/неделя/месяц ИЛИ произвольный диапазон (фирменный календарь).
 * Фильтр способа: всё / наличные / безнал. Клик по платежу → карточка аренды.
 */
export function RevenueListModal({
  initialPeriod,
  initialRange = null,
  initialMethodFilter = "all",
  scope = "all",
  title,
  onRowClick,
  onClose,
}: {
  initialPeriod: RevenuePeriod;
  initialRange?: { from: string; to: string } | null;
  initialMethodFilter?: MethodFilter;
  /** Область выручки: только аренды (стр. Аренды) или все операции (дашборд). */
  scope?: RevenueScope;
  /** Заголовок окна (по умолчанию зависит от scope). */
  title?: string;
  /**
   * Клик по платежу. Если задан — вызывается вместо drawer.openRental
   * (модалка при этом закрывается анимацией). Нужен на стр. Аренды, где
   * карточка живёт в СОБСТВЕННОЙ панели страницы — открытие через
   * глобальный drawer дало бы вторую копию карточки поверх панели.
   * Если не задан (дашборд) — открываем аренду в общем drawer.
   */
  onRowClick?: (rentalId: number) => void;
  onClose: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const [period, setPeriod] = useState<RevenuePeriod>(initialPeriod);
  const [customRange, setCustomRange] = useState<{
    from: string;
    to: string;
  } | null>(initialRange);
  const [methodFilter, setMethodFilter] =
    useState<MethodFilter>(initialMethodFilter);
  const [selectedTypes, setSelectedTypes] = useState<Set<RevenueTypeKey>>(
    new Set(),
  );
  const toggleType = (k: RevenueTypeKey) =>
    setSelectedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const drawer = useDashboardDrawer();

  // Подписка на якоря: окно/подпись расчётного периода читаются из
  // глобала billingPeriod, который грузится с сервера асинхронно. Без
  // подписки модалка могла бы открыться со стале-периодом (день 15).
  const anchorsQ = useBillingPeriodAnchors();
  // Окно для аналитики совпадает со списком (период / произвольный диапазон).
  const { start, end } = useMemo(
    () => resolveRevenueWindow({ period, range: customRange }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [period, customRange, anchorsQ.data],
  );
  const analytics = useRevenueAnalytics({
    scope,
    start,
    end,
    types: selectedTypes,
    method: methodFilter,
  });
  const periodLabel = customRange
    ? `${customRange.from.slice(8, 10)}.${customRange.from.slice(5, 7)} — ${customRange.to.slice(8, 10)}.${customRange.to.slice(5, 7)}`
    : period === "day"
      ? "Сегодня"
      : period === "week"
        ? "Эта неделя"
        : billingPeriodLabel();
  const scopeLabel = scope === "rentals" ? "аренды" : "без продаж техники";
  const heading = title ?? (scope === "rentals" ? "Выручка — аренды" : "Выручка");

  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, 160);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className={cn(
        "fixed inset-0 z-[120] flex items-stretch justify-center overflow-y-auto bg-ink/55 p-0 backdrop-blur-sm sm:items-center sm:p-4",
        closing ? "animate-backdrop-out" : "animate-backdrop-in",
      )}
    >
      <div
        className={cn(
          "flex w-full max-w-[1200px] flex-col overflow-hidden rounded-none bg-surface shadow-card-lg sm:rounded-2xl",
          "h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[90vh]",
          closing ? "animate-modal-out" : "animate-modal-in",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Шапка: заголовок + закрыть */}
        <div className="flex items-center gap-3 border-b border-border bg-surface-soft px-5 py-3">
          <Minimize2 size={18} className="text-blue-600" />
          <div className="min-w-0 flex-1 text-[15px] font-semibold text-ink">
            {heading}
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-border hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>

        {/* Контролы: период + диапазон + способ (строка 1) и виды (строка 2).
            Все фильтры наверху; влияют и на график/сводку, и на список. */}
        <div className="flex flex-col gap-2.5 border-b border-border px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-full bg-surface-soft p-0.5">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setPeriod(t.id);
                  setCustomRange(null);
                }}
                className={cn(
                  "rounded-full px-3 py-1 text-[12px] font-semibold transition-colors",
                  !customRange && period === t.id
                    ? "bg-ink text-white"
                    : "bg-transparent text-muted-2 hover:text-ink",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          <DateRangePicker
            from={customRange?.from ?? null}
            to={customRange?.to ?? null}
            placeholder="Произвольный период"
            className="w-[220px]"
            onChange={({ from, to }) =>
              setCustomRange(from && to ? { from, to } : null)
            }
          />

          <div className="ml-auto inline-flex rounded-full border border-border bg-surface p-0.5">
            {METHOD_TABS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setMethodFilter(f.id)}
                className={cn(
                  "rounded-full px-3 py-1 text-[12px] font-semibold transition-colors",
                  methodFilter === f.id
                    ? f.id === "cash"
                      ? "bg-green-ink text-white"
                      : f.id === "cashless"
                        ? "bg-blue-600 text-white"
                        : "bg-ink text-white"
                    : "text-muted-2 hover:text-ink",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          </div>
          {/* Строка 2: мультифильтр по видам — влияет на ВСЕ цифры и список. */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-muted-2">
              Виды
            </span>
            <button
              type="button"
              onClick={() => setSelectedTypes(new Set())}
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold transition-colors",
                selectedTypes.size === 0
                  ? "bg-blue-600 text-white"
                  : "bg-surface-soft text-muted-2 hover:text-ink",
              )}
            >
              Все
            </button>
            {TYPE_CHIPS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => toggleType(k)}
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold transition-colors",
                  selectedTypes.has(k)
                    ? "bg-blue-600 text-white"
                    : "bg-surface-soft text-muted-2 hover:text-ink",
                )}
              >
                {REVENUE_TYPE_LABEL[k]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin p-4">
          {scope==="all" && !selectedTypes.size && <SalesInPeriod start={start} end={end} method={methodFilter}/>}
          <RevenueDashboard
            a={analytics}
            periodLabel={periodLabel}
            scopeLabel={scopeLabel}
            start={start}
            end={end}
          />
          <div className="mb-2 mt-5">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-muted-2">
              Платежи за период · детализация
            </span>
          </div>
          <RevenueRentalsList
            period={period}
            range={customRange}
            methodFilter={methodFilter}
            types={selectedTypes}
            scope={scope}
            onRowClick={(id) => {
              requestClose();
              // На стр. Аренды — открываем в панели страницы (onRowClick),
              // иначе (дашборд) — в общем drawer. Не делаем оба, чтобы не
              // плодить дубль карточки.
              if (onRowClick) onRowClick(id);
              else drawer.openRental(id);
            }}
            compact={false}
          />
        </div>
      </div>
    </div>
  );
}

/** Иконка-кнопка для шапки RevenueCard, открывающая модалку. */
export function ExpandRevenueButton({
  onClick,
  className,
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="На весь экран"
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded-full bg-white/15 text-white/80 transition-colors hover:bg-white/30 hover:text-white",
        className,
      )}
    >
      <Maximize2 size={14} />
    </button>
  );
}
