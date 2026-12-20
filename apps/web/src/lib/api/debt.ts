/**
 * v0.3.8 — учёт долгов аренды.
 *
 * Долг в системе раскладывается на три плашки:
 *  • просрочка   — derived: 1.5 × rate × overdueDays на момент now()
 *  • ущерб       — damage_reports.debt (источник правды — таблица)
 *  • ручной долг — debt_entries (manual_charge − manual_forgive)
 *
 * Этот хук агрегирует всё в одном объекте + отдаёт ленту событий
 * для таба «История долгов».
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type DebtKind =
  | "manual_charge"
  | "manual_forgive"
  | "overdue_forgive" // legacy: списание «всей просрочки» одним числом
  | "overdue_payment" // legacy: оплата просрочки одним числом
  // v0.4.3: разделённый учёт «дни» vs «штраф 50%»
  | "overdue_days_forgive"
  | "overdue_fine_forgive"
  | "overdue_days_payment"
  | "overdue_fine_payment"
  // Пункт 9: при выкупе просроченных дней их штраф фиксируется отдельным
  // начислением (иначе сдвиг endPlanned «прощал» его без оплаты).
  | "overdue_fine_carry";

export type DebtEntry = {
  id: number;
  rentalId: number;
  kind: DebtKind;
  amount: number;
  comment: string | null;
  createdByUserId: number | null;
  createdByName: string | null;
  createdAt: string;
};

export type DebtSummary = {
  pendingRent?: number;
  extensionReview?: {id:number;amount:number;createdAt:string}[];
  pendingSwap?: number;
  fineDetail?: {
    end: string; days: number; daily: number; perDay: number; charge: number;
    dayCredit?: number; current: number; carried: number; fine: number; daysCharge: number; total: number;
    history: Array<{
      id: number; recorded: string; from?: string; to?: string;
      days?: number; perDay?: number; charge: number; balance: number;
    }>;
  };
  /** Дней просрочки на момент запроса. 0 если не просрочена. */
  overdueDays: number;
  /** Дневная ставка аренды (для подсказок UI). */
  overdueRate: number;
  /** v0.4.3: начисление по «неоплаченным дням» = rate × overdueDays. */
  overdueDaysCharge: number;
  /** v0.4.3: штраф 50% × дни = round(rate*0.5) × overdueDays. */
  overdueFineCharge: number;
  /** v0.4.3: остаток по «дням» (charge - days_forgive - days_payment). */
  overdueDaysBalance: number;
  /** v0.4.3: остаток по «штрафу». */
  overdueFineBalance: number;
  /** Полное начисление просрочки (= daysCharge + fineCharge). */
  overdueCharge: number;
  /** Сколько уже простили из просрочки (всего, по обоим компонентам). */
  overdueForgiven: number;
  /** Сколько уже оплачено в счёт просрочки. */
  overduePaid: number;
  /** Текущий остаток просрочки (= daysBalance + fineBalance). */
  overdueBalance: number;
  /** Остаток ручного долга (charge - forgive). */
  manualBalance: number;
  /** Остаток долга по ущербу (Σ damage_reports.debt). */
  damageBalance: number;
  /** v0.8.0: неоплаченный остаток паркинга. */
  parkingBalance?: number;
  /** Итого: pendingRent + pendingSwap + overdueBalance + manualBalance + damageBalance + parkingBalance. */
  total: number;
  /** Лента событий долга (последние сверху). */
  events: DebtEntry[];
  /** Снимок damage_reports для таба «История» (без items). */
  damageReports: {
    id: number;
    total: number;
    depositCovered: number;
    clientAgreement: "pending" | "agreed" | "disputed";
    createdAt: string;
  }[];
  /**
   * v0.4.6: все платежи по аренде. UI показывает paid=true как события
   * «Оплата» в Истории долгов. Не paid (плановые) — игнорируем в ленте,
   * они и так отдельно в табе «Платежи»/баннерах.
   */
  payments: {
    id: number;
    type:
      | "rent"
      | "deposit"
      | "fine"
      | "damage"
      | "refund"
      | "swap_fee"
      | "equipment_fee"
      | "parking"
      | "deposit_forfeit"
      | "debtor";
    amount: number;
    paid: boolean;
    paidAt: string | null;
    method: "cash" | "card" | "transfer" | "deposit";
    rollbackSnapshot?: { kind?: string; extraDays?: number; endPlannedAt?: string } | null;
    damageReportId: number | null;
    createdAt: string;
    note: string | null;
  }[];
};

/**
 * Доля ручного долга (manualBalance), относящаяся к ЭКИПИРОВКЕ — для
 * подписи «За экипировку» вместо обезличенного «Ручное начисление».
 *
 * Экипировочная доплата вешается как debt_entry(kind='manual_charge') с
 * комментарием «Изменение экипировки (N дн × M ₽)» (см. equipment-change на
 * бэке). Отделяем её от прочих ручных начислений по комментарию и
 * пропорционально учитываем погашения/прощения (manual_forgive, в т.ч.
 * manual_payment): equip = manualBalance × Σэкип-начислений / Σвсех-ручных.
 */
const EQUIP_DEBT_COMMENT_RE = /экипировк/i;
export function equipmentDebtPortion(
  summary:
    | (Pick<DebtSummary, "manualBalance"> & { events: Pick<DebtEntry, "kind" | "amount" | "comment">[] })
    | undefined
    | null,
): number {
  if (!summary || summary.manualBalance <= 0) return 0;
  const charges = summary.events.filter((e) => e.kind === "manual_charge");
  const manualCharged = charges.reduce((s, e) => s + e.amount, 0);
  if (manualCharged <= 0) return 0;
  const equipCharged = charges
    .filter((e) => EQUIP_DEBT_COMMENT_RE.test(e.comment ?? ""))
    .reduce((s, e) => s + e.amount, 0);
  if (equipCharged <= 0) return 0;
  return Math.min(
    summary.manualBalance,
    Math.round((summary.manualBalance * equipCharged) / manualCharged),
  );
}

export const debtKeys = {
  all: ["rental-debt"] as const,
  one: (rentalId: number) => [...debtKeys.all, rentalId] as const,
  aggregate: ["debt-aggregate"] as const,
};

/**
 * v0.4.51: агрегированный долг по всем live-арендам в одном запросе.
 *
 * Используется в clientStore.computeStats и useDashboardMetrics —
 * раньше эти места считали просрочку с нуля по формуле «1.5×rate×days»
 * без учёта debt_entries (forgive/payment) → KPI «С долгом» и
 * OverdueTable показывали устаревшие суммы после оплаты или forgive.
 */
export type AggregateDebtItem = {
  rentalId: number;
  clientId: number;
  status: string;
  overdueDays: number;
  overdueDaysCharge: number;
  overdueDaysBalance: number;
  overdueFineCharge: number;
  overdueFineBalance: number;
  overdueBalance: number;
  damageBalance: number;
  manualBalance: number;
  pendingRent: number;
  pendingSwap?: number;
  /** v0.8.0: неоплаченный остаток паркинга по аренде. */
  parkingBalance?: number;
  totalDebt: number;
};

export function useDebtAggregate() {
  return useQuery({
    queryKey: debtKeys.aggregate,
    queryFn: () =>
      api
        .get<{ items: AggregateDebtItem[] }>("/api/rentals/debt-aggregate")
        .then((r) => r.items),
    staleTime: 30_000, // 30 секунд — балансировать частоту обновлений и нагрузку
  });
}

export function useRentalDebt(rentalId: number | null | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: debtKeys.one(rentalId ?? 0),
    queryFn: async () => {
      const res = await api.get<DebtSummary>(`/api/rentals/${rentalId}/debt`);
      // v0.4.24: API может авто-нормализовать статус (problem→active
      // когда долг 0). Перезапросим список аренд чтобы карточка увидела
      // новый статус сразу.
      qc.invalidateQueries({ queryKey: ["rentals"] });
      qc.invalidateQueries({ queryKey: ["rentals-archived"] });
      // v0.4.51: агрегат долгов тоже обновляем — он обслуживает дашборд
      // и список клиентов «С долгом».
      qc.invalidateQueries({ queryKey: ["debt-aggregate"] });
      return res;
    },
    enabled: rentalId != null && rentalId > 0,
  });
}

export function useChargeManualDebt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      rentalId: number;
      amount: number;
      comment: string;
    }) =>
      api.post<DebtEntry>(`/api/rentals/${args.rentalId}/debt/manual`, {
        amount: args.amount,
        comment: args.comment,
      }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: debtKeys.one(vars.rentalId) });
      qc.invalidateQueries({ queryKey: ["activity"] });
      qc.invalidateQueries({ queryKey: debtKeys.aggregate });
      qc.invalidateQueries({ queryKey: ["debtors"] });
    },
  });
}

/**
 * Удержать сумму из ЗАЛОГА (rental.deposit) в доход — «списать залог» за
 * провинность/повреждение/любую причину с комментарием. Сервер уменьшает залог,
 * фиксирует сумму как выручку (deposit_forfeit), пишет в хронологию + создаёт
 * заметку (видно «за что»).
 */
export function useWithholdDeposit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { rentalId: number; amount: number; comment: string }) =>
      api.post<{ ok: true; deposit: number; withheld: number }>(
        `/api/rentals/${args.rentalId}/deposit/withhold`,
        { amount: args.amount, comment: args.comment },
      ),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: debtKeys.one(vars.rentalId) });
      qc.invalidateQueries({ queryKey: debtKeys.aggregate });
      qc.invalidateQueries({ queryKey: ["debtors"] });
      qc.invalidateQueries({ queryKey: ["rentals"] });
      qc.invalidateQueries({ queryKey: ["rentals-archived"] });
      qc.invalidateQueries({ queryKey: ["payments"] });
      qc.invalidateQueries({ queryKey: ["revenue"] });
      qc.invalidateQueries({ queryKey: ["clients"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
      qc.invalidateQueries({ queryKey: ["stickers"] });
    },
  });
}

/**
 * v0.4.3: списание просрочки с выбором что списать.
 *  • target='all'  — и неоплаченные дни, и штраф 50%
 *  • target='fine' — только штраф (дни остаются)
 *  • target не указан — обратная совместимость = 'all'
 */
export function useForgiveOverdue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      rentalId: number;
      comment?: string;
      target?: "all" | "fine" | "days";
      /** v0.4.55: при target='days' прощается ровно N дней (а не всё). */
      daysCount?: number;
    }) =>
      api.post<{
        amount: number;
        mode: "all" | "fine" | "days";
        daysShift?: number;
        newStatus?: string | null;
      }>(`/api/rentals/${args.rentalId}/debt/forgive-overdue`, {
        comment: args.comment ?? "",
        target: args.target ?? "all",
        daysCount: args.daysCount,
      }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: debtKeys.one(vars.rentalId) });
      qc.invalidateQueries({ queryKey: ["activity"] });
      qc.invalidateQueries({ queryKey: debtKeys.aggregate });
      qc.invalidateQueries({ queryKey: ["debtors"] });
      // v0.4.55: forgive теперь сдвигает endPlannedAt и status —
      // инвалидируем список аренд и клиентов чтобы UI подтянул новые
      // даты/статусы.
      qc.invalidateQueries({ queryKey: ["rentals"] });
      qc.invalidateQueries({ queryKey: ["clients"] });
    },
  });
}

export function useDeleteDebtEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { rentalId: number; entryId: number }) =>
      api.delete<{ ok: true }>(
        `/api/rentals/${args.rentalId}/debt/${args.entryId}`,
      ),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: debtKeys.one(vars.rentalId) });
    },
  });
}
