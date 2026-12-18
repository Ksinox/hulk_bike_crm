/**
 * Агрегирует данные для дашборда из реальных API-запросов.
 * Всё считается на клиенте из `useApiRentals`/`useApiScooters`/`useApiPayments`/`useApiClients` —
 * никаких моков. Пустые состояния (0 скутеров, 0 аренд) — норма.
 */
import { useMemo } from "react";
import {
  equipmentDailyOf,
  expectedExtensionSum,
} from "@/lib/expectedExtension";
import { useApiClients } from "@/lib/api/clients";
import { useApiRentals } from "@/lib/api/rentals";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { useApiPayments, type ApiPayment } from "@/lib/api/payments";
import { useAllDamageReports } from "@/lib/api/damage-reports";
import { useDebtorsList } from "@/lib/api/debtors";
import { isClosed as isClosedStage, type DebtType } from "@/lib/debtors/types";
import { useDebtAggregate } from "@/lib/api/debt";
import type { ApiRental, ApiScooter } from "@/lib/api/types";
import { currentBillingPeriod } from "@/lib/billingPeriod";
import { useBillingPeriodRevenue } from "@/lib/useRevenue";

export type DashboardMetrics = {
  isLoading: boolean;

  // «есть ли вообще данные»
  hasAnyData: boolean;
  hasScooters: boolean;
  hasRentals: boolean;

  // KPI
  /** Прогноз поступлений на сегодня — суммарная rental.sum по
   *  возвращающим сегодня. Идея: клиенты обычно продлевают примерно
   *  на ту же сумму. Если кто-то уже вернул/продлил — он уходит из
   *  returnsToday и его сумма пропадает. Точная сумма после продления
   *  попадает в выручку через payments. */
  todayIncoming: number;
  /** Число аренд возвращающих сегодня (потенциальные продления). */
  todayIncomingCount: number;
  todayIncomingDelta: number | null; // относительный прирост vs вчера, %

  overdueCount: number;
  overdueSum: number;
  overdueDeltaFromYesterday: number; // +1 / 0

  activeRentalsCount: number;
  /** Пункт 11: сколько из активных аренд — на электротранспорте. */
  activeElectroCount: number;
  fleetTotal: number;
  /** #21: парк, ДОСТУПНЫЙ к аренде (rental_pool) — знаменатель «загрузки». */
  rentableFleet: number;
  loadPercent: number; // 0..100 (active / rentableFleet), только бензин
  /** Правки 2.0, п.4: отдельный чипс загрузки электротранспорта. */
  rentableElectro: number;
  loadPercentElectro: number;
  /** Активные аренды НАШЕЙ (бензиновой) техники — для первого чипса. */
  activePetrolCount: number;

  tasksToday: number; // пока 0 — задач ещё нет в API

  // Парк по статусам
  park: {
    total: number;
    inRental: number;
    ready: number;
    /** Готовы к сдаче: rental_pool без активной аренды (F10). */
    pool: number;
    inRepair: number;
    forSale: number;
    sold: number;
  };

  // Возвраты сегодня
  returnsToday: ReturnItem[];

  // Просрочки
  overdue: OverdueItem[];

  /** F4: должники без активной аренды (висящий долг по ущербу). */
  debtorsNoRental: DebtorNoRentalItem[];

  /**
   * Множества rentalId — для других виджетов где rentalId это первичный
   * ключ (например OverdueTable).
   */
  overdueRentalIds: Set<number>;
  damageDebtRentalIds: Set<number>;
  returnsTodayRentalIds: Set<number>;

  /**
   * Множества scooterId — для подсветки плиток в ParkPanel. Считаются
   * НАПРЯМУЮ по rentals, без промежуточной свёртки rentalId↔scooterId
   * через Map (которая теряла кейсы когда у скутера >1 активной записи
   * в БД из легаси-данных). v0.2.96.
   */
  overdueScooterIds: Set<number>;
  damageDebtScooterIds: Set<number>;
  returnsTodayScooterIds: Set<number>;
  /**
   * v0.2.99: «опаздывает по времени сегодня» — endPlannedAt's date == today
   * И время уже прошло. Это ещё НЕ просрочка (она с завтрашнего дня), но
   * предупреждение для оператора что клиент превышает запланированное время.
   * На дашборде такая плитка жёлтая.
   */
  pastDueTodayScooterIds: Set<number>;

  /**
   * Карты scooterId → rentalId для кликов в ParkPanel: умная навигация
   * открывает именно ту аренду, из-за которой плитка подсвечена. v0.2.97.
   *  - overdueRentalByScooter: первая найденная просрочка
   *  - returnsTodayRentalByScooter: первая найденная возвращаемая сегодня
   *  - damageDebtRentalByScooter: первая аренда с долгом по ущербу
   *  - anyActiveRentalByScooter: любая открытая аренда (active/overdue/
   *    returning) — fallback если ни один флаг не сработал.
   */
  overdueRentalByScooter: Map<number, number>;
  returnsTodayRentalByScooter: Map<number, number>;
  damageDebtRentalByScooter: Map<number, number>;
  anyActiveRentalByScooter: Map<number, number>;

  /**
   * Дубли активных аренд: scooterId → массив rentalId, у которых одно-
   * временно открытое состояние (active/overdue/returning). Если в массиве
   * >1 элемента — есть data-inconsistency, показываем баннер. v0.2.97.
   */
  duplicateActiveByScooter: { scooterId: number; rentalIds: number[] }[];

  // Выручка — для графика (пока только агрегаты за месяц)
  revenueMonth: number; // реально получено (подтверждённые платежи)
  revenueMonthCount: number;
  /**
   * Ожидаемая выручка — суммы аренд этого месяца, по которым платёж ещё
   * не зафиксирован. Это «то, что должно прийти, но админ забыл нажать
   * Подтвердить оплату». Помогает не смотреть на 0 при живых арендах.
   */
  revenueExpected: number;
  revenueExpectedCount: number;
  // Платежи по дням текущего месяца (для спарклайн-графика)
  revenueByDay: { date: string; sum: number }[];
};

export type ReturnItem = {
  rentalId: number;
  scooterName: string;
  clientName: string;
  clientPhone: string;
  /** #172: второй телефон клиента (если есть) — для выбора куда звонить. */
  clientPhone2: string;
  endPlannedAt: string;
  sum: number;
};

export type OverdueItem = {
  rentalId: number;
  /** #дашборд: нужен для перехода в карточку клиента из «Долгов к сбору». */
  clientId: number;
  scooterName: string;
  clientName: string;
  clientPhone: string;
  /** #172: второй телефон клиента (если есть) — для выбора куда звонить. */
  clientPhone2: string;
  endPlannedAt: string;
  daysOverdue: number;
  debt: number;
};

/** F4: должник без активной аренды (висящий долг по ущербу). */
export type DebtorNoRentalItem = {
  clientId: number;
  clientName: string;
  clientPhone: string;
  amount: number;
  /** Партия 23.10: строка = дело в «Должниках» (клик ведёт прямо в него). */
  debtorId: number;
  caseNumber: string;
  type: DebtType;
  /** «Ждём оплату до» по акту — пока срок не прошёл, звонить рано. */
  paymentDueDate: string | null;
  clientPhotoKey: string | null;
};

export function useDashboardMetrics({ withActivity = false } = {}): DashboardMetrics {
  const clientsQ = useApiClients();
  const rentalsQ = useApiRentals();
  const scootersQ = useApiScooters();
  const scooterModelsQ = useApiScooterModels();
  const paymentsQ = useApiPayments();
  const damageReportsQ = useAllDamageReports();
  // v0.4.51: реальный долг по всем live-арендам (учитывает forgive/payment).
  const debtAggQ = useDebtAggregate();
  // Партия 23.10: долги по ущербу и закрытым арендам — делами «Должников»
  // (одна точка правды: закрыл там — пропало и здесь).
  // Лента и показатели главной используют один список. Обе метрики ниже исключают закрытые дела.
  const debtorsQ = useDebtorsList({ closed: withActivity });
  // v0.4.10: общая выручка за период — единый источник правды (используется
  // и здесь, и на вкладке «Аренды»). Скоуп='all' включает все источники
  // (в будущем продажи/ремонты/рассрочки тоже подтянутся сюда).
  const periodRevenue = useBillingPeriodRevenue("all");

  const isLoading =
    clientsQ.isLoading ||
    rentalsQ.isLoading ||
    scootersQ.isLoading ||
    paymentsQ.isLoading;

  return useMemo<DashboardMetrics>(() => {
    const clients = clientsQ.data ?? [];
    const rentals: ApiRental[] = rentalsQ.data ?? [];
    const scooters: ApiScooter[] = scootersQ.data ?? [];
    const scooterModels = scooterModelsQ.data ?? [];
    const payments: ApiPayment[] = paymentsQ.data ?? [];
    const damageAll = damageReportsQ.data ?? [];
    const debtAgg = debtAggQ.data ?? [];
    const debtByRentalId = new Map(
      // 23.10: долг аренды — без ущерба (он ведётся делом в «Должниках»).
      debtAgg.map((d) => [d.rentalId, d.totalDebt - (d.damageBalance ?? 0)]),
    );

    const clientById = new Map(clients.map((c) => [c.id, c]));
    const scooterById = new Map(scooters.map((s) => [s.id, s]));

    const now = new Date();
    const todayKey = ymd(now);
    const yesterdayKey = ymd(addDays(now, -1));
    // v0.3.7: расчётный период бизнеса — 15→14 (см. lib/billingPeriod).
    // Все «месячные» KPI на дашборде считаются за период, а не за
    // календарный месяц. monthStart/monthEnd оставляем именами для
    // совместимости с прежним кодом ниже, но семантика — billing period.
    const period = currentBillingPeriod(now);
    const monthStart = period.start;
    const monthEnd = period.end;

    // ===== KPI: поступит сегодня (v0.4.15, доработано в v0.4.28)
    // Считаем как сумму rental.sum по арендам, у которых endPlannedAt =
    // сегодня и они ещё фактически не закрыты.
    // Идея: клиенты обычно продлевают на ту же сумму, что в текущем
    // продлении. Когда клиент возвращает/продлевает — его аренда уходит
    // из этого списка (parent архивируется при extend, status=completed
    // при return) → цифра уменьшается в реальном времени.
    //
    // v0.4.28: ужесточил фильтр — раньше сюда попадали аренды со
    // status=active+endPlannedAt=сегодня даже если endActualAt уже
    // выставлен (промежуточное состояние при возврате) или статус
    // успел перескочить в overdue (status сменился, но endPlannedAt
    // = сегодня). Теперь:
    //   • endActualAt должен быть null (клиент не сдал скутер)
    //   • статус только active|returning (отбрасываем overdue/problem/
    //     completed_damage — оператор уже не ждёт от них «поступления»)
    const returnsTodayRentals = rentals.filter(
      (r) =>
        r.status === "active" &&
        r.endPlannedAt.slice(0, 10) === todayKey &&
        !r.endActualAt,
    );
    // Правка 2.1 (26.08): не история оплат (r.sum копит все продления),
    // а ВЕРОЯТНОЕ ПРОДЛЕНИЕ: тариф клиента × его текущий период.
    const expectedFor = (r: ApiRental): number =>
      expectedExtensionSum({
        rate: r.rate,
        rateUnit: r.rateUnit,
        tariffPeriod: r.tariffPeriod,
        days: r.days,
        equipmentDaily: equipmentDailyOf(r.equipmentJson),
      });
    const todayIncoming = returnsTodayRentals.reduce(
      (s, r) => s + expectedFor(r),
      0,
    );
    const todayIncomingCount = returnsTodayRentals.length;

    // Дельта vs вчера — для индикатора. Берём аналогичный показатель
    // на вчерашний день: возвраты/продления по rental.sum, чьи
    // endPlannedAt = вчера. Это скорее тренд, чем строгое сравнение.
    const yesterdayRentals = rentals.filter(
      (r) => r.endPlannedAt.slice(0, 10) === yesterdayKey,
    );
    const yesterdayIncoming = yesterdayRentals.reduce(
      (s, r) => s + expectedFor(r),
      0,
    );
    const todayIncomingDelta =
      yesterdayIncoming > 0
        ? Math.round(
            ((todayIncoming - yesterdayIncoming) / yesterdayIncoming) * 100,
          )
        : null;

    // ===== KPI: Просрочки
    // v0.2.99: считаем по КАЛЕНДАРНОЙ дате, не по timestamp. Если план
    // возврата сегодня — это ещё не просрочка, оператор имеет весь день
    // на приём. Просрочка начинается со СЛЕДУЮЩЕГО дня (endPlannedAt's
    // date < today's date). Раньше использовался timestamp-comparison —
    // в результате после 16:00 сегодняшние возвраты ошибочно
    // подсвечивались как просрочка.
    // v0.5: status='overdue' больше нет в БД — просрочка вычисляется
    // по дате (endPlannedAt < today для active).
    const overdueRentals = rentals.filter(
      (r) =>
        r.status === "active" && r.endPlannedAt.slice(0, 10) < todayKey,
    );
    const overdueYesterday = rentals.filter(
      (r) =>
        r.status === "active" &&
        r.endPlannedAt.slice(0, 10) < yesterdayKey &&
        r.updatedAt &&
        r.updatedAt < todayKey,
    ).length;

    // v0.4.51: используем реальный долг из API debt-aggregate, который
    // учитывает forgive/payment в debt_entries и оплаты в payments.
    // Раньше считалось по формуле 1.5×rate×days с нуля без учёта
    // — после оплаты просрочки/forgive дашборд показывал устаревшие
    // суммы. Fallback на формулу если агрегат ещё не загружен.
    const overdueDebtFor = (r: ApiRental): number => {
      const fromAgg = debtByRentalId.get(r.id);
      if (fromAgg !== undefined) return fromAgg;
      // Fallback (агрегат ещё не пришёл) — старая формула чтобы не
      // показывать «Долг 0» до загрузки.
      const endDateKey = r.endPlannedAt.slice(0, 10);
      const days = Math.max(0, daysBetweenYmd(endDateKey, todayKey));
      if (days <= 0) return 0;
      // v0.9: день просрочки + штраф считаются от аренда/сут + платная
      // экипировка/сут (как на бэкенде). Fallback до загрузки агрегата.
      const equipDaily = (r.equipmentJson ?? []).reduce(
        (s, e) => s + (e.free ? 0 : e.price),
        0,
      );
      const daily =
        (r.rateUnit === "week" ? Math.round(r.rate / 7) : r.rate) + equipDaily;
      return Math.round(daily * 1.5) * days;
    };

    const overdueSum = overdueRentals.reduce(
      (s, r) => s + overdueDebtFor(r),
      0,
    );

    const overdue: OverdueItem[] = overdueRentals.map((r) => {
      const sc = r.scooterId != null ? scooterById.get(r.scooterId) : null;
      const cl = clientById.get(r.clientId);
      const endDateKey = r.endPlannedAt.slice(0, 10);
      const daysOverdue = Math.max(0, daysBetweenYmd(endDateKey, todayKey));
      return {
        rentalId: r.id,
        clientId: r.clientId,
        scooterName: sc?.name ?? "—",
        clientName: cl?.name ?? "—",
        clientPhone: cl?.phone ?? "",
        clientPhone2: cl?.extraPhone ?? "",
        endPlannedAt: r.endPlannedAt,
        daysOverdue,
        debt: overdueDebtFor(r),
      };
    });

    // ===== Активные аренды / загрузка парка
    // v0.4.47: «активная» = все живые статусы со скутером. Просрочка
    // и возврат-сегодня — это всё ещё аренды у клиента, скутер в его
    // руках, парк занят. Считать их в «активных» для нагрузки парка
    // правильно (раньше returning исключался — расходилось с фильтром
    // «Активные» в /rentals).
    /*
     * Числитель «в аренде» (правка 04.09): считаем только аренды техники,
     * которая сейчас в арендном парке. Техника на выкупе, в продаже или
     * проданная — уже не аренда, у неё свои разделы. Раньше сюда попадала
     * любая живая аренда, и после ухода Gear №06 на выкуп с незакрытой
     * арендой дашборд показывал «4 в аренде из 3 в парке».
     */
    /*
     * Выпуск 2.0.2 (заказчик, 17.09): «загрузка парка аренды считается за
     * вычетом скутеров в разборке». Разборка — техника на запчасти, в аренду
     * она уже не вернётся, а в знаменателе занижала процент. Ремонт и ДТП
     * остаются: они короткие (правка 31.08 ниже).
     */
    const RENTAL_MODE_STATUSES = new Set([
      "rental_pool",
      "repair",
      "dtp",
    ]);
    const parkScooterIds = new Set(
      scooters
        .filter(
          (s) =>
            RENTAL_MODE_STATUSES.has(s.baseStatus) &&
            !(s as { archivedAt?: string | null }).archivedAt,
        )
        .map((s) => s.id),
    );
    const activeRentalsCount = rentals.filter(
      (r) =>
        r.status === "active" &&
        r.scooterId != null &&
        parkScooterIds.has(r.scooterId),
    ).length;
    // Пункт 11: активные аренды на электротранспорте (модель is_electric).
    const electroModelIds = new Set(
      scooterModels.filter((m) => m.isElectric).map((m) => m.id),
    );
    const electroScooterIds = new Set(
      scooters
        .filter((s) => s.modelId != null && electroModelIds.has(s.modelId))
        .map((s) => s.id),
    );
    const activeElectroCount = rentals.filter(
      (r) =>
        r.status === "active" &&
        r.scooterId != null &&
        parkScooterIds.has(r.scooterId) &&
        electroScooterIds.has(r.scooterId),
    ).length;

    // fleetTotal — весь парк в обороте (для панели «Парк · N скутеров»).
    // Sold / buyout — выбыли, их не показываем.
    const inCirculationStatuses = new Set([
      "ready",
      "rental_pool",
      "repair",
      "disassembly",
    ]);
    const fleetTotal = scooters.filter((s) =>
      inCirculationStatuses.has(s.baseStatus),
    ).length;
    // #21: «загрузка парка» = занято / ДОСТУПНЫЕ к аренде (rental_pool, как в
    // Выручке): ремонт / разборка / ready (стейджинг) к аренде недоступны и в
    // знаменатель не идут. rentableFleet включает и сейчас арендованные (они
    // остаются rental_pool, просто заняты). max(...) — страховка от >100% при
    // редком проскальзывании статусов.
    // Правки 2.0, п.4: загрузка парка считается ТОЛЬКО по нашей
    // бензиновой технике. Электротранспорт всегда партнёрский, у него
    // свой чипс — он не влияет ни на процент, ни на общее количество.
    const isElectroScooter = (s: ApiScooter): boolean =>
      s.modelId != null && electroModelIds.has(s.modelId);
    /**
     * Правка 31.08 (заказчик): в знаменатель круга идёт ВСЯ техника
     * арендного режима, включая ремонт и ДТП, а не только свободная к
     * выдаче. Разборку с 2.0.2 не считаем (см. RENTAL_MODE_STATUSES).
     *
     * Почему: раньше показатель назывался «доступно к аренде», и стоило
     * одному скутеру уехать в ремонт — общее число падало (62 → 61).
     * Заказчик каждый раз шёл в журнал выяснять, куда делась единица.
     * Ремонт и ДТП у нас короткие, внутри арендного парка техника просто
     * мигрирует между статусами — поэтому считаем «всего техники в парке».
     */
    const inRentalMode = scooters.filter(
      (s) =>
        RENTAL_MODE_STATUSES.has(s.baseStatus) &&
        !(s as { archivedAt?: string | null }).archivedAt,
    );
    // Наш парк — без партнёрской техники: у неё свой раздел и свой чипс.
    const rentableFleet = inRentalMode.filter(
      (s) => !s.isPartner && !isElectroScooter(s),
    ).length;
    /*
     * Знаменатель электро-чипса (баг найден 04.09).
     *
     * Раньше он считался из того же списка, откуда партнёрская техника уже
     * ВЫЧЕРКНУТА, — а электротранспорт как раз весь партнёрский. Поэтому
     * «в парке» всегда выходил ноль, и чипс показывался, только пока шла
     * активная аренда: закончилась — плашка исчезала с дашборда целиком,
     * хотя техника никуда не делась. Отсюда же и странное «2 в аренде из
     * 0 в парке» на прежних снимках.
     */
    const rentableElectro = inRentalMode.filter(isElectroScooter).length;
    const activePetrolCount = activeRentalsCount - activeElectroCount;
    const denom = Math.max(rentableFleet, activePetrolCount);
    const loadPercent =
      denom > 0 ? Math.round((activePetrolCount / denom) * 100) : 0;
    // Тот же расчёт для электро — второй чипс (п.4).
    const denomElectro = Math.max(rentableElectro, activeElectroCount);
    const loadPercentElectro =
      denomElectro > 0
        ? Math.round((activeElectroCount / denomElectro) * 100)
        : 0;

    // ===== Парк по статусам
    const park = {
      total: fleetTotal,
      inRental: activeRentalsCount,
      ready: scooters.filter((s) => s.baseStatus === "ready").length,
      // «Готов к аренде» = в пуле аренды и без активной аренды (свободен к сдаче).
      // F10: сводка раньше под «свободно» показывала ready (не распределён),
      // что путало («свободно 0 при готов 2»). Считаем реально доступных к сдаче.
      pool: scooters.filter(
        (s) =>
          s.baseStatus === "rental_pool" &&
          !rentals.some(
            (r) => r.scooterId === s.id && r.status === "active",
          ),
      ).length,
      inRepair: scooters.filter((s) => s.baseStatus === "repair").length,
      forSale: scooters.filter(
        (s) => s.baseStatus === "for_sale" || s.baseStatus === "buyout",
      ).length,
      sold: scooters.filter((s) => s.baseStatus === "sold").length,
    };

    // ===== Возвраты сегодня (status=active, endPlannedAt = сегодня)
    const returnsToday: ReturnItem[] = rentals
      .filter(
        (r) =>
          r.status === "active" &&
          r.endPlannedAt.slice(0, 10) === todayKey,
      )
      .map((r) => {
        const sc = r.scooterId != null ? scooterById.get(r.scooterId) : null;
        const cl = clientById.get(r.clientId);
        return {
          rentalId: r.id,
          scooterName: sc?.name ?? "—",
          clientName: cl?.name ?? "—",
          clientPhone: cl?.phone ?? "",
          clientPhone2: cl?.extraPhone ?? "",
          endPlannedAt: r.endPlannedAt,
          // Правка 2.1: в списке возвратов — тоже ожидаемое продление.
          sum: expectedFor(r),
        };
      })
      .sort((a, b) => a.endPlannedAt.localeCompare(b.endPlannedAt));

    // ===== Выручка за период (v0.4.10: общий хук) =====
    const revenueMonth = periodRevenue.total;
    const revenueMonthCount = periodRevenue.count;

    // ===== Ожидаемая выручка — sum по живым арендам этого периода
    // МИНУС уже оплаченные rent-платежи. v0.4.36: раньше фильтр был
    // «нет ни одного rent-платежа любого типа paid» — план рассрочки
    // (paid=false) выпадал из expected, хотя деньги ещё не поступили.
    // А аренда с одним маленьким частичным rent-платежом (например
    // клиент дал 500 из 5000) полностью пропадала из ожиданий.
    // Теперь считаем `Σ rental.sum − Σ paid rent payments` по каждой
    // живой аренде в периоде — точная картина «сколько ещё ждём».
    const paidRentByRentalId = new Map<number, number>();
    for (const p of payments) {
      if (p.type !== "rent") continue;
      if (!p.paid) continue;
      paidRentByRentalId.set(
        p.rentalId,
        (paidRentByRentalId.get(p.rentalId) ?? 0) + (p.amount ?? 0),
      );
    }
    let revenueExpected = 0;
    let revenueExpectedCount = 0;
    for (const r of rentals) {
      if (r.status !== "active") continue;
      const startMs = new Date(r.startAt).getTime();
      if (startMs < monthStart.getTime() || startMs >= monthEnd.getTime())
        continue;
      const paid = paidRentByRentalId.get(r.id) ?? 0;
      const remaining = Math.max(0, (r.sum ?? 0) - paid);
      if (remaining > 0) {
        revenueExpected += remaining;
        revenueExpectedCount++;
      }
    }

    // ===== Платежи по дням периода — приходят из общего хука =====
    const revenueByDay = periodRevenue.byDay;

    const hasRentals = rentals.length > 0;
    const hasScooters = scooters.length > 0;
    const hasAnyData = hasRentals || hasScooters || clients.length > 0;

    // === Множества для подсветки плиток ParkPanel ===
    const overdueRentalIds = new Set<number>(overdueRentals.map((r) => r.id));
    const returnsTodayRentalIds = new Set<number>(
      returnsToday.map((r) => r.rentalId),
    );
    // Аренды с активным долгом по ущербу (debt>0 в любом акте). На фронте
    // debt уже подсчитан сервером на базе total/depositCovered/payments —
    // оператор увидит красный квадратик пока есть хоть одна копейка долга.
    // 23.10: ущерб — по открытым делам «Должников» (списали/закрыли дело —
    // плитка гаснет), пока дела не подтянулись — по актам.
    const openDamageCaseRentals = new Set<number>(
      (debtorsQ.data?.items ?? [])
        .filter(
          (x) =>
            x.type === "damage" &&
            !isClosedStage(x.stage) &&
            (x.remaining ?? x.totalAmount) > 0 &&
            x.relatedRentalId != null,
        )
        .map((x) => x.relatedRentalId!),
    );
    const damageDebtRentalIds = new Set<number>(
      damageAll
        .filter((d) =>
          debtorsQ.data ? openDamageCaseRentals.has(d.rentalId) : d.debt > 0,
        )
        .map((d) => d.rentalId)
        .filter((id): id is number => typeof id === "number"),
    );

    // Те же множества, но по scooterId — напрямую по списку аренд.
    // Раньше ParkPanel пытался свести rentalId→scooterId через Map<scooter,
    // rentalId>, которая хранит только ОДНУ аренду на скутер; при дублях
    // в легаси-данных терялась подсветка (плитка синяя, но без жёлтого
    // кружочка возврата). Считаем напрямую: скутер «возвращается сегодня»
    // если у него ЛЮБАЯ rental попадает в returnsToday.
    const overdueScooterIds = new Set<number>();
    const overdueRentalByScooter = new Map<number, number>();
    overdueRentals.forEach((r) => {
      if (r.scooterId != null) {
        overdueScooterIds.add(r.scooterId);
        // Запоминаем ПЕРВУЮ найденную просрочку — её и будем открывать.
        if (!overdueRentalByScooter.has(r.scooterId)) {
          overdueRentalByScooter.set(r.scooterId, r.id);
        }
      }
    });
    const returnsTodayScooterIds = new Set<number>();
    const returnsTodayRentalByScooter = new Map<number, number>();
    const pastDueTodayScooterIds = new Set<number>();
    // Для подсчёта дублей активных аренд на одном скутере собираем все
    // открытые rentals на каждый scooterId.
    const openRentalsByScooter = new Map<number, number[]>();
    const nowMs = now.getTime();
    rentals.forEach((r) => {
      if (r.scooterId == null) return;
      const isOpen = r.status === "active";
      if (isOpen) {
        const arr = openRentalsByScooter.get(r.scooterId) ?? [];
        arr.push(r.id);
        openRentalsByScooter.set(r.scooterId, arr);
      }
      const isReturnToday =
        r.status === "active" &&
        r.endPlannedAt.slice(0, 10) === todayKey;
      if (isReturnToday) {
        returnsTodayScooterIds.add(r.scooterId);
        if (!returnsTodayRentalByScooter.has(r.scooterId)) {
          returnsTodayRentalByScooter.set(r.scooterId, r.id);
        }
        // Если время уже прошло — отмечаем как «опаздывает по времени»
        // (это ещё не просрочка по бизнес-правилу, просрочка завтра).
        const endMs = new Date(r.endPlannedAt).getTime();
        if (!Number.isNaN(endMs) && endMs < nowMs) {
          pastDueTodayScooterIds.add(r.scooterId);
        }
      }
    });
    const anyActiveRentalByScooter = new Map<number, number>();
    openRentalsByScooter.forEach((ids, scooterId) => {
      // Берём максимальный id (самая свежая запись) — если дублей нет,
      // это и есть единственная активная аренда.
      anyActiveRentalByScooter.set(
        scooterId,
        ids.reduce((a, b) => (a > b ? a : b)),
      );
    });
    const damageDebtScooterIds = new Set<number>();
    const damageDebtRentalByScooter = new Map<number, number>();
    const rentalById = new Map(rentals.map((r) => [r.id, r] as const));
    damageAll.forEach((d) => {
      if (!damageDebtRentalIds.has(d.rentalId)) return;
      const r = rentalById.get(d.rentalId);
      if (r?.scooterId != null) {
        damageDebtScooterIds.add(r.scooterId);
        if (!damageDebtRentalByScooter.has(r.scooterId)) {
          damageDebtRentalByScooter.set(r.scooterId, r.id);
        }
      }
    });

    const duplicateActiveByScooter = Array.from(openRentalsByScooter.entries())
      .filter(([, ids]) => ids.length > 1)
      .map(([scooterId, ids]) => ({
        scooterId,
        // sort desc — свежие сверху для удобства
        rentalIds: [...ids].sort((a, b) => b - a),
      }));

    // F4 + #25 → партия 23.10: «висящие» долги теперь — открытые дела в
    // «Должниках» (ущерб по любой аренде, долг закрытой аренды и т.д.).
    // Раньше считали по актам у клиента, и дело, закрытое в «Должниках»,
    // продолжало висеть на дашборде. Дело «просрочка» по ещё идущей аренде
    // не дублируем — она и так в списке просрочек.
    const overdueIds = new Set(overdueRentals.map((r) => r.id));
    const debtorsNoRental: DebtorNoRentalItem[] = (debtorsQ.data?.items ?? [])
      .filter(
        (d) =>
          !isClosedStage(d.stage) &&
          (d.remaining ?? d.totalAmount) > 0 &&
          d.clientId != null &&
          !(
            d.type === "rental_overdue" &&
            d.relatedRentalId != null &&
            overdueIds.has(d.relatedRentalId)
          ),
      )
      .map((d) => {
        const c = clientById.get(d.clientId!);
        return {
          clientId: d.clientId!,
          clientName: d.clientName ?? c?.name ?? "—",
          clientPhone: d.clientPhone ?? c?.phone ?? "",
          amount: d.remaining ?? d.totalAmount,
          debtorId: d.id,
          caseNumber: d.caseNumber,
          type: d.type,
          paymentDueDate: d.paymentDueDate ?? null,
          clientPhotoKey: d.clientPhotoKey ?? null,
        };
      })
      .reduce<DebtorNoRentalItem[]>((rows,d)=>{
        const same=rows.find(r=>r.clientId===d.clientId);
        if(!same)rows.push(d);
        else {
          same.amount+=d.amount;
          same.caseNumber+=", "+d.caseNumber;
          if (!d.paymentDueDate||!same.paymentDueDate)same.paymentDueDate=null;
          else if (d.paymentDueDate<same.paymentDueDate)same.paymentDueDate=d.paymentDueDate;
        }
        return rows;
      },[])
      .sort((a, b) => b.amount - a.amount);

    return {
      isLoading,
      hasAnyData,
      hasScooters,
      hasRentals,
      todayIncoming,
      todayIncomingCount,
      todayIncomingDelta,
      overdueCount: overdueRentals.length,
      overdueSum,
      overdueDeltaFromYesterday: overdueRentals.length - overdueYesterday,
      activeRentalsCount,
      activeElectroCount,
      fleetTotal,
      rentableFleet,
      loadPercent,
      rentableElectro,
      loadPercentElectro,
      activePetrolCount,
      tasksToday: 0, // задач ещё нет в API
      park,
      returnsToday,
      overdue,
      overdueRentalIds,
      damageDebtRentalIds,
      returnsTodayRentalIds,
      overdueScooterIds,
      damageDebtScooterIds,
      returnsTodayScooterIds,
      pastDueTodayScooterIds,
      overdueRentalByScooter,
      returnsTodayRentalByScooter,
      damageDebtRentalByScooter,
      anyActiveRentalByScooter,
      duplicateActiveByScooter,
      revenueMonth,
      revenueMonthCount,
      revenueExpected,
      revenueExpectedCount,
      revenueByDay,
      debtorsNoRental,
    };
  }, [
    clientsQ.data,
    rentalsQ.data,
    scootersQ.data,
    scooterModelsQ.data,
    paymentsQ.data,
    damageReportsQ.data,
    debtAggQ.data,
    debtorsQ.data,
    isLoading,
    periodRevenue,
  ]);
}

// utils
function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function addDays(d: Date, days: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
}
/**
 * Календарных дней между двумя YYYY-MM-DD строками (b - a, без учёта
 * времени). Положительное значение, если b позже a; 0 если та же дата.
 * Используется для подсчёта «дней просрочки» — день возврата = 0,
 * следующий = 1 и т.д.
 */
function daysBetweenYmd(a: string, b: string): number {
  const aMs = new Date(`${a}T00:00:00Z`).getTime();
  const bMs = new Date(`${b}T00:00:00Z`).getTime();
  if (Number.isNaN(aMs) || Number.isNaN(bMs)) return 0;
  return Math.round((bMs - aMs) / 86_400_000);
}

/** Приветствие по времени суток. */
export function greetingByHour(d = new Date()): string {
  const h = d.getHours();
  if (h >= 5 && h < 12) return "Доброе утро";
  if (h >= 12 && h < 18) return "Добрый день";
  if (h >= 18 && h < 23) return "Добрый вечер";
  return "Доброй ночи";
}

/** Форматирование денег в ₽ с пробелами как разделителями тысяч. */
export function formatRub(n: number): string {
  return new Intl.NumberFormat("ru-RU").format(Math.round(n));
}
