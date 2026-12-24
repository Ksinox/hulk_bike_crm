import { endShown } from "./returnSummary";
import { useDashboardDrawer } from "@/pages/dashboard/DashboardDrawer";
/**
 * RentalsList — список аренд в двух режимах (v0.7.23):
 *   • "tiles"  — сетка карточек-плиток. ОСНОВНОЕ изображение плитки —
 *     фото скутера (модельный avatar) сверху; поверх него в левом нижнем
 *     углу — прямоугольная (со скруглением) аватарка клиента. Ниже —
 *     ФИО, скутер, даты, статус, долг.
 *   • "list"   — плотная таблица по столбцам (№ / Клиент / Скутер /
 *     Выдан / Возврат / Дней / Сумма / Статус) с сортировкой по клику на
 *     заголовок. Колонки прижаты к содержимому (не растянуты), строки
 *     крупные и читаемые. Аватарки — квадрат со скруглением (не круг).
 *
 * Данные (клиенты / скутеры / модели / долги) грузятся ОДИН раз на уровне
 * списка и прокидываются в строки — это нужно и для сортировки таблицы.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  SearchX,
  ChevronUp,
  ChevronDown,
  Bike,
  SquareParking,
  Plus,
  Phone,
  PhoneOff,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ElectricMark } from "@/components/PowerTypeBadge";
import { type Rental } from "@/lib/mock/rentals";
import { effectiveRentalStatus } from "@/lib/rentalStatus";
import { initialsOf } from "@/lib/mock/clients";
import {
  useListThumb,
  useUnreachableSet,
  clientStore,
} from "@/pages/clients/clientStore";
import { useApiClients } from "@/lib/api/clients";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { rentalBalance } from "./rentalBalance";
import { useDebtAggregate } from "@/lib/api/debt";
import { useParkingSessions } from "@/lib/api/parking";
import {
  useStickers,
  useCreateSticker,
  useRentalStickers,
} from "@/lib/api/stickers";
import { MiniStickers } from "@/components/StickerStack";
import { promptDialog } from "@/lib/toast";
import { fileUrl } from "@/lib/files";
import type { RentalsViewMode } from "./rentalsViewMode";
import { useCurrentPeriodSums } from "./rentalsStore";

function fmt(n: number) {
  return n.toLocaleString("ru-RU");
}

/** Мини-стикеры строки аренды (цвета её приклеенных заметок) — bulk, без N+1. */
function RentalRowStickers({
  rentalId,
  className,
}: {
  rentalId: number;
  className?: string;
}) {
  const stickers = useRentalStickers(rentalId);
  if (!stickers.length) return null;
  return <MiniStickers stickers={stickers} className={className} />;
}

/** Разбор «Jog #02» → { model: "Jog", num: "02" }. */
function parseScooter(label: string): { model: string; num: string | null } {
  const m = label.match(/^(.*?)\s*#\s*(\d+)\s*$/);
  if (m) return { model: (m[1] ?? "").trim(), num: m[2] ?? null };
  return { model: label, num: null };
}

/** Скутер: круглый бейдж с номером + модель (+ пробег). */
function ScooterTag({
  label,
  mileage,
  size = "sm",
  electric = false,
  rentalNumber,
  kmClassName,
}: {
  label: string;
  mileage?: number | null;
  size?: "sm" | "md";
  /** Пункт 11: отметка электро. */
  electric?: boolean;
  /** Арендный номер техники (пункт 15) — приоритетнее номера из имени. */
  rentalNumber?: number | null;
  /** Узкий контейнер (партнёрка): пробег складывается первым. */
  kmClassName?: string;
}) {
  const { model, num: nameNum } = parseScooter(label);
  // Правка 24.08: в кружке показываем АРЕНДНЫЙ номер; «#NN» из имени —
  // исторический порядок заведения, оператору он не нужен.
  const num = rentalNumber != null ? String(rentalNumber) : nameNum;
  const dot = size === "md" ? "h-6 min-w-6 text-[12px]" : "h-5 min-w-5 text-[11px]";
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {/* Пункт 11: электро-отметка ПЕРВОЙ — сразу видно тип техники. */}
      {electric && <ElectricMark size="sm" />}
      {num != null && (
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-full px-1.5 font-bold tabular-nums text-white",
            electric ? "bg-green-600" : "bg-ink",
            dot,
          )}
          title={`${electric ? "Номер электро" : "Номер в арендном парке"}: ${num}`}
        >
          {num}
        </span>
      )}
      <span className="text-muted">{model}</span>
      {mileage != null && (
        <span className={cn("text-[11px] tabular-nums text-muted-2", kmClassName)}>
          · {fmt(mileage)} км
        </span>
      )}
    </span>
  );
}

/** Цвет аватарки клиента — детерминирован от id для стабильности. */
function clientColor(id: number): string {
  const palette = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899"];
  return palette[((id - 1) % palette.length + palette.length) % palette.length]!;
}

/** Дней просрочки или дней до планового возврата (со знаком). */
function daysToEnd(endPlannedRu: string): number {
  const [d, m, y] = endPlannedRu.split(".").map(Number);
  if (!d || !m || !y) return 0;
  const end = new Date(y, m - 1, d).getTime();
  const t = new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  return Math.round((end - today) / 86400000);
}

/** DD.MM.YYYY → число для сравнения (y*10000+m*100+d). */
function dateKey(ru: string): number {
  const [d, m, y] = ru.split(".").map(Number);
  if (!d || !m || !y) return 0;
  return y * 10000 + m * 100 + d;
}

const STATUS_LABEL: Record<string, string> = {
  active: "активна",
  overdue: "просрочка",
  returning: "возврат",
  completed: "завершена",
  completed_damage: "с ущербом",
  problem: "проблемная",
  cancelled: "отменена",
  police: "в полиции",
  court: "суд",
  meeting: "встреча",
  new_request: "заявка",
};

const STATUS_TONE: Record<string, string> = {
  active: "bg-green-soft text-green-ink",
  overdue: "bg-red-soft text-red-ink",
  returning: "bg-orange-soft text-orange-ink",
  completed: "bg-surface-soft text-muted",
  completed_damage: "bg-red-soft text-red-ink",
  problem: "bg-red-soft text-red-ink",
  cancelled: "bg-surface-soft text-muted",
  police: "bg-red-soft text-red-ink",
  court: "bg-red-soft text-red-ink",
  meeting: "bg-blue-50 text-blue-700",
  new_request: "bg-blue-50 text-blue-700",
};

/** Производная строка с готовыми к отображению/сортировке полями. */
type Row = {
  rental: Rental;
  clientId: number;
  clientName: string;
  photoKey?: string | null;
  scooterLabel: string;
  /** Пункт 11: электротранспорт — отметка в списке. */
  isElectric: boolean;
  /** Пункт 15: арендный номер техники (для кружка вместо «#NN»). */
  rentalNumber: number | null;
  scooterAvatarSrc: string | null;
  mileage: number | null;
  startKey: number;
  endKey: number;
  delta: number;
  badgeText: string;
  badgeTone: string;
  effStatus: string;
  hasDebt: boolean;
  rightSum: number;
  pendingRent: number;
  /** F5: «Эта аренда» (текущий период) — то же, что KPI в карточке. */
  currentPeriodSum: number;
  danger: boolean;
  onParking: boolean;
  parkingDays: number;
  unreachable: boolean;
  /** Партнёрка (27.08): имя инвестора техники — бейдж в колонке «Скутер». */
  investorName: string | null;
};

/**
 * v0.8.13: компактный тумблер связи в списке/плитках. Зелёная трубка —
 * «на связи» (по умолчанию), оранжевая перечёркнутая — «не выходит».
 * Клик переключает (stopPropagation — не открывает карточку).
 */
function ContactToggle({
  clientId,
  unreachable,
  className,
}: {
  clientId: number;
  unreachable: boolean;
  className?: string;
}) {
  // v0.8.20 (E7): для недоступных клиентов подтягиваем последний contact-
  // комментарий → показываем в тултипе при наведении. Запрос только если
  // клиент «не на связи» (enabled=unreachable).
  const { data: cstickers } = useStickers("client", clientId, true, unreachable);
  const createSticker = useCreateSticker();
  const lastComment = unreachable
    ? cstickers
        ?.filter((s) => s.kind === "contact")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.text
    : undefined;
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.stopPropagation();
        const next = !unreachable;
        clientStore.setUnreachable(clientId, next);
        // v0.8.24 (F2): при переключении в «не на связи» — предложить
        // комментарий (стикер kind=contact на клиента), как в карточке.
        if (next) {
          const t = await promptDialog({
            title: "Не выходит на связь",
            message: "Комментарий (необязательно) — прикрепится стикером к клиенту.",
            placeholder: "напр. звонили 29.05, не берёт трубку",
            multiline: true,
            confirmText: "Прикрепить",
            cancelText: "Без комментария",
          });
          if (t)
            createSticker.mutate({
              entity: "client",
              entityId: clientId,
              kind: "contact",
              text: t,
              color: "orange",
            });
        }
      }}
      title={
        unreachable
          ? lastComment
            ? `Не выходит на связь: ${lastComment}`
            : "Не выходит на связь (клик — на связи)"
          : "На связи (клик — отметить «не выходит»)"
      }
      className={cn(
        "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors",
        unreachable
          ? "bg-orange-soft text-orange-ink hover:bg-orange-200"
          : "text-muted-2 hover:bg-green-50 hover:text-green-700",
        className,
      )}
    >
      {unreachable ? <PhoneOff size={13} /> : <Phone size={13} />}
    </button>
  );
}

type SortCol =
  | "id"
  | "client"
  | "scooter"
  | "start"
  | "end"
  | "days"
  | "sum"
  | "rentSum"
  | "status"
  | "parking"
  | "contact";

export function RentalsList({
  items,
  selectedId,
  onSelect,
  viewMode,
  onNew,
  onMeasureWidth,
  investorOf,
  narrowAware = false,
}: {
  items: Rental[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  viewMode: RentalsViewMode;
  /**
   * Партнёрка (27.08): резолвер «имя техники → инвестор». Когда передан,
   * в колонке «Скутер» появляется фиолетовый бейдж с именем инвестора.
   */
  investorOf?: (scooterName: string) => string | null;
  /**
   * Правка 28.08 (партнёрка): контейнерная адаптация колонок. Родитель
   * оборачивает список в @container; на узком контейнере колонки прячутся
   * по приоритету — сначала «Тариф» (сумма текущего периода), потом «№», «Связь», «Выдан».
   * Долг и статус видимы всегда. Без обёртки-@container включать нельзя —
   * колонки останутся скрытыми (min-width-запросу не с чем сравняться).
   */
  narrowAware?: boolean;
  /** v0.8.11: открыть «Новая аренда» — для плитки-заглушки в режиме плиток. */
  onNew?: () => void;
  /**
   * F20: сообщает фактическую ширину таблицы-списка наверх. Источник истины
   * ширины блока аренд — таблица (режим «Список»). Колбэк вызывается только
   * в режиме list через ResizeObserver на корне таблицы. Родитель фиксирует
   * это значение как ширину контейнера в ОБОИХ режимах, чтобы при
   * переключении список↔плитки блок не «дёргался».
   */
  onMeasureWidth?: (width: number) => void;
}) {
  const { data: apiClients } = useApiClients();
  const { data: apiScooters = [] } = useApiScooters();
  const { data: models = [] } = useApiScooterModels();
  const { data: debtAgg } = useDebtAggregate();
  const { data: parkingAll = [] } = useParkingSessions();
  const unreachableSet = useUnreachableSet();
  // F5: «Сумма аренды» = «Эта аренда» из карточки (текущий период), не
  // накопительная rental.sum. Один и тот же computeCurrentPeriod.
  const periodSums = useCurrentPeriodSums(items);

  // Локальная сортировка только для табличного режима.
  const [sort, setSort] = useState<{ col: SortCol; dir: "asc" | "desc" } | null>(
    null,
  );

  // F20: измеряем фактическую ширину таблицы-списка и отдаём наверх. Таблица —
  // источник истины ширины блока аренд: при переключении на «Плитки»
  // контейнер сохраняет последнюю измеренную ширину списка (см. Rentals.tsx).
  // ResizeObserver ловит любое изменение ширины таблицы (добавилась/убралась
  // колонка «Паркинг», сменился набор строк, ресайз окна) и переотправляет.
  const tableRef = useRef<HTMLTableElement | null>(null);
  useEffect(() => {
    if (viewMode !== "list" || !onMeasureWidth) return;
    const el = tableRef.current;
    if (!el) return;
    const report = () => {
      // offsetWidth — полная ширина таблицы с бордерами (целое число px).
      const w = el.offsetWidth;
      if (w > 0) onMeasureWidth(w);
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode, onMeasureWidth]);

  const rows = useMemo<Row[]>(() => {
    const clients = new Map(apiClients?.map(c => [c.id, c]));
    const debts = new Map(debtAgg?.map(d => [d.rentalId, d]));
    return items.map((r) => {
      const c = clients.get(r.clientId);
      const myDebt = debts.get(r.id);
      // realDebt — для статуса (просрочка): паркинг сюда НЕ входит, он не
      // делает аренду просроченной. Но в сумму к показу паркинг включаем.
      // Партия 23.10: ущерб — не долг аренды (ведётся в «Должниках»), красные
      // дни просрочки — только за аренду.
      const realDebt = myDebt
        ? myDebt.overdueBalance + myDebt.manualBalance
        : 0;
      const parkingBalance = myDebt?.parkingBalance ?? 0;
      const pendingRent = myDebt?.pendingRent ?? 0;
      const displayDebt = rentalBalance(myDebt);
      const hasDebt = realDebt + parkingBalance > 0;
      const effStatus = effectiveRentalStatus(r.status, r.endPlanned, realDebt);
      const isOverdue = effStatus === "overdue";
      const delta = daysToEnd(r.endPlanned);
      const overdueDays = delta < 0 ? Math.abs(delta) : 0;
      const daysLeft = delta > 0 ? delta : 0;
      // Завершённой аренде «дней до возврата» не бывает: раньше у неё
      // горел зелёный «2д», и список читался как живой (правка 04.09).
      const finished = r.status === "completed" || r.status === "completed_damage" || r.status === "cancelled";
      const badgeText = finished
        ? "—"
        : isOverdue && overdueDays > 0
          ? `${overdueDays}д`
          : delta === 0
            ? "0д"
            : `${daysLeft}д`;
      const badgeTone = finished
        ? "bg-surface-soft text-muted-2"
        : isOverdue || hasDebt
          ? "bg-red-600 text-white"
          : delta === 0
            ? "bg-orange-500 text-white"
            : "bg-emerald-500 text-white";
      const scooter = r.scooterId
        ? apiScooters.find((s) => s.id === r.scooterId)
        : null;
      const model = scooter
        ? scooter.modelId
          ? models.find((m) => m.id === scooter.modelId)
          : models.find((m) =>
              m.name.toLowerCase().includes((scooter.model ?? "").toLowerCase()),
            )
        : null;
      return {
        rental: r,
        clientId: r.clientId,
        photoKey: c?.photoKey,
        clientName: c?.name ?? `Клиент #${r.clientId}`,
        scooterLabel: r.scooter,
        // Пункт 11: отметка электро в общем списке аренд.
        isElectric: model?.isElectric ?? false,
        rentalNumber: scooter?.rentalSlot ?? null,
        scooterAvatarSrc: fileUrl(model?.avatarKey, { variant: "view" }),
        mileage: scooter?.mileageNeedsCheck ? null : scooter?.mileage ?? null,
        startKey: dateKey(r.start),
        endKey: dateKey(endShown(r)??""),
        delta,
        badgeText,
        badgeTone,
        effStatus,
        hasDebt,
        rightSum: displayDebt,
        pendingRent,
        currentPeriodSum: periodSums.get(r.id) ?? r.sum,
        danger: isOverdue || hasDebt,
        // v0.8.5: бейдж 🅿 — если в ТЕКУЩЕЙ аренде (этой связке) есть
        // паркинг (любой, не только сейчас активный). Прошлые паркинги
        // предыдущих связок-продлений висят на других rentalId и сюда
        // не попадают.
        onParking: parkingAll.some((p) => p.rentalId === r.id),
        parkingDays: parkingAll
          .filter((p) => p.rentalId === r.id)
          .reduce((s, p) => s + p.days, 0),
        unreachable: unreachableSet.has(r.clientId),
        investorName: investorOf?.(r.scooter) ?? null,
      };
    });
  }, [items, apiClients, apiScooters, models, debtAgg, parkingAll, unreachableSet, periodSums, investorOf]);

  const sortedRows = useMemo<Row[]>(() => {
    if (!sort) return rows;
    const dir = sort.dir === "asc" ? 1 : -1;
    const cmp = (a: Row, b: Row): number => {
      switch (sort.col) {
        case "id":
          return (a.rental.id - b.rental.id) * dir;
        case "client":
          return a.clientName.localeCompare(b.clientName, "ru") * dir;
        case "scooter":
          return a.scooterLabel.localeCompare(b.scooterLabel, "ru") * dir;
        case "start":
          return (a.startKey - b.startKey) * dir;
        case "end":
          return (a.endKey - b.endKey) * dir;
        case "days":
          return (a.delta - b.delta) * dir;
        case "sum":
          return (a.rightSum - b.rightSum) * dir;
        case "rentSum":
          return (a.currentPeriodSum - b.currentPeriodSum) * dir;
        case "status":
          return (
            (STATUS_LABEL[a.effStatus] ?? a.effStatus).localeCompare(
              STATUS_LABEL[b.effStatus] ?? b.effStatus,
              "ru",
            ) * dir
          );
        case "parking":
          return (a.parkingDays - b.parkingDays) * dir;
        case "contact":
          // недоступные наверх при asc (по клику на заголовок).
          return (
            (a.unreachable === b.unreachable ? 0 : a.unreachable ? -1 : 1) * dir
          );
        default:
          return 0;
      }
    };
    return [...rows].sort(cmp);
  }, [rows, sort]);

  if (items.length === 0) {
    return (
      <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 p-8 text-center">
        <SearchX size={36} className="text-muted-2" />
        <div className="text-[14px] font-semibold text-ink">Аренд не найдено</div>
        <div className="text-[12px] text-muted">
          Попробуйте другой фильтр или запрос
        </div>
      </div>
    );
  }

  if (viewMode === "tiles") {
    // v0.8.11: плитки фиксированной ширины, перенос слева-направо
    // (justify-start), вертикальный скролл при нехватке высоты. Контейнер
    // повторяет ширину блока (= ширине списка). Последней идёт плитка-
    // заглушка «+ Новая аренда» — она заполняет «пустое» место в сетке
    // (как на каршеринг/сервисах) и служит точкой создания аренды.
    return (
      <div className="scrollbar-thin h-full overflow-y-auto overflow-x-hidden p-3">
        <div className="flex flex-wrap content-start justify-start gap-3">
          {rows.map((row) => (
            <RentalTile
              key={row.rental.id}
              row={row}
              active={row.rental.id === selectedId}
              onSelect={onSelect}
            />
          ))}
          {onNew && <NewRentalTile onClick={onNew} />}
        </div>
      </div>
    );
  }

  // ===== Табличный режим =====
  const toggleSort = (col: SortCol) =>
    setSort((s) =>
      s && s.col === col
        ? s.dir === "asc"
          ? { col, dir: "desc" }
          : null
        : { col, dir: "asc" },
    );

  // v0.8.5: колонка «Паркинг» показывается только если в выборке есть
  // аренда с паркингом → блок адаптивно расширяется на эту колонку.
  const hasAnyParking = rows.some((r) => r.parkingDays > 0);

  return (
    <div
      className={cn(
        "scrollbar-thin h-full px-2",
        // Правка 28.08: в узком режиме горизонтальной прокрутки быть не
        // должно — колонки складываются, а не уезжают за край.
        narrowAware ? "overflow-y-auto overflow-x-hidden" : "overflow-auto",
      )}
    >
      {/* w-auto: колонки прижаты к содержимому (не растянуты на всю ширину).
          Правка 28.08: в narrowAware (партнёрка) таблица тянется на всю
          ширину карточки — иначе строка выглядела «сжатой», хотя справа
          оставалось пустое место. */}
      <table
        ref={tableRef}
        className={cn(
          "border-collapse text-left",
          narrowAware ? "w-full" : "w-auto",
        )}
      >
        <thead className="sticky top-0 z-10 bg-surface">
          <tr className="text-[11px] font-semibold uppercase tracking-wide text-muted-2">
            <Th label="№" col="id" sort={sort} onSort={toggleSort} className={COL.id(narrowAware)} />
            <Th label="Клиент" col="client" sort={sort} onSort={toggleSort} />
            <Th label="Связь" col="contact" sort={sort} onSort={toggleSort} align="center" className={COL.contact(narrowAware)} />
            <Th label="Скутер" col="scooter" sort={sort} onSort={toggleSort} />
            <Th label="Выдан" col="start" sort={sort} onSort={toggleSort} className={COL.start(narrowAware)} />
            <Th label="Возврат" col="end" sort={sort} onSort={toggleSort} className={COL.end(narrowAware)} />
            <Th label="Дней" col="days" sort={sort} onSort={toggleSort} align="center" />
            {hasAnyParking && (
              <Th label="Паркинг" col="parking" sort={sort} onSort={toggleSort} align="center" />
            )}
            <Th label="Тариф" col="rentSum" sort={sort} onSort={toggleSort} align="right" className={COL.rentSum(narrowAware)} />
            <Th label="Долг" col="sum" sort={sort} onSort={toggleSort} align="right" className={COL.debt(narrowAware)} />
            <Th label="Статус" col="status" sort={sort} onSort={toggleSort} className={COL.status(narrowAware)} />
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row) => (
            <RentalTableRow
              key={row.rental.id}
              row={row}
              active={row.rental.id === selectedId}
              onSelect={onSelect}
              showParking={hasAnyParking}
              narrowAware={narrowAware}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Приоритеты колонок при узком КОНТЕЙНЕРЕ (партнёрка, narrowAware):
 * раньше таблица просто уезжала под горизонтальный скролл, и «куча
 * информации скрывалась» — долг и статус оказывались за краем. Теперь
 * первыми складываются наименее критичные колонки, а долг/статус видимы
 * всегда. Пороги — ширина контейнера, не окна.
 */
/**
 * Пороги подобраны по РЕАЛЬНОЙ ширине колонок (правка 28.08): раньше они
 * были завышены, и строка складывалась, когда места ещё хватало — справа
 * оставалась пустота. Прикидка ширин: клиент ~230, скутер с инвестором
 * ~300, дни ~70, долг ~110, статус ~110 → базовый набор ≈ 820. Всё
 * остальное подключается по мере появления места.
 */
const COL = {
  /** Долг и статус — последнее, что складывается: до 700 они колонками,
   *  ниже переезжают чипами под имя клиента (перекомпоновка, не потеря). */
  debt: (on: boolean) => (on ? "hidden @[700px]:table-cell" : undefined),
  status: (on: boolean) => (on ? "hidden @[700px]:table-cell" : undefined),
  /** «Возврат»: срок дублируется чипом «Дней», поэтому уходит раньше. */
  end: (on: boolean) => (on ? "hidden @[820px]:table-cell" : undefined),
  rentSum: (on: boolean) => (on ? "hidden @[930px]:table-cell" : undefined),
  // Пороги 21.09: на планшете (контейнер 1140px) таблица занимала 1245px —
  // «Долг» обрезался, «Статус» уезжал за край. Замерили реальные ширины
  // колонок и подняли пороги «Выдан», «№» и «Связь» так, чтобы строка
  // помещалась целиком.
  start: (on: boolean) => (on ? "hidden @[1180px]:table-cell" : undefined),
  id: (on: boolean) => (on ? "hidden @[1280px]:table-cell" : undefined),
  contact: (on: boolean) => (on ? "hidden @[1380px]:table-cell" : undefined),
};

function Th({
  label,
  col,
  sort,
  onSort,
  align = "left",
  className,
}: {
  label: string;
  col: SortCol;
  sort: { col: SortCol; dir: "asc" | "desc" } | null;
  onSort: (col: SortCol) => void;
  align?: "left" | "center" | "right";
  /** Контейнерная адаптация (партнёрка): колонка прячется на узком. */
  className?: string;
}) {
  const activeSort = sort?.col === col;
  return (
    <th
      className={cn(
        "whitespace-nowrap border-b border-border px-4 py-2.5 font-semibold select-none",
        align === "right" && "text-right",
        align === "center" && "text-center",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onSort(col)}
        className={cn(
          "inline-flex items-center gap-1 hover:text-ink",
          align === "right" && "flex-row-reverse",
          activeSort ? "text-ink" : "",
        )}
      >
        {label}
        {activeSort &&
          (sort!.dir === "asc" ? (
            <ChevronUp size={12} />
          ) : (
            <ChevronDown size={12} />
          ))}
      </button>
    </th>
  );
}

/**
 * Аватарка клиента — квадрат/прямоугольник со скруглением (не круг).
 * w/h задаются явно; для таблицы — квадрат, для плитки — портрет.
 */
function ClientAvatar({
  photoKey,
  clientId,
  name,
  w,
  h,
  ring = false,
}: {
  clientId: number;
  photoKey?: string | null;
  name: string;
  w: number;
  h: number;
  ring?: boolean;
}) {
  const thumb = useListThumb(clientId, photoKey);
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-lg",
        ring && "ring-2 ring-white shadow-card-sm",
      )}
      style={{ width: w, height: h, background: clientColor(clientId) }}
    >
      {thumb ? (
        <img loading="lazy" decoding="async" src={thumb} alt="" className="h-full w-full object-cover" />
      ) : (
        <span
          className="font-display font-bold leading-none text-white"
          style={{ fontSize: Math.min(w, h) * 0.42 }}
        >
          {initialsOf(name)}
        </span>
      )}
    </span>
  );
}

function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-block rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide",
        STATUS_TONE[status] ?? "bg-surface-soft text-muted-2",
      )}
    >
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

function RentalTableRow({
  row,
  active,
  onSelect,
  showParking,
  narrowAware = false,
}: {
  row: Row;
  active: boolean;
  onSelect: (id: number) => void;
  showParking?: boolean;
  narrowAware?: boolean;
}) {
  return (
    <tr
      tabIndex={0}
      aria-label={`Аренда №${row.rental.id} · ${row.clientName}`}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        onSelect(row.rental.id);
      }}
      onClick={() => onSelect(row.rental.id)}
      className={cn(
        "cursor-pointer border-b border-border text-[13px] transition-colors",
        row.danger
          ? active
            ? "bg-red-soft/55"
            : "bg-red-soft/25 hover:bg-red-soft/40"
          : active
            ? "bg-blue-50"
            : "hover:bg-surface-soft/70",
      )}
    >
      <td
        className={cn(
          "px-4 py-5 tabular-nums font-mono text-[12px] text-muted-2 whitespace-nowrap",
          COL.id(narrowAware),
        )}
      >
        #{String(row.rental.id).padStart(4, "0")}
      </td>
      <td className="px-4 py-5">
        <div className="flex items-center gap-3 min-w-0">
          {/* На узком контейнере фото складывается — имя и чипы важнее. */}
          <span className={cn(narrowAware && "hidden @[640px]:block")}>
            <ClientAvatar photoKey={row.photoKey} clientId={row.clientId} name={row.clientName} w={42} h={42} />
          </span>
          <div className="min-w-0">
            {/* Мини-стикеры цветами заметок аренды — видно сразу, что есть
                заметки. */}
            <RentalRowStickers rentalId={row.rental.id} className="mb-1" />
            <RentalClientName row={row} onSelect={onSelect} className="block truncate text-[14px] font-semibold text-ink"/>
            {/* Узкий контейнер: колонки «Долг»/«Статус» сложились — их
                значения показываем чипами здесь, под именем. Информация
                перекомпонована, а не скрыта. */}
            {narrowAware && (
              <span className="mt-1 flex flex-wrap items-center gap-1.5 @[700px]:hidden">
                <StatusPill status={row.effStatus} />
                {row.hasDebt && (
                  <span className="text-[12px] font-bold tabular-nums text-red-ink">
                    долг {fmt(row.rightSum)} ₽
                  </span>
                )}
                {!row.hasDebt && row.pendingRent > 0 && (
                  <span className="text-[12px] font-semibold tabular-nums text-orange-ink">
                    {fmt(row.pendingRent)} ₽
                  </span>
                )}
              </span>
            )}
          </div>
        </div>
      </td>
      {/* v0.8.26 (G2): «Связь» сразу после имени — статус читается рядом с ФИО. */}
      <td className={cn("px-4 py-5 text-center", COL.contact(narrowAware))}>
        <div className="flex justify-center">
          <ContactToggle clientId={row.clientId} unreachable={row.unreachable} />
        </div>
      </td>
      <td className="px-4 py-5 text-[13px] whitespace-nowrap">
        <span className="inline-flex items-center gap-1.5">
          <ScooterTag
            label={row.scooterLabel}
            mileage={row.mileage}
            electric={row.isElectric}
            rentalNumber={row.rentalNumber}
            kmClassName={narrowAware ? "hidden @[880px]:inline" : undefined}
          />
          {/* Партнёрка (27.08): чья техника катается в этой аренде. */}
          {row.investorName && (
            <span
              className={cn(
                "rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700",
                narrowAware && "max-w-[130px] truncate @[1000px]:max-w-none",
              )}
              title={row.investorName}
            >
              {row.investorName}
            </span>
          )}
        </span>
      </td>
      <td
        className={cn(
          "px-4 py-5 tabular-nums text-muted whitespace-nowrap",
          COL.start(narrowAware),
        )}
      >
        {row.rental.start}
      </td>
      <td
        className={cn(
          "px-4 py-5 tabular-nums text-muted whitespace-nowrap",
          COL.end(narrowAware),
        )}
      >
        {endShown(row.rental)??"—"}
      </td>
      <td className="px-4 py-5 text-center">
        <span
          className={cn(
            "inline-block rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
            row.badgeTone,
          )}
        >
          {row.badgeText}
        </span>
      </td>
      {showParking && (
        <td className="px-4 py-5 text-center whitespace-nowrap">
          {row.parkingDays > 0 ? (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-yellow-100 px-2 py-0.5 text-[11px] font-semibold text-yellow-800 tabular-nums"
              title="В этой аренде есть паркинг"
            >
              <SquareParking size={12} />
              {row.parkingDays} дн
            </span>
          ) : (
            <span className="text-muted-2">—</span>
          )}
        </td>
      )}
      {/* F5: «Сумма аренды» = «Эта аренда» из карточки (текущий период),
          а не накопительная rental.sum по всем продлениям. */}
      <td
        className={cn(
          "px-4 py-5 text-right tabular-nums whitespace-nowrap font-semibold text-ink-2",
          COL.rentSum(narrowAware),
        )}
      >
        {fmt(row.currentPeriodSum)} ₽
      </td>
      {/* «Долг» — задолженность (просрочка/ущерб/паркинг/неоплачено). */}
      <td
        className={cn(
          "px-4 py-5 text-right tabular-nums whitespace-nowrap",
          COL.debt(narrowAware),
        )}
      >
        {row.hasDebt ? (
          <span className="font-bold text-red-ink">{fmt(row.rightSum)} ₽</span>
        ) : row.pendingRent > 0 ? (
          <span className="font-semibold text-orange-ink">{fmt(row.pendingRent)} ₽</span>
        ) : (
          <span className="text-muted-2">—</span>
        )}
      </td>
      <td className={cn("px-4 py-5 whitespace-nowrap", COL.status(narrowAware))}>
        <StatusPill status={row.effStatus} />
      </td>
    </tr>
  );
}

/** v0.8.11: плитка-заглушка «+ Новая аренда» — заполняет пустое место
 *  в сетке плиток и создаёт аренду по клику. Тянется по высоте строки. */
function NewRentalTile({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Новая аренда"
      className="group flex w-[230px] min-h-[200px] flex-col items-center justify-center gap-2 self-stretch rounded-2xl border-2 border-dashed border-border text-muted transition-colors hover:border-blue-300 hover:bg-blue-50/40 hover:text-blue-700"
    >
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-soft transition-colors group-hover:bg-blue-100">
        <Plus size={24} />
      </span>
      <span className="text-[13px] font-semibold">Новая аренда</span>
    </button>
  );
}

function RentalTile({
  row,
  active,
  onSelect,
}: {
  row: Row;
  active: boolean;
  onSelect: (id: number) => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(row.rental.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        onSelect(row.rental.id);
      }}
      className={cn(
        "group flex w-[230px] cursor-pointer flex-col overflow-hidden rounded-2xl border text-left transition-colors",
        row.danger
          ? active
            ? "border-red-300 bg-red-soft/40"
            : "border-red-200 bg-surface hover:bg-red-soft/20"
          : active
            ? "border-blue-300 bg-blue-50"
            : "border-border bg-surface hover:bg-surface-soft/60",
      )}
    >
      {/* v0.8.26 (G1): лицо клиента — крупное, СЛЕВА, поверх; скутер — в
          ПРАВОЙ части, лицо слегка налезает на него. */}
      <div className="relative h-[172px] w-full overflow-hidden bg-gradient-to-br from-surface-soft to-white">
        {row.scooterAvatarSrc ? (
          <img
            src={row.scooterAvatarSrc}
            alt={row.scooterLabel}
            className="absolute right-0 top-1/2 h-[78%] w-[60%] -translate-y-1/2 object-contain pr-2 opacity-95"
          />
        ) : (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 opacity-60">
            <Bike size={40} strokeWidth={1.5} className="text-muted-2" />
          </div>
        )}
        {/* Бейдж дней — правый верхний угол. */}
        <span
          className={cn(
            "absolute right-2 top-2 z-20 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums shadow-card-sm",
            row.badgeTone,
          )}
        >
          {row.badgeText}
        </span>
        {/* Лицо клиента — крупный портрет слева, поверх скутера (налезает). */}
        <div className="absolute bottom-2 left-3 z-10">
          <ClientAvatar
            photoKey={row.photoKey}
            clientId={row.clientId}
            name={row.clientName}
            w={110}
            h={132}
            ring
          />
        </div>
        {/* Метка скутера — правый нижний угол: круглый номер + модель. */}
        {(() => {
          const { model, num: nameNum } = parseScooter(row.scooterLabel);
          const num = row.rentalNumber != null ? String(row.rentalNumber) : nameNum;
          return (
            <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-ink/75 py-0.5 pl-0.5 pr-2 text-[10px] font-semibold text-white">
              {num != null && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-1 text-[9px] font-bold text-ink tabular-nums">
                  {num}
                </span>
              )}
              {model}
            </span>
          );
        })()}
      </div>

      {/* Инфо. */}
      <div className="flex flex-col gap-1.5 p-2.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <RentalClientName row={row} onSelect={onSelect} className="min-w-0 flex-1 truncate text-[13px] font-bold leading-tight text-ink"/>
          <ContactToggle clientId={row.clientId} unreachable={row.unreachable} />
        </div>
        <div className="text-[11px] tabular-nums text-muted-2 whitespace-nowrap">
          {row.rental.start} → {endShown(row.rental)??"—"}
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1">
            <StatusPill status={row.effStatus} />
            {row.onParking && (
              <SquareParking
                size={13}
                className="text-yellow-600"
                aria-label="на паркинге"
              />
            )}
          </span>
          {row.hasDebt ? (
            <span className="text-[14px] font-bold tabular-nums text-red-ink">
              {fmt(row.rightSum)} ₽
            </span>
          ) : row.pendingRent > 0 ? (
            <span className="text-[13px] font-semibold tabular-nums text-ink-2">
              {fmt(row.pendingRent)} ₽
            </span>
          ) : (
            <span className="text-[11px] text-muted-2">оплачено</span>
          )}
        </div>
      </div>
    </div>
  );
}

function RentalClientName({row,onSelect,className}:{row:Row;onSelect:(id:number)=>void;className:string}){
  const drawer=useDashboardDrawer();
  return <button type="button" className={className+" text-left hover:text-blue-700 hover:underline underline-offset-2"}
    title={"Открыть профиль · "+row.clientName}
    onKeyDown={e=>e.stopPropagation()} onClick={e=>{
      e.stopPropagation();
      onSelect(row.rental.id);
      drawer.openClient(row.clientId);
    }}>{row.clientName}</button>;
}
