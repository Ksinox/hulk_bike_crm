import { rentalIncomeAmount } from "@/lib/clientTurnover";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePerms, type PermissionKey } from "@/lib/permissions";
import { useApiRentals, useApiRentalsArchived } from "@/lib/api/rentals";
import { useDebtAggregate } from "@/lib/api/debt";
import { useApiPayments } from "@/lib/api/payments";
import { useRepairJobs } from "@/lib/api/repair-jobs";
import { useServiceOrders } from "@/lib/api/service-orders";
import { serviceMoney } from "@/lib/serviceMoney";
import { revenuePayment } from "@/lib/useRevenue";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { useBillingPeriodAnchors } from "@/lib/api/billing-period";
import { buyoutReceipts, dealPeriods, recentCounts, rentalEvents, reportWindows, MOSCOW, soldStats } from "./dealPeriods";
import { useSaleDeals } from "@/lib/api/sales";
import { useAllBuyoutPayments, useBuyoutDeals } from "@/lib/api/buyout";
import { usePartnerInfo } from "@/lib/partner";
import { currentBillingPeriod } from "@/lib/billingPeriod";
import { useDashboardMetrics } from "@/pages/dashboard/useDashboardMetrics";
import type { BoardPeriod } from "./board";

/**
 * Каталог показателей аналитики (06.09).
 *
 * Каждый показатель — ответ на один вопрос директора. Считаем из тех же
 * данных, что и остальные разделы, чтобы цифры не разъезжались: дашборд,
 * платежи, продажи, выкупы, ремонты.
 */

export type MetricGroup = "rent" | "sales" | "service" | "buyout" | "plan";

export type MetricDef = {
  id: string;
  group: MetricGroup;
  title: string;
  /** Короткое пояснение в каталоге. */
  about: string;
  /** Можно задать план вручную. */
  planable?: boolean;
  /** Считается за период (иначе — «прямо сейчас»). */
  periodic?: boolean;
  /** Период по умолчанию, если показатель периодический. */
  defaultPeriod?: BoardPeriod;
  /** Прибыль и закуп — только по ключу директора. */
  sensitive?: boolean;
  /**
   * 14.09: право, без которого показателя у человека нет вовсе — ни плитки
   * на стене, ни строки в обзоре, ни пункта в каталоге.
   */
  perm?: PermissionKey;
  /** Данных пока нет (раздел не запущен). */
  comingSoon?: boolean;
  /**
   * Значение само по себе процент (загрузка парка). Тогда кольцо показывает
   * не выполнение плана, а сам показатель, а план — засечкой: иначе на
   * плитке два разных процента и непонятно, какой из них главный.
   */
  percentValue?: boolean;
  /** Как показать число (и план). */
  format: (n: number) => string;
};

export type MetricValue = {
  value: number;
  display: string;
  caption?: string;
  periods?: { label: string; value: number; primary: boolean }[];
  extra?: string;
  tone?: "good" | "warn" | "bad" | "neutral";
  /** Сырые числа для советов на «Обзоре» (07.09): простой, долг, неоплата. */
  raw?: Record<string, number>;
};

const money = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`;
const count = (n: number) => Math.round(n).toLocaleString("ru-RU");
const percent = (n: number) => `${Math.round(n)}%`;

export const METRIC_GROUP_LABEL: Record<MetricGroup, string> = {
  rent: "Аренда",
  sales: "Продажи",
  service: "Ремонты",
  buyout: "Аренда с выкупом",
  plan: "Сводка",
};

/**
 * Иконка и мягкий цвет направления (07.09, правка заказчика: «либо шрифт,
 * либо иконку»). Цвет здесь категориальный — один на всё направление,
 * чтобы с десяти метров было видно «это про продажи», ещё до чтения
 * заголовка. Статус (хорошо/плохо) он не изображает.
 */
export const METRIC_GROUP_UI: Record<
  MetricGroup,
  { icon: "bike" | "wallet" | "wrench" | "receipt" | "target"; chip: string; chipDark: string }
> = {
  rent: { icon: "bike", chip: "bg-blue-600/10 text-blue-700", chipDark: "bg-sky-400/15 text-sky-200" },
  sales: { icon: "wallet", chip: "bg-violet-600/10 text-violet-700", chipDark: "bg-violet-400/15 text-violet-200" },
  service: { icon: "wrench", chip: "bg-amber-600/10 text-amber-800", chipDark: "bg-amber-400/15 text-amber-100" },
  buyout: { icon: "receipt", chip: "bg-emerald-600/10 text-emerald-800", chipDark: "bg-emerald-400/15 text-emerald-100" },
  plan: { icon: "target", chip: "bg-ink/[0.06] text-ink-2", chipDark: "bg-white/10 text-white/70" },
};

export const METRICS: MetricDef[] = [
  /* ---------------- Аренда ---------------- */
  {
    id: "rent.park_load",
    percentValue: true,
    group: "rent",
    title: "Загрузка парка",
    about: "Сколько техники в аренде из той, что можно сдавать. План — в процентах.",
    planable: true,
    format: percent,
  },
  {
    id: "rent.active",
    group: "rent",
    title: "Активные аренды",
    about: "Действующие договоры со скутером. В загрузку входят только скутеры арендного парка.",
    planable: true,
    format: count,
  },
  {
    id: "rent.income_today",
    group: "rent",
    title: "Ожидаем сегодня",
    about: "Прогноз продлений на прежний срок по текущему тарифу с платной экипировкой.",
    format: money,
  },
  {
    id: "rent.overdue",
    group: "rent",
    title: "Просрочено",
    about: "Аренды с просрочкой и сумма долга по ним.",
    format: count,
  },
  {
    id: "rent.revenue",
    group: "rent",
    title: "Выручка с аренды",
    about: "Деньги, поступившие за период по арендам (без электро и партнёрской техники).",
    planable: true,
    periodic: true,
    defaultPeriod: "week",
    format: money,
  },
  {
    id: "rent.new_clients",
    group: "rent",
    title: "Новые клиенты",
    about: "Клиенты в день первой выдачи скутера. Повторные выдачи и продления не учитываются.",
    planable: true,
    periodic: true,
    defaultPeriod: "week",
    format: count,
  },
  {
    id: "rent.new_rentals",
    group: "rent",
    title: "Новые аренды",
    about: "Все новые выдачи, включая повторные аренды прежних клиентов. Продления не учитываются.",
    planable: true,
    periodic: true,
    defaultPeriod: "week",
    format: count,
  },
  {
    id: "rent.returns",
    group: "rent",
    title: "Вернули аренду",
    about: "Сколько аренд завершилось за период (по фактической дате возврата).",
    planable: true,
    periodic: true,
    defaultPeriod: "week",
    format: count,
  },

  /* ---------------- Продажи ---------------- */
  {
    id: "sales.count",
    group: "sales",
    title: "Продано техники",
    about: "Подписанные сделки продажи за период.",
    planable: true,
    periodic: true,
    defaultPeriod: "month",
    format: count,
  },
  {
    id: "sales.revenue",
    group: "sales",
    title: "Выручка с продаж",
    about: "Сумма подписанных сделок за период.",
    planable: true,
    periodic: true,
    defaultPeriod: "month",
    format: money,
  },
  {
    id: "sales.profit",
    group: "sales",
    title: "Прибыль с продаж",
    about: "Продажа минус закуп. Видно директору по ключу.",
    planable: true,
    periodic: true,
    defaultPeriod: "month",
    sensitive: true,
    perm: "data.profit",
    format: money,
  },

  {
    id: "sales.urgent", group: "sales", title: "Срочные выкупы",
    about: "Закуплено с понедельника и с начала месяца. Отменённые сделки исключены. План на месяц.",
    planable: true, periodic: true, defaultPeriod: "month", format: count,
  },
  {
    id: "sales.urgent_profit", group: "sales", title: "Прибыль СВ за месяц",
    about: "Срочные выкупы, проданные в этом месяце. Цена продажи за вычетом закупки и вложений.",
    periodic: true, defaultPeriod: "month", sensitive: true, perm: "data.profit", format: money,
  },

  /* ---------------- Ремонты ---------------- */
  {
    id: "service.jobs",
    group: "service",
    title: "Ремонты своей техники",
    about: "Сколько ремонтов закрыли за период по своему парку.",
    planable: true,
    periodic: true,
    defaultPeriod: "month",
    format: count,
  },
  {
    id: "service.count",
    group: "service",
    title: "Сторонние ремонты",
    about: "Сколько чужой техники приняли в ремонт за период.",
    planable: true,
    periodic: true,
    defaultPeriod: "month",
    format: count,
  },
  {
    id: "service.revenue",
    group: "service",
    title: "Выручка с ремонтов",
    about: "Деньги, принятые за сторонние ремонты в периоде: авансы и расчёты при выдаче.",
    planable: true,
    periodic: true,
    defaultPeriod: "month",
    format: money,
  },
  {
    id: "service.profit",
    group: "service",
    title: "Прибыль с ремонтов",
    about: "По полностью оплаченным ремонтам за вычетом запчастей и доли механика.",
    perm: "data.repairProfit",
    planable: true,
    periodic: true,
    defaultPeriod: "month",
    format: money,
  },

  /* ---------------- Выкуп ---------------- */
  {
    id: "buyout.new", group: "buyout", title: "Новые договоры выкупа",
    about: "Новые сделки аренды с выкупом по дате подписания за текущий месяц.",
    planable: true, periodic: true, defaultPeriod: "month", format: count,
  },
  {
    id: "buyout.active",
    group: "buyout",
    title: "Активные выкупы",
    about: "Сколько сделок выкупа сейчас выплачивается.",
    planable: true,
    format: count,
  },
  {
    id: "buyout.overdue",
    group: "buyout",
    title: "Договоры с просрочкой",
    about: "Сделки, по которым платёж не пришёл в срок.",
    format: count,
  },
  {
    id: "buyout.collected",
    group: "buyout",
    title: "Собрано по выкупам",
    about: "Все платежи по дате внесения, включая первый взнос, частичные оплаты и депозит.",
    planable: true,
    periodic: true,
    defaultPeriod: "month",
    format: money,
  },

  /* ---------------- Сводка ---------------- */
  {
    id: "plan.summary",
    group: "plan",
    title: "План и факт",
    about: "Все показатели с планом одним списком: где идём хорошо, где отстаём.",
    format: count,
  },
];

export const METRIC_BY_ID = new Map(METRICS.map((m) => [m.id, m]));

/* ==================== период ==================== */

export type Range = { from: Date; to: Date; label: string };

export function periodRange(period: BoardPeriod, now = new Date()): Range {
  const { day, seven, month } = reportWindows(now);
  const local = new Date(day + MOSCOW);
  const year = local.getUTCFullYear();
  if (period === "billing") {
    // Календарные границы из настроек CRM интерпретируем в Москве.
    const bp = currentBillingPeriod(new Date(year, local.getUTCMonth(), local.getUTCDate(), 12));
    const d = bp.start;
    const start = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - MOSCOW;
    return { from: new Date(start), to: now, label: bp.label };
  }
  const start = { today: day, week: seven, month, year: Date.UTC(year, 0, 1) - MOSCOW }[period];
  const label = { today: "сегодня", week: "за 7 дней", month: local.toLocaleDateString("ru-RU", { timeZone:"UTC", month:"long" }), year: year + " год" }[period];
  return { from: new Date(start), to: now, label };
}

export const fixedMonth = (id: string) => ["sales.urgent", "sales.urgent_profit", "buyout.new"].includes(id);

/* ==================== значения ==================== */

/**
 * Считает все показатели сразу. Плитки берут готовые значения по id —
 * так одни и те же данные не тянутся по десять раз.
 */
/**
 * Разрешён ли показатель текущему пользователю (14.09). Функция стабильна,
 * пока не поменялись права, — её можно класть в зависимости useMemo.
 */
export function useMetricAllowed(): (metricId: string) => boolean {
  const perms = usePerms();
  const sig = Object.entries(perms)
    .map(([k, v]) => `${k}:${v ? 1 : 0}`)
    .join("|");
  return useCallback(
    (metricId: string) => {
      const def = METRIC_BY_ID.get(metricId);
      return !def?.perm || perms[def.perm];
    },
    // perms пересоздаётся на каждый рендер, sig — нет.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig],
  );
}

export function useMetricValues(periodOf: (metricId: string) => BoardPeriod) {
  const allowed = useMetricAllowed();
  const dash = useDashboardMetrics();
  const debts = useDebtAggregate();
  const paymentsQ = useApiPayments();
  const repairsQ = useRepairJobs({ status: "all" });
  const serviceQ = useServiceOrders();
  const salesQ = useSaleDeals();
  const buyoutQ = useBuyoutDeals();
  const receiptsQ = useAllBuyoutPayments();
  const scooters = useApiScooters();
  const models = useApiScooterModels();
  const anchors = useBillingPeriodAnchors();
  const live = useApiRentals();
  const archive = useApiRentalsArchived();
  const { excludedRentals } = usePartnerInfo();
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setMinute(x => x + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const sources = [debts, paymentsQ, repairsQ, serviceQ, salesQ, buyoutQ, receiptsQ, live, archive, models, scooters, anchors];
  const needsBilling = METRICS.some(m => m.periodic && periodOf(m.id) === "billing");
  const failed = sources.filter(q => q.isError && (q !== anchors || needsBilling));
  const refresh = () => Promise.all((failed.length ? failed : sources).map(q => q.refetch()));

  const values = useMemo(() => {
    const now = new Date();
    const out: Record<string, MetricValue> = {};
    const rangeFor = (id: string) => periodRange(periodOf(id), now);

    /* ---- Аренда ---- */
    out["rent.park_load"] = {
      value: dash.loadPercent,
      display: percent(dash.loadPercent),
      caption: `${dash.activePetrolCount} из ${dash.rentableFleet} в аренде`,
      extra:
        dash.rentableElectro > 0
          ? `электро: ${dash.activeElectroCount} из ${dash.rentableElectro}`
          : undefined,
      tone:
        dash.loadPercent >= 85 ? "good" : dash.loadPercent >= 60 ? "warn" : "bad",
      raw: {
        active: dash.activePetrolCount,
        rentable: dash.rentableFleet,
        electric: dash.activeElectroCount, electricFleet: dash.rentableElectro,
        idle: Math.max(0, dash.rentableFleet - dash.activePetrolCount),
      },
    };
    // Число договоров соответствует разделу аренд. Загрузка парка учитывает только прокатную технику.
    const contracts = (live.data ?? []).filter(r => r.status === "active" && r.scooterId != null).length;
    out["rent.active"] = {
      value: contracts, display: count(contracts),
      caption: "активных договоров",
      raw: { outside: Math.max(0, contracts - dash.activeRentalsCount) },
      tone: "neutral",
    };
    out["rent.income_today"] = {
      value: dash.todayIncoming,
      display: money(dash.todayIncoming),
      caption:
        dash.todayIncomingCount > 0
          ? `${dash.todayIncomingCount} возврата или продления`
          : "сегодня никто не возвращает",
      tone: dash.todayIncoming > 0 ? "good" : "neutral",
    };
    out["rent.overdue"] = {
      value: dash.overdueCount,
      display: count(dash.overdueCount),
      caption: dash.overdueCount > 0 ? "требуют звонка" : "просрочек нет",
      extra: dash.overdueSum > 0 ? `долг ${money(dash.overdueSum)}` : undefined,
      tone: dash.overdueCount > 0 ? "bad" : "good",
      raw: { debt: dash.overdueSum },
    };

    // Выручка с аренды за период — те же правила, что в блоке «Выручка».
    {
      const r = rangeFor("rent.revenue");
      const payments = paymentsQ.data ?? [];
      let sum = 0;
      const receipts = new Set<string | number>();
      for (const p of payments) {
        if (p.rentalId == null || excludedRentals.has(p.rentalId)) continue;
        if (!revenuePayment(p, r.from.getTime(), r.to.getTime() + 1)) continue;
        sum += rentalIncomeAmount(p);
        receipts.add(p.debtorReceiptId ?? p.id);
      }
      const n = receipts.size;
      out["rent.revenue"] = {
        value: sum,
        display: money(sum),
        caption: `${r.label} · ${n} платежей`,
        tone: sum > 0 ? "good" : "neutral",
      };
    }

    // 1, 7 и 30 дней — скользящие окна. План по-прежнему относится к периоду плитки.
    const counts = (id: string, times: number[]) => {
      const r = rangeFor(id);
      const n = times.filter(t => t >= r.from.getTime() && t <= r.to.getTime()).length;
      const recent = recentCounts(times, now);
      const periods = recent.map((value, i) => ({
        label: ["Сегодня", "7 дней", "30 дней"][i]!, value,
        primary: (i === 0 && periodOf(id) === "today") || (i === 1 && periodOf(id) === "week"),
      }));
      out[id] = { value: n, display: count(n), caption: r.label, periods };
    };
    if (live.isSuccess && archive.isSuccess) {
      const events = rentalEvents(live.data, archive.data);
      counts("rent.new_clients", events.first);
      counts("rent.new_rentals", events.started);
      counts("rent.returns", events.returned);
    }

    // Срочный выкуп проходит в продажах, аренда с выкупом — по подписанным договорам.
    const stats = dealPeriods(salesQ.data?.items ?? [], buyoutQ.data?.items ?? [], now);
    if (salesQ.isSuccess) {
      out["sales.urgent"] = {
        value: stats.month, display: count(stats.month), caption: "за месяц",
        periods: [
          { label: "С пн", value: stats.week, primary: false },
          { label: "Месяц", value: stats.month, primary: true },
        ],
      };
      if (stats.profit != null) out["sales.urgent_profit"] = {
        value: stats.profit, display: money(stats.profit), caption: "за месяц", raw: { sold: stats.sold },
        tone: stats.profit < 0 ? "bad" : stats.profit > 0 ? "good" : "neutral",
      };
    }
    if (buyoutQ.isSuccess) out["buyout.new"] = {
      value: stats.signed, display: count(stats.signed), caption: "новых за месяц",
    };

    /* ---- Продажи ---- */
    {
      for (const id of ["sales.count", "sales.revenue", "sales.profit"]) {
        const r = rangeFor(id);
        const stats = soldStats(salesQ.data?.items ?? [], r.from.getTime(), r.to.getTime());
        const value = id === "sales.profit" ? stats.profit : id === "sales.count" ? stats.count : stats.total;
        if (value == null) continue;
        out[id] = { value, display: METRIC_BY_ID.get(id)!.format(value), caption: r.label,
          tone: value < 0 ? "bad" : value > 0 ? "good" : "neutral" };
      }
    }

    /* ---- Ремонты ---- */
    {
      const r = rangeFor("service.jobs");
      const jobs = repairsQ.data ?? [];
      const done = jobs.filter((j) => {
        if (j.status !== "completed" || !j.completedAt) return false;
        const t = new Date(j.completedAt).getTime();
        return t >= r.from.getTime() && t <= r.to.getTime();
      });
      const active = jobs.filter((j) => j.status !== "completed").length;
      out["service.jobs"] = {
        value: done.length,
        display: count(done.length),
        caption: `закрыто ${r.label}`,
        extra: active > 0 ? `в работе сейчас: ${active}` : undefined,
        tone: "neutral",
      };
      // Сторонние ремонты (06.09): считаем по заказ-нарядам, отменённые
      // в статистику не берём. Принятые — по дате приёма, как в самом блоке.
      // 2.0.2: выручка — принятые деньги по дате оплаты (аванс — в день
      // аванса), прибыль — по ремонтам, оплаченным полностью в периоде.
      const allOrders = serviceQ.data ?? [];
      const rc = rangeFor("service.count");
      const mc = serviceMoney(allOrders, rc.from, rc.to);
      out["service.count"] = {
        value: mc.accepted,
        display: count(mc.accepted),
        caption: `принято ${rc.label}`,
        extra: mc.waitingOrders > 0 ? `ждут оплату: ${mc.waitingOrders}` : undefined,
        tone: "neutral",
        raw: {
          unpaid: mc.waitingOrders,
          unpaidSum: mc.waiting,
        },
      };

      const rr = rangeFor("service.revenue");
      const mr = serviceMoney(allOrders, rr.from, rr.to);
      out["service.revenue"] = {
        value: mr.revenue,
        display: money(mr.revenue),
        caption: `${rr.label} · принятые оплаты`,
        extra: mr.waiting > 0 ? `ждём ещё ${money(mr.waiting)}` : undefined,
        tone: mr.revenue > 0 ? "good" : "neutral",
      };

      const rp = rangeFor("service.profit");
      const mp = serviceMoney(allOrders, rp.from, rp.to);
      out["service.profit"] = {
        value: mp.profit,
        display: money(mp.profit),
        caption: `${rp.label} · по оплаченным ремонтам`,
        tone: mp.profit > 0 ? "good" : "neutral",
      };
    }

    /* ---- Выкуп ---- */
    {
      const deals = buyoutQ.data?.items ?? [];
      const active = deals.filter((d) => d.status === "active");
      const overdue = active.filter((d) => d.progress.overdueCount > 0);
      out["buyout.active"] = {
        value: active.length,
        display: count(active.length),
        caption: "выплачиваются сейчас",
        extra:
          active.length > 0
            ? `остаток ${money(active.reduce((s, d) => s + d.progress.left, 0))}`
            : undefined,
        tone: "neutral",
      };
      out["buyout.overdue"] = {
        value: overdue.length,
        display: count(overdue.length),
        caption: overdue.length > 0 ? "надо звонить" : "все платят вовремя",
        extra:
          overdue.length > 0
            ? `просрочено ${money(overdue.reduce((s, d) => s + d.progress.overdueAmount, 0))}`
            : undefined,
        tone: overdue.length > 0 ? "bad" : "good",
        raw: { amount: overdue.reduce((s, d) => s + d.progress.overdueAmount, 0) },
      };
      const r = rangeFor("buyout.collected");
      const paid = buyoutReceipts(receiptsQ.data?.items ?? [], r.from.getTime(), r.to.getTime());
      out["buyout.collected"] = {
        value: paid.total, display: money(paid.total), caption: r.label,
        raw: { count: paid.count, ...(paid.money == null ? {} : { money: paid.money, deposit: paid.deposit! }) },
      };
    }

    // Не выдаём временные нули за факт при загрузке или недоступном источнике.
    for (const id of Object.keys(out)) {
      if ((id.startsWith("sales.") && !salesQ.isSuccess)
        || (id.startsWith("buyout.") && !(id === "buyout.collected" ? receiptsQ : buyoutQ).isSuccess)
        || (id.startsWith("service.") && !(id === "service.jobs" ? repairsQ : serviceQ).isSuccess)
        || (id.startsWith("rent.") && (!live.isSuccess || !models.isSuccess || !scooters.isSuccess))
        || (id === "rent.overdue" && !debts.isSuccess)
        || (id === "rent.revenue" && (!paymentsQ.isSuccess || !archive.isSuccess))
        || (METRIC_BY_ID.get(id)?.periodic && periodOf(id) === "billing" && !anchors.isSuccess)) delete out[id];
    }

    // Нет права — нет значения: обзор, советы и сводка плана его не увидят.
    for (const id of Object.keys(out)) {
      if (!allowed(id)) delete out[id];
    }
    return out;
  }, [
    allowed,
    dash, debts.isSuccess,
    paymentsQ.data, paymentsQ.isSuccess, repairsQ.data, repairsQ.isSuccess, serviceQ.data, serviceQ.isSuccess,
    salesQ.isSuccess, buyoutQ.isSuccess, salesQ.data, buyoutQ.data, receiptsQ.data, receiptsQ.isSuccess,
    scooters.isSuccess, models.isSuccess, anchors.data, anchors.isSuccess,
    live.data, live.isSuccess, archive.data, archive.isSuccess, excludedRentals, periodOf, minute,
  ]);
  return { values, refresh, failed: failed.length > 0, pending: sources.some(q => q.isPending && (q !== anchors || needsBilling)) };
}
