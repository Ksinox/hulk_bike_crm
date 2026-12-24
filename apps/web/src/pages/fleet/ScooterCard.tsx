import { useTabScroll } from "@/lib/useTabScroll";
import { MileageReview } from "@/pages/fleet/MileageReview";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { EntityNotes } from "@/components/EntityNotes";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  PanelRightClose,
  Calendar,
  Crown,
  ImageOff,
  Info,
  Pencil,
  Phone,
  RefreshCcw,
  Handshake,
  History,
  Wrench,
  Activity,
  FileText,
  Receipt,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  oilServiceInfo,
  SCOOTER_STATUS_LABEL,
  type FleetScooter,
  type ScooterDisplayStatus,
} from "@/lib/mock/fleet";
import { useScooterMaintenance } from "@/lib/api/scooter-maintenance";
import { useRepairJobs } from "@/lib/api/repair-jobs";
import { useRole } from "@/lib/role";
import { useCan } from "@/lib/permissions";
import { type ScooterModel } from "@/lib/mock/rentals";
import { effectiveRentalStatus } from "@/lib/rentalStatus";
import { useApiClients } from "@/lib/api/clients";
import {
  useScooterRentalHistory,
  type ScooterHistoryRental,
} from "@/pages/rentals/rentalsStore";
import { navigate } from "@/app/navigationStore";
import { ScooterEditForm } from "./ScooterEditForm";
import { ScooterDocumentsTab } from "./ScooterDocumentsTab";
import { ScooterPhotosGallery } from "./ScooterPhotosGallery";
import { ScooterStatusModal } from "./ScooterStatusModal";
import { OilChangeDialog } from "./OilChangeDialog";
import { RepairsTab, ExpensesTab } from "./MaintenanceTab";
import { useActivityTimeline } from "@/lib/api/activity";
import { ActivityTimelineSection } from "@/pages/rentals/ActivityTimelineSection";
import {
  useArchiveScooter,
  usePartnerShare,
  usePatchScooter,
  useRentalSlots,
  useSetSlotsTotal,
  slotsOf,
  type SlotPool,
} from "@/lib/api/scooters";
import { useMe } from "@/lib/api/auth";
import { Archive, Loader2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { fileUrl } from "@/lib/files";
import { NewRentalModal } from "@/pages/rentals/NewRentalModal";
import { toast } from "@/lib/toast";
import {
  ScooterName,
  ExNumberTag,
  ScooterNumberBadge,
  scooterModelName,
} from "@/components/ScooterName";
import { askArchiveReason } from "./archiveReason";
import { Sensitive } from "@/components/Sensitive";
import { useModelName } from "@/lib/useModelName";

type TabId =
  | "overview"
  | "econ"
  | "history"
  | "timeline"
  | "repairs"
  | "expenses"
  | "incidents"
  | "docs";
/**
 * Правка 28.08: в дровере карточка разложена по вкладкам — раньше это было
 * длинное полотно, которое приходилось долго листать. «Обзор» — техпаспорт,
 * статус и активная аренда; «Экономика» — окупаемость (только директору);
 * дальше прежние разделы. В полноэкранном режиме порядок прежний.
 */
const DRAWER_TABS: {
  id: TabId;
  label: string;
  icon: typeof Info;
}[] = [
  { id: "overview", label: "Обзор", icon: Info },
  { id: "econ", label: "Деньги", icon: TrendingUp },
  { id: "history", label: "Аренды", icon: History },
  { id: "timeline", label: "События", icon: Activity },
  { id: "repairs", label: "Ремонты", icon: Wrench },
  { id: "expenses", label: "Расходы", icon: Receipt },
  { id: "docs", label: "Файлы", icon: FileText },
];

const TABS: { id: TabId; label: string; count?: number }[] = [
  { id: "history", label: "История аренд" },
  // v0.4.5: единая лента событий — все аренды на этом скутере + ремонты +
  // акты повреждений + смены статусов. Видно кто катался, что ломалось,
  // кто наносил повреждения. Связь скутер ↔ клиент ↔ ремонт.
  { id: "timeline", label: "Лента событий" },
  // v0.4.43: разделили на две сущности.
  // «Ремонты» — repair_jobs (фактические ремонты с чек-листом).
  // «Расходы» — scooter_maintenance (масло, запчасти, прочее).
  { id: "repairs", label: "Ремонты" },
  { id: "expenses", label: "Расходы" },
  { id: "incidents", label: "Инциденты" },
  { id: "docs", label: "Документы" },
];

const MONTH_RU = [
  "янв",
  "фев",
  "мар",
  "апр",
  "май",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
];

function fmt(n: number): string {
  return n.toLocaleString("ru-RU");
}

/** «2026-03-15» → «15.03.2026». Дата замены масла из записи обслуживания. */
function fmtOilDate(ymd: string): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return ymd;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

/**
 * Заголовок «Текущий статус» в карточке. Exhaustive Record — TS заставит
 * добавить новые статусы (раньше if/else падал в дефолт «Продан», поэтому
 * ДТП/В разборке ошибочно показывались как «Продан»).
 */
const STATUS_TITLE: Record<ScooterDisplayStatus, string> = {
  rental_pool: "Готов к аренде",
  ready: "Не распределён",
  rented: "В аренде",
  repair: "На ремонте",
  for_sale: "Выставлен на продажу",
  buyout: "Передан в аренду с выкупом",
  sold: "Продан",
  disassembly: "В разборке",
  dtp: "ДТП — авария",
};

function parseDate(s: string): Date | null {
  const m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  return new Date(+m[3], +m[2] - 1, +m[1]);
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function ScooterCard({
  scooter,
  status,
  onBack,
  backLabel,
  drawerChrome = false,
}: {
  scooter: FleetScooter;
  status: ScooterDisplayStatus;
  onBack: () => void;
  backLabel?: string;
  /**
   * Правка 27.08: карточка в боковом ДРОВЕРЕ (философия карточки аренды):
   * список сужается, карточка выезжает справа колонкой. Вся информация
   * сохраняется, но раскладка одноколоночная и компактная; шапка — sticky
   * с кнопкой «Скрыть». false — прежний полноэкранный режим (мобила).
   */
  drawerChrome?: boolean;
}) {
  const modelName = useModelName();
  const { data: apiClients } = useApiClients();
  const { data: cardModels = [] } = useApiScooterModels();
  const role = useRole();
  // 14.09: экономика скутера — это закуп, окупаемость и прибыль. Без права
  // на прибыль ни вкладки, ни блока нет.
  const canProfit = useCan("data.profit");
  const [tab, setTab] = useState<TabId>(drawerChrome ? "overview" : "history");
  const [editOpen, setEditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [newRentalOpen, setNewRentalOpen] = useState(false);
  const [oilOpen, setOilOpen] = useState(false);
  const { data: me } = useMe();
  const canArchive = me?.role === "director" || me?.role === "creator";
  const archiveMut = useArchiveScooter();

  const doArchive = async () => {
    // Причина переноса в архив (быстрые варианты + «своё»). Сохраняется
    // в карточке архива, чтобы потом было понятно, почему скутер убрали.
    const reason = await askArchiveReason(scooter.name);
    if (!reason) return;
    try {
      await archiveMut.mutateAsync({ id: scooter.id, reason });
      toast.success(`«${scooterModelName(scooter.name)}» перенесён в архив`, `Причина: ${reason}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        toast.error(
          "Скутер сейчас в аренде",
          "Сначала завершите или отмените активную аренду, затем попробуйте снова.",
        );
      } else if (e instanceof ApiError && e.status === 403) {
        toast.error(
          "Недостаточно прав",
          "Перенос в архив доступен только директору и создателю.",
        );
      } else {
        toast.error("Не удалось отправить в архив");
      }
    }
  };

  // Все аренды по этому скутеру — с архивом и заменами (баг 17.10).
  const scooterRentals = useScooterRentalHistory(scooter);
  /** Аренды, где скутер ездит до конца, — для дохода и дней (без снятых при замене). */
  const ownRentals = useMemo(
    () => scooterRentals.filter((r) => !r.swappedOutAt),
    [scooterRentals],
  );

  /**
   * Пункт 16: арендная биография техники — аренды, дни, заработок и все
   * номера, под которыми она ходила (текущий + бывшие из журнала смен).
   */
  const slotTimelineQ = useActivityTimeline("scooter", scooter.id, 200);
  const slotTimeline = slotTimelineQ.data?.items ?? [];
  const rentalSummary = useMemo(() => {
    const daysTotal = ownRentals.reduce((acc, r) => acc + (r.days ?? 0), 0);
    const sumTotal = ownRentals.reduce((acc, r) => acc + (r.sum ?? 0), 0);
    const numbers = new Set<number>();
    if (scooter.rentalSlot != null) numbers.add(scooter.rentalSlot);
    if (scooter.exRentalSlot != null) numbers.add(scooter.exRentalSlot);
    // Смены номера пишутся в журнал — вытаскиваем оттуда все, что были.
    for (const item of slotTimeline) {
      const text = `${item.summary ?? ""}`;
      const m = text.match(/№(\d+)\s*→\s*№(\d+)/);
      if (m) {
        numbers.add(Number(m[1]));
        numbers.add(Number(m[2]));
      }
    }
    return {
      rentalsCount: scooterRentals.length,
      daysTotal,
      sumTotal,
      numbers: [...numbers].filter((n) => Number.isFinite(n)).sort((a, b) => a - b),
    };
  }, [scooterRentals, ownRentals, scooter.rentalSlot, scooter.exRentalSlot, slotTimeline]);

  const activeRental = useMemo(
    () =>
      ownRentals.find(
        (r) =>
          r.status === "active" ||
          r.status === "overdue" ||
          r.status === "returning",
      ) ?? null,
    [scooterRentals],
  );

  const activeClient = activeRental
    ? apiClients?.find((c) => c.id === activeRental.clientId) ?? null
    : null;

  // v0.4.43: счётчики на табах. Ремонты считают только repair_jobs,
  // расходы — только scooter_maintenance. Раньше оба смешивались.
  const { data: repairJobsList = [] } = useRepairJobs({
    scooterId: scooter.id,
  });
  const { data: maintenanceList = [] } = useScooterMaintenance(scooter.id);
  const repairsCount = repairJobsList.length;
  const expensesCount = maintenanceList.length;
  const incidentsCount = 0;

  // Информация по замене масла — единый интервал 3000 км для всех моделей.
  // Рассчитывается от пробега на момент прошлой замены и текущего пробега.
  const oil = oilServiceInfo(scooter);
  const oilOverdue = oil.remainKm < 0;
  const oilWarn = !oilOverdue && oil.remainKm <= 300;

  // История замен масла — берём записи обслуживания kind:"oil", свежие сверху.
  // Нужна, чтобы было видно КОГДА меняли (дата), а не только на каком пробеге.
  const oilChanges = useMemo(
    () =>
      [...maintenanceList]
        .filter((m) => m.kind === "oil")
        .sort((a, b) => (a.performedOn < b.performedOn ? 1 : -1)),
    [maintenanceList],
  );
  const lastOilChange = oilChanges[0] ?? null;

  // Экономика — считается по реальным данным: сумма аренд + записи обслуживания из API.
  const lifetimeRevenue = ownRentals.reduce((s, r) => s + (r.sum || 0), 0);
  const { data: maintenanceRows = [] } = useScooterMaintenance(scooter.id);
  const maintTotal = maintenanceRows.reduce((s, m) => s + (m.amount || 0), 0);

  const purchase = scooter.purchasePrice || 0;
  const hasPurchasePrice = purchase > 0;
  const hasPurchaseDate = !!scooter.purchaseDate;

  // Покрытие цены закупа — только если цена указана
  const coveragePct = hasPurchasePrice
    ? Math.round((lifetimeRevenue / purchase) * 100)
    : null;
  const covered = (coveragePct ?? 0) >= 100;

  // Чистая прибыль: все аренды − обслуживание − закуп (если указан)
  const netProfit = lifetimeRevenue - maintTotal - purchase;
  const netMarginPct = lifetimeRevenue
    ? Math.round(((lifetimeRevenue - maintTotal) / lifetimeRevenue) * 100)
    : 0;

  const ageMonths = hasPurchaseDate
    ? monthsSincePurchase(scooter.purchaseDate)
    : 0;
  const serviceLifeMonths = 36; // ожидаемая эксплуатация, мес (типовая для скутеров)
  const lifeProgressPct = hasPurchaseDate
    ? Math.min(100, Math.round((ageMonths / serviceLifeMonths) * 100))
    : 0;
  const remainingMonths = Math.max(0, serviceLifeMonths - ageMonths);

  // «Индекс прибыли» 0..100 — композит покрытия + маржи. Если нет закупа — null.
  const profitIndex =
    coveragePct != null
      ? Math.max(
          0,
          Math.min(100, Math.round(coveragePct * 0.6 + netMarginPct * 0.4)),
        )
      : null;

  const statusPill = statusPillClass(status);

  /**
   * Есть ли фото модели. В дровере пустая колонка-заглушка занимала место
   * зря — если фото нет, секция становится одноколоночной.
   */
  const modelForPhoto = scooter.modelId
    ? cardModels.find((m) => m.id === scooter.modelId)
    : cardModels.find((m) => m.name.toLowerCase().includes(scooter.model));
  const hasModelPhoto = !!modelForPhoto?.avatarKey;

  /**
   * Правки 31.08 (заказчик):
   *   • панель разделов фиксируется ПОД шапкой — раньше она уезжала под
   *     неё при прокрутке. Высоту шапки меряем, она плавает: на узком
   *     дровере кнопки переносятся на вторую строку;
   *   • докрутил раздел до конца и продолжил крутить — переходим к
   *     следующему; так колесом можно пройти всю карточку насквозь.
   */
  const scrollRef = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const [headerH, setHeaderH] = useState(46);
  const switchedAt = useRef(0);
  const wheelEdge = useRef<"start"|"end"|null>(null);
  useLayoutEffect(()=>{
    const el=scrollRef.current;
    if (el && wheelEdge.current) el.scrollTop=wheelEdge.current==="end"?el.scrollHeight:0;
    wheelEdge.current=null;
  },[tab]);
  const sections=useTabScroll(tab,setTab,{mode:drawerChrome?"pane":"page",container:drawerChrome?scrollRef:undefined,scope:scooter.id});

  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el || !drawerChrome) return;
    const measure = () => setHeaderH(el.getBoundingClientRect().height);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [drawerChrome, tab]);

  const visibleTabs = useMemo(
    () => DRAWER_TABS.filter((t) => t.id !== "econ" || (role === "director" && canProfit)),
    [role, canProfit],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !drawerChrome) return;
    const onWheel = (e: WheelEvent) => {
      const now = Date.now();
      if (now - switchedAt.current < 600) return;
      // Порог в 4px и требование, чтобы прокрутка вообще существовала:
      // на коротких разделах «низ» наступал сразу и раздел проскакивал.
      const scrollable = el.scrollHeight - el.clientHeight > 8;
      const atBottom =
        scrollable && el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
      const atTop = !scrollable || el.scrollTop <= 4;
      const idx = visibleTabs.findIndex((t) => t.id === tab);
      if (e.deltaY > 0 && atBottom && idx < visibleTabs.length - 1) {
        switchedAt.current = now;
        wheelEdge.current="start";
        setTab(visibleTabs[idx + 1]!.id);
      } else if (e.deltaY < 0 && atTop && idx > 0) {
        switchedAt.current = now;
        wheelEdge.current="end";
        setTab(visibleTabs[idx - 1]!.id);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: true });
    return () => el.removeEventListener("wheel", onWheel);
  }, [drawerChrome, tab, visibleTabs]);
  /** VIN и номер рамы у скутера — одно клеймо; в базе они дублируются. */
  const sameVinFrame =
    (scooter.vin ?? "").trim() === (scooter.frameNumber ?? "").trim();

  return (
    <main
      ref={drawerChrome?scrollRef:sections.ref}
      className={cn(
        drawerChrome
          ? // Дровер: своя прокрутка, компактные отступы, sticky-шапка ниже.
            // [&>*]:shrink-0 — КОРЕНЬ бага «блок Окупаемости не видно»:
            // main — flex-колонка, и при переполнении flex ужимал секции
            // вместо прокрутки (ROI схлопывался до 32px, вкладки до 1px).
            // pb-8 — запас, чтобы последний блок не упирался в край.
            "flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3 pb-8 [&>*]:shrink-0"
          : "flex min-w-0 flex-1 flex-col gap-4",
      )}
    >
      {/* Topbar здесь не рендерим — он уже в шапке Garage (родительский). */}

      {/* ======== HEADER ======== */}
      <header
        ref={headerRef}
        className={cn(
          "flex flex-wrap items-center",
          drawerChrome
            ? "@container sticky -top-3 z-20 -mx-3 -mt-3 gap-x-2 gap-y-1.5 border-b border-border bg-surface px-3 py-2"
            : "gap-3",
        )}
      >
        <button
          type="button"
          onClick={onBack}
          title={
            drawerChrome
              ? "Скрыть карточку"
              : backLabel
                ? `Назад ${backLabel}`
                : "Назад к списку"
          }
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-surface shadow-card-sm transition-colors hover:bg-surface-soft",
            drawerChrome
              ? "h-9 px-3 text-[12.5px] font-semibold"
              : backLabel
                ? "h-10 px-3 text-[13px] font-semibold"
                : "h-10 w-10 justify-center",
          )}
        >
          {drawerChrome ? <PanelRightClose size={16} /> : <ArrowLeft size={18} />}
          {drawerChrome ? "Скрыть" : backLabel}
        </button>
        <h1
          className={cn(
            "flex items-center gap-2.5 font-display font-extrabold leading-none text-ink",
            drawerChrome ? "text-[20px]" : "text-[32px]",
          )}
        >
          <ScooterName
            name={scooter.name}
            number={scooter.rentalSlot}
            size={drawerChrome ? "md" : "lg"}
          />
        </h1>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full font-bold",
            drawerChrome ? "px-2 py-0.5 text-[11px]" : "px-3 py-1 text-[12px]",
            statusPill,
          )}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
          {SCOOTER_STATUS_LABEL[status]}
        </span>
        {/* Пункт 15: уникальный ID (6 цифр VIN). Номер — в заголовке. */}
        {scooter.uid && (
          <span
            title="Уникальный ID — 6 последних цифр VIN"
            className={cn(
              "inline-flex items-center gap-1 rounded-full bg-surface font-mono font-bold text-ink-2 shadow-card-sm",
              drawerChrome ? "px-2 py-0.5 text-[11px]" : "px-3 py-1 text-[12px]",
            )}
          >
            ID {scooter.uid}
          </span>
        )}
        {/* Партнёрская техника (правка 24.08 — свойство единицы, не модели). */}
        {scooter.isPartner && (
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full bg-violet-100 font-bold text-violet-700",
              drawerChrome ? "px-2 py-0.5 text-[11px]" : "px-3 py-1 text-[12px]",
            )}
          >
            <Handshake size={13} /> Партнёрская
          </span>
        )}
        {/* Пункт 16 + 15.09: бывший номер — отдельной пометкой, не у названия. */}
        <ExNumberTag
          number={scooter.exRentalSlot}
          current={scooter.rentalSlot}
          size={drawerChrome ? "sm" : "md"}
        />
        {/* В дровере распорку не ставим: кнопки идут подряд компактным
            рядом сразу за бейджами, а не разлетаются по краям. */}
        {!drawerChrome && <div className="flex-1" />}
        {drawerChrome && <div className="w-full @[560px]:w-auto @[560px]:flex-1" />}
        {/* Действия: в дровере — компактный ряд, без разъезжающихся кнопок */}
        <button
          type="button"
          onClick={() => setStatusOpen(true)}
          title="Изменить статус"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border border-border bg-surface font-semibold text-ink-2 transition-colors hover:bg-surface-soft",
            drawerChrome ? "h-8 px-2.5 text-[12px]" : "px-4 py-2 text-[13px]",
          )}
        >
          <RefreshCcw size={drawerChrome ? 13 : 14} />
          <span className={drawerChrome ? "hidden @[420px]:inline" : ""}>
            {drawerChrome ? "Статус" : "Изменить статус"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          title="Редактировать"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full bg-blue-600 font-semibold text-white transition-colors hover:bg-blue-700",
            drawerChrome ? "h-8 px-2.5 text-[12px]" : "px-4 py-2 text-[13px]",
          )}
        >
          <Pencil size={drawerChrome ? 13 : 14} />
          <span className={drawerChrome ? "hidden @[420px]:inline" : ""}>
            {drawerChrome ? "Править" : "Редактировать"}
          </span>
        </button>
        {canArchive && (
          <button
            type="button"
            onClick={doArchive}
            disabled={archiveMut.isPending}
            title="Перенести в архив"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border border-red-400/30 bg-red-soft font-bold text-red-ink transition-colors hover:bg-red hover:text-white",
              drawerChrome ? "h-8 px-2.5 text-[11.5px]" : "px-3 py-2 text-[12px]",
            )}
          >
            {archiveMut.isPending ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Archive size={13} />
            )}
            <span className={drawerChrome ? "hidden @[420px]:inline" : ""}>
              В архив
            </span>
          </button>
        )}
      </header>

      {/* ======== РАЗДЕЛЫ КАРТОЧКИ ========
          Правка 31.08 (заказчик): вместо горизонтальных вкладок с нижним
          скроллом — боковая панель с иконками. Все разделы видны сразу,
          ничего не «уезжает» за край. */}
      {/* Без flex-1/min-h-0: с ними обёртка занимала ровно высоту дровера,
          переполнение не попадало в область прокрутки, и карточка считала
          себя долистанной раньше времени — раздел переключался, хотя
          контент ещё не показали (баг 31.08). */}
      <div className={cn(drawerChrome && "flex flex-row-reverse gap-2.5")}>
        {drawerChrome && (
          <nav
            className="sticky z-10 flex w-[62px] shrink-0 flex-col gap-1 self-start"
            style={{ top: Math.max(0, headerH - 12) }}
          >
            {visibleTabs.map((t) => {
              const count =
                t.id === "history"
                  ? scooterRentals.length
                  : t.id === "repairs"
                    ? repairsCount
                    : t.id === "expenses"
                      ? expensesCount
                      : 0;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => sections.open(t.id)}
                  title={t.label}
                  className={cn(
                    "relative flex flex-col items-center gap-0.5 rounded-[14px] px-1 py-2 transition-colors",
                    active
                      ? "bg-ink text-white"
                      : "text-muted hover:bg-surface-soft hover:text-ink",
                  )}
                >
                  <t.icon size={17} />
                  <span className="text-[9.5px] font-semibold leading-tight">
                    {t.label}
                  </span>
                  {count > 0 && (
                    <span
                      className={cn(
                        "absolute right-1 top-1 inline-flex h-[15px] min-w-[15px] items-center justify-center rounded-full px-[3px] text-[9px] font-bold tabular-nums",
                        active ? "bg-white/20 text-white" : "bg-surface-soft text-muted-2",
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Панель остаётся на месте при смене вкладки. */}
        <div
          className={cn(
            drawerChrome
              ? "flex min-w-0 flex-1 flex-col gap-3 [&>*]:shrink-0"
              : "flex min-w-0 flex-1 flex-col gap-4",
          )}
        >
      {(!drawerChrome || tab === "overview") && (
      <div
        className={cn(
          drawerChrome
            ? "flex flex-col gap-3"
            : "grid gap-4 lg:grid-cols-[1fr_340px]",
        )}
      >
        {/* ========== ОБЛОЖКА (дровер) ==========
            Правка 31.08 (заказчик): фото модели слева — скутеры снимают
            вертикально или 4:3, широкая полоса под них не подходит. Справа
            в освободившемся месте — то, что смотрят чаще всего: модель,
            VIN/рама, двигатель, номер в аренде, принадлежность. Снизу
            состояние чипами; чип масла — сразу фиксация замены. */}
        {drawerChrome && (
          <section className="overflow-hidden rounded-2xl bg-surface shadow-card-sm">
            <div className="flex gap-3 p-3">
              <div
                className={cn(
                  "flex w-[124px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white",
                  "aspect-[3/4]",
                )}
              >
                {hasModelPhoto ? (
                  <img
                    src={fileUrl(modelForPhoto?.avatarKey, { variant: "view" }) ?? ""}
                    alt={scooter.name}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1 px-2 text-center text-muted-2">
                    <ImageOff size={22} />
                    <span className="text-[10.5px] leading-tight">
                      Фото модели нет
                    </span>
                  </div>
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-display text-[16px] font-extrabold leading-tight text-ink">
                      {modelName(scooter)}
                    </div>
                    <div className="text-[11.5px] text-muted">
                      {[scooter.year ? `${scooter.year} г.` : null, scooter.color]
                        .filter(Boolean)
                        .join(" · ") || "год и цвет не указаны"}
                    </div>
                  </div>
                  {/* Номер в аренде — бейджем у названия (правка 31.08):
                      отдельная строка ради одной цифры не нужна. */}
                  <span className="ml-auto shrink-0 text-right">
                    {scooter.rentalSlot != null ? (
                      <ScooterNumberBadge
                        number={scooter.rentalSlot}
                        size="md"
                        electric={scooter.slotPool === "electric"}
                      />
                    ) : (
                      <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[10px] font-semibold text-muted-2">
                        без номера
                      </span>
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                  <MiniSpec
                    label="VIN"
                    value={scooter.vin ?? "—"}
                    hint={scooter.uid ? `ID ${scooter.uid}` : undefined}
                    mono
                  />
                  <MiniSpec
                    label="Номер рамы"
                    value={scooter.frameNumber ?? scooter.vin ?? "—"}
                    mono
                  />
                  <MiniSpec
                    label="Двигатель"
                    value={scooter.engineNo ?? "—"}
                    mono
                  />
                </div>
              </div>
            </div>

            {/* Состояние — чипами. «Масло» открывает фиксацию замены. */}
            <div className="grid grid-cols-3 gap-px border-t border-border bg-border">
              <div className="bg-surface px-3 py-2">
                <div className="text-[9.5px] font-bold uppercase tracking-wider text-muted-2">
                  Пробег
                </div>
                <div className="font-display text-[16px] font-extrabold tabular-nums text-ink">
                  {fmt(scooter.mileage)}
                  <span className="ml-1 text-[11px] font-semibold text-muted">км</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOilOpen(true)}
                title="Зафиксировать замену масла"
                className="bg-surface px-3 py-2 text-left transition-colors hover:bg-surface-soft"
              >
                <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-muted-2">
                  Масло <Pencil size={9} />
                </div>
                <div
                  className={cn(
                    "font-display text-[16px] font-extrabold tabular-nums",
                    oilOverdue
                      ? "text-red-ink"
                      : oilWarn
                        ? "text-orange-ink"
                        : "text-ink",
                  )}
                >
                  {oilOverdue ? "−" : ""}
                  {fmt(Math.abs(oil.remainKm))}
                  <span className="ml-1 text-[11px] font-semibold text-muted">км</span>
                </div>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-soft">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      oilOverdue
                        ? "bg-red-ink"
                        : oilWarn
                          ? "bg-orange-ink"
                          : "bg-blue-600",
                    )}
                    style={{
                      width: `${Math.min(100, Math.round(oil.usedRatio * 100))}%`,
                    }}
                  />
                </div>
              </button>
              <div className="bg-surface px-3 py-2">
                <div className="text-[9.5px] font-bold uppercase tracking-wider text-muted-2">
                  Обслуживание
                </div>
                <div className="font-display text-[16px] font-extrabold tabular-nums text-ink">
                  {fmt(scooter.maintenanceCostTotal ?? 0)}
                  <span className="ml-1 text-[11px] font-semibold text-muted">₽</span>
                </div>
                <div className="text-[9.5px] text-muted-2">за всё время</div>
              </div>
            </div>
          </section>
        )}

        {/* ========== ЛЕВЫЙ БЛОК: ФОТО + ТЕХНИЧКА ========== */}
        {/* Правка 28.08: и в дровере фото слева, характеристики справа —
            так на экран помещается заметно больше без лишнего скролла.
            Ширина колонки фото меряется по КОНТЕЙНЕРУ (@container). */}
        {/* @container — на ОБЁРТКЕ: элемент не может реагировать на
            собственную ширину, поэтому запрос вешаем на родителя, а
            grid-классы — на саму секцию. */}
        <div className="@container">
        <section
          className={cn(
            "grid gap-0 overflow-hidden rounded-2xl bg-surface shadow-card-sm",
            drawerChrome ? "" : "md:grid-cols-[260px_1fr]",
          )}
        >
          {/* В дровере фото вынесено в обложку сверху (правка 31.08) —
              здесь оно осталось только для полноэкранного режима. */}
          {!drawerChrome && <ScooterPhotoArea scooter={scooter} compact={false} />}

          {/* техничка */}
          <div className={cn("flex flex-col gap-0", drawerChrome ? "p-4" : "p-6")}>
          <MileageReview key={scooter.id} scooter={scooter} />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                  <Info size={14} />
                </span>
                <h2
                  className={cn(
                    "font-display font-extrabold text-ink",
                    drawerChrome ? "text-[15px]" : "text-[18px]",
                  )}
                >
                  {drawerChrome ? "Покупка и стоимость" : "Технические характеристики"}
                </h2>
              </div>
              {scooter.vin && (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-green-ink">
                  <BadgeCheck size={11} /> VIN подтверждён
                </span>
              )}
            </div>

            <div
              className={cn(
                "grid",
                drawerChrome
                  ? "mt-3 gap-x-4 gap-y-3 grid-cols-2 @[440px]:grid-cols-3"
                  : "mt-5 gap-x-6 gap-y-5 sm:grid-cols-2",
              )}
            >
              {!drawerChrome && (
                <SpecCell label="Модель" value={modelName(scooter)} />
              )}
              {!drawerChrome && (
                <>
                  {sameVinFrame ? (
                    <SpecCell
                      label="VIN / номер рамы"
                      value={scooter.vin ?? scooter.frameNumber ?? "—"}
                      hint={
                        scooter.uid ? `ID ${scooter.uid} — 6 последних цифр` : undefined
                      }
                      mono
                    />
                  ) : (
                    <>
                      <SpecCell label="VIN номер" value={scooter.vin ?? "—"} mono />
                      <SpecCell
                        label="Номер рамы"
                        value={scooter.frameNumber ?? "—"}
                        mono
                      />
                    </>
                  )}
                  <SpecCell
                    label="Номер двигателя"
                    value={scooter.engineNo ?? "—"}
                    mono
                  />
                </>
              )}
              {/* Пункт 15: номер в арендном парке — смена только на свободный.
                  В дровере номер и принадлежность показаны в обложке. */}
              {/* 06.09 (п.7): и в дровере тоже — иначе номер «не меняется». */}
              <RentalSlotSpec scooter={scooter} />
              {!drawerChrome && <PartnerSpec scooter={scooter} />}
              {/* В дровере пробег показан выше, в блоке состояния — здесь
                  он был бы вторым таким же числом. */}
              {!drawerChrome && (
                <SpecCell
                  label="Пробег"
                  value={`${fmt(scooter.mileage)} км`}
                  accent="blue"
                />
              )}
              <SpecCell
                label="Дата покупки"
                value={
                  scooter.purchaseDate
                    ? reformatDate(scooter.purchaseDate)
                    : "—"
                }
              />
              <SpecCell
                label="Рыночная стоимость"
                value={
                  scooter.marketValue
                    ? `${fmt(scooter.marketValue)} ₽`
                    : "—"
                }
              />
              {scooter.note && (
                <SpecCell label="Комментарий" value={scooter.note} />
              )}
            </div>

            {/* Пункт 16 (правка 24.08): техника ушла из аренды — показываем
                не один бывший номер, а всю её арендную биографию: сколько
                аренд, сколько дней отработала, под какими номерами ходила.
                Нужно тому, кто смотрит скутер перед продажей/выкупом. */}
            {scooter.rentalSlot == null && rentalSummary.rentalsCount > 0 && (
              <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                <div className="flex items-center gap-2">
                  <History size={15} className="text-amber-700" />
                  <span className="text-[12px] font-bold uppercase tracking-wider text-amber-800">
                    Был в аренде
                  </span>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                      Аренд всего
                    </div>
                    <div className="mt-0.5 text-[17px] font-bold tabular-nums text-ink">
                      {rentalSummary.rentalsCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                      Дней в аренде
                    </div>
                    <div className="mt-0.5 text-[17px] font-bold tabular-nums text-ink">
                      {rentalSummary.daysTotal}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                      Заработал
                    </div>
                    <div className="mt-0.5 text-[17px] font-bold tabular-nums text-ink">
                      {fmt(rentalSummary.sumTotal)} ₽
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-muted">
                    Номера в аренде:
                  </span>
                  {rentalSummary.numbers.length > 0 ? (
                    rentalSummary.numbers.map((n) => (
                      // История номеров — текстом, не чёрным кружком: кружок
                      // значит действующий номер (15.09).
                      <span
                        key={n}
                        className="inline-flex h-5 items-center rounded-full border border-border bg-surface px-1.5 text-[11px] font-bold tabular-nums text-muted"
                      >
                        №{n}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-muted-2">не присваивались</span>
                  )}
                  <span className="text-[11px] text-muted-2">
                    · пробег {fmt(scooter.mileage)} км
                  </span>
                </div>
              </div>
            )}

            {/* v0.8.21: заметки скутера стикерами. */}
            <div className="mt-6 border-t border-border pt-5">
              <EntityNotes entity="scooter" entityId={scooter.id} />
            </div>

            {/* Галерея фото скутера — внутри основной карточки, под техничкой.
                До 10 штук, клик по фото — предпросмотр модалкой. */}
            <div className="mt-6 border-t border-border pt-5">
              <ScooterPhotosGallery scooterId={scooter.id} />
            </div>
          </div>
        </section>
        </div>

        {/* ========== ПРАВЫЙ СТОЛБЕЦ ========== */}
        <aside className="flex flex-col gap-4">
          {activeRental && activeClient ? (
            <div className="relative overflow-hidden rounded-2xl bg-blue-600 p-5 text-white shadow-card">
              <div className="flex items-start justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white">
                  {initials(activeClient.name) || "?"}
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  Активная аренда
                </span>
              </div>
              <div className="mt-5 text-[12px] font-semibold uppercase tracking-wider text-white/70">
                Сейчас арендует
              </div>
              <div className="mt-1 font-display text-[22px] font-extrabold leading-tight">
                {activeClient.name}
              </div>

              <div className="mt-4 flex items-center gap-2 text-[13px]">
                <Phone size={14} className="opacity-80" />
                <span className="tabular-nums">{activeClient.phone}</span>
              </div>
              <div className="mt-2 flex items-center gap-2 text-[13px]">
                <Calendar size={14} className="opacity-80" />
                <span className="tabular-nums">
                  {activeRental.start.slice(0, 5)} —{" "}
                  {activeRental.endPlanned.slice(0, 5)}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  navigate({ route: "rentals", rentalId: activeRental.id })
                }
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-4 py-2 text-[13px] font-bold text-blue-700 transition-colors hover:bg-blue-50"
              >
                Перейти к аренде <ArrowRight size={14} />
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-surface p-5 shadow-card-sm">
              <div className="flex items-start justify-between">
                <div
                  className={cn(
                    "flex h-10 w-10 items-center justify-center rounded-full",
                    status === "rental_pool"
                      ? "bg-green-soft text-green-ink"
                      : status === "ready"
                        ? "bg-surface-soft text-muted"
                        : status === "repair"
                          ? "bg-red-soft text-red-ink"
                          : status === "dtp"
                            ? "bg-red text-white"
                            : status === "for_sale"
                              ? "bg-orange-soft text-orange-ink"
                              : "bg-surface-soft text-muted",
                  )}
                >
                  {status === "repair" || status === "dtp" ? (
                    <Wrench size={18} />
                  ) : (
                    <BadgeCheck size={18} />
                  )}
                </div>
                <span
                  className={cn(
                    "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                    statusPill,
                  )}
                >
                  {SCOOTER_STATUS_LABEL[status]}
                </span>
              </div>
              <div className="mt-5 text-[12px] font-semibold uppercase tracking-wider text-muted-2">
                Текущий статус
              </div>
              <div className="mt-1 font-display text-[20px] font-extrabold leading-tight text-ink">
                {STATUS_TITLE[status]}
              </div>
              <div className="mt-2 text-[12px] leading-relaxed text-muted">
                {status === "rental_pool"
                  ? "Скутер в пуле аренды. Создайте аренду из списка клиентов или с этой карточки."
                  : status === "ready"
                    ? "Скутер заведён в парк, но ещё не назначен под аренду, ремонт или продажу."
                    : status === "dtp"
                      ? scooter.note || "Попал в ДТП. Выведен из аренды до ремонта/разбирательства."
                      : scooter.note || "—"}
              </div>
              {status === "rental_pool" && (
                <button
                  type="button"
                  onClick={() => setNewRentalOpen(true)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 px-4 py-2 text-[13px] font-bold text-white transition-colors hover:bg-blue-700"
                >
                  Оформить аренду <ArrowRight size={14} />
                </button>
              )}
            </div>
          )}

          {/* Maintenance Overview — замена масла.
              Показываем только для скутеров «Парк аренды» или «В аренде»
              (только те реально катают и нуждаются в ТО). */}
          {(scooter.baseStatus === "rental_pool" || status === "rented") && (
          <div className="rounded-2xl bg-surface p-5 shadow-card-sm">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted-2">
                Обслуживание
              </div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-2">
                интервал {fmt(oil.intervalKm)} км
              </span>
            </div>

            <div className="mt-3 flex items-center justify-between text-[13px]">
              <span className="font-semibold text-ink">Замена масла</span>
              <span
                className={cn(
                  "font-bold tabular-nums",
                  oilOverdue
                    ? "text-red-ink"
                    : oilWarn
                      ? "text-orange-ink"
                      : "text-blue-600",
                )}
              >
                {oilOverdue
                  ? `просрочено на ${fmt(Math.abs(oil.remainKm))} км`
                  : `через ${fmt(oil.remainKm)} км`}
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface-soft">
              <div
                className={cn(
                  "h-full rounded-full transition-all",
                  oilOverdue
                    ? "bg-red-ink"
                    : oilWarn
                      ? "bg-orange-ink"
                      : "bg-blue-600",
                )}
                style={{ width: `${Math.round(oil.usedRatio * 100)}%` }}
              />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 text-[12px]">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-2">
                  Последняя замена
                </div>
                <div className="mt-0.5 font-bold tabular-nums text-ink">
                  {fmt(oil.lastMileage)} км
                </div>
                {/* Дата прошлой замены — главное «когда менялось». */}
                <div className="text-[11px] text-muted">
                  {lastOilChange
                    ? fmtOilDate(lastOilChange.performedOn)
                    : "дата не зафиксирована"}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-2">
                  След. замена при
                </div>
                <div className="mt-0.5 font-bold tabular-nums text-ink">
                  {fmt(oil.nextMileage)} км
                </div>
                <div className="text-[11px] text-muted">
                  {oilOverdue ? "пора менять" : `осталось ${fmt(oil.remainKm)} км`}
                </div>
              </div>
            </div>

            {/* История замен масла — чтобы было видно, когда меняли каждый раз. */}
            {oilChanges.length > 0 && (
              <div className="mt-4 border-t border-border pt-3">
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-2">
                  История замен · {oilChanges.length}
                </div>
                <div className="flex flex-col gap-1">
                  {oilChanges.slice(0, 4).map((m, i) => {
                    // «+N км пробега с прошлой замены» — насколько откатали
                    // между этой и предыдущей (более старой) заменой.
                    const prev = oilChanges[i + 1];
                    const delta =
                      prev && m.mileage != null && prev.mileage != null
                        ? m.mileage - prev.mileage
                        : null;
                    return (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 text-[12px]"
                      >
                        <span className="font-semibold text-ink">
                          {fmtOilDate(m.performedOn)}
                        </span>
                        <span className="tabular-nums text-muted">
                          {m.mileage != null ? `${fmt(m.mileage)} км` : "— км"}
                          {delta != null && delta > 0 && (
                            <span className="ml-1 text-muted-2">
                              (+{fmt(delta)})
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {oilChanges.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setTab("expenses")}
                    className="mt-1.5 text-[11px] font-semibold text-blue-600 hover:underline"
                  >
                    Показать все в «Расходах» →
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setOilOpen(true)}
              className="mt-3 inline-flex w-full items-center justify-center rounded-full border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-ink-2 transition-colors hover:bg-surface-soft"
              title="Зафиксировать замену масла — пробег и дата"
            >
              Зафиксировать замену
            </button>
          </div>
          )}
        </aside>
      </div>

      )}

      {/* ======== DIRECTOR-ONLY: ROI ======== */}
      {role === "director" && canProfit && (!drawerChrome || tab === "econ") && (
        <section
          className={cn(
            "relative overflow-hidden rounded-2xl bg-surface shadow-card-sm",
            drawerChrome ? "p-4" : "p-6",
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            {/* В дровере бейдж «Только директору» встаёт НАД заголовком —
                иначе на узкой колонке он наезжал на текст. */}
            <div
              className={cn(
                "min-w-0 flex gap-2",
                drawerChrome ? "flex-col items-start" : "items-start",
              )}
            >
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full bg-purple-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-purple-ink",
                  !drawerChrome && "mt-1",
                )}
              >
                <Crown size={11} /> Только директору
              </span>
              <div>
                <h2
                  className={cn(
                    "font-display font-extrabold leading-tight text-ink",
                    drawerChrome ? "text-[17px]" : "text-[22px]",
                  )}
                >
                  Окупаемость и здоровье актива
                </h2>
                <div className="mt-1 text-[13px] text-muted">
                  {hasPurchasePrice
                    ? "Экономическая эффективность vs. ресурс скутера"
                    : "Укажите цену закупа чтобы увидеть окупаемость и прибыль"}
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                Доход за всё время
              </div>
              <div
                className={cn(
                  "mt-1 font-display text-[28px] font-extrabold leading-none tabular-nums",
                  covered ? "text-blue-600" : "text-ink",
                )}
              >
                {fmt(lifetimeRevenue)} ₽
              </div>
              <div className="mt-1 text-[11px] text-muted-2">
                по {scooterRentals.length} {plural(scooterRentals.length, ["аренде", "арендам", "арендам"])}
              </div>
            </div>
          </div>

          {/* Подсказки-плашки что именно нужно ввести */}
          {(!hasPurchasePrice || !hasPurchaseDate) && (
            <div className="mt-4 flex flex-col gap-2">
              {!hasPurchasePrice && (
                <RoiHint
                  title="Укажите цену закупа"
                  hint="Без этого невозможно посчитать окупаемость и чистую прибыль."
                  action="Открыть редактирование"
                  onAction={() => setEditOpen(true)}
                />
              )}
              {!hasPurchaseDate && (
                <RoiHint
                  title="Укажите дату покупки"
                  hint="Нужна для расчёта ресурса эксплуатации (по умолчанию 36 месяцев)."
                  action="Открыть редактирование"
                  onAction={() => setEditOpen(true)}
                />
              )}
            </div>
          )}

          <div
            className={cn(
              "grid",
              drawerChrome ? "mt-3 gap-3" : "mt-5 gap-5",
              !drawerChrome && "lg:grid-cols-[260px_1fr]",
            )}
          >
            {/* Donut */}
            <div
              className={cn(
                "flex flex-col items-center gap-3 rounded-2xl bg-surface-soft",
                drawerChrome ? "p-3" : "p-5",
              )}
            >
              {profitIndex != null ? (
                <>
                  <Donut value={profitIndex} />
                  <div className="text-center text-[12px] leading-snug text-muted">
                    {covered
                      ? `Скутер окупился, принёс сверху ${fmt(
                          Math.max(0, lifetimeRevenue - purchase),
                        )} ₽`
                      : `До окупаемости осталось ${fmt(
                          Math.max(0, purchase - lifetimeRevenue),
                        )} ₽`}
                  </div>
                </>
              ) : (
                <div className="flex h-[220px] flex-col items-center justify-center gap-2 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-surface text-muted-2">
                    <Info size={22} />
                  </div>
                  <div className="text-[12px] text-muted-2">
                    Индекс прибыли появится после указания цены закупа
                  </div>
                </div>
              )}
            </div>

            {/* Stats column */}
            <div className="flex flex-col gap-5">
              {/* Coverage */}
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[14px] font-bold text-ink">
                    Покрытие цены закупа
                  </span>
                  {coveragePct != null ? (
                    <span
                      className={cn(
                        "text-[12px] font-bold",
                        covered ? "text-blue-600" : "text-muted",
                      )}
                    >
                      {coveragePct}% {covered ? "покрыто" : "пока"}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditOpen(true)}
                      className="text-[12px] font-bold text-blue-600 hover:underline"
                    >
                      указать цену →
                    </button>
                  )}
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-soft">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all"
                    style={{ width: `${Math.min(100, coveragePct ?? 0)}%` }}
                  />
                </div>
                <div className="mt-1.5 text-[12px] text-muted-2">
                  {hasPurchasePrice ? (
                    <>
                      Цена закупа <Sensitive><b>{fmt(purchase)} ₽</b></Sensitive>
                      {covered
                        ? " — полностью амортизирована."
                        : ` — осталось покрыть ${fmt(
                            Math.max(0, purchase - lifetimeRevenue),
                          )} ₽.`}
                    </>
                  ) : (
                    <>Цена закупа не указана.</>
                  )}
                </div>
              </div>

              {/* Lifecycle */}
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[14px] font-bold text-ink">
                    Ресурс эксплуатации
                  </span>
                  {hasPurchaseDate ? (
                    <span className="text-[12px] font-bold text-ink-2 tabular-nums">
                      Месяц {ageMonths} / {serviceLifeMonths}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditOpen(true)}
                      className="text-[12px] font-bold text-blue-600 hover:underline"
                    >
                      указать дату →
                    </button>
                  )}
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-soft">
                  <div
                    className="h-full rounded-full bg-ink transition-all"
                    style={{ width: `${lifeProgressPct}%` }}
                  />
                </div>
                <div className="mt-1.5 text-[12px] text-muted-2">
                  {!hasPurchaseDate
                    ? "Дата покупки не указана."
                    : remainingMonths > 0
                      ? `Оставшийся ресурс — ~${remainingMonths} мес. (типовой срок 36 мес).`
                      : "Расчётный ресурс исчерпан — рассмотрите продажу."}
                </div>
              </div>

              {/* Mini stats */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTab("repairs")}
                  className="rounded-2xl bg-surface-soft px-4 py-3 text-left transition-colors hover:bg-blue-50"
                  title="Открыть вкладку «Ремонты» для добавления/редактирования расходов"
                >
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted-2">
                    Расходы на обслуживание
                    <span className="text-blue-600">{maintenanceRows.length} зап.</span>
                  </div>
                  <div className="mt-1 font-display text-[20px] font-extrabold tabular-nums text-ink">
                    {fmt(maintTotal)} ₽
                  </div>
                  {maintenanceRows.length === 0 && (
                    <div className="mt-1 text-[11px] text-muted-2">
                      нажмите чтобы добавить первую запись →
                    </div>
                  )}
                </button>
                <div className="rounded-2xl bg-surface-soft px-4 py-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                    Чистая маржа
                  </div>
                  <div
                    className={cn(
                      "mt-1 font-display text-[20px] font-extrabold tabular-nums",
                      netMarginPct >= 50
                        ? "text-green-ink"
                        : netMarginPct >= 0
                          ? "text-ink"
                          : "text-red-ink",
                    )}
                  >
                    {lifetimeRevenue > 0 ? `${netMarginPct}%` : "—"}
                  </div>
                  <div className="mt-1 text-[11px] text-muted-2">
                    {lifetimeRevenue > 0
                      ? "(доход − обслуживание) / доход"
                      : "появится после первой аренды"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditOpen(true)}
                  className="rounded-2xl bg-surface-soft px-4 py-3 text-left transition-colors hover:bg-blue-50"
                  title="Редактировать цену закупа"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                    Цена закупа
                  </div>
                  <div className="mt-1 font-display text-[20px] font-extrabold tabular-nums text-ink">
                    <Sensitive>{hasPurchasePrice ? `${fmt(purchase)} ₽` : "—"}</Sensitive>
                  </div>
                  {!hasPurchasePrice && (
                    <div className="mt-1 text-[11px] text-blue-600">
                      нажмите чтобы указать →
                    </div>
                  )}
                </button>
                <div className="rounded-2xl bg-surface-soft px-4 py-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                    Чистая прибыль
                  </div>
                  {hasPurchasePrice || maintTotal > 0 ? (
                    <div
                      className={cn(
                        "mt-1 font-display text-[20px] font-extrabold tabular-nums",
                        netProfit >= 0 ? "text-green-ink" : "text-red-ink",
                      )}
                    >
                      <Sensitive>
                        {netProfit >= 0 ? "+" : "−"}
                        {fmt(Math.abs(netProfit))} ₽
                      </Sensitive>
                    </div>
                  ) : (
                    <div className="mt-1 font-display text-[20px] font-extrabold text-muted-2">
                      —
                    </div>
                  )}
                  <div className="mt-1 text-[11px] text-muted-2">
                    доход − обслуживание − закуп
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ======== TABS (полноэкранный режим) ======== */}
      {!drawerChrome && (
      <div className="flex gap-1 border-b border-border">
        {TABS.map((t) => {
          const count =
            t.id === "history"
              ? scooterRentals.length
              : t.id === "repairs"
                ? repairsCount
                : t.id === "expenses"
                  ? expensesCount
                  : t.id === "incidents"
                    ? incidentsCount
                    : 0;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => sections.open(t.id)}
              className={cn(
                "relative -mb-px inline-flex items-center gap-2 px-4 py-2.5 text-[13px] font-semibold transition-colors",
                tab === t.id
                  ? "border-b-2 border-blue-600 text-blue-600"
                  : "border-b-2 border-transparent text-muted hover:text-ink",
              )}
            >
              {t.label}
              {count > 0 && (
                <span
                  className={cn(
                    "inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold tabular-nums",
                    tab === t.id
                      ? "bg-blue-50 text-blue-700"
                      : "bg-surface-soft text-muted",
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      )}

      <div className="flex-1">
        {tab === "history" && (
          <HistoryTab rentals={scooterRentals} currentId={activeRental?.id} />
        )}
        {tab === "timeline" && <ScooterTimelineTab scooterId={scooter.id} />}
        {tab === "repairs" && (
          <RepairsTab
            scooterId={scooter.id}
            baseStatus={scooter.baseStatus}
            onSendToRepair={() => setStatusOpen(true)}
          />
        )}
        {tab === "expenses" && <ExpensesTab scooterId={scooter.id} />}
        {tab === "incidents" && (
          <Empty text="По этому скутеру не было инцидентов" />
        )}
        {tab === "docs" && <ScooterDocumentsTab scooter={scooter} />}
      </div>

        </div>
      </div>

      {editOpen && (
        <ScooterEditForm
          scooter={scooter}
          onClose={() => setEditOpen(false)}
        />
      )}
      {statusOpen && (
        <ScooterStatusModal
          scooter={scooter as unknown as import("@/lib/api/types").ApiScooter}
          onClose={() => setStatusOpen(false)}
        />
      )}
      {newRentalOpen && (
        <NewRentalModal
          preselectedScooterName={scooter.name}
          onClose={() => setNewRentalOpen(false)}
          onCreated={(r) => {
            setNewRentalOpen(false);
            navigate({ route: "rentals", rentalId: r.id });
          }}
        />
      )}
      {oilOpen && (
        <OilChangeDialog
          scooterId={scooter.id}
          scooterName={scooter.name}
          currentMileage={scooter.mileage}
          onClose={() => setOilOpen(false)}
        />
      )}
    </main>
  );
}

/* ============ Helpers ============ */

function statusPillClass(status: ScooterDisplayStatus): string {
  return status === "ready"
    ? "bg-green-soft text-green-ink"
    : status === "rented"
      ? "bg-blue-50 text-blue-700"
      : status === "repair"
        ? "bg-red-soft text-red-ink"
        : status === "buyout"
          ? "bg-purple-soft text-purple-ink"
          : status === "for_sale"
            ? "bg-orange-soft text-orange-ink"
            : "bg-surface-soft text-muted";
}

function monthsSincePurchase(purchase?: string): number {
  if (!purchase) return 0;
  const d = parseDate(purchase);
  if (!d) return 0;
  const today = new Date();
  const years = today.getFullYear() - d.getFullYear();
  const months = today.getMonth() - d.getMonth();
  return Math.max(0, years * 12 + months);
}

function Donut({ value }: { value: number }) {
  const size = 180;
  const stroke = 18;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - Math.max(0, Math.min(100, value)) / 100);
  const growing = value >= 50;
  return (
    <div className="relative flex h-[180px] w-[180px] items-center justify-center">
      <svg width={size} height={size}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="hsl(var(--border))"
          strokeWidth={stroke}
          fill="none"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="hsl(var(--blue))"
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: "stroke-dashoffset 500ms ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
          Индекс прибыли
        </div>
        <div className="mt-0.5 font-display text-[32px] font-extrabold leading-none tabular-nums text-ink">
          {value.toFixed(1)}
        </div>
        <div
          className={cn(
            "mt-1 rounded-full px-2 py-0.5 text-[10px] font-bold",
            growing
              ? "bg-blue-50 text-blue-700"
              : "bg-surface-soft text-muted",
          )}
        >
          {growing ? "+" : ""}
          {Math.round(value - 50)}% к среднему
        </div>
      </div>
    </div>
  );
}

function reformatDate(ddmmyyyy: string): string {
  const d = parseDate(ddmmyyyy);
  if (!d) return ddmmyyyy;
  return `${String(d.getDate()).padStart(2, "0")} ${MONTH_RU[d.getMonth()]} ${d.getFullYear()}`;
}

function SpecCell({
  label,
  value,
  hint,
  mono,
  accent,
}: {
  label: string;
  value: string;
  hint?: string;
  mono?: boolean;
  accent?: "blue";
}) {
  return (
    <div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
        {label}
      </div>
      <div
        className={cn(
          "mt-1 text-[15px] font-bold leading-tight",
          accent === "blue" ? "text-blue-600" : "text-ink",
          mono && "font-mono tracking-tight",
        )}
      >
        {value}
      </div>
      {hint && (
        <div className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-2">
          {hint}
        </div>
      )}
    </div>
  );
}

/**
 * Пункт 15: ячейка «Номер в аренде» в техничке. У техники в арендном
 * парке — номер + смена на любое СВОБОДНОЕ место (мини-меню); вне парка —
 * прочерк или ярлык «был в аренде №N» (пункт 16).
 */
function RentalSlotSpec({ scooter }: { scooter: FleetScooter }) {
  const [open, setOpen] = useState(false);
  /** Добавление номеров в парк: поле с новым общим количеством. */
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreTotal, setMoreTotal] = useState("");
  const slotsQ = useRentalSlots();
  const patch = usePatchScooter();
  const setTotal = useSetSlotsTotal();
  const inPool = scooter.rentalSlot != null;

  if (!inPool) {
    return (
      <SpecCell
        label="Номер в аренде"
        value={
          scooter.exRentalSlot != null
            ? `Был в аренде · номер ${scooter.exRentalSlot}`
            : "—"
        }
      />
    );
  }

  // Правки 7.0 (п.5): номера того ряда, в котором стоит техника.
  const pool: SlotPool = scooter.slotPool === "electric" ? "electric" : "petrol";
  const poolSlots = slotsOf(slotsQ.data, pool);
  const free = poolSlots.free;
  const total = poolSlots.total;
  const holderOf = new Map(
    poolSlots.used.map((u) => [u.slot, u] as const),
  );
  const numbers = Array.from({ length: total }, (_, i) => i + 1);

  /**
   * Заказчик 06.09 (п.7): «сейчас этот номер изменить не получается».
   * Показываем все номера парка: свободный можно взять, занятый — только
   * посмотреть, кто на нём (номер физически наклеен на скутер и
   * освобождается, когда техника уходит из аренды). Если свободных нет —
   * тут же добавляются новые номера.
   */
  const pick = async (slot: number) => {
    setOpen(false);
    if (slot === scooter.rentalSlot) return;
    try {
      await patch.mutateAsync({ id: scooter.id, patch: { rentalSlot: slot } });
      toast.success(
        "Номер изменён",
        `${scooterModelName(scooter.name)} теперь под номером ${slot}. Запись в журнале.`,
      );
    } catch (e) {
      toast.error(
        "Не удалось сменить номер",
        e instanceof Error ? e.message : "Попробуйте ещё раз",
      );
    }
  };

  const addNumbers = async () => {
    const n = Number(moreTotal);
    if (!Number.isFinite(n) || n <= total) {
      toast.error("Укажите число больше текущего", `Сейчас в парке ${total} номеров`);
      return;
    }
    try {
      await setTotal.mutateAsync({ total: n, pool });
      setMoreOpen(false);
      setMoreTotal("");
      toast.success("Номера добавлены", `В арендном парке теперь ${n} номеров`);
    } catch (e) {
      toast.error(
        "Не удалось добавить номера",
        e instanceof Error ? e.message : "Попробуйте ещё раз",
      );
    }
  };

  return (
    <div className="relative">
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
        {pool === "electric" ? "Номер электро" : "Номер в аренде"}
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={patch.isPending}
        title="Сменить номер на свободный"
        className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-transparent px-1.5 py-0.5 -ml-1.5 text-[15px] font-bold leading-tight text-blue-600 transition-colors hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
      >
        {scooter.rentalSlot}
        <Pencil size={12} className="opacity-60" />
      </button>

      {open && (
        <>
          <span
            className="fixed inset-0 z-40"
            onClick={() => {
              setOpen(false);
              setMoreOpen(false);
            }}
          />
          <div className="absolute left-0 top-full z-50 mt-1 w-[264px] max-w-[calc(100vw-32px)] rounded-xl border border-border bg-surface p-2 shadow-card-lg">
            <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted-2">
              <span>Номера в парке · {total}</span>
              <span className="normal-case tracking-normal text-muted-2">
                {free.length} свободн{free.length === 1 ? "ый" : "ых"}
              </span>
            </div>
            {total === 0 ? (
              <div className="px-1 py-1 text-[12px] text-muted">
                В парке пока нет номеров — добавьте ниже.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1">
                {numbers.map((s) => {
                  const holder = holderOf.get(s);
                  const mine = s === scooter.rentalSlot;
                  const taken = !!holder && !mine;
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={mine || taken}
                      title={
                        mine
                          ? "Текущий номер"
                          : taken
                            ? `Занят: ${scooterModelName(holder!.name)}`
                            : "Свободен — нажмите, чтобы взять"
                      }
                      onClick={() => pick(s)}
                      className={cn(
                        "flex h-8 min-w-8 items-center justify-center rounded-lg border px-1.5 text-[12.5px] font-bold transition-colors",
                        mine
                          ? "border-blue-600 bg-blue-600 text-white"
                          : taken
                            ? "cursor-not-allowed border-transparent bg-surface-soft text-muted-2 line-through decoration-muted-2/60"
                            : "border-border bg-surface text-ink-2 hover:border-blue-500 hover:bg-blue-600 hover:text-white",
                      )}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="mt-1.5 text-[10.5px] text-muted-2">
              Белые — свободны. Зачёркнутые заняты: номер наклеен на скутер и
              освободится, когда та техника уйдёт из аренды.
            </div>

            {moreOpen ? (
              <div className="mt-2 flex items-center gap-1.5">
                <input
                  value={moreTotal}
                  onChange={(e) => setMoreTotal(e.target.value.replace(/\D/g, ""))}
                  inputMode="numeric"
                  placeholder={String(total + 1)}
                  className="h-8 w-16 rounded-lg border border-border bg-surface px-2 text-[12.5px] font-bold text-ink outline-none focus:border-blue-600"
                />
                <span className="text-[11px] text-muted">всего номеров</span>
                <button
                  type="button"
                  onClick={addNumbers}
                  disabled={setTotal.isPending}
                  className="ml-auto h-8 rounded-lg bg-ink px-3 text-[12px] font-bold text-white disabled:opacity-50"
                >
                  Сохранить
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(true);
                  setMoreTotal(String(total + 1));
                }}
                className="mt-2 text-[12px] font-semibold text-blue-600 hover:underline"
              >
                + Добавить номера в парк
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Принадлежность техники — ТОЛЬКО ЧТЕНИЕ (правка 28.08).
 *
 * Раньше это был переключатель прямо в карточке, и менеджер мог случайным
 * кликом сделать нашу технику партнёрской (или наоборот) — а от этого
 * зависит расчёт выплат инвестору. Теперь партнёрство задаётся ОДИН раз при
 * добавлении техники из раздела «Партнёрка» (там же выбирается инвестор,
 * чей процент единица наследует). Здесь — только факт.
 */
function PartnerSpec({ scooter }: { scooter: FleetScooter }) {
  const canShares = useCan("data.partnerShares");
  const shareQ = usePartnerShare();
  const on = !!scooter.isPartner;
  const share = scooter.partnerShare ?? shareQ.data?.value ?? 50;

  return (
    <div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
        Принадлежность
      </div>
      <div
        title={
          on
            ? "Партнёрская техника инвестора — задаётся при добавлении в разделе «Партнёрка»"
            : "Наша техника"
        }
        className={cn(
          "mt-1 text-[15px] font-bold leading-tight",
          on ? "text-violet-700" : "text-ink",
        )}
      >
        {on ? "Партнёрская" : "Наша"}
      </div>
      {on && canShares && (
        <div className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-2">
          инвестору {share} %
        </div>
      )}
    </div>
  );
}

function HistoryTab({
  rentals,
  currentId,
}: {
  rentals: ScooterHistoryRental[];
  currentId?: number;
}) {
  const { data: apiClients } = useApiClients();
  const STATUS_LABEL: Record<string, { label: string; tone: string }> = {
    active: { label: "Идёт", tone: "bg-blue-50 text-blue-700" },
    overdue: { label: "Просрочка", tone: "bg-red-soft text-red-ink" },
    returning: { label: "Возврат", tone: "bg-orange-soft text-orange-ink" },
    completed: { label: "Завершена", tone: "bg-surface-soft text-muted" },
    completed_damage: { label: "С ущербом", tone: "bg-red-soft text-red-ink" },
    cancelled: { label: "Отменена", tone: "bg-surface-soft text-muted-2" },
    new_request: { label: "Заявка", tone: "bg-surface-soft text-muted" },
    meeting: { label: "Встреча", tone: "bg-surface-soft text-muted" },
    police: { label: "Полиция", tone: "bg-red-soft text-red-ink" },
    court: { label: "Суд", tone: "bg-red-soft text-red-ink" },
  };

  const sorted = useMemo(
    () =>
      [...rentals].sort((a, b) => {
        // текущая — сверху, затем по id убывания (свежее сверху)
        if (a.id === currentId) return -1;
        if (b.id === currentId) return 1;
        return b.id - a.id;
      }),
    [rentals, currentId],
  );

  if (sorted.length === 0) {
    return <Empty text="По этому скутеру ещё не было аренд" />;
  }

  // Итог над списком — по арендам, где скутер ездил до конца (снятые при
  // замене доезжали на другом скутере и в доход/дни не идут).
  const own = sorted.filter((r) => !r.swappedOutAt);
  const daysTotal = own.reduce((a, r) => a + (r.days ?? 0), 0);
  const sumTotal = own.reduce((a, r) => a + (r.sum ?? 0), 0);

  return (
    <div className="flex flex-col gap-2">
      {/* 17.10: строки-карточки вместо таблицы на пять колонок — в узкой
          карточке-дровере таблица ломала даты в столбик. */}
      <div className="flex flex-wrap items-baseline gap-x-2 px-1 text-[12.5px] text-muted">
        <span className="font-semibold text-ink">
          {sorted.length} {plural(sorted.length, ["аренда", "аренды", "аренд"])}
        </span>
        <span>·</span>
        <span className="tabular-nums">
          {daysTotal} {daysWord(daysTotal)}
        </span>
        <span>·</span>
        <span className="tabular-nums">доход {fmt(sumTotal)} ₽</span>
      </div>
      {sorted.map((r) => {
        const client = apiClients?.find((c) => c.id === r.clientId);
        // v0.4.34: эффективный статус — просроченный 'active' будет
        // показан как «просрочка», а не «активна».
        const eff = effectiveRentalStatus(r.status, r.endPlanned);
        const s = STATUS_LABEL[eff] ?? STATUS_LABEL[r.status] ?? STATUS_LABEL.completed;
        const isCurrent = r.id === currentId;
        const swapped = !!r.swappedOutAt;
        return (
          <button
            key={r.id}
            type="button"
            onClick={() => navigate({ route: "rentals", rentalId: r.id })}
            className={cn(
              "group flex w-full items-center gap-3 rounded-2xl border bg-surface px-4 py-3 text-left transition-colors hover:border-blue-200 hover:bg-blue-50/30",
              isCurrent ? "border-blue-300 bg-blue-50/40" : "border-border",
            )}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-soft text-[12px] font-bold text-ink-2">
              {client ? initials(client.name) : "?"}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-semibold text-ink">
                {client?.name ?? "—"}
              </div>
              <div className="mt-0.5 truncate text-[12px] tabular-nums text-muted">
                <span className="text-muted-2">#{String(r.id).padStart(4, "0")}</span>
                {" · "}
                {r.start.slice(0, 5)} —{" "}
                {swapped
                  ? ruDayMonth(r.swappedOutAt!)
                  : isCurrent
                    ? "сейчас"
                    : r.endPlanned.slice(0, 5)}
                {" · "}
                {swapped
                  ? `снят${r.swappedToName ? ` → ${scooterModelName(r.swappedToName)}` : ""}`
                  : `${r.days} ${daysWord(r.days)}`}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span
                className="text-[14px] font-bold tabular-nums text-ink"
                title={swapped ? "Аренда доезжала на другом скутере — сумма у него" : undefined}
              >
                {swapped ? <span className="text-muted-2">—</span> : `${fmt(r.sum)} ₽`}
              </span>
              <span
                className={cn(
                  "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold",
                  swapped ? "bg-orange-soft text-orange-ink" : s.tone,
                )}
                title={
                  swapped
                    ? `Скутер сняли при замене${r.swappedToName ? ` на ${scooterModelName(r.swappedToName)}` : ""} — аренда доезжала на другом скутере`
                    : undefined
                }
              >
                {swapped ? "Заменён" : s.label}
              </span>
            </div>
            <ArrowRight
              size={15}
              className="shrink-0 text-muted-2 transition-transform group-hover:translate-x-0.5"
            />
          </button>
        );
      })}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="flex min-h-[160px] flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-border bg-surface/50 text-center">
      <div className="text-[13px] font-semibold text-ink-2">{text}</div>
    </div>
  );
}

/** «2026-10-17T…» → «17.10». */
function ruDayMonth(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function daysWord(n: number): string {
  const a = Math.abs(n);
  const n10 = a % 10;
  const n100 = a % 100;
  if (n10 === 1 && n100 !== 11) return "день";
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return "дня";
  return "дней";
}

// Type gymnastics
export type { ScooterModel };

/**
 * Фото-область в шапке карточки скутера.
 * Приоритет: 1) загруженное фото скутера (первое из ScooterPhotos) —
 *            2) аватарка модели (scooter_models.avatarKey) —
 *            3) заглушка «Нет фото».
 */
function ScooterPhotoArea({
  scooter,
  compact = false,
}: {
  scooter: FleetScooter;
  /** Дровер (правка 27.08): фото-зона ниже, без гигантской пустоты. */
  compact?: boolean;
}) {
  const modelName = useModelName();
  const { data: models = [] } = useApiScooterModels();
  // Ищем модель по modelId (новый FK); если нет — по совпадению названия с enum
  const model = scooter.modelId
    ? models.find((m) => m.id === scooter.modelId)
    : models.find((m) => m.name.toLowerCase().includes(scooter.model));
  // v0.4.62: карточка скутера показывает аватарку модели крупно
  // (min-h 480px заполняет всю левую колонку) — view-вариант ≤2000px.
  const modelAvatar = fileUrl(model?.avatarKey, { variant: "view" });

  return (
    <div
      className={cn(
        "relative flex flex-col items-center justify-end gap-2 overflow-visible bg-white p-5 pb-4 text-muted-2 md:border-r md:border-border",
        compact
          ? "min-h-[180px] border-b border-border @[380px]:border-b-0 @[380px]:border-r"
          : "min-h-[480px]",
      )}
    >
      {modelAvatar ? (
        <>
          {/*
            Скутер на прозрачном PNG — рамку не рисуем. По требованию
            заказчика аватарка ~2.5× от прежнего размера (h-56 → h-[36rem])
            чтобы скутер визуально доминировал и колесо/руль выходили
            за границы фото-блока, как на лендинге.
          */}
          <img
            src={modelAvatar}
            alt={model?.name ?? ""}
            className={cn(
              "w-auto max-w-none object-contain drop-shadow-[0_18px_24px_rgba(15,23,42,0.18)]",
              compact ? "h-32 @[380px]:h-36" : "-mt-8 h-[28rem]",
            )}
          />
          <div className="text-[15px] font-bold text-ink">
            {model?.name ?? modelName(scooter)}
          </div>
          <div className="text-[10px] text-muted-2">аватарка модели</div>
        </>
      ) : (
        <>
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-surface text-muted-2 shadow-card-sm">
            <ImageOff size={36} strokeWidth={1.5} />
          </div>
          <div className="text-[13px] font-semibold text-ink-2">Нет фото</div>
          <div className="max-w-[200px] text-center text-[11px] leading-snug text-muted-2">
            Загрузите аватарку модели {modelName(scooter)} в
            «Гараж → Модели» — она появится здесь для всех скутеров этой модели
          </div>
        </>
      )}
    </div>
  );
}

/** Pluralize русских существительных: (1, [шт, штуки, штук]) */
function plural(n: number, forms: [string, string, string]): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

/** Подсказка-плашка в блоке ROI: «укажите Х, без этого не работает Y». */
function RoiHint({
  title,
  hint,
  action,
  onAction,
}: {
  title: string;
  hint: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-amber-400/30 bg-amber-50 px-3 py-2.5">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-200 text-amber-800">
        <Info size={13} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-bold text-amber-900">{title}</div>
        <div className="text-[11px] text-amber-900/80">{hint}</div>
      </div>
      <button
        type="button"
        onClick={onAction}
        className="shrink-0 rounded-full bg-amber-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
      >
        {action}
      </button>
    </div>
  );
}

/**
 * v0.4.5: «Лента событий» в карточке скутера. Показывает все события
 * по этому скутеру и его арендам — кто катался, что ломалось, кто
 * наносил ущерб. Источник — /api/activity/timeline?entity=scooter.
 */
function ScooterTimelineTab({ scooterId }: { scooterId: number }) {
  const q = useActivityTimeline("scooter", scooterId);
  return (
    <ActivityTimelineSection
      items={q.data?.items ?? []}
      loading={q.isLoading}
    />
  );
}

/**
 * Компактная пара «подпись — значение» для обложки карточки (31.08).
 * Мельче, чем SpecCell: в обложку помещается вдвое больше данных.
 */
function MiniSpec({
  label,
  value,
  hint,
  mono,
  wide,
}: {
  label: string;
  value: string;
  hint?: string;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <div className="text-[9.5px] font-bold uppercase tracking-wider text-muted-2">
        {label}
      </div>
      <div
        className={cn(
          "truncate text-[12.5px] font-bold text-ink",
          mono && "font-mono text-[12px]",
        )}
        title={value}
      >
        {value}
      </div>
      {hint && (
        <div className="truncate text-[9.5px] text-muted-2">{hint}</div>
      )}
    </div>
  );
}
