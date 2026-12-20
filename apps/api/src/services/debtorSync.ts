/**
 * Авто-ингест должников (v0.6, переработано в партии 23.10).
 *
 * Раньше было «одно дело на аренду», куда сваливались и просрочка, и ущерб.
 * Дело закрывалось по аренде — ущерб оставался висеть только на дашборде,
 * закрыть его было негде; а штраф за просрочку аренды попадал в дело ущерба.
 * Теперь два независимых вида дел:
 *
 *  1. Ущерб — одно дело на АКТ о повреждениях (damageReportId), по любой
 *     аренде, в том числе завершённой и ушедшей в архив. Заводится сразу при
 *     акте (этап «ждём оплату до …» = срок из акта). Сумма — из акта
 *     (см. debtorFinance), закрывается само, когда акт оплачен полностью.
 *     Старые дела типа «ущерб» без ссылки на акт — привязываются к акту
 *     своей аренды.
 *  2. Долг за аренду — только когда аренду ЗАКРЫЛИ с долгом (ручной долг,
 *     паркинг, неоплаченная аренда). Пока аренда идёт — долг живёт в её
 *     карточке. Ущерб сюда не входит.
 *
 * Идемпотентно: вызывается на каждом GET раздела «Должники» и после акта.
 * Закрытые дела не открываем при очередной сверке. Исключения — отмена
 * погашения долга или изменение суммы оплаченного акта.
 */
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  activityLog,
  damageReports,
  debtors,
  debtorPayments,
  debtorStageEvents,
  payments,
  rentals,
} from "../db/schema.js";
import { isClosed, type Stage } from "./debtorStages.js";
import { reconcileCaseHistory, rentOutstanding } from "./debtorLedger.js";
import {
  DAMAGE_PAID_REASON,
  loadCaseFinance,
  mskTodayYmd,
} from "./debtorFinance.js";


export type DebtorSyncResult = {
  created: number;
  updated: number;
  closed: number;
};

const pad4 = (n: number) => String(n).padStart(4, "0");

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Тот же порядок блокировок, что при ручном создании дела: нумерация → аренда → акт.
export function withCaseLock<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(721004)`);
    return work(tx);
  });
}

async function closeCase(
  db: Tx,
  c: { id: number; stage: string },
  reason: string,
  eventReason: string,
): Promise<void> {
  await db
    .update(debtors)
    .set({
      stage: "closed_paid",
      clientStatus: "closed",
      stageEnteredAt: sql`now()`,
      closedAt: sql`now()`,
      closedReason: reason,
      updatedAt: sql`now()`,
    })
    .where(eq(debtors.id, c.id));
  await db.insert(debtorStageEvents).values({
    debtorId: c.id,
    fromStage: c.stage as Stage,
    toStage: "closed_paid",
    reason: eventReason,
  });
}

export function syncRentalDebtorCases(): Promise<DebtorSyncResult> {
  return withCaseLock(tx => syncCases(tx));
}

// При оплате сверяем только конкретную аренду в транзакции самой оплаты.
export async function syncCases(
  db: Tx, rentalId?: number, options?: { reversedPaymentIds: number[] },
): Promise<DebtorSyncResult> {
  const result: DebtorSyncResult = { created: 0, updated: 0, closed: 0 };

  const allCases = await db.select().from(debtors)
    .where(rentalId != null ? eq(debtors.relatedRentalId, rentalId) : undefined);
  const [maxRow] = await db
    .select({
      maxNum: sql<number>`COALESCE(MAX(CAST(SUBSTRING(case_number FROM '^D-([0-9]+)$') AS INTEGER)), 0)`,
    })
    .from(debtors);
  let seq = Number(maxRow?.maxNum ?? 0);
  const nextCaseNumber = () => {
    seq += 1;
    return `D-${String(seq).padStart(3, "0")}`;
  };

  // ============ 1. Дела по ущербу — по каждому акту ============
  const reports = await db
    .select({
      id: damageReports.id,
      rentalId: damageReports.rentalId,
      total: damageReports.total,
      depositCovered: damageReports.depositCovered,
      payDueDate: damageReports.payDueDate,
      clientId: rentals.clientId,
    })
    .from(damageReports)
    .innerJoin(rentals, eq(rentals.id, damageReports.rentalId))
    .where(rentalId != null ? eq(rentals.id, rentalId) : undefined);
  const reportIds = reports.map((r) => r.id);
  const reportPays =
    reportIds.length > 0
      ? await db
          .select({
            id: payments.id,
            reportId: payments.damageReportId,
            amount: payments.amount,
            method: payments.method,
            paidAt: payments.paidAt,
            createdAt: payments.createdAt,
            receivedByUserId: payments.receivedByUserId,
          })
          .from(payments)
          .where(
            and(
              inArray(payments.damageReportId, reportIds),
              eq(payments.type, "damage"),
              eq(payments.paid, true),
            ),
          )
      : [];

  const caseByReport = new Map<number, (typeof allCases)[number]>();
  for (const c of allCases) {
    if (c.damageReportId == null) continue;
    const prev = caseByReport.get(c.damageReportId);
    // Открытое дело важнее закрытого.
    if (!prev || (isClosed(prev.stage as Stage) && !isClosed(c.stage as Stage)))
      caseByReport.set(c.damageReportId, c);
  }
  // Старые дела «ущерб» без ссылки на акт (заводились по аренде) — к ним
  // привяжем акт этой аренды, чтобы не плодить второе дело. Закрытые тоже:
  // раньше оплату в «Должниках» акт не видел — такое дело уже погашено
  // менеджером, и заводить по акту новое нельзя. Открытые — в приоритете.
  const legacyDamageByRental = new Map<number, (typeof allCases)[number][]>();
  for (const c of allCases) {
    // Дело удалённого акта (ссылку обнулил FK) и убранное из «Должников» —
    // не старое: к новому акту его не цепляем.
    const ownClosed = /^(Акт о повреждениях|Убрано из)/.test(c.closedReason ?? "");
    if (
      c.type === "damage" &&
      c.damageReportId == null &&
      c.relatedRentalId != null &&
      !ownClosed
    ) {
      const arr = legacyDamageByRental.get(c.relatedRentalId) ?? [];
      arr.push(c);
      legacyDamageByRental.set(c.relatedRentalId, arr);
    }
  }
  for (const arr of legacyDamageByRental.values())
    arr.sort(
      (a, b) =>
        Number(isClosed(a.stage as Stage)) - Number(isClosed(b.stage as Stage)) ||
        a.id - b.id,
    );

  const today = mskTodayYmd();
  const damageCaseIds: number[] = [];
  for (const rep of reports.sort((a, b) => a.id - b.id)) {
    const myPays = reportPays.filter((p) => p.reportId === rep.id);
    const paid = myPays.reduce((s, p) => s + p.amount, 0);
    const base = Math.max(0, rep.total - rep.depositCovered);
    const balance = Math.max(0, base - paid);
    let c = caseByReport.get(rep.id);
    if (!c) {
      const legacy = legacyDamageByRental.get(rep.rentalId)?.shift();
      if (legacy) {
        await db
          .update(debtors)
          .set({ damageReportId: rep.id, updatedAt: sql`now()` })
          .where(eq(debtors.id, legacy.id));
        c = { ...legacy, damageReportId: rep.id };
        caseByReport.set(rep.id, c);
        result.updated += 1;
      }
    }
    if (!c) {
      if (balance <= 0 || rep.clientId == null) continue;
      const due = rep.payDueDate ?? null;
      const [row] = await db
        .insert(debtors)
        .values({
          caseNumber: nextCaseNumber(),
          clientId: rep.clientId,
          type: "damage",
          stage: "created",
          totalAmount: base,
          relatedRentalId: rep.rentalId,
          damageReportId: rep.id,
          // Срок из акта ещё не наступил — ждём оплату; прошёл/не задан —
          // дело сразу в работе (спросим «Пришла ли оплата?»).
          paymentDueDate: due,
          penaltyFrom: due,
          comment: `Ущерб по акту о повреждениях · аренда #${pad4(rep.rentalId)}`,
        })
        .returning();
      if (!row) continue;
      await db.insert(debtorStageEvents).values({
        debtorId: row.id,
        fromStage: null,
        toStage: "created",
        reason: due && due >= today
          ? `авто: акт о повреждениях, ждём оплату до ${due.split("-").reverse().join(".")}`
          : "авто: акт о повреждениях",
      });
      // История: оплаты по акту, принятые ДО дела, — строками в деле.
      let n = 0;
      for (const p of myPays.sort(
        (a, b) =>
          (a.paidAt ?? a.createdAt).getTime() - (b.paidAt ?? b.createdAt).getTime(),
      )) {
        n += 1;
        const at = p.paidAt ?? p.createdAt;
        await db.insert(debtorPayments).values({
          debtorId: row.id,
          n,
          scheduledDate: at.toISOString().slice(0, 10),
          scheduledAmount: p.amount,
          paidAt: at,
          paidAmount: p.amount,
          paidMethod: p.method === "cash" ? "cash" : "transfer",
          paidByUserId: p.receivedByUserId,
          sourcePaymentId: p.id,
          note: "Оплачено по акту в карточке аренды",
        });
      }
      damageCaseIds.push(row.id);
      result.created += 1;
      continue;
    }
    if (isClosed(c.stage as Stage)) {
      // Закрыли автоматически «акт оплачен», а по акту снова долг (оплату
      // отменили / акт увеличили) — дело снова в работу, иначе долг потеряется.
      if (
        c.stage === "closed_paid" &&
        c.closedReason === DAMAGE_PAID_REASON &&
        balance > 0
      ) {
        await db
          .update(debtors)
          .set({
            stage: "created",
            clientStatus: "active",
            stageEnteredAt: sql`now()`,
            closedAt: null,
            closedReason: null,
            updatedAt: sql`now()`,
          })
          .where(eq(debtors.id, c.id));
        await db.insert(debtorStageEvents).values({
          debtorId: c.id,
          fromStage: "closed_paid",
          toStage: "created",
          reason: `авто: по акту снова долг ${balance.toLocaleString("ru-RU")} ₽ (оплату отменили или акт изменили)`,
        });
        damageCaseIds.push(c.id);
        result.updated += 1;
      }
      continue;
    }
    damageCaseIds.push(c.id);
  }

  // Суммы и авто-закрытие открытых дел ущерба — через общий расчёт.
  if (damageCaseIds.length > 0) {
    const open = await db
      .select()
      .from(debtors)
      .where(inArray(debtors.id, damageCaseIds));
    const fin = await loadCaseFinance(open, db);
    for (const c of open) {
      const f = fin.get(c.id);
      if (!f || f.reportBalance == null) continue;
      const patch: Partial<typeof debtors.$inferInsert> = {};
      if (c.totalAmount !== f.total) patch.totalAmount = f.total;
      // Ущерб возмещён полностью — пеня дальше не капает.
      if (c.penaltyEnabled && f.reportBalance === 0 && !c.penaltyUntil)
        patch.penaltyUntil = today;
      if (Object.keys(patch).length > 0) {
        await db
          .update(debtors)
          .set({ ...patch, updatedAt: sql`now()` })
          .where(eq(debtors.id, c.id));
        result.updated += 1;
      }
      if (f.remaining <= 0) {
        await closeCase(db, c, DAMAGE_PAID_REASON, "авто: акт оплачен");
        result.closed += 1;
      }
    }
  }

  // ============ 1b. Дела по выкупу — сумма по графику сделки ============
  const buyoutOpen = allCases.filter(
    (c) => c.buyoutDealId != null && !isClosed(c.stage as Stage),
  );
  if (buyoutOpen.length > 0) {
    const fin = await loadCaseFinance(buyoutOpen, db);
    for (const c of buyoutOpen) {
      const f = fin.get(c.id);
      if (!f) continue;
      if (f.remaining <= 0) {
        await closeCase(db, c, "Просрочка по выкупу погашена", "авто: по графику выкупа долга нет");
        result.closed += 1;
      } else if (c.totalAmount !== f.total) {
        await db
          .update(debtors)
          .set({ totalAmount: f.total, updatedAt: sql`now()` })
          .where(eq(debtors.id, c.id));
        result.updated += 1;
      }
    }
  }

  // ============ 2. Долг за аренду — только закрытые с долгом ============
  // Любое прежнее дело по аренде (в т.ч. закрытое) — значит, по ней уже
  // работали: новое дело «за аренду» не заводим (как и раньше).
  // Дела ущерба не в счёт: аренду с ущербом часто закрывают и с долгом за
  // аренду — это два разных дела.
  const rentCasesByRental = new Map<number, (typeof allCases)[number][]>();
  for (const c of allCases) {
    if (c.relatedRentalId == null || c.damageReportId != null) continue;
    if (c.type !== "rental_overdue" || c.buyoutDealId != null) continue;
    const arr = rentCasesByRental.get(c.relatedRentalId) ?? [];
    arr.push(c);
    rentCasesByRental.set(c.relatedRentalId, arr);
  }
  const openRentCaseRentalIds = [...rentCasesByRental.entries()]
    .filter(([, cs]) => cs.some((c) => !isClosed(c.stage as Stage)))
    .map(([rid]) => rid);

  const rentalRows = await db
    .select({
      id: rentals.id,
      clientId: rentals.clientId,
      status: rentals.status,
      rate: rentals.rate,
      rateUnit: rentals.rateUnit,
      endPlannedAt: rentals.endPlannedAt,
      equipmentJson: rentals.equipmentJson,
    })
    .from(rentals)
    .where(
      rentalId != null ? eq(rentals.id, rentalId) : openRentCaseRentalIds.length > 0
        ? or(
            eq(rentals.status, "completed"),
            inArray(rentals.id, openRentCaseRentalIds),
          )
        : eq(rentals.status, "completed"),
    );
  if (rentalRows.length > 0) {
    const ids = rentalRows.map((r) => r.id);
    const outstandingBy = await rentOutstanding(ids, db);
    const toUpdate: (typeof allCases)[number][] = [];

    for (const r of rentalRows) {
      const outstanding = outstandingBy.get(r.id) ?? 0;
      const cases = rentCasesByRental.get(r.id) ?? [];
      const exist =
        cases.find((c) => !isClosed(c.stage as Stage)) ?? cases[0] ?? null;

      if (!exist) {
        if (
          outstanding > 0 &&
          r.clientId != null &&
          r.status === "completed"
        ) {
          await db.insert(debtors).values({
            caseNumber: nextCaseNumber(),
            clientId: r.clientId,
            type: "rental_overdue",
            stage: "created",
            totalAmount: outstanding,
            relatedRentalId: r.id,
            comment: `Аренда #${pad4(r.id)} закрыта с задолженностью по аренде`,
          });
          result.created += 1;
        }
        continue;
      }
      if (isClosed(exist.stage as Stage)) {
        // Отмена конкретного связанного платежа, а не новый период просрочки.
        // Списанные директором и вручную закрытые дела остаются закрытыми.
        if (r.id !== rentalId || outstanding <= 0 || !options?.reversedPaymentIds.length)
          continue;
        const linked = await db.select({ debtorId: debtorPayments.debtorId }).from(debtorPayments)
          .where(inArray(debtorPayments.sourcePaymentId, options.reversedPaymentIds));
        // Продление задним числом снимает вычисленную просрочку, но не
        // создаёт строку погашения в графике. Сверяем ID отменяемой операции
        // в хронологии с интервалом существования именно этого дела.
        const [extension] = await db.select({ createdAt: activityLog.createdAt }).from(activityLog)
          .where(and(eq(activityLog.entity, "rental"), eq(activityLog.entityId, r.id),
            eq(activityLog.action, "rental_extended"),
            sql`${activityLog.meta}->>'paymentId' = ${String(options.reversedPaymentIds[0])}`))
          .orderBy(desc(activityLog.id)).limit(1);
        const affected = cases.find(c => c.stage === "closed_paid" &&
          c.closedReason === "Долг за аренду погашен" &&
          (linked.some(p => p.debtorId === c.id) || (extension && c.closedAt &&
            c.createdAt <= extension.createdAt && extension.createdAt <= c.closedAt)));
        if (!affected) continue;
        await db.update(debtors).set({
          stage: "created", clientStatus: "active", closedAt: null, closedReason: null,
          stageEnteredAt: sql`now()`, updatedAt: sql`now()`,
        }).where(eq(debtors.id, affected.id));
        await db.insert(debtorStageEvents).values({
          debtorId: affected.id, fromStage: "closed_paid", toStage: "created",
          reason: `Отменена оплата, остаток за аренду ${outstanding.toLocaleString("ru-RU")} ₽`,
        });
        toUpdate.push({ ...affected, stage: "created", closedAt: null, closedReason: null, clientStatus: "active" });
        result.updated += 1;
        continue;
      }
      // Дело ведётся по самой аренде: долга по аренде нет (погасили в
      // карточке аренды, «Принять платёж», паркинг…) — дело закрыто.
      if (outstanding <= 0) {
        await closeCase(
          db, exist,
          "Долг за аренду погашен",
          "авто: по аренде долга нет (оплачено в карточке аренды)",
        );
        result.closed += 1;
        continue;
      }
      toUpdate.push(exist);
    }
    // Сумма дела = оплачено с момента дела + текущий долг аренды.
    if (toUpdate.length > 0) {
      const fin = await loadCaseFinance(toUpdate, db);
      for (const c of toUpdate) {
        const f = fin.get(c.id);
        if (f && c.totalAmount !== f.total) {
          await db
            .update(debtors)
            .set({ totalAmount: f.total, updatedAt: sql`now()` })
            .where(eq(debtors.id, c.id));
          result.updated += 1;
        }
      }
    }
  }

  // История платежей дел — по реальным платежам (где бы их ни приняли).
  const targets = rentalId != null
    ? await db.select({ id: debtors.id }).from(debtors).where(eq(debtors.relatedRentalId, rentalId))
    : undefined;
  await reconcileCaseHistory(targets?.map(c => c.id), db);

  return result;
}
