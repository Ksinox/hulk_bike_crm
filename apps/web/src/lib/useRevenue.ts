import { moscowDay } from "@/lib/moscowDay";
/**
 * v0.4.10 — единая точка правды для выручки.
 *
 * Раньше выручка считалась дважды: в useDashboardMetrics и в Rentals
 * KPI. Логика и период (currentBillingPeriod 15→14) совпадали по
 * замыслу, но при любом расхождении в фильтрах две страницы могли
 * показать разные суммы. Теперь обе берут результат отсюда — что
 * автоматически синхронизирует цифры.
 *
 * scope:
 *  • 'all' — общая выручка по всем источникам (rent + damage + fine
 *    + swap_fee + потенциально продажи/ремонты/рассрочки в будущем).
 *    Это то что показываем на ДАШБОРДЕ.
 *  • 'rentals' — только выручка по аренде и связанным санкциям
 *    (rent + fine + damage по актам). Используем на ВКЛАДКЕ АРЕНДЫ.
 *
 * Сейчас фактически 'all' === 'rentals', потому что других модулей
 * с платежами в системе нет. Когда появятся продажи/ремонты для
 * сторонних — у 'all' добавится их выборка, а 'rentals' останется
 * как есть. Точка расширения здесь, не в местах вызова.
 */
import { useMemo } from "react";
import { useApiPayments, type ApiPayment } from "@/lib/api/payments";
import { useBillingPeriodAnchors } from "@/lib/api/billing-period";
import { partnerCutOf, usePartnerInfo } from "@/lib/partner";
import {
  currentBillingPeriod,
  type BillingPeriod,
} from "@/lib/billingPeriod";

export type RevenueScope = "all" | "rentals";

export type RevenueResult = {
  /** Сумма ₽ за текущий расчётный период (за вычетом доли инвестора). */
  total: number;
  /** Сколько платежей попало в выборку. */
  count: number;
  /** Период за который посчитано. */
  period: BillingPeriod;
  /** Платежи по дням периода — для спарклайн-графика. */
  byDay: { date: string; sum: number }[];
  /** Пункт 11: удержанная доля инвестора (партнёрская техника), ₽. */
  partnerCut: number;
  /** Правки 2.0, п.12: выручка партнёрской техники до вычета доли. */
  partnerGross: number;
  /** Наша доля партнёрской выручки. */
  partnerOurs: number;
  /** Выручка нашей собственной техники. */
  ownTotal: number;
};

/**
 * Учитываем платёж в выручке если он:
 *  • paid=true и paidAt задан;
 *  • тип НЕ deposit (залог возвратный) и НЕ refund (это вывод);
 *  • paidAt попадает в период [start, end).
 */
export function revenuePayment(p: ApiPayment, start: number, endExclusive: number): boolean {
  if (!p.paid) return false;
  if (!p.paidAt) return false;
  if (p.excludedFromRevenue) return false; // пункт 2: аренда удалена
  if (p.type === "deposit" || p.type === "refund") return false;
  // v0.4.34: исключаем method='deposit' — оплата за счёт залога/депозита
  // клиента, не должна попадать в выручку повторно. ИСКЛЮЧЕНИЕ:
  // deposit_forfeit — удержанный в счёт ущерба залог = доход.
  if (p.method === "deposit" && p.type !== "deposit_forfeit") return false;
  const t = new Date(p.paidAt).getTime();
  return t >= start && t < endExclusive;
}

/**
 * Хук — выручка за текущий расчётный период.
 *
 * Период берётся из @/lib/billingPeriod (по умолчанию 15→14, можно
 * переопределить через настройки приложения, см. Settings).
 */
export function useBillingPeriodRevenue(
  scope: RevenueScope = "all",
  now: Date = new Date(),
): RevenueResult {
  const { data: payments } = useApiPayments();
  // Пункт 11: выручка партнёрской техники учитывается за вычетом доли
  // инвестора (расчёт выплат — в разделе «Партнёрка»).
  const { shareByRental, excludedRentals } = usePartnerInfo();
  // Подписываемся на якоря расчётного периода. currentBillingPeriod()
  // читает модульный глобал, который заполняется асинхронно с сервера
  // (setBillingPeriodAnchors на onSuccess). Без этой подписки плашка
  // выручки на первом кадре рендерилась бы со стале-фолбэком (день 15)
  // и не перерисовывалась бы после загрузки настоящего якоря — отсюда
  // расхождение подписи/окна периода. Подписка форсит ре-рендер.
  const anchorsQ = useBillingPeriodAnchors();
  const period = useMemo(
    () => currentBillingPeriod(now),
    // anchorsQ.data в зависимостях: пересчитать период, когда якоря
    // догрузятся (currentBillingPeriod к этому моменту уже видит их).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [now, anchorsQ.data],
  );

  return useMemo(() => {
    const list = payments ?? [];
    // Базовый фильтр — общий для обоих scope.
    const inPeriod = list.filter((p) => revenuePayment(p, period.start.getTime(), period.end.getTime()));
    // Сейчас 'all' и 'rentals' дают одно и то же — все наши платежи
    // привязаны к арендам. Когда появятся другие модули, добавим
    // отдельный источник для 'all' и оставим 'rentals' как фильтр
    // только связанных с rentalId.
    const scoped =
      scope === "rentals"
        ? inPeriod.filter((p) => p.rentalId != null)
        : inPeriod;
    /**
     * Правка 31.08 (заказчик): выручка — это ТОЛЬКО наша техника.
     * Любые операции по партнёрскому электротранспорту (аренда, продление,
     * просрочка, штрафы, ущерб) из выручки исключаются целиком, а не
     * учитываются за вычетом доли инвестора, как было раньше. Деньги
     * инвестора живут в разделе «Партнёрка», а «Выручка» на дашборде
     * отвечает на вопрос «сколько заработали МЫ».
     */
    const filtered = scoped.filter(
      (p) => p.rentalId == null || !excludedRentals.has(p.rentalId),
    );
    /** Отфильтрованные партнёрские операции — для подписи «сколько скрыто». */
    const partnerExcluded = scoped.length - filtered.length;
    let total = 0;
    let partnerCut = 0;
    // Правки 2.0, п.12: раздельный учёт — где наша техника, где
    // партнёрская. partnerGross — вся выручка партнёрских единиц,
    // partnerOurs — что из неё осталось нам, partnerCut — доля инвестора.
    let partnerGross = 0;
    let ownTotal = 0;
    const byDayMap = new Map<string, number>();
    // В filtered партнёрских операций уже нет — считаем прямо по сумме.
    for (const p of filtered) {
      total += p.amount;
      ownTotal += p.amount;
      if (p.paidAt) {
        const day = moscowDay(p.paidAt);
        byDayMap.set(day, (byDayMap.get(day) ?? 0) + p.amount);
      }
    }
    // Партнёрская выручка считается ОТДЕЛЬНО (для раздела «Партнёрка» и
    // подписи), в общий total она больше не входит ни в каком виде.
    for (const p of scoped) {
      if (p.rentalId == null || !shareByRental.has(p.rentalId)) continue;
      const cut = partnerCutOf(p, shareByRental);
      partnerCut += cut;
      partnerGross += p.amount;
    }
    const byDay = Array.from(byDayMap.entries())
      .map(([date, sum]) => ({ date, sum }))
      .sort((a, b) => a.date.localeCompare(b.date));
    return {
      total,
      count: new Set(filtered.map(p=>p.buyoutReceiptId??p.debtorReceiptId??p.id)).size,
      /** Сколько операций по электротранспорту не показано в выручке. */
      partnerExcluded,
      period,
      byDay,
      partnerCut,
      /** Вся выручка партнёрской техники (до вычета доли инвестора). */
      partnerGross,
      /** Наша доля партнёрской выручки (partnerGross − partnerCut). */
      partnerOurs: partnerGross - partnerCut,
      /** Выручка нашей собственной техники. */
      ownTotal,
    };
  }, [payments, period, scope, shareByRental, excludedRentals]);
}
