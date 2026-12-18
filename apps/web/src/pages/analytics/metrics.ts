import { useCallback, useMemo } from "react";
import { usePerms, type PermissionKey } from "@/lib/permissions";
import { useApiClients } from "@/lib/api/clients";
import { useApiPayments } from "@/lib/api/payments";
import { useRepairJobs } from "@/lib/api/repair-jobs";
import { useServiceOrders } from "@/lib/api/service-orders";
import { serviceMoney } from "@/lib/serviceMoney";
import { dealPeriods, recentCounts } from "./dealPeriods";
import { useSaleDeals } from "@/lib/api/sales";
import { useBuyoutDeals } from "@/lib/api/buyout";
import { usePartnerInfo } from "@/lib/partner";
import { useRentals } from "@/pages/rentals/rentalsStore";
import { currentBillingPeriod } from "@/lib/billingPeriod";
import { useArchivedRentals } from "@/pages/rentals/rentalsStore";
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
    about: "Сколько аренд идёт прямо сейчас. План — например 50.",
    planable: true,
    format: count,
  },
  {
    id: "rent.income_today",
    group: "rent",
    title: "Поступит сегодня",
    about: "Сколько ждём от тех, кто сегодня возвращает или продлевает.",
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
    about: "Деньги, поступившие за период по арендам (без электро и доли инвестора).",
    planable: true,
    periodic: true,
    defaultPeriod: "week",
    format: money,
  },
  {
    id: "rent.new_clients",
    group: "rent",
    title: "Новые клиенты",
    about: "Сколько клиентов завели за период.",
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
    about: "По ремонтам, оплаченным полностью в периоде: к оплате минус закуп запчастей.",
    perm: "data.repairProfit",
    planable: true,
    periodic: true,
    defaultPeriod: "month",
    format: money,
  },

  /* ---------------- Выкуп ---------------- */
  {
    id: "buyout.new", group: "buyout", title: "Аренда с выкупом",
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
    about: "Сколько внесли по графикам выкупа за период.",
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
  const end = new Date(now);
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (period === "today") {
    return { from: startOfDay(now), to: end, label: "сегодня" };
  }
  if (period === "week") {
    const from = startOfDay(new Date(now.getTime() - 6 * 86_400_000));
    return { from, to: end, label: "за 7 дней" };
  }
  if (period === "month") {
    return {
      from: new Date(now.getFullYear(), now.getMonth(), 1),
      to: end,
      label: now.toLocaleDateString("ru-RU", { month: "long" }),
    };
  }
  if (period === "billing") {
    const bp = currentBillingPeriod(now);
    return { from: bp.start, to: end, label: bp.label };
  }
  return {
    from: new Date(now.getFullYear(), 0, 1),
    to: end,
    label: `${now.getFullYear()} год`,
  };
}

/** «DD.MM.YYYY» → Date. */
function parseRu(d: string | null | undefined): Date | null {
  if (!d) return null;
  const [dd, mm, yy] = d.split(".").map(Number);
  if (!dd || !mm || !yy) return null;
  return new Date(yy, mm - 1, dd);
}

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
  const clientsQ = useApiClients();
  const paymentsQ = useApiPayments();
  const repairsQ = useRepairJobs({ status: "all" });
  const serviceQ = useServiceOrders();
  const salesQ = useSaleDeals();
  const buyoutQ = useBuyoutDeals();
  const rentals = useRentals();
  const archived = useArchivedRentals();
  const { excludedRentals } = usePartnerInfo();

  return useMemo(() => {
    const out: Record<string, MetricValue> = {};
    const rangeFor = (id: string) => periodRange(periodOf(id));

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
        idle: Math.max(0, dash.rentableFleet - dash.activePetrolCount),
      },
    };
    out["rent.active"] = {
      value: dash.activeRentalsCount,
      display: count(dash.activeRentalsCount),
      caption: "идут прямо сейчас",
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
      let n = 0;
      for (const p of payments) {
        if (!p.paid || !p.paidAt) continue;
        if (p.excludedFromRevenue) continue;
        if (p.type === "deposit" || p.type === "refund") continue;
        if (p.method === "deposit" && p.type !== "deposit_forfeit") continue;
        if (p.rentalId != null && excludedRentals.has(p.rentalId)) continue;
        const t = new Date(p.paidAt).getTime();
        if (t < r.from.getTime() || t > r.to.getTime()) continue;
        sum += p.amount ?? 0;
        n++;
      }
      out["rent.revenue"] = {
        value: sum,
        display: money(sum),
        caption: `${r.label} · ${n} платежей`,
        tone: sum > 0 ? "good" : "neutral",
      };
    }

    // 1, 7 и 30 дней — скользящие окна. План по-прежнему относится к периоду плитки.
    const now = new Date();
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
    if (clientsQ.isSuccess) counts("rent.new_clients",
      clientsQ.data.flatMap(c => c.addedOn ? [Date.parse(c.addedOn)] : []));
    const completed = new Map<number, number>();
    for (const rent of [...archived, ...rentals]) {
      if (rent.status !== "completed" || rent.archivedBy) continue;
      const end = parseRu(rent.endActual);
      if (end) completed.set(rent.id, end.getTime());
    }
    counts("rent.returns", [...completed.values()]);

    // Срочный выкуп проходит в продажах, аренда с выкупом — по подписанным договорам.
    const stats = dealPeriods(salesQ.data?.items ?? [], buyoutQ.data?.items ?? [], now);
    if (salesQ.isSuccess) {
      out["sales.urgent"] = {
        value: stats.month, display: count(stats.month), caption: "за месяц",
        periods: [
          { label: "Неделя", value: stats.week, primary: false },
          { label: "Месяц", value: stats.month, primary: true },
        ],
      };
      if (stats.profit != null) out["sales.urgent_profit"] = {
        value: stats.profit, display: money(stats.profit), caption: "за месяц",
        tone: stats.profit < 0 ? "bad" : stats.profit > 0 ? "good" : "neutral",
      };
    }
    if (buyoutQ.isSuccess) out["buyout.new"] = {
      value: stats.signed, display: count(stats.signed), caption: "новых за месяц",
    };

    /* ---- Продажи ---- */
    {
      const deals = (salesQ.data?.items ?? []).filter((d) => d.status === "signed");
      const pick = (id: string) => {
        const r = rangeFor(id);
        return deals.filter((d) => {
          const when = d.soldAt ?? d.createdAt;
          const t = when ? new Date(when).getTime() : 0;
          return t >= r.from.getTime() && t <= r.to.getTime();
        });
      };
      const cntDeals = pick("sales.count");
      out["sales.count"] = {
        value: cntDeals.length,
        display: count(cntDeals.length),
        caption: rangeFor("sales.count").label,
        tone: cntDeals.length > 0 ? "good" : "neutral",
      };
      const revDeals = pick("sales.revenue");
      const revenue = revDeals.reduce((s, d) => s + (d.price ?? 0), 0);
      out["sales.revenue"] = {
        value: revenue,
        display: money(revenue),
        caption: `${rangeFor("sales.revenue").label} · ${revDeals.length} сделок`,
        tone: revenue > 0 ? "good" : "neutral",
      };
      const profDeals = pick("sales.profit");
      const profit = profDeals.reduce(
        (s, d) => s + ((d.price ?? 0) - (d.purchasePrice ?? 0)),
        0,
      );
      out["sales.profit"] = {
        value: profit,
        display: money(profit),
        caption: rangeFor("sales.profit").label,
        tone: profit > 0 ? "good" : "neutral",
      };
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
      // Считаем по закрытым строкам графика: дата закрытия = дата платежа.
      let collected = 0;
      for (const d of deals) {
        for (const row of d.schedule ?? []) {
          if (!row.paidAt) continue;
          const t = new Date(row.paidAt).getTime();
          if (t >= r.from.getTime() && t <= r.to.getTime()) {
            collected += row.paidAmount ?? 0;
          }
        }
      }
      out["buyout.collected"] = {
        value: collected,
        display: money(collected),
        caption: r.label,
        tone: collected > 0 ? "good" : "neutral",
      };
    }

    // Нет права — нет значения: обзор, советы и сводка плана его не увидят.
    for (const id of Object.keys(out)) {
      if (!allowed(id)) delete out[id];
    }
    return out;
  }, [
    allowed,
    dash,
    clientsQ.data,
    clientsQ.isSuccess,
    paymentsQ.data,
    repairsQ.data,
    salesQ.isSuccess,
    buyoutQ.isSuccess,
    salesQ.data,
    buyoutQ.data,
    rentals,
    archived,
    excludedRentals,
    periodOf,
  ]);
}
