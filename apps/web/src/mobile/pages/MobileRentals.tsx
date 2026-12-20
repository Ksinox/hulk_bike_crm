import { ReturnStats } from "@/pages/rentals/ReturnStats";
import { useEffect, useMemo, useState } from "react";
import { useReloadRestoredState } from "@/lib/usePersistedState";
import { useScooterNaming } from "@/lib/scooterNaming";
import { Bike, ChevronRight, Maximize2 } from "lucide-react";
import { consumePending, onNavigate } from "@/app/navigationStore";
import {
  useRentalList,
  useRentalArchive,
  useCurrentPeriodSums,
} from "@/pages/rentals/rentalsStore";
import { RentalCard } from "@/pages/rentals/RentalCard";
import { useBillingPeriodRevenue } from "@/lib/useRevenue";
import { MobileRevenueScreen } from "./MobileRevenueScreen";
import { NewRentalModal } from "@/pages/rentals/NewRentalModal";
import { ErrorBoundary } from "@/app/ErrorBoundary";
import { usePageFab } from "../fab";
import { RowCallButton, useCallClient } from "../call";
import { useRentalStickers } from "@/lib/api/stickers";
import { MiniStickers } from "@/components/StickerStack";
import type { Rental } from "@/lib/mock/rentals";
import { ListWait } from "@/components/SectionLoader";
import { useApiClients } from "@/lib/api/clients";
import { useApiScooters } from "@/lib/api/scooters";
import { ElectricMark, PetrolMark } from "@/components/PowerTypeBadge";
import { useDebtAggregate } from "@/lib/api/debt";
import { rentalBalance } from "@/pages/rentals/rentalBalance";
import { effectiveRentalStatus } from "@/lib/rentalStatus";
import type { ApiClient } from "@/lib/api/types";
import {
  matchId,
  matchPhone,
  matchScooterName,
  matchText,
  normalizeQuery,
} from "@/lib/search";
import { cn } from "@/lib/utils";
import { ApplicationsButton } from "@/pages/applications/ApplicationsPanel";
import {
  MobileChips,
  MobileEmpty,
  MobileSearch,
  type ChipOption,
} from "../ui";
import { TABLET_LIST_2 } from "../tablet";

type Filter = "active" | "overdue" | "return_today" | "returned" | "completed";

/** Возврат в периоде: сегодня или последние 7 дней (06.09, п.1). */
function returnedIn(endActual: string | undefined, period: "today" | "week"): boolean {
  if (!endActual) return false;
  const [d, m, y] = endActual.split(".").map(Number);
  if (!d || !m || !y) return false;
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const start = period === "week" ? end - 6 * 86_400_000 : end;
  const t = new Date(y, m - 1, d).getTime();
  return t >= start && t <= end;
}

/** Сегодня в формате DD.MM.YYYY (локальное время). */
function todayRu(): string {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
}

/** Просрочка — по эффективному статусу (дата возврата + долг), а не по
 *  «застывшему» БД-статусу: после паркинга/продления endPlanned уходит в
 *  будущее (не просрочка), а при долге=0 — «ожидаем возврат», не просрочка. */
function isOverdue(r: Rental, debt: number): boolean {
  return effectiveRentalStatus(r.status, r.endPlanned, debt) === "overdue";
}

/** Метка и тон статуса для пилюли — единый расчёт effectiveRentalStatus. */
function statusMeta(r: Rental, debt: number): { label: string; cls: string } {
  const eff = effectiveRentalStatus(r.status, r.endPlanned, debt);
  switch (eff) {
    case "overdue":
      return { label: "Просрочка", cls: "bg-red-soft text-red-ink" };
    case "returning":
      return { label: "Возврат", cls: "bg-orange-soft text-orange-ink" };
    case "active":
      return { label: "Активна", cls: "bg-green-soft text-green-ink" };
    case "new_request":
      return { label: "Новая", cls: "bg-blue-50 text-blue-600" };
    case "meeting":
      return { label: "Встреча", cls: "bg-blue-50 text-blue-600" };
    case "problem":
    case "completed_damage":
      return { label: "Проблема", cls: "bg-red-soft text-red-ink" };
    case "police":
      return { label: "Полиция", cls: "bg-red-soft text-red-ink" };
    case "court":
      return { label: "Суд", cls: "bg-purple-soft text-purple-ink" };
    case "completed":
      return { label: "Завершена", cls: "bg-surface-soft text-muted" };
    case "cancelled":
      return { label: "Отменена", cls: "bg-surface-soft text-muted-2" };
    default:
      return { label: r.status, cls: "bg-surface-soft text-muted" };
  }
}

function rub(n: number): string {
  return new Intl.NumberFormat("ru-RU").format(Math.round(n));
}

export function MobileRentals() {
  const { items: active, request: live } = useRentalList();
  const { items: archived, request: archive } = useRentalArchive();
  const { data: clients } = useApiClients();
  const clientById = useMemo(
    () => new Map((clients ?? []).map((c) => [c.id, c] as const)),
    [clients],
  );

  const [filter, setFilter] = useState<Filter>("active");
  const [search, setSearch] = useState("");
  /**
   * Правка 27.08 (паритет с десктопом): табы техники — «Бензиновые» (наши)
   * и «Партнёрская». Второй виден, только если партнёрская техника есть.
   */
  const { data: apiScooters = [] } = useApiScooters();
  const partnerNames = useMemo(
    () => new Set(apiScooters.filter((s) => s.isPartner).map((s) => s.name)),
    [apiScooters],
  );
  const [fleetTab, setFleetTab] = useState<"petrol" | "partner">("petrol");
  const inFleetTab = (r: Rental): boolean =>
    fleetTab === "partner"
      ? partnerNames.has(r.scooter)
      : !partnerNames.has(r.scooter);
  const [openId, setOpenId] = useReloadRestoredState<number | null>(
    "mobile:rentals:openId",
    null,
  );
  const [revenueOpen, setRevenueOpen] = useState(false);
  const rev = useBillingPeriodRevenue("rentals");
  /** Открыта форма создания аренды (переиспользуем десктоп-модалку). */
  const [newOpen, setNewOpen] = useState(false);
  const { callClient, callSheet } = useCallClient();
  // Прячем «+ Аренда» внутри карточки (drill-in) И пока открыта форма создания —
  // иначе кнопка нелогично висит поверх окна новой аренды.
  usePageFab("Аренда", () => setNewOpen(true), openId != null || newOpen);

  // navigate({route:"rentals", rentalId}) — открыть конкретную карточку
  // (напр. клик по плашке сквозного долга F3 → аренда-источник). Покрываем
  // оба случая: вкладка уже открыта (onNavigate) и только что смонтирована
  // (consumePending — pending живёт до прочтения).
  useEffect(() => {
    const p = consumePending("rentals");
    if (p?.rentalId != null) setOpenId(p.rentalId);
    return onNavigate((req) => {
      if (req.route === "rentals" && req.rentalId != null) {
        setOpenId(req.rentalId);
      }
    });
  }, []);

  const today = todayRu();
  const { data: debtAgg = [] } = useDebtAggregate();
  // Реальный долг аренды (как в десктоп-списке): просрочка + ручной.
  // Паркинг сюда НЕ входит — он не делает аренду просроченной. Ущерб — тоже
  // нет (23.10): он ведётся делом в «Должниках».
  const debtById = useMemo(() => new Map(debtAgg.map(d => [d.rentalId, d])), [debtAgg]);
  const realDebtOf = (id: number): number => {
    const d = debtById.get(id);
    return d ? d.overdueBalance + d.manualBalance : 0;
  };

  /** Период чипса «Возвраты»: сегодня по умолчанию, можно неделю (06.09). */
  const [returnedPeriod, setReturnedPeriod] = useState<"today" | "week">("today");
  const request = filter === "completed" || (filter === "returned" && live.data) ? archive : live;
  const source =
    filter === "completed"
      ? archived
      : filter === "returned"
        ? [...active, ...archived]
        : active;

  const counts = useMemo(() => {
    let act = 0;
    let over = 0;
    let ret = 0;
    let returned = 0;
    for (const r of active) {
      if (!inFleetTab(r)) continue;
      const finished = r.status === "completed" || r.status === "cancelled";
      if (!finished) act++;
      if (isOverdue(r, realDebtOf(r.id))) over++;
      if (r.status === "returning" || (r.status === "active" && r.endPlanned === today))
        ret++;
    }
    const seen = new Set<number>();
    for (const r of [...active, ...archived]) {
      if (seen.has(r.id) || !inFleetTab(r)) continue;
      seen.add(r.id);
      if (r.status === "completed" && returnedIn(r.endActual, returnedPeriod)) returned++;
    }
    return { act, over, ret, returned };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, archived, today, debtAgg, fleetTab, partnerNames, returnedPeriod]);

  const filtered = useMemo(() => {
    const matchStatus = (r: Rental): boolean => {
      const finished = r.status === "completed" || r.status === "cancelled";
      if (filter === "active") return !finished;
      if (filter === "overdue") return isOverdue(r, realDebtOf(r.id));
      if (filter === "return_today")
        return (
          r.status === "returning" ||
          (r.status === "active" && r.endPlanned === today)
        );
      if (filter === "returned")
        return r.status === "completed" && returnedIn(r.endActual, returnedPeriod);
      if (filter === "completed") return true; // archived source
      return true;
    };
    const matchSearch = (r: Rental): boolean => {
      if (!search.trim()) return true;
      const q = normalizeQuery(search);
      const c = clientById.get(r.clientId);
      return (
        matchText(c?.name, q) ||
        matchPhone(c?.phone, q) ||
        matchScooterName(r.scooter, q) ||
        matchId(r.id, q)
      );
    };
    const seen = new Set<number>();
    return source
      .filter((r) => {
        if (seen.has(r.id)) return false;
        seen.add(r.id);
        return inFleetTab(r) && matchStatus(r) && matchSearch(r);
      })
      .sort((a, b) => b.id - a.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, filter, search, clientById, today, debtAgg, fleetTab, partnerNames, returnedPeriod]);

  // F5: «Сумма» строки = «Эта аренда» (текущий период), как в карточке и
  // десктоп-списке. Один и тот же computeCurrentPeriod.
  const periodSums = useCurrentPeriodSums(filtered);

  const chips: ChipOption<Filter>[] = [
    { id: "active", label: "Активные", count: counts.act },
    { id: "overdue", label: "Просрочка", count: counts.over },
    { id: "return_today", label: "Сегодня", count: counts.ret },
    { id: "returned", label: "Возвраты", count: counts.returned },
    { id: "completed", label: "Архив" },
  ];

  // Ищем открываемую аренду в обоих списках (активные + архив): источник
  // сквозного долга (F3) может быть архивной арендой, а фильтр стоять на
  // «Активные» — без этого карточка-источник не открылась бы.
  const openRental =
    [...active, ...archived].find((r) => r.id === openId) ?? null;

  return (
    // pb-20: нижний отступ, чтобы плавающая кнопка (FAB) не перекрывала
    // последнюю строку списка.
    <div className="flex flex-col gap-3 pb-20">
      {/* Планшет: выручка и «Заявки» встают в один ряд — на телефоне стопкой. */}
      <div className="flex flex-col gap-3 tab:flex-row tab:items-stretch">
      {/* Выручка по арендам — тап открывает банковскую сводку. */}
      <button
        type="button"
        onClick={() => setRevenueOpen(true)}
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-600 to-blue-700 p-4 text-left text-white shadow-card active:scale-[0.99] tab:flex-1"
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-white/70">
            Выручка · аренды · {rev.period.label}
          </span>
          <Maximize2 size={15} className="text-white/70" />
        </div>
        <div className="mt-1 font-display text-[30px] font-extrabold leading-none tabular-nums">
          {rev.total.toLocaleString("ru-RU")} ₽
        </div>
        <div className="mt-1 text-[12px] text-white/70">
          нажмите для разбивки
        </div>
      </button>

      {/* Правка 31.08: заявки на аренду живут внутри раздела — на телефоне
          кнопка открывает список сразу (наведения на тач-экране нет). */}
      <div className="flex flex-wrap items-center gap-2"><ApplicationsButton purpose="rent" /><ReturnStats rows={[...active,...archived]} partner={fleetTab==="partner"} names={partnerNames} today={today} error={live.isError||archive.isError} pending={live.isPending||archive.isPending}/></div>
      </div>

      {/* Планшет: поиск и переключатель техники — в одной строке. */}
      <div className="flex flex-col gap-3 tab:flex-row tab:items-center">
      <div className="min-w-0 flex-1">
      <MobileSearch
        value={search}
        onChange={setSearch}
        placeholder="Клиент, скутер, телефон, №…"
      />
      </div>
      {/* Правка 27.08: табы техники (виден только при наличии партнёрской) */}
      {partnerNames.size > 0 && (
        <div className="flex items-center rounded-full bg-surface p-0.5 shadow-card-sm tab:w-[360px] tab:shrink-0">
          {(
            [
              ["petrol", "Бензиновые"],
              ["partner", "Партнёрская"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFleetTab(id)}
              className={
                "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold transition-colors " +
                (fleetTab === id
                  ? "bg-ink text-white"
                  : "text-muted active:text-ink")
              }
            >
              {id === "petrol" ? (
                <PetrolMark size="sm" />
              ) : (
                <ElectricMark size="sm" />
              )}
              {label}
            </button>
          ))}
        </div>
      )}
      </div>
      <MobileChips options={chips} value={filter} onChange={setFilter} />
      {filter === "returned" && (
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-muted">Завершённые аренды:</span>
          <div className="inline-flex rounded-full bg-surface p-0.5 shadow-card-sm">
            {(
              [
                ["today", "Сегодня"],
                ["week", "Неделя"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setReturnedPeriod(id)}
                className={cn(
                  "h-9 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors",
                  returnedPeriod === id ? "bg-ink text-white" : "text-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!request.data ? <ListWait request={request} label="Загружаем аренды"/> : filtered.length === 0 ? (
        <MobileEmpty
          icon={<Bike size={26} />}
          title="Аренд нет"
          hint={search ? "Ничего не нашлось по запросу" : "В этом фильтре пусто"}
        />
      ) : (
        <div className={TABLET_LIST_2}>
          {filtered.map((r) => {
            const c = clientById.get(r.clientId) ?? null;
            return (
              <RentalRow
                key={r.id}
                rental={r}
                client={c}
                debt={realDebtOf(r.id)}
                balance={rentalBalance(debtById.get(r.id))}
                currentPeriodSum={periodSums.get(r.id) ?? r.sum}
                onClick={() => setOpenId(r.id)}
                onCall={() =>
                  callClient(c?.name ?? "Клиент", [c?.phone, c?.extraPhone])
                }
              />
            );
          })}
        </div>
      )}

      {/* Тап по строке → «проваливаемся» в ПОЛНОЭКРАННУЮ карточку аренды.
          Переиспользуем десктопную RentalCard (drawerChrome): все блоки
          (клиент с фото, KPI, скутер+экипировка, календарь, финансы,
          хронология, документы, заметки) и вся логика (оплата, продление,
          замена, история) — внутри неё. Без onRequestPayment/onOpenHistory
          карточка ведёт эти диалоги сама. */}
      {openRental && (
        <div className="fixed inset-0 z-[55] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-surface animate-slide-in-right">
          <ErrorBoundary key={openRental.id}>
            <RentalCard
              rental={openRental}
              drawerChrome
              onClose={() => setOpenId(null)}
              onSwapped={(newId) => setOpenId(newId)}
            />
          </ErrorBoundary>
        </div>
      )}

      {/* Новая аренда — десктоп-модалка (уже адаптивна: w-full max-w-780). */}
      {newOpen && (
        <NewRentalModal
          onClose={() => setNewOpen(false)}
          onCreated={(r) => {
            setNewOpen(false);
            setOpenId(r.id);
          }}
        />
      )}

      {revenueOpen && (
        <MobileRevenueScreen
          scope="rentals"
          onClose={() => setRevenueOpen(false)}
        />
      )}

      {/* Нижний лист выбора номера (если у клиента два телефона). */}
      {callSheet}
    </div>
  );
}

function RentalRow({
  rental,
  client,
  debt,
  balance,
  currentPeriodSum,
  onClick,
  onCall,
}: {
  rental: Rental;
  client: ApiClient | null;
  debt: number;
  balance: number;
  currentPeriodSum: number;
  onClick: () => void;
  onCall: () => void;
}) {
  const meta = statusMeta(rental, debt);
  const hasPhone = !!(client?.phone || client?.extraPhone);
  const stickers = useRentalStickers(rental.id);
  const naming = useScooterNaming();
  return (
    // Обёртка-div: внутри две кнопки (открыть карточку + позвонить).
    <div className="flex items-center gap-2 rounded-2xl bg-surface p-3 shadow-card-sm">
      <button
        type="button"
        onClick={onClick}
        className="flex min-w-0 flex-1 items-center gap-3 text-left active:opacity-60"
      >
        <div className="min-w-0 flex-1">
          {/* Мини-стикеры цветами заметок аренды — над именем, у края строки. */}
          {stickers.length > 0 && (
            <MiniStickers stickers={stickers} className="mb-0.5" />
          )}
          <div className="flex items-center gap-2">
            <span className="truncate text-[14px] font-bold text-ink">
              {client?.name ?? "Без клиента"}
            </span>
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold",
                meta.cls,
              )}
            >
              {meta.label}
            </span>
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1 truncate text-[12px] text-muted">
            {naming.render(rental.scooter, { size: "sm" })} · {rental.status==="completed"||rental.status==="completed_damage" ? rental.endActual?"сдан "+rental.endActual:"завершена" : "до "+rental.endPlanned}
          </div>
          {balance > 0 && (
            <div className="mt-1 text-[13px] font-bold tabular-nums text-red-ink">
              Долг {rub(balance)} ₽
            </div>
          )}
        </div>
        <div className="shrink-0 text-right">
          {balance > 0 && <div className="text-[11px] text-muted">За период</div>}
          <div className="text-[14px] font-bold tabular-nums text-ink">
            {rub(currentPeriodSum)} ₽
          </div>
          <div className="text-[11px] text-muted-2">
            #{String(rental.id).padStart(4, "0")}
          </div>
        </div>
      </button>
      {/* Звонок клиенту аренды; без телефона — шеврон «тап откроет карточку». */}
      {hasPhone ? (
        <RowCallButton onCall={onCall} />
      ) : (
        <ChevronRight size={16} className="shrink-0 text-muted-2" />
      )}
    </div>
  );
}

