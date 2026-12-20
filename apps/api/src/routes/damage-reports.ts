import { localDay } from "../services/overdueBill.js";
import type {
  FastifyInstance,
  FastifyRequest,
  FastifyReply,
  FastifyBaseLogger,
} from "fastify";
import { eq, asc, and, sum, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  damageReports,
  type DamageSettlement,
  damageReportItems,
  damageReportMedia,
  damageReportRevisions,
  debtorStageEvents,
  debtors,
  payments,
  rentals,
  scooters,
  users,
} from "../db/schema.js";
import { makeFileKey, removeObject, putObject } from "../storage/index.js";
import { syncCases, withCaseLock } from "../services/debtorSync.js";
import { checkDamageBalance, damagePaid, lockedDamage, recordDamagePayment, remainingSecurity } from "../services/damageBalance.js";
import { requireDirectorApproval } from "./approvals.js";
import { settlementBody, validateSettlement } from "../services/damageBalance.js";
import { paymentConflict } from "../services/rentalDeposit.js";
import { addDaysYmd, mskTodayYmd } from "../services/debtorFinance.js";
import { putObjectWithImageVariants } from "../storage/image.js";
import { processDamageVideo } from "../services/damageVideoProcessor.js";
import { inspectVideoForServe } from "../storage/video.js";
import { logActivity, type DiffPayload } from "../services/activityLog.js";
import {
  writeDamageRevision,
  verifyRevisionChain,
} from "../services/damageRevisions.js";
import {
  loadDamageBundle,
  renderDamageHtml,
  renderDamageHtmlForWord,
} from "../documents/damage-document.js";
import {
  loadClaimBundle,
  renderClaimHtml,
  renderClaimHtmlForWord,
} from "../documents/claim-document.js";
import { ensureRepairJobForScooter } from "./repair-jobs.js";

/**
 * Синхронизирует «зачёт залога в счёт ущерба» (deposit_forfeit) с текущим
 * depositCovered акта. Платёж нужен ТОЛЬКО для учёта выручки: удержанный залог
 * перестаёт быть возвратным и становится доходом. На расчёт долга НЕ влияет
 * (долг = total − depositCovered − Σ damage-платежей). Держим ровно один такой
 * платёж на акт, amount = depositCovered; depositCovered=0 → удаляем.
 */
async function syncDepositForfeit(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  rentalId: number,
  damageReportId: number,
  depositCovered: number,
  paidAt: Date,
): Promise<void> {
  const [existing] = await tx
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.damageReportId, damageReportId),
        eq(payments.type, "deposit_forfeit"),
      ),
    );
  if (depositCovered > 0) {
    if (existing) {
      if (existing.amount !== depositCovered) {
        await tx
          .update(payments)
          .set({ amount: depositCovered })
          .where(eq(payments.id, existing.id));
      }
    } else {
      await tx.insert(payments).values({
        rentalId,
        type: "deposit_forfeit",
        amount: depositCovered,
        method: "deposit",
        paid: true,
        paidAt,
        note: "Зачёт залога в счёт ущерба",
        damageReportId,
      });
    }
  } else if (existing) {
    await tx.delete(payments).where(eq(payments.id, existing.id));
  }
}

/**
 * Акты о повреждениях.
 *
 * Бизнес-логика:
 *  - При создании акта статус аренды НЕ меняется — она остаётся active,
 *    долг по ущербу живёт отдельно. Скутер (по флагу) уходит в repair.
 *  - Долг = total - depositCovered - SUM(payments[type=damage, paid=true]).
 *  - Платёж по акту — отдельный POST, авто-проставляет receivedByUserId
 *    из req.user.userId.
 */

const ItemInput = z.object({
  priceItemId: z.number().int().positive().nullable().optional(),
  name: z.string().min(1).max(200),
  originalPrice: z.number().int().min(0),
  finalPrice: z.number().int().min(0),
  quantity: z.number().int().min(1).default(1),
  comment: z.string().max(500).nullable().optional(),
});

const CreateBody = z.object({
  depositPaidAt: z.string().datetime().optional(),
  rentalId: z.number().int().positive(),
  depositCovered: z.number().int().min(0).default(0),
  note: z.string().max(2000).nullable().optional(),
  sendScooterToRepair: z.boolean().default(false),
  items: z.array(ItemInput).min(1),
  /** Part B: токен черновика — привязать загруженные заранее медиа к акту. */
  draftToken: z.string().max(80).nullable().optional(),
  /**
   * Партия 23.10: срок оплаты ущерба, дней от акта (п. 2.3.15 договора).
   * По умолчанию 7 — до этой даты дело в «Должниках» ждёт оплату.
   */
  payDays: z.number().int().min(0).max(365).default(7),
});

const PatchBody = z.object({
  /** Партия 23.10: срок оплаты ущерба (YYYY-MM-DD). */
  payDueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  depositCovered: z.number().int().min(0).optional(),
  note: z.string().max(2000).nullable().optional(),
  items: z.array(ItemInput).optional(),
});

const PaymentBody = z.object({
  paidAt: z.string().datetime().optional(),
  amount: z.number().int().positive(),
  note: z.string().max(500).nullable().optional(),
  /** Метод оплаты: cash / card / transfer */
  method: z.enum(["cash", "card", "transfer"]).default("cash"),
});

const AgreementBody = z.object({
  /** Статус согласования акта клиентом. */
  agreement: z.enum(["pending", "agreed", "disputed"]),
});

const AGREEMENT_LABEL: Record<string, string> = {
  pending: "на согласовании",
  agreed: "согласовано",
  disputed: "спор",
};

const pool = db;

function getUserId(req: FastifyRequest): number | null {
  const u = (req as unknown as { user?: { userId?: number } }).user;
  return u?.userId ?? null;
}

async function loadReportFull(reportId: number, db: Pick<typeof pool, "select"> = pool) {
  const [report] = await db
    .select()
    .from(damageReports)
    .where(eq(damageReports.id, reportId));
  if (!report) return null;
  const items = await db
    .select()
    .from(damageReportItems)
    .where(eq(damageReportItems.reportId, reportId))
    .orderBy(asc(damageReportItems.sortOrder), asc(damageReportItems.id));
  const media = await db
    .select()
    .from(damageReportMedia)
    .where(eq(damageReportMedia.reportId, reportId))
    .orderBy(asc(damageReportMedia.id));
  const pays = await db
    .select()
    .from(payments)
    .where(
      and(eq(payments.damageReportId, reportId), eq(payments.type, "damage")),
    )
    .orderBy(asc(payments.paidAt), asc(payments.id));
  const paidSum = pays
    .filter((p) => p.paid)
    .reduce((s, p) => s + p.amount, 0);
  const debt = Math.max(0, report.total - report.depositCovered - paidSum);
  // Дополним именами «принявшего платёж».
  const userIds = Array.from(
    new Set(pays.map((p) => p.receivedByUserId).filter((x): x is number => !!x)),
  );
  const userRows = userIds.length
    ? await db
        .select({ id: users.id, name: users.name })
        .from(users)
    : [];
  const userMap = new Map(userRows.map((u) => [u.id, u.name]));
  const paysWithUser = pays.map((p) => ({
    ...p,
    receivedByName: p.receivedByUserId
      ? userMap.get(p.receivedByUserId) ?? null
      : null,
  }));
  return {
    ...report,
    items,
    media,
    payments: paysWithUser,
    paidSum,
    debt,
  };
}

/** Лимит на загружаемый файл: фото/видео повреждений. Видео большие. */
const MAX_DAMAGE_MEDIA_SIZE = 120 * 1024 * 1024; // 120 MB

/** Допустимые типы медиа повреждений: изображения и видео. */
function mediaKindFromMime(mime: string): "photo" | "video" | null {
  if (mime.startsWith("image/")) return "photo";
  if (mime.startsWith("video/")) return "video";
  return null;
}

export async function damageReportsRoutes(app: FastifyInstance) {
  /**
   * Список актов. Если задан rentalId — только по этой аренде. Без
   * параметра — все акты в системе (для дашборда: чтобы понять у каких
   * аренд есть открытый долг по ущербу и подсветить плитки парка).
   */
  app.get<{ Querystring: { rentalId?: string } }>("/", async (req) => {
    const rentalIdRaw = req.query.rentalId;
    const rentalId = rentalIdRaw ? Number(rentalIdRaw) : null;
    const rows =
      rentalId && Number.isFinite(rentalId) && rentalId > 0
        ? await db
            .select()
            .from(damageReports)
            .where(eq(damageReports.rentalId, rentalId))
            .orderBy(asc(damageReports.createdAt), asc(damageReports.id))
        : await db
            .select()
            .from(damageReports)
            .orderBy(asc(damageReports.createdAt), asc(damageReports.id));
    const full = await Promise.all(rows.map((r) => loadReportFull(r.id)));
    return { items: full.filter(Boolean) };
  });

  /** Один акт. */
  app.get<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id))
      return reply.code(400).send({ error: "bad id" });
    const r = await loadReportFull(id);
    if (!r) return reply.code(404).send({ error: "not found" });
    return r;
  });

  /** Создать акт. */
  app.post("/", async (req, reply) => {
    const parsed = CreateBody.safeParse(req.body);
    if (!parsed.success)
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    const {
      rentalId,
      items,
      depositCovered,
      note,
      sendScooterToRepair,
      draftToken,
      payDays,
    } = parsed.data;
    const userId = getUserId(req);
    const result = await withCaseLock(async tx => {
      // Грузим аренду — нужен скутер и залог.
      const [rental] = await tx
        .select()
        .from(rentals)
        .where(eq(rentals.id, rentalId)).for("update");
      if (!rental) throw Object.assign(new Error("Аренда не найдена"), {statusCode: 404});
      // Считаем итог.
      const depositPaidAt = parsed.data.depositPaidAt ? new Date(parsed.data.depositPaidAt) : null;
      if (depositPaidAt && (localDay(depositPaidAt) < localDay(rental.startAt) || localDay(depositPaidAt) > localDay(new Date())))
        paymentConflict("Проверьте дату зачёта залога.");
      const total = items.reduce(
        (s, it) => s + it.finalPrice * it.quantity,
        0,
      );
      checkDamageBalance(total, depositCovered, 0);
      const security = remainingSecurity(rental.deposit, rental.depositOriginal, depositCovered, rental.depositReturned);
      const [report] = await tx
        .insert(damageReports)
        .values({
          rentalId,
          createdByUserId: userId,
          total,
          depositCovered,
          note: note ?? null,
          payDueDate: addDaysYmd(mskTodayYmd(), payDays),
        })
        .returning();
      // v0.4.97: единый счёт залога. Если при создании акта часть ущерба
      // покрыта из залога (depositCovered > 0) — реально списываем эту
      // сумму с rental.deposit. До этой версии rental.deposit оставался
      // нетронутым, и UI расходился: плашка считала «списано» из
      // depositOriginal − deposit, а KPI-хинт смотрел в payments.method='deposit'.
      // Теперь любая операция, которая уменьшает залог, обязана уменьшить
      // именно rental.deposit — это единственная «правда» по текущему остатку.
      if (depositCovered > 0) {
        await tx
          .update(rentals)
          .set({
            deposit: security,
          })
          .where(eq(rentals.id, rentalId));
      }
      // Удержанный залог → платёж deposit_forfeit (учёт выручки, не долг).
      await syncDepositForfeit(
        tx,
        rentalId,
        report!.id,
        depositCovered,
        depositPaidAt ?? report!.createdAt ?? new Date(),
      );
      if (items.length > 0) {
        await tx.insert(damageReportItems).values(
          items.map((it, i) => ({
            reportId: report!.id,
            priceItemId: it.priceItemId ?? null,
            name: it.name,
            originalPrice: it.originalPrice,
            finalPrice: it.finalPrice,
            quantity: it.quantity,
            comment: it.comment ?? null,
            sortOrder: i,
          })),
        );
      }
      // Part B: привязать медиа, загруженное по draft-токену ДО создания акта.
      if (draftToken) {
        await tx
          .update(damageReportMedia)
          .set({ reportId: report!.id, draftToken: null })
          .where(eq(damageReportMedia.draftToken, draftToken));
      }
      // v0.2.75: статус аренды НЕ меняем при создании акта.
      // Реакция клиента (agreed/disputed) проставляется отдельным endpoint
      // /:id/agreement, и только при 'disputed' аренда уходит в 'problem'.
      if (sendScooterToRepair && rental.scooterId) {
        await tx
          .update(scooters)
          .set({ baseStatus: "repair" })
          .where(eq(scooters.id, rental.scooterId));
      }
      await logActivity(req, {
        entity: "damage_report",
        entityId: report!.id,
        action: "created",
        summary: `Аренда #${String(rentalId).padStart(4, "0")}: акт о повреждениях на ${total} ₽ (${items.length} поз.)`,
        meta: { total, depositCovered, items: items.length },
        diff: {
          damage: {
            label: "Ущерб",
            from: 0,
            to: total,
            kind: "money",
          },
          items: {
            label: "Позиции",
            from: [],
            to: items.map((i) => i.name),
            kind: "list",
          },
        },
      }, tx);
      // Этап 2: ревизия 1 (создание) + head-хэш в акт (старт хэш-цепочки).
      const headHash = await writeDamageRevision({
        reportId: report!.id,
        content: {
          revisionNo: 1,
          total,
          depositCovered,
          note: note ?? null,
          clientAgreement: "pending",
          items: items.map((it) => ({
            name: it.name,
            originalPrice: it.originalPrice,
            finalPrice: it.finalPrice,
            quantity: it.quantity,
            comment: it.comment ?? null,
            priceItemId: it.priceItemId ?? null,
          })),
        },
        editedByUserId: userId,
        prevHash: null,
      }, tx);
      await tx
        .update(damageReports)
        .set({ contentHash: headHash })
        .where(eq(damageReports.id, report!.id));
      await syncCases(tx, rentalId);
      return { report: await loadReportFull(report!.id, tx), scooterId: rental.scooterId };
    });
    // Ремонт создаётся по сохранённому акту, финансовый блок уже зафиксирован.
    if (sendScooterToRepair && result.scooterId && result.report) {
      try {
        await ensureRepairJobForScooter({
          scooterId: result.scooterId,
          rentalId: rentalId,
          damageReportId: result.report.id,
          createdByUserId: userId,
        });
      } catch (e) {
        // Не валим создание акта если что-то с ремонтом не так — это
        // вспомогательная запись, можно создать вручную через API.
        req.log?.warn?.({ err: e }, "ensureRepairJobForScooter failed");
      }
    }
    return result.report;
  });

  /** Изменить акт (заголовок и/или позиции). */
  type ReportRequest = FastifyRequest<{ Params: { id: string } }>;
  type Decision = { name: string; directorId?: number; requestId?: number };
  const money = (amount: number) => amount.toLocaleString("ru-RU") + " ₽";
  const editReport = async (
    req: ReportRequest, reply: FastifyReply,
    agreement?: { proposal: z.infer<typeof settlementBody>; revision: number; decision?: Decision },
  ) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id))
      return reply.code(400).send({ error: "bad id" });
    const parsed = PatchBody.safeParse(agreement ? {} : req.body);
    if (!parsed.success)
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    return withCaseLock(async tx => {
      const {report, rental} = await lockedDamage(tx, id);
      const total = parsed.data.items?.reduce((s, it) => s + it.finalPrice * it.quantity, 0) ?? report.total;
      const covered = parsed.data.depositCovered ?? report.depositCovered;
      if (total !== report.total || covered !== report.depositCovered)
        checkDamageBalance(total, covered, await damagePaid(tx, report));
      if (total < report.total)
        paymentConflict("Чтобы снизить сумму, выберите «По договорённости» и укажите причину.");
      if (report.settlement && (parsed.data.items || covered !== report.depositCovered))
        paymentConflict("Состав акта и залог уже зафиксированы. Для дальнейшего снижения используйте «По договорённости».");
      const userId = getUserId(req);
      let settlement: DamageSettlement | undefined;
      if (agreement) {
        const { proposal, decision } = agreement;
        if (agreement.revision !== report.revisionNo || !userId)
          paymentConflict("Акт изменился. Обновите расчёт и согласуйте сумму заново.");
        const remaining = validateSettlement(proposal, report, await damagePaid(tx, report));
        const [actor] = await tx.select({ name: users.name }).from(users).where(eq(users.id, userId));
        const originalTotal = report.settlement?.originalTotal ?? report.total;
        settlement = {
          originalTotal, previousTotal: report.total, amount: proposal.amount, discount: originalTotal - proposal.amount,
          reason: proposal.reason, agreedAt: new Date().toISOString(), actorId: userId, actorName: actor?.name ?? req.user.login,
          paid: proposal.expectedPaid, depositCovered: covered, remaining,
          approvedBy: decision?.name ?? null, approverId: decision?.directorId ?? null, requestId: decision?.requestId ?? null,
        };
      }
      // Партия 23.10: срок оплаты — не правка содержания акта (ревизию не
      // создаём), но переносим его в дело «Должников», если то ещё ждёт оплату.
      if (
        parsed.data.payDueDate !== undefined &&
        parsed.data.payDueDate !== report.payDueDate
      ) {
        const ru = (v: string | null) =>
          v ? v.split("-").reverse().join(".") : "—";
        await tx
          .update(damageReports)
          .set({ payDueDate: parsed.data.payDueDate, updatedAt: new Date() })
          .where(eq(damageReports.id, id));
        const cases = await tx
          .select()
          .from(debtors)
          .where(eq(debtors.damageReportId, id));
        for (const c of cases) {
          if (String(c.stage).startsWith("closed_")) continue;
          await tx
            .update(debtors)
            .set({
              paymentDueDate: parsed.data.payDueDate,
              ...(c.penaltyEnabled ? {} : { penaltyFrom: parsed.data.payDueDate }),
              updatedAt: new Date(),
            })
            .where(eq(debtors.id, c.id));
        }
        await logActivity(req, {
          entity: "damage_report",
          entityId: id,
          action: "pay_due_changed",
          summary: `Аренда #${String(report.rentalId).padStart(4, "0")}: срок оплаты ущерба по акту #${id} — ${ru(report.payDueDate)} → ${ru(parsed.data.payDueDate)}`,
          diff: {
            due: {
              label: "Срок оплаты",
              from: ru(report.payDueDate),
              to: ru(parsed.data.payDueDate),
              kind: "text",
            },
          },
        }, tx);
        const onlyDue =
          parsed.data.items === undefined &&
          parsed.data.depositCovered === undefined &&
          parsed.data.note === undefined;
        if (onlyDue) return await loadReportFull(id, tx);
      }
      // Старое состояние — для diff и (если акт легаси без ревизий) снимка rev 1.
      const oldItems = await tx
        .select()
        .from(damageReportItems)
        .where(eq(damageReportItems.reportId, id))
        .orderBy(asc(damageReportItems.sortOrder));
      const oldTotal = report.total;
      const toRevItem = (it: {
        name: string;
        originalPrice: number;
        finalPrice: number;
        quantity: number;
        comment?: string | null;
        priceItemId?: number | null;
      }) => ({
        name: it.name,
        originalPrice: it.originalPrice,
        finalPrice: it.finalPrice,
        quantity: it.quantity,
        comment: it.comment ?? null,
        priceItemId: it.priceItemId ?? null,
      });
      const next: Partial<typeof damageReports.$inferInsert> = {
        updatedAt: new Date(),
        updatedByUserId: userId,
      };
      if (settlement) {
        next.total = settlement.amount;
        next.settlement = settlement;
      }
      if (parsed.data.note !== undefined) next.note = parsed.data.note ?? null;
      const depositDelta = covered - report.depositCovered;
      if (depositDelta !== 0) {
        const deposit = remainingSecurity(rental.deposit, rental.depositOriginal, depositDelta, rental.depositReturned);
        await tx.update(rentals).set({deposit}).where(eq(rentals.id, rental.id));
        next.depositCovered = covered;
      }
      // Если items переданы — заменяем целиком и пересчитываем total.
      if (parsed.data.items) {
        const items = parsed.data.items;
        next.total = total;
        await tx
          .delete(damageReportItems)
          .where(eq(damageReportItems.reportId, id));
        if (items.length > 0) {
          await tx.insert(damageReportItems).values(
            items.map((it, i) => ({
              reportId: id,
              priceItemId: it.priceItemId ?? null,
              name: it.name,
              originalPrice: it.originalPrice,
              finalPrice: it.finalPrice,
              quantity: it.quantity,
              comment: it.comment ?? null,
              sortOrder: i,
            })),
          );
        }
      }
      // Этап 2 — замок согласия: правка СОГЛАСОВАННОГО акта сбрасывает согласие
      // обратно в «на согласовании» (клиент подтверждает новую сумму заново).
      const wasAgreed = report.clientAgreement === "agreed";
      if (wasAgreed) next.clientAgreement = "pending";
      await tx.update(damageReports).set(next).where(eq(damageReports.id, id));
      // Синхронизируем deposit_forfeit с актуальным depositCovered.
      await syncDepositForfeit(tx, report.rentalId, id, covered, report.createdAt);
      // Этап 2: новая ревизия (НОВОЕ состояние) + хэш-цепочка. Если акт легаси
      // (ревизий ещё нет) — сперва снимок СТАРОГО состояния как rev 1.
      const newItems = parsed.data.items
        ? parsed.data.items.map(toRevItem)
        : oldItems.map(toRevItem);
      const newTotal = next.total ?? oldTotal;
      const newCovered = next.depositCovered ?? report.depositCovered ?? 0;
      const newNote = next.note !== undefined ? next.note ?? null : report.note;
      const newAgreement = next.clientAgreement ?? report.clientAgreement;
      const revs = await tx
        .select()
        .from(damageReportRevisions)
        .where(eq(damageReportRevisions.reportId, id))
        .orderBy(asc(damageReportRevisions.revisionNo));
      let prevHash: string | null = null;
      let nextRevNo = 1;
      if (revs.length === 0) {
        prevHash = await writeDamageRevision({
          reportId: id,
          content: {
            revisionNo: 1,
            total: oldTotal,
            settlement: report.settlement,
            depositCovered: report.depositCovered ?? 0,
            note: report.note,
            clientAgreement: report.clientAgreement,
            items: oldItems.map(toRevItem),
          },
          editedByUserId: report.createdByUserId ?? null,
          prevHash: null,
        }, tx);
        nextRevNo = 2;
      } else {
        const last = revs[revs.length - 1]!;
        prevHash = last.contentHash;
        nextRevNo = last.revisionNo + 1;
      }
      const headHash = await writeDamageRevision({
        reportId: id,
        content: {
          revisionNo: nextRevNo,
          total: newTotal,
          settlement: settlement ?? report.settlement,
          depositCovered: newCovered,
          note: newNote,
          clientAgreement: newAgreement,
          items: newItems,
        },
        editedByUserId: userId,
        prevHash,
      }, tx);
      await tx
        .update(damageReports)
        .set({ contentHash: headHash, revisionNo: nextRevNo })
        .where(eq(damageReports.id, id));
      // Аудит-diff (было→стало) в ленту событий.
      const diff: DiffPayload = {};
      if (newTotal !== oldTotal)
        diff.damage = {
          label: "Ущерб",
          from: oldTotal,
          to: newTotal,
          kind: "money",
        };
      if (parsed.data.items)
        diff.items = {
          label: "Позиции",
          from: oldItems.map((i) => i.name),
          to: newItems.map((i) => i.name),
          kind: "list",
        };
      if (wasAgreed)
        diff.agreement = {
          label: "Согласование",
          from: "согласовано",
          to: "сброшено — на согласовании",
          kind: "text",
        };
      if (depositDelta !== 0)
        diff.depositCovered = {label: "За счёт залога", from: report.depositCovered, to: covered, kind: "money"};
      // Позиционный diff С СУММАМИ — чтобы запись в ленте читалась как история
      // ревизий («Добавлена «X» +N ₽», итог было→стало). Сопоставление: каталог
      // по priceItemId, своя позиция — по названию (с резолвом «Прочее
      // повреждение» → комментарий, как в печати/ревизиях).
      const posTitle = (it: { name: string; comment?: string | null }) => {
        const nm = (it.name ?? "").trim();
        const cm = (it.comment ?? "").trim();
        return (nm === "" || nm === "Прочее повреждение") && cm ? cm : nm || "Позиция";
      };
      const posKey = (it: {
        priceItemId?: number | null;
        name: string;
        comment?: string | null;
      }) =>
        it.priceItemId != null
          ? `cat:${it.priceItemId}`
          : `custom:${posTitle(it).toLowerCase()}`;
      const posSum = (it: { finalPrice: number; quantity: number }) =>
        it.finalPrice * it.quantity;
      let posDiff:
        | {
            added: { name: string; sum: number }[];
            removed: { name: string; sum: number }[];
            changed: { name: string; from: number; to: number }[];
          }
        | undefined;
      if (parsed.data.items) {
        const oldMap = new Map(oldItems.map((it) => [posKey(it), it] as const));
        const newMap = new Map(newItems.map((it) => [posKey(it), it] as const));
        posDiff = {
          added: newItems
            .filter((it) => !oldMap.has(posKey(it)))
            .map((it) => ({ name: posTitle(it), sum: posSum(it) })),
          removed: oldItems
            .filter((it) => !newMap.has(posKey(it)))
            .map((it) => ({ name: posTitle(it), sum: posSum(it) })),
          changed: newItems
            .filter((it) => {
              const o = oldMap.get(posKey(it));
              return !!o && posSum(o) !== posSum(it);
            })
            .map((it) => {
              const o = oldMap.get(posKey(it))!;
              return { name: posTitle(it), from: posSum(o), to: posSum(it) };
            }),
        };
      }
      await logActivity(req, {
        entity: "damage_report",
        entityId: id,
        action: settlement ? "damage_settlement" : "updated",
        summary: settlement
          ? `Аренда #${String(report.rentalId).padStart(4, "0")} · акт №${id} · по договорённости ${money(oldTotal)} → ${money(newTotal)} · остаток ${money(settlement.remaining)} · ${settlement.reason}` +
            (settlement.approvedBy ? " · подтверждение: " + settlement.approvedBy : "")
          : `Аренда #${String(report.rentalId).padStart(4, "0")}: изменён акт #${id} → ревизия ${nextRevNo}${
          wasAgreed ? " (сброшено согласование)" : ""
        }`,
        meta: { rentalId: report.rentalId, revisionNo: nextRevNo, total: newTotal, posDiff,
          ...(settlement ? { settlement, directorApproved: !!settlement.approvedBy } : {}) },
        diff: Object.keys(diff).length > 0 ? diff : undefined,
      }, tx);
      await syncCases(tx, report.rentalId);
      return await loadReportFull(id, tx);
    });
  };
  app.patch<{ Params: { id: string } }>("/:id", async (req, reply) => editReport(req, reply));
  app.post<{ Params: { id: string } }>("/:id/settlement", async (req, reply) => {
    if (req.user?.role === "mechanic")
      return reply.code(403).send({error:"forbidden", message:"Финансовые операции недоступны механику."});
    const id = Number(req.params.id);
    const parsed = settlementBody.safeParse(req.body);
    if (!Number.isSafeInteger(id) || !parsed.success)
      return reply.code(400).send({error:"validation", message:"Проверьте сумму и причину снижения (от 3 до 500 знаков)."});
    const report = await loadReportFull(id);
    if (!report) return reply.code(404).send({error:"not found"});
    const proposal = parsed.data;
    const remaining = validateSettlement(proposal, report, report.paidSum);
    let decision: Decision | undefined;
    if (!await requireDirectorApproval(app, req, reply, "damage_settlement", () => ({
      summary: `Снизить ущерб · акт №${id} · аренда №${report.rentalId}`,
      facts: [
        {label:"Редакция акта",value:String(report.revisionNo)},
        {label:"Сумма по акту",value:money(report.total)},
        {label:"По договорённости",value:money(proposal.amount)},
        {label:"Снижение",value:money(report.total - proposal.amount)},
        {label:"Из залога",value:money(report.depositCovered)},
        {label:"Оплачено",value:money(report.paidSum)},
        {label:"Остаток по акту",value:money(remaining)},
        {label:"Причина",value:proposal.reason},
      ],
    }), value => { decision = value; })) return;
    return editReport(req, reply, { proposal, decision, revision: report.revisionNo });
  });

  /** Этап 2: история ревизий акта + статус целостности хэш-цепочки. */
  app.get<{ Params: { id: string } }>("/:id/revisions", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const revs = await db
      .select()
      .from(damageReportRevisions)
      .where(eq(damageReportRevisions.reportId, id))
      .orderBy(asc(damageReportRevisions.revisionNo));
    const { ok, brokenAt } = verifyRevisionChain(revs);
    return { revisions: revs, integrity: { ok, brokenAt } };
  });

  /** Этап 2: быстрая проверка целостности цепочки ревизий (для бейджа). */
  app.get<{ Params: { id: string } }>("/:id/integrity", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const revs = await db
      .select()
      .from(damageReportRevisions)
      .where(eq(damageReportRevisions.reportId, id))
      .orderBy(asc(damageReportRevisions.revisionNo));
    const { ok, brokenAt } = verifyRevisionChain(revs);
    return { ok, brokenAt, revisionCount: revs.length };
  });

  /** Внести платёж по акту. Авто-проставляет receivedByUserId. */
  app.post<{ Params: { id: string } }>(
    "/:id/payment",
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      if (req.user?.role === "mechanic")
        return reply.code(403).send({error:"forbidden", message:"Создание платежей недоступно механику."});
      const parsed = PaymentBody.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      return withCaseLock(async tx => {
        const {report, rental} = await lockedDamage(tx, id);
        const paidAt = parsed.data.paidAt ? new Date(parsed.data.paidAt) : new Date();
        if (!Number.isFinite(paidAt.getTime()) || localDay(paidAt) < localDay(rental.startAt) || localDay(paidAt) > localDay(new Date()))
          paymentConflict("Проверьте дату поступления оплаты по акту.");
        checkDamageBalance(report.total, report.depositCovered, await damagePaid(tx, report), parsed.data.amount);
        const userId = getUserId(req);
        const [pay] = await tx
          .insert(payments)
          .values({
            rentalId: report.rentalId,
            type: "damage",
            amount: parsed.data.amount,
            method: parsed.data.method,
            paid: true,
            paidAt,
            note: parsed.data.note ?? null,
            receivedByUserId: userId,
            damageReportId: id,
          })
          .returning();
        await recordDamagePayment(tx, req, pay!);
        await syncCases(tx, report.rentalId);
        return loadReportFull(id, tx);
      });
    },
  );

  /** Статус согласования акта клиентом (на согласовании / согласовано / спор).
   *  Меняет ТОЛЬКО workflow-поле clientAgreement + пишет в ленту с diff. Ревизию
   *  НЕ создаёт (это не правка позиций), хэш-цепочку ревизий не трогает. */
  app.post<{ Params: { id: string } }>(
    "/:id/agreement",
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const parsed = AgreementBody.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      const [report] = await db
        .select()
        .from(damageReports)
        .where(eq(damageReports.id, id));
      if (!report) return reply.code(404).send({ error: "not found" });
      const from = report.clientAgreement;
      const to = parsed.data.agreement;
      if (from !== to) {
        await db
          .update(damageReports)
          .set({ clientAgreement: to, updatedAt: new Date() })
          .where(eq(damageReports.id, id));
        await logActivity(req, {
          entity: "damage_report",
          entityId: id,
          action: "agreement",
          // «Аренда #NNNN» в начале — чтобы лента подтянула контекст «по какой
          // аренде» (резолвер парсит номер аренды из summary).
          summary: `Аренда #${String(report.rentalId).padStart(4, "0")}: согласование акта #${id} «${AGREEMENT_LABEL[from] ?? from}» → «${AGREEMENT_LABEL[to] ?? to}»`,
          diff: {
            agreement: {
              label: "Согласование",
              from: AGREEMENT_LABEL[from] ?? from,
              to: AGREEMENT_LABEL[to] ?? to,
              kind: "text",
            },
          },
        });
      }
      return await loadReportFull(id);
    },
  );

  /** Печатная форма акта. format=html (preview) | docx (Word-скачивание). */
  app.get<{
    Params: { id: string };
    Querystring: { format?: string };
  }>("/:id/document", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id))
      return reply.code(400).send({ error: "bad id" });
    const bundle = await loadDamageBundle(id);
    if (!bundle) return reply.code(404).send({ error: "not found" });
    const format = req.query.format === "docx" ? "docx" : "html";
    if (format === "html") {
      const html = await renderDamageHtml(bundle);
      reply
        .header("Content-Type", "text/html; charset=utf-8")
        .removeHeader("X-Frame-Options")
        .header(
          "Content-Security-Policy",
          "frame-ancestors 'self' https://crm.hulkbike.ru https://crm.104-128-128-96.sslip.io",
        );
      return reply.send(html);
    }
    const wordHtml = await renderDamageHtmlForWord(bundle);
    const filename = `Акт о повреждениях ${String(id).padStart(4, "0")}.doc`;
    reply
      .header("Content-Type", "application/msword; charset=utf-8")
      .header(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      );
    return reply.send(wordHtml);
  });

  /** Досудебная претензия по акту — отдельный документ для случая
   *  когда клиент не согласен с актом. */
  app.get<{
    Params: { id: string };
    Querystring: { format?: string; days?: string };
  }>("/:id/claim", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id))
      return reply.code(400).send({ error: "bad id" });
    const bundle = await loadClaimBundle(id);
    if (!bundle) return reply.code(404).send({ error: "not found" });
    // F2: срок добровольной оплаты (дней) задаёт оператор. По умолчанию 21,
    // зажимаем в разумные рамки 1..180.
    const dueDays = (() => {
      const n = Number(req.query.days);
      if (!Number.isFinite(n)) return 21;
      return Math.min(180, Math.max(1, Math.round(n)));
    })();
    const format = req.query.format === "docx" ? "docx" : "html";
    if (format === "html") {
      const html = await renderClaimHtml(bundle, dueDays);
      reply
        .header("Content-Type", "text/html; charset=utf-8")
        .removeHeader("X-Frame-Options")
        .header(
          "Content-Security-Policy",
          "frame-ancestors 'self' https://crm.hulkbike.ru https://crm.104-128-128-96.sslip.io",
        );
      return reply.send(html);
    }
    const wordHtml = await renderClaimHtmlForWord(bundle, dueDays);
    const filename = `Досудебная претензия ${String(id).padStart(4, "0")}.doc`;
    reply
      .header("Content-Type", "application/msword; charset=utf-8")
      .header(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      );
    return reply.send(wordHtml);
  });

  /** Удалить акт (cascade на items; платежи остаются как обычные). */
  app.delete<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id))
      return reply.code(400).send({ error: "bad id" });
    if (req.user?.role === "mechanic")
      return reply.code(403).send({error:"forbidden", message:"Удаление акта недоступно механику."});
    const before = await loadReportFull(id);
    if (!before) return reply.code(404).send({error:"not found"});
    if (before.paidSum) paymentConflict("По акту уже есть платежи — удаление заблокировано.");
    if (before.settlement) paymentConflict("По акту есть зафиксированная договорённость. Удаление недоступно.");
    let confirmedBy: string | null = null;
    if (!await requireDirectorApproval(app, req, reply, "damage_settlement", () => ({
      summary: `Удалить акт №${id} · аренда №${before.rentalId}`,
      facts: [
        {label:"Редакция акта",value:String(before.revisionNo)},
        {label:"Ущерб",value:money(before.total)},
        {label:"Вернётся на залог",value:money(before.depositCovered)},
      ],
    }), decision => { confirmedBy = decision.name; })) return;
    await withCaseLock(async tx => {
      const {report, rental} = await lockedDamage(tx, id);
      if (report.revisionNo !== before.revisionNo || report.settlement)
        paymentConflict("Акт изменился. Обновите данные и подтвердите удаление заново.");
      // Проверим — нет ли РЕАЛЬНЫХ платежей (тогда удалять нельзя без отвязки).
      // deposit_forfeit — внутренняя запись зачёта залога (не живые деньги),
      // её из проверки исключаем и снимаем вместе с актом (ниже).
      const sumRows = await tx
        .select({
          paidSum: sum(payments.amount),
        })
        .from(payments)
        .where(
          and(
            eq(payments.damageReportId, id),
            ne(payments.type, "deposit_forfeit"),
          ),
        );
      const paidSum = sumRows[0]?.paidSum;
      if (paidSum && Number(paidSum) > 0) {
        paymentConflict("По акту уже есть платежи — удаление заблокировано.");
      }
      // Снимаем зачёт залога: удаляем deposit_forfeit (иначе остался бы
      // «осиротевший» платёж, продолжающий капать в выручку) и возвращаем
      // удержанную сумму обратно на залог аренды.
      if ((report.depositCovered ?? 0) > 0) {
        await syncDepositForfeit(tx, report.rentalId, id, 0, report.createdAt);
        const deposit = remainingSecurity(rental.deposit, rental.depositOriginal, -report.depositCovered, rental.depositReturned);
        await tx.update(rentals).set({deposit}).where(eq(rentals.id, rental.id));
      }
      // Партия 23.10: акт удалён (проверки пройдены) — его дело в «Должниках» закрываем с пометкой,
      // иначе оно осталось бы сиротой с суммой без акта.
      {
        const cs = await tx.select().from(debtors).where(eq(debtors.damageReportId, id));
        for (const c of cs) {
          if (String(c.stage).startsWith("closed_")) continue;
          await tx
            .update(debtors)
            .set({
              stage: "closed_written_off",
              clientStatus: "closed",
              stageEnteredAt: new Date(),
              closedAt: new Date(),
              closedReason: `Акт о повреждениях #${id} удалён`,
              updatedAt: new Date(),
            })
            .where(eq(debtors.id, c.id));
          await tx.insert(debtorStageEvents).values({
            debtorId: c.id,
            fromStage: c.stage,
            toStage: "closed_written_off",
            reason: `акт о повреждениях #${id} удалён`,
            userId: getUserId(req),
          });
        }
      }
      await tx.delete(damageReports).where(eq(damageReports.id, id));
      await logActivity(req, {
        entity: "rental",
        entityId: report.rentalId,
        action: "damage_report_deleted",
        summary: `Акт о повреждениях #${id} удалён`,
        meta: { damageReportId: id, confirmedBy, returnedToSecurity: report.depositCovered, total: report.total },
      }, tx);
    });
    return reply.code(204).send();
  });

  /**
   * Загрузить фото/видео повреждения к акту. multipart/form-data, поле 'file'.
   * Принимает image/* и video/*. Фото получают thumb/view-варианты, видео —
   * хранится как есть. Оператор делает это прямо при приёмке с телефона.
   */
  app.post<{ Params: { id: string } }>("/:id/media", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const [report] = await db
      .select()
      .from(damageReports)
      .where(eq(damageReports.id, id));
    if (!report) return reply.code(404).send({ error: "not found" });
    const parts = req.parts({
      limits: { fileSize: MAX_DAMAGE_MEDIA_SIZE, files: 1 },
    });
    let fileBuf: Buffer | null = null;
    let fileName = "media";
    let mimeType = "application/octet-stream";
    let durationSec: number | null = null;
    for await (const part of parts) {
      if (part.type === "file") {
        fileBuf = await part.toBuffer();
        fileName = part.filename;
        mimeType = part.mimetype;
      } else if (part.type === "field" && part.fieldname === "durationSec") {
        const n = Number(part.value);
        if (Number.isFinite(n) && n > 0) durationSec = Math.round(n);
      }
    }
    if (!fileBuf) return reply.code(400).send({ error: "file required" });
    // Единая точка сохранения медиа (фото → ready; H.264 → ready как есть;
    // HEVC/иное → фоновый транскод). Логика в storeOneDamageMedia.
    const row = await storeOneDamageMedia(app.log, {
      reportId: id,
      draftToken: null,
      keyPrefix: `damages/${id}`,
      fileBuf,
      fileName,
      mimeType,
      durationSec,
      userId: getUserId(req),
    });
    if (!row) {
      return reply.code(400).send({
        error: "unsupported_media",
        message: "К акту прикладываются только фото и видео.",
      });
    }
    await logActivity(req, {
      entity: "damage_report",
      entityId: id,
      action: "media_added",
      summary: `К акту #${id} добавлено ${
        row.kind === "photo" ? "фото" : "видео"
      } повреждения`,
      meta: { mediaId: row.id, kind: row.kind },
    });
    return reply.code(201).send(row);
  });

  /** Удалить медиа повреждения (из S3 + БД). */
  app.delete<{ Params: { mediaId: string } }>(
    "/media/:mediaId",
    async (req, reply) => {
      const mediaId = Number(req.params.mediaId);
      if (!Number.isFinite(mediaId))
        return reply.code(400).send({ error: "bad id" });
      const [row] = await db
        .select()
        .from(damageReportMedia)
        .where(eq(damageReportMedia.id, mediaId));
      if (!row) return reply.code(404).send({ error: "not found" });
      // removeObject теперь сам чистит image-варианты (thumb/view) — не
      // оставляем сирот в хранилище. Для видео-mp4 вариантов нет (no-op).
      await removeObject(row.fileKey).catch(() => {});
      if (row.posterKey) await removeObject(row.posterKey).catch(() => {});
      await db
        .delete(damageReportMedia)
        .where(eq(damageReportMedia.id, mediaId));
      return reply.code(204).send();
    },
  );

  /**
   * Part B: загрузить медиа НОВОГО (ещё не сохранённого) акта по draft-токену.
   * Кладём как «сироту» (reportId=null, draft_token=token); при сохранении
   * акта привязываем. multipart: file, durationSec?, draftToken.
   */
  app.post("/draft-media", async (req, reply) => {
    const parts = req.parts({
      limits: { fileSize: MAX_DAMAGE_MEDIA_SIZE, files: 1 },
    });
    let fileBuf: Buffer | null = null;
    let fileName = "media";
    let mimeType = "application/octet-stream";
    let durationSec: number | null = null;
    let draftToken: string | null = null;
    for await (const part of parts) {
      if (part.type === "file") {
        fileBuf = await part.toBuffer();
        fileName = part.filename;
        mimeType = part.mimetype;
      } else if (part.type === "field") {
        if (part.fieldname === "durationSec") {
          const n = Number(part.value);
          if (Number.isFinite(n) && n > 0) durationSec = Math.round(n);
        } else if (part.fieldname === "draftToken") {
          draftToken = String(part.value).slice(0, 80) || null;
        }
      }
    }
    if (!fileBuf) return reply.code(400).send({ error: "file required" });
    if (!draftToken)
      return reply.code(400).send({ error: "draftToken required" });
    const row = await storeOneDamageMedia(app.log, {
      reportId: null,
      draftToken,
      keyPrefix: `damages/draft/${draftToken}`,
      fileBuf,
      fileName,
      mimeType,
      durationSec,
      userId: getUserId(req),
    });
    if (!row)
      return reply.code(400).send({
        error: "unsupported_media",
        message: "Прикладываются только фото и видео.",
      });
    return reply.code(201).send(row);
  });

  /** Part B: список draft-медиа по токену (восстановление формы после F5). */
  app.get<{ Querystring: { token?: string } }>(
    "/draft-media",
    async (req, reply) => {
      const token = req.query.token;
      if (!token) return reply.code(400).send({ error: "token required" });
      const rows = await db
        .select()
        .from(damageReportMedia)
        .where(eq(damageReportMedia.draftToken, token))
        .orderBy(asc(damageReportMedia.id));
      return { items: rows };
    },
  );
}

/**
 * Сохраняет ОДНО медиа ущерба: фото → variants + ready; видео → оригинал +
 * processing + фоновый транскод. Привязка через reportId ИЛИ draftToken,
 * keyPrefix — папка в S3. Возвращает строку, либо null если тип не фото/видео.
 */
async function storeOneDamageMedia(
  log: FastifyBaseLogger,
  opts: {
    reportId: number | null;
    draftToken: string | null;
    keyPrefix: string;
    fileBuf: Buffer;
    fileName: string;
    mimeType: string;
    durationSec: number | null;
    userId: number | null;
  },
): Promise<typeof damageReportMedia.$inferSelect | null> {
  const kind = mediaKindFromMime(opts.mimeType);
  if (!kind) return null;
  const common = {
    reportId: opts.reportId,
    draftToken: opts.draftToken,
    fileName: opts.fileName,
    mimeType: opts.mimeType,
    size: opts.fileBuf.length,
    durationSec: opts.durationSec,
    uploadedByUserId: opts.userId,
  };
  if (kind === "photo") {
    const key = makeFileKey(opts.keyPrefix, opts.fileName);
    await putObjectWithImageVariants(key, opts.fileBuf, opts.mimeType);
    const [row] = await db
      .insert(damageReportMedia)
      .values({ ...common, kind: "photo", fileKey: key, status: "ready" })
      .returning();
    return row ?? null;
  }
  // Видео. H.264 → faststart-ремукс (прогрессивное проигрывание: играет по мере
  // загрузки) + обложка, сразу ready, БЕЗ фонового шага. HEVC/VP9/иное →
  // оригинал + фоновый транскод в H.264 (чтобы играло на чужих устройствах).
  const { codec, mp4, poster } = await inspectVideoForServe(
    opts.fileBuf,
    opts.fileName,
  );
  if (codec === "h264") {
    const base = opts.fileName.replace(/\.[^.]+$/, "") || "video";
    const useRemux = mp4 != null; // faststart-версия, если ремукс удался
    const fileKey = makeFileKey(
      opts.keyPrefix,
      useRemux ? `${base}.mp4` : opts.fileName,
    );
    await putObject(
      fileKey,
      useRemux ? mp4! : opts.fileBuf,
      useRemux ? "video/mp4" : opts.mimeType,
    );
    let posterKey: string | null = null;
    if (poster) {
      const pk = makeFileKey(opts.keyPrefix, `${base}.jpg`);
      try {
        await putObjectWithImageVariants(pk, poster, "image/jpeg");
        posterKey = pk;
      } catch {
        posterKey = null;
      }
    }
    const [row] = await db
      .insert(damageReportMedia)
      .values({
        ...common,
        kind: "video",
        fileKey,
        posterKey,
        mimeType: useRemux ? "video/mp4" : opts.mimeType,
        size: useRemux ? mp4!.length : opts.fileBuf.length,
        status: "ready",
      })
      .returning();
    return row ?? null;
  }
  // HEVC/VP9/иное → оригинал + фоновый транскод в H.264.
  const origKey = makeFileKey(opts.keyPrefix, opts.fileName);
  await putObject(origKey, opts.fileBuf, opts.mimeType);
  const [row] = await db
    .insert(damageReportMedia)
    .values({ ...common, kind: "video", fileKey: origKey, status: "processing" })
    .returning();
  if (row)
    void processDamageVideo(
      log,
      row.id,
      opts.keyPrefix,
      opts.fileBuf,
      opts.fileName,
      origKey,
    );
  return row ?? null;
}
