import { useMemo, useState } from "react";
import { useReloadRestoredState } from "@/lib/usePersistedState";
import { Archive, Bike, Layers, Package, Printer, ScrollText, ShoppingBag, Tag } from "lucide-react";
import { StaticDocPreview } from "@/components/StaticDocPreview";
import { useInventorySheet } from "@/pages/fleet/useInventorySheet";
import { ScooterJournal } from "@/pages/fleet/ScooterJournal";
import { BatchesPanel } from "@/pages/fleet/BatchesPanel";
import { ModelsCatalog } from "@/pages/fleet/ModelsCatalog";
import { EquipmentCatalog } from "@/pages/fleet/EquipmentCatalog";
import { ScooterArchive } from "@/pages/fleet/ScooterArchive";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { useRentals } from "@/pages/rentals/rentalsStore";
import { fileUrl } from "@/lib/files";
import {
  oilFlag,
  SCOOTER_STATUS_LABEL,
  type ScooterDisplayStatus,
} from "@/lib/mock/fleet";
import { Droplet } from "lucide-react";
import { AddScooterModal, addScooterDraftKey, useAddScooterReopen } from "@/pages/fleet/AddScooterModal";
import { MobileScooterCard } from "../cards/MobileScooterCard";
import { useFleetScooters } from "@/pages/fleet/fleetStore";
import { ErrorBoundary } from "@/app/ErrorBoundary";
import { ExNumberTag, ScooterName } from "@/components/ScooterName";
import { usePageFab } from "../fab";
import type { ApiScooter } from "@/lib/api/types";
import {
  matchId,
  matchScooterName,
  matchScooterNumber,
  normalizeQuery,
  parseScooterNumberQuery,
} from "@/lib/search";
import { cn } from "@/lib/utils";
import { compareByRentalNumber } from "@/lib/scooterOrder";
import {
  MobileChips,
  MobileSheet,
  MobileEmpty,
  MobileSearch,
  type ChipOption,
} from "../ui";
import { useModelName } from "@/lib/useModelName";

type Filter =
  | "all"
  | "rented"
  | "rental_pool"
  | "repair"
  | "dtp"
  | "disassembly"
  | "sale"
  /** Передан в выкуп — техника наша, но у клиента. */
  | "buyout"
  /** Продан: права перешли покупателю, в парке не числится. */
  | "gone";


// Тон под канонический статус. Ярлык берём из SCOOTER_STATUS_LABEL (единый
// источник с десктопом — никаких выдуманных «В прокате»).
const STATUS_TONE: Record<ScooterDisplayStatus, string> = {
  rented: "bg-blue-50 text-blue-600",
  rental_pool: "bg-green-soft text-green-ink",
  ready: "bg-surface-soft text-muted",
  repair: "bg-orange-soft text-orange-ink",
  buyout: "bg-purple-soft text-purple-ink",
  for_sale: "bg-purple-soft text-purple-ink",
  sold: "bg-surface-soft text-muted-2",
  disassembly: "bg-red-soft text-red-ink",
  dtp: "bg-red text-white",
};

function statusMeta(s: ScooterDisplayStatus): { label: string; cls: string } {
  return { label: SCOOTER_STATUS_LABEL[s], cls: STATUS_TONE[s] };
}

function num(n: number): string {
  return new Intl.NumberFormat("ru-RU").format(Math.round(n));
}

export function MobileScooters() {
  const modelName = useModelName();
  const { data: scooters = [] } = useApiScooters();
  const { data: models = [] } = useApiScooterModels();
  // Картинка модели для аватарки скутера: по modelId, иначе по совпадению
  // названия модели. thumb-вариант (лёгкий) для списка.
  const avatarFor = (s: ApiScooter): string | undefined => {
    const m = s.modelId
      ? models.find((x) => x.id === s.modelId)
      : models.find((x) => x.name.toLowerCase().includes(s.model.toLowerCase()));
    return fileUrl(m?.avatarKey, { variant: "thumb" }) ?? undefined;
  };
  const [filter, setFilter] = useState<Filter>("all");
  /** Фильтр по модели (правки 7.0, паритет с компьютером): «Все» или модель. */
  const [modelFilter, setModelFilter] = useState<string>("");
  /** Журнал техники — тот же, что на компьютере (паритет, 06.09). */
  const [journalOpen, setJournalOpen] = useState(false);
  /** Справочники и архив — как на компьютере (паритет, 20.09). */
  const [catalog, setCatalog] = useState<null | "models" | "equipment" | "archive">(null);
  /** «Партии» — та же сводка, что на компьютере (2.0.1). */
  const [batchesOpen, setBatchesOpen] = useState(false);
  /** «Ревизия парка» — тот же печатный лист, что на компьютере (06.09, п.2). */
  const [revisionOpen, setRevisionOpen] = useState(false);
  const revision = useInventorySheet();
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useReloadRestoredState<number | null>(
    "mobile:scooters:openId",
    null,
  );
  const [newOpen, setNewOpen] = useState(false);
  useAddScooterReopen(addScooterDraftKey(false), () => setNewOpen(true));
  // Прячем «+ Скутер» внутри карточки (drill-in) И пока открыта форма создания.
  usePageFab("Скутер", () => setNewOpen(true), openId != null || newOpen);
  // FleetScooter[] для полноэкранной карточки (та же, что на десктопе).
  const fleet = useFleetScooters();

  // Скутеры с активной арендой → derived-статус «В аренде» (как на десктопе:
  // baseStatus остаётся rental_pool, но показываем «rented»).
  const rentals = useRentals();
  const rentedSet = useMemo(() => {
    const set = new Set<number>();
    for (const r of rentals) {
      if (
        r.scooterId != null &&
        (r.status === "active" || r.status === "overdue" || r.status === "returning")
      ) {
        set.add(r.scooterId);
      }
    }
    return set;
  }, [rentals]);

  const displayStatus = (s: ApiScooter): ScooterDisplayStatus =>
    s.baseStatus === "rental_pool" && rentedSet.has(s.id) ? "rented" : s.baseStatus;

  // Проданная техника физически не в парке — держим её отдельно от
  // «живого» списка. Выкуп сюда НЕ входит: скутер в выкупе остаётся
  // нашим, пока клиент не закрыл сумму (правка заказчика 25.08).
  const all = useMemo(
    // Партнёрская техника живёт в «Партнёрке», в нашем парке её нет
    // (правка 31.08 — паритет с десктопом).
    () => scooters.filter((s) => !s.archivedAt && !s.deletedAt && !s.isPartner),
    [scooters],
  );
  const isGone = (s: ApiScooter) => s.baseStatus === "sold";
  const live = useMemo(() => all.filter((s) => !isGone(s)), [all]);
  const goneList = useMemo(() => all.filter(isGone), [all]);

  const counts = useMemo(() => {
    const c = {
      rented: 0,
      rental_pool: 0,
      repair: 0,
      dtp: 0,
      disassembly: 0,
      sale: 0,
      buyout: 0,
    };
    for (const s of live) {
      const st = displayStatus(s);
      if (st === "rented") c.rented++;
      else if (st === "rental_pool") c.rental_pool++;
      else if (st === "repair") c.repair++;
      else if (st === "dtp") c.dtp++;
      else if (st === "disassembly") c.disassembly++;
      else if (st === "for_sale") c.sale++;
      else if (st === "buyout") c.buyout++;
    }
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, rentedSet]);

  const [reviewOnly, setReviewOnly] = useState(false);
  const reviewCount = live.filter(s => s.mileageNeedsCheck).length;
  const filtered = useMemo(() => {
    const matchStatus = (s: ApiScooter): boolean => {
      if (filter === "all") return true;
      const st = displayStatus(s);
      if (filter === "sale") return st === "for_sale";
      return st === filter;
    };
    const numberQ = parseScooterNumberQuery(search);
    const matchSearch = (s: ApiScooter): boolean => {
      if (!search.trim()) return true;
      const q = normalizeQuery(search);
      return (
        // 15.09: номер скутера — «5», «05», «№5», «айма 01», «бывший 80».
        (numberQ != null && matchScooterNumber(s, numberQ, modelName(s)) != null) ||
        matchScooterName(s.name, q) ||
        matchId(s.id, q) ||
        matchScooterName(s.vin ?? undefined, q) ||
        (!!s.purchaseBatch &&
          (!q.isNumeric || q.digits.length > 3) &&
          s.purchaseBatch.toLowerCase().includes(q.text))
      );
    };
    return (filter === "gone" ? goneList : live)
      .filter(
        (s) =>
          (!reviewOnly || s.mileageNeedsCheck) &&
          (filter === "gone" ? true : matchStatus(s)) &&
          matchSearch(s) &&
          (modelFilter === "" || modelName(s) === modelFilter),
      )
      .sort((a, b) => {
        if (numberQ) {
          const order = { current: 0, name: 1, former: 2 } as const;
          const rank = (x: ApiScooter) => {
            const hit = matchScooterNumber(x, numberQ, modelName(x));
            return hit ? order[hit] : 3;
          };
          const d = rank(a) - rank(b);
          if (d !== 0) return d;
        }
        // 13.10: по арендному номеру — раньше шли по алфавиту модели (все
        // Gear, потом все Jog), и Gear №24 «терялся» между Jog 20 и 27.
        return compareByRentalNumber(a, b);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, goneList, filter, search, rentedSet, modelFilter, reviewOnly]);

  const chips: ChipOption<Filter>[] = [
    { id: "all", label: "Все", count: live.length },
    { id: "rented", label: "В аренде", count: counts.rented },
    { id: "rental_pool", label: "Готов", count: counts.rental_pool },
    { id: "repair", label: "Ремонт", count: counts.repair },
    { id: "dtp", label: "ДТП", count: counts.dtp },
    { id: "disassembly", label: "Разборка", count: counts.disassembly },
    { id: "sale", label: "Продажа", count: counts.sale },
    ...(counts.buyout > 0
      ? [{ id: "buyout" as const, label: "В выкупе", count: counts.buyout }]
      : []),
    ...(goneList.length > 0
      ? [{ id: "gone" as const, label: "Проданы", count: goneList.length }]
      : []),
  ];

  /** Модели в текущем списке — по каталогу (частые первыми). */
  const modelChips = useMemo(() => {
    const n = new Map<string, number>();
    for (const s of filter === "gone" ? goneList : live) {
      const name = modelName(s);
      if (name) n.set(name, (n.get(name) ?? 0) + 1);
    }
    const list = [...n.entries()].sort((a, b) => b[1] - a[1]);
    if (list.length < 2) return [];
    return [
      { id: "", label: "Все модели", count: list.reduce((x, [, c]) => x + c, 0) },
      ...list.map(([name, count]) => ({ id: name, label: name, count })),
    ] as ChipOption<string>[];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, goneList, filter]);

  // Ищем среди ВСЕЙ техники, а не только «живой»: карточка проданной
  // единицы тоже должна открываться (её смотрят из чипа «Проданы»).
  const openScooter = all.find((s) => s.id === openId) ?? null;
  const openFleet = openId != null ? fleet.find((f) => f.id === openId) ?? null : null;

  return (
    // pb-20: чтобы FAB «+ Скутер» не перекрывал последнюю карточку.
    <div className="flex flex-col gap-3 pb-20">
      <ParkStrip
        counts={{
          rented: counts.rented,
          rental_pool: counts.rental_pool,
          repair: counts.repair,
          dtp: counts.dtp,
          disassembly: counts.disassembly,
          for_sale: counts.sale,
          total: live.length,
        }}
      />
      <MobileSearch value={search} onChange={setSearch} placeholder="Номер, имя, VIN…" />
      {/* 2.0.1: фильтры — во всю ширину, инструменты — строкой ниже (иначе
          «Партии» и «Журнал» съедали место и фильтры не читались). */}
      {(reviewCount > 0 || reviewOnly) && (
        <button type="button" aria-pressed={reviewOnly}
          onClick={() => { setReviewOnly(!reviewOnly); setFilter("all"); }}
          className={cn("min-h-11 rounded-xl text-sm font-bold", reviewOnly ? "bg-blue-600 text-white" : "bg-orange-soft text-orange-ink")}>
          {reviewOnly ? "Сбросить" : "Сверить пробег"} · {reviewCount}
        </button>
      )}
      <MobileChips options={chips} value={filter} onChange={setFilter} />
      {modelChips.length > 0 && (
        <MobileChips options={modelChips} value={modelFilter} onChange={setModelFilter} />
      )}
      <div className="flex items-center gap-2 tab:flex-wrap">
        <button
          type="button"
          onClick={() => setBatchesOpen(true)}
          data-tour="batches-m"
          className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-surface px-3 text-[13.5px] font-semibold text-ink shadow-card-sm tab:flex-none tab:px-5"
          title="Сводка по партиям техники"
        >
          <Layers size={16} /> Партии
        </button>
        <button
          type="button"
          onClick={() => setJournalOpen(true)}
          className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-surface px-3 text-[13.5px] font-semibold text-ink shadow-card-sm tab:flex-none tab:px-5"
          title="Журнал действий с техникой"
        >
          <ScrollText size={16} /> Журнал
        </button>
        <button
          type="button"
          onClick={() => setRevisionOpen(true)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink shadow-card-sm"
          title="Ревизия парка — печатный лист"
          aria-label="Ревизия парка"
        >
          <Printer size={15} />
        </button>
      </div>

      {/* Паритет (20.09): модели, экипировка и архив — с телефона тоже.
          Планшет: кнопки по содержимому, а не во всю ширину. */}
      <div className="flex items-center gap-2 tab:-mt-1">
        {(
          [
            { id: "models" as const, label: "Модели", icon: Tag },
            { id: "equipment" as const, label: "Экипировка", icon: Package },
            { id: "archive" as const, label: "Архив", icon: Archive },
          ]
        ).map((c) => {
          const Icon = c.icon;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setCatalog(c.id)}
              className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-surface px-2 text-[13px] font-semibold text-ink shadow-card-sm tab:flex-none tab:px-5"
            >
              <Icon size={15} /> {c.label}
            </button>
          );
        })}
      </div>

      <MobileSheet
        open={catalog != null}
        onClose={() => setCatalog(null)}
        title={catalog === "models" ? "Модели" : catalog === "equipment" ? "Экипировка" : "Архив техники"}
      >
        {/* Справочники свёрстаны под компьютер: на телефоне держим ширину. */}
        <div className="min-w-0 overflow-x-hidden">
          {catalog === "models" && <ModelsCatalog />}
          {catalog === "equipment" && <EquipmentCatalog />}
          {catalog === "archive" && <ScooterArchive />}
        </div>
      </MobileSheet>

      {revisionOpen && (
        <StaticDocPreview
          title="Ревизия парка"
          html={revision.html}
          docFilename={`Ревизия_парка_${new Date().toISOString().slice(0, 10)}.doc`}
          onClose={() => setRevisionOpen(false)}
        />
      )}

      <MobileSheet open={journalOpen} onClose={() => setJournalOpen(false)} title="Журнал техники">
        <ScooterJournal />
      </MobileSheet>

      <MobileSheet open={batchesOpen} onClose={() => setBatchesOpen(false)} title="Партии">
        <BatchesPanel
          touch
          onOpenScooter={(s) => {
            setBatchesOpen(false);
            setOpenId(s.id);
          }}
        />
      </MobileSheet>

      {filtered.length === 0 ? (
        <MobileEmpty
          icon={<ShoppingBag size={26} />}
          title="Скутеров нет"
          hint={search ? "Ничего не нашлось" : "В этом фильтре пусто"}
        />
      ) : (
        <div className="grid grid-cols-2 gap-2 tab:grid-cols-3 tab:gap-3 tabw:grid-cols-4">
          {filtered.map((s) => (
            <ScooterTile
              key={s.id}
              scooter={s}
              status={displayStatus(s)}
              avatar={avatarFor(s)}
              onClick={() => setOpenId(s.id)}
            />
          ))}
        </div>
      )}

      {/* Тап по скутеру → полноэкранная мобильная карточка (нативный экран). */}
      {openFleet && openScooter && (
        <ErrorBoundary key={openFleet.id}>
          <MobileScooterCard
            scooter={openFleet}
            status={displayStatus(openScooter)}
            onBack={() => setOpenId(null)}
          />
        </ErrorBoundary>
      )}

      {/* Добавление скутера — десктоп-модалка (полноэкранная на мобиле). */}
      {newOpen && <AddScooterModal onClose={() => setNewOpen(false)} />}
    </div>
  );
}

/**
 * Обзор парка на телефоне: объём, загрузка и полоса «занято / свободно»
 * с подписями. Смысл тот же, что в десктопном блоке (правка 24.08):
 * цифра, подпись и график рядом, а не одна мелкая легенда.
 */
function ParkStrip({
  counts,
}: {
  counts: {
    rented: number;
    rental_pool: number;
    repair: number;
    dtp: number;
    disassembly: number;
    for_sale: number;
    total: number;
  };
}) {
  if (counts.total === 0) return null;
  const rentable = counts.rented + counts.rental_pool;
  const loadPct = rentable > 0 ? Math.round((counts.rented / rentable) * 100) : 0;

  return (
    <div className="rounded-2xl bg-surface p-3.5 shadow-card-sm">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-2">
            Парк в обороте
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className="font-display text-[28px] font-extrabold leading-none tabular-nums text-ink">
              {counts.total}
            </span>
            <span className="text-[12px] text-muted">
              {counts.total === 1 ? "единица" : "единиц"}
            </span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-2">
            Загрузка
          </div>
          <div className="mt-0.5 font-display text-[20px] font-extrabold leading-none tabular-nums text-ink">
            {loadPct}
            <span className="text-[13px] text-muted-2">%</span>
          </div>
        </div>
      </div>

      <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-surface-soft">
        <span
          className="bg-blue-600"
          style={{ width: `${rentable > 0 ? (counts.rented / rentable) * 100 : 0}%` }}
        />
        <span
          className="bg-green-ink/45"
          style={{
            width: `${rentable > 0 ? (counts.rental_pool / rentable) * 100 : 0}%`,
          }}
        />
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className="flex items-center gap-2 rounded-xl bg-surface-soft/60 px-3 py-2">
          <span className="font-display text-[19px] font-extrabold leading-none tabular-nums text-blue-600">
            {counts.rented}
          </span>
          <span className="min-w-0">
            <span className="block text-[12px] font-bold text-ink">В аренде</span>
            <span className="block text-[10.5px] text-muted-2">у клиентов</span>
          </span>
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-surface-soft/60 px-3 py-2">
          <span className="font-display text-[19px] font-extrabold leading-none tabular-nums text-green-ink">
            {counts.rental_pool}
          </span>
          <span className="min-w-0">
            <span className="block text-[12px] font-bold text-ink">Свободны</span>
            <span className="block text-[10.5px] text-muted-2">можно выдавать</span>
          </span>
        </div>
      </div>
    </div>
  );
}

function ScooterTile({
  scooter,
  status,
  avatar,
  onClick,
}: {
  scooter: ApiScooter;
  status: ScooterDisplayStatus;
  avatar?: string;
  onClick: () => void;
}) {
  const modelName = useModelName();
  const meta = statusMeta(status);
  const oilState =
    status === "rental_pool" || status === "rented" ? oilFlag(scooter) : null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col gap-2 rounded-2xl bg-surface p-3 text-left shadow-card-sm active:scale-[0.99]"
    >
      <div className="flex items-center gap-2.5">
        {/* Аватарка скутера: картинка модели из каталога, иначе иконка. */}
        <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-soft">
          {avatar ? (
            <img src={avatar} alt={scooter.name} className="h-full w-full object-contain" />
          ) : (
            <Bike size={22} className="text-muted-2" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 font-display text-[15px] font-bold text-ink">
            <ScooterName
              name={scooter.name}
              number={scooter.rentalSlot ?? undefined}
            />
          </div>
          <div className="truncate text-[12px] text-muted">
            {modelName(scooter)}
            {/* 2.0.1: без арендного номера одинаковые «Jog» различает ID. */}
            {scooter.rentalSlot == null && scooter.uid && ` · ID ${scooter.uid}`}
          </div>
        </div>
      </div>
      {/* flex-wrap: на узкой плитке (2 колонки на 360px) статус + «масло» +
          пробег не помещались в строку и наезжали друг на друга. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex min-w-0 flex-wrap items-center gap-1">
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold", meta.cls)}>
            {meta.label}
          </span>
          {/* Заказчик 06.09 (п.5) + 15.09: бывший номер отдельной пометкой. */}
          <ExNumberTag number={scooter.exRentalSlot} current={scooter.rentalSlot} />
          {oilState && (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase",
                oilState === "overdue"
                  ? "bg-red-soft text-red-ink"
                  : "bg-orange-100 text-orange-700",
              )}
            >
              <Droplet size={9} /> масло
            </span>
          )}
        </span>
        <span className="ml-auto shrink-0 text-[11px] tabular-nums text-muted-2">
          {scooter.mileageNeedsCheck ? <span className="text-orange-ink">{scooter.mileage ? "Сверить км" : "Указать км"}</span> : `${num(scooter.mileage)} км`}
        </span>
      </div>
    </button>
  );
}

