import { parkingPlan, walletUse } from "../services/rentalCollection.js";
import { paymentConflict } from "../services/rentalDeposit.js";
import { debit, walletSchema, assertAllowed, depositNote } from "../services/clientWallet.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { parkingSessions, payments, rentals, noteStickers, clients } from "../db/schema.js";
import { logActivity } from "../services/activityLog.js";
import { insertSplitPayment, splitMethodText } from "../services/splitPayment.js";
import { keyRequired, requireDirectorApproval } from "./approvals.js";
import { DAY, MAX_DAYS, RATE, day, distance, finish, plus, price, ru, rub, running, withinReturnDate } from "../services/parkingTerms.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Session = typeof parkingSessions.$inferSelect;
type Rental = typeof rentals.$inferSelect;
const payment = z.object({
  wallet:walletSchema.optional(),
  amount: z.number().int().positive(),
  method: z.enum(["cash", "card", "transfer", "deposit", "mixed"]).default("cash"),
  cashAmount: z.number().int().nonnegative().optional(),
}).strict();
type Payment = z.infer<typeof payment>;
function paymentText(p:Payment) {
  const deposit=p.wallet?.amount??0;
  return (deposit===p.amount?"С депозита":splitMethodText(p.amount-deposit,p.method,p.cashAmount))+
    (deposit===p.amount?"":depositNote(deposit));
}
const start = z.object({
  startDate: z.string().date(),
  endDate: z.string().date().optional(),
  freeFirstDay: z.boolean().default(true),
  free: z.boolean().default(false),
  expectedCharge: z.number().int().positive().optional(),
  payment: payment.optional(),
}).strict();
const stop = z.union([
  z.object({ resumeDate: z.string().date().optional() }).strict(),
  z.object({ lastParkingDate: z.string().date(), returnDate: z.string().date() }).strict(),
]);
const forgive = z.object({
  mode: z.enum(["balance", "full"]),
  reason: z.string().trim().max(300).optional(),
  expectedPaid: z.number().int().nonnegative(),
  expectedAmount: z.number().int().nonnegative(),
}).strict();
const pay = payment.extend({ paidAt: z.string().datetime().optional(), expectedDue: z.number().int().positive().optional(), sessionId: z.number().int().positive().optional() });

class ParkingError extends Error {
  constructor(public code: string, message: string, public status = 409) { super(message); }
}
function requireInput<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) throw new ParkingError("validation", "Проверьте даты и параметры паркинга.", 400);
  return result.data;
}
function currentOnly(r: Rental) {
  if (r.status !== "active" || r.archivedAt)
    throw new ParkingError("inactive", "Менять срок можно только у активной аренды.");
}
const range = (s: Pick<Session,"startDate"|"days"|"endDate">) => s.days === 0
  ? `с ${ru(s.startDate)} · 0 дн.` : `${ru(s.startDate)}–${ru(s.endDate)} · ${s.days} дн.`;
export { range as parkingRange };
const plan = (r: Rental, delta: number) => new Date(r.endPlannedAt.getTime() + delta * DAY);
const terms = (s: Pick<Session,"waiver"|"ratePerDay"|"freeFirstDay">) =>
  s.waiver === "full" ? "Бесплатно весь период" : s.waiver === "balance" ? "Долг списан, внесённая оплата сохранена" :
  !s.ratePerDay ? "Бесплатно весь период" :
  `${rub(s.ratePerDay)}/день${s.freeFirstDay ? ", первый день бесплатно" : " с первого дня"}`;
const state = (s: Session) => ({
  startDate: s.startDate, endDate: s.endDate, days: s.days, prepaid: s.prepaid,
  ratePerDay: s.ratePerDay, freeFirstDay: s.freeFirstDay, waiver: s.waiver,
  amount: s.amount, paidAmount: s.paidAmount, status: s.status,
});
const due = (s: Pick<Session,"amount"|"paidAmount">) => Math.max(0, s.amount - s.paidAmount);
const changed = () => new ParkingError("parking_changed", "Данные паркинга изменились. Обновите карточку.");

async function shift(tx: Tx, r: Rental, delta: number) {
  if (delta) await tx.update(rentals).set({ endPlannedAt: plan(r, delta), updatedAt: new Date() })
    .where(eq(rentals.id, r.id));
}
async function credit(tx: Tx, r: Rental, refund: number) {
  if (!refund) return;
  const [client] = await tx.update(clients)
    .set({ depositBalance: sql`${clients.depositBalance} + ${refund}` })
    .where(eq(clients.id, r.clientId)).returning({ id: clients.id });
  if (!client) throw changed();
}
function stickerText(s: Session) {
  return `Паркинг ${!s.prepaid && s.status === "active" ? "с " + ru(s.startDate) + " · до снятия" : range(s)} · ${terms(s)}`;
}
async function syncSticker(tx: Tx, s: Session, remove = false) {
  if (!s.stickerId) return;
  const where = and(eq(noteStickers.id, s.stickerId), eq(noteStickers.entityId, s.rentalId),
    eq(noteStickers.entity, "rental"), eq(noteStickers.kind, "parking"));
  if (remove || s.status === "ended") await tx.delete(noteStickers).where(where);
  else await tx.update(noteStickers).set({ text: stickerText(s) }).where(where);
}

// Расчёт, предъявленный директору, сохраняем в журнале вместе со снимком до изменения.
function breakdown(r: Rental, s: Omit<Session, "id" | "stickerId" | "createdAt">, delta: number, prev?: Session, refund = 0) {
  return [
    { label: "Аренда", value: "#" + String(r.id).padStart(4, "0") },
    { label: "Паркинг", value: prev && range(prev) !== range(s) ? range(prev) + " → " + range(s) : range(s) },
    { label: "Условия", value: terms(s) },
    { label: "Начислено", value: prev && prev.amount !== s.amount ? rub(prev.amount) + " → " + rub(s.amount) : rub(s.amount) },
    { label: "Оплачено", value: prev && prev.paidAmount !== s.paidAmount ? rub(prev.paidAmount) + " → " + rub(s.paidAmount) : rub(s.paidAmount) },
    { label: "Долг", value: prev && due(prev) !== due(s) ? rub(due(prev)) + " → " + rub(due(s)) : rub(due(s)) },
    { label: "Возврат скутера", value: ru(day(r.endPlannedAt)) + (delta ? " → " + ru(day(plan(r, delta))) : " · без изменений") },
    ...(refund ? [{ label: "На депозит клиента", value: "+" + rub(refund) }] : []),
  ];
}
// В журнал пишется фактическое решение. При отключённом ключе его нет.
const confirmations = new WeakMap<FastifyRequest, string>();
function approve(app: FastifyInstance, req: FastifyRequest, reply: FastifyReply, action: string,
  describe: Parameters<typeof requireDirectorApproval>[4]) {
  return requireDirectorApproval(app, req, reply, action, describe, decision => {
    confirmations.set(req, decision.requestId
      ? `Подтверждение директора №${decision.requestId} · ${decision.name}`
      : `Подтверждено из аккаунта директора · ${decision.name}`);
  });
}

type Fact = { label: string; value: string };
async function record(tx: Tx, req: FastifyRequest | null, r: Rental, s: Session, action: string,
  title: string, delta: number, prev?: Session, refund = 0, extra: Fact[] = [], meta: object = {}) {
  const facts = [...breakdown(r, s, delta, prev, refund), ...extra];
  const confirmed = !req ? "Автоматически по условиям паркинга" : confirmations.get(req);
  await logActivity(req, {
    entity: "rental", entityId: r.id, action,
    summary: [title, ...facts.map(f => f.label + " " + f.value), confirmed].filter(Boolean).join(" · "),
    meta: { directorApproved: !!req && !!confirmed, sessionId: s.id, clientId: r.clientId, parking: state(s), before: prev && state(prev),
      delta, refund, endBefore: day(r.endPlannedAt), endAfter: day(plan(r, delta)),
      parkingTitle: title, parkingFacts: facts, confirmed, ...meta },
  }, tx);
}

// Открытую сессию догоняем по уже утверждённым условиям, в том числе при
// одновременном открытии CRM несколькими менеджерами. Сначала блокируем аренду.
async function advance(rentalId: number, sid: number, today: string) {
  await db.transaction(async tx => {
    const [r] = await tx.select().from(rentals).where(eq(rentals.id, rentalId)).for("update");
    if (!r || r.status !== "active" || r.archivedAt) return;
    const [s] = await tx.select().from(parkingSessions)
      .where(and(eq(parkingSessions.id, sid), eq(parkingSessions.rentalId, rentalId))).for("update");
    if (!s || s.status !== "active") return;
    const next = s.prepaid ? { days: s.days, endDate: s.endDate, ended: today > s.endDate } : running(s.startDate, today);
    if (!next.ended && s.days === next.days) return;
    const delta = next.days - s.days;
    const [updated] = await tx.update(parkingSessions).set({
      days: next.days, endDate: next.endDate, amount: s.prepaid ? s.amount : price(s, next.days).amount,
      status: next.ended ? "ended" : "active", endedAt: next.ended ? new Date() : null,
    }).where(eq(parkingSessions.id, sid)).returning();
    await shift(tx, r, delta);
    await syncSticker(tx, updated!);
    await record(tx, null, r, updated!, next.ended ? "parking_auto_ended" : "parking_accrued",
      next.ended ? "Паркинг завершён по сроку" : "Учтены дни паркинга", delta, s);
  });
}

// Порядок сессий — от первой к последней. Блокировки аренды и сессий
// уже взяты вызывающей транзакцией. Снимок нужен для безопасной отмены.
export async function allocateParking(tx: Tx, sessions: Session[], amount: number, expectedDue?: number) {
  const allocations: { sessionId: number; amount: number; paidBefore: number }[] = [];
  const parts: Fact[] = [];
  for (const { session: s, take } of parkingPlan(sessions, amount, expectedDue)) {
    await tx.update(parkingSessions).set({ paidAmount: s.paidAmount + take }).where(eq(parkingSessions.id, s.id));
    allocations.push({ sessionId: s.id, amount: take, paidBefore: s.paidAmount });
    parts.push({ label: range(s), value: `принято ${rub(take)}, долг ${rub(due(s))} → ${rub(due(s) - take)}` });
  }
  return { allocations, parts };
}

async function collect(tx: Tx, req: FastifyRequest, r: Rental, sessions: Session[], p: Payment, createdWithSessionId?: number, paidAt = new Date()) {
  const { allocations, parts } = await allocateParking(tx, sessions, p.amount);
  if(p.method==="deposit"&&p.wallet)throw changed();
  if (p.method === "mixed" && (!p.cashAmount || p.cashAmount >= p.amount - (p.wallet?.amount ?? 0)))
    paymentConflict("Введите обе части оплаты паркинга.");
  const walletLots = await walletUse(tx, r.clientId, p.method === "deposit" ? p.amount : p.wallet?.amount ?? 0);
  const depositSpent = p.method === "deposit" ? p.amount : await debit(tx,"parking",r.clientId,p.amount,p.wallet);
  if (p.method==="deposit") {
    await assertAllowed(tx,"parking");
    const [c] = await tx.update(clients).set({ depositBalance: sql`${clients.depositBalance} - ${depositSpent}` })
      .where(and(eq(clients.id, r.clientId), sql`${clients.depositBalance} >= ${depositSpent}`)).returning({ id: clients.id });
    if (!c) throw new ParkingError("insufficient_deposit", "Недостаточно средств на депозите клиента.", 400);
  }
  const base = { rentalId: r.id, type: "parking" as const, paid: true, paidAt,
    receivedByUserId: req.user.userId, note: "Оплата паркинга" };
  const snapshot = { kind: "parking", allocations, depositSpent, walletLots, receiptAmount: p.amount, clientId: r.clientId };
  if (p.wallet) {
    const due=p.amount-depositSpent;
    const cash=p.method==="cash"?due:p.method==="mixed"?p.cashAmount??0:0;
    const parts=([{method:"deposit",amount:depositSpent},{method:"cash",amount:cash},
      {method:p.method==="card"?"card":"transfer",amount:due-cash}] as const).filter(x=>x.amount>0);
    const pairedPaymentIds:number[]=[];
    for(const [index,part] of parts.entries()){
      const [row]=await tx.insert(payments).values({...base,...part,rollbackSnapshot:
        index===parts.length-1?{...snapshot,pairedPaymentIds}:null}).returning({id:payments.id});
      pairedPaymentIds.push(row!.id);
    }
  } else if (p.method === "deposit" || p.method === "card")
    await tx.insert(payments).values({ ...base, amount: p.amount, method: p.method, rollbackSnapshot: snapshot });
  else await insertSplitPayment(tx, base, p.amount, p.method, p.cashAmount, snapshot);
  const confirmed = confirmations.get(req);
  const title = `Оплата паркинга · ${rub(p.amount)} ${paymentText(p)}`;
  await logActivity(req, { entity: "rental", entityId: r.id, action: "parking_paid",
    summary: `${title} · аренда #${r.id} · ${parts.map(f => f.label + " " + f.value).join(" · ")}${confirmed ? " · " + confirmed : ""}`,
    meta: { directorApproved: !!confirmed, paidOn: day(paidAt), paidAt: paidAt.toISOString(), parking: { amount: p.amount }, parkingTitle: title, parkingFacts: parts,
      method: depositSpent===p.amount?"deposit":p.method, depositSpent,allocations, createdWithSessionId, confirmed },
  }, tx);
}

export async function parkingRoutes(app: FastifyInstance) {
  app.get("/parking", async () => {
    const live = db.select({ id: rentals.id }).from(rentals).where(isNull(rentals.archivedAt));
    const list = () => db.select().from(parkingSessions)
      .where(inArray(parkingSessions.rentalId, live)).orderBy(desc(parkingSessions.id));
    const rows = await list();
    const today = day(new Date());
    const pending = rows.filter(s => s.status === "active" && (s.prepaid ? today > s.endDate :
      running(s.startDate, today).days !== s.days || running(s.startDate, today).ended));
    for (const s of pending) await advance(s.rentalId, s.id, today);
    return { items: pending.length ? await list() : rows };
  });

  type Params = { id: string; sid?: string };
  async function change(req: FastifyRequest<{ Params: Params }>, reply: FastifyReply,
    fn: (tx: Tx, r: Rental, sessions: Session[], today: string) => Promise<unknown>) {
    if (req.user.role === "mechanic") return reply.code(403).send({ error: "forbidden" });
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return reply.code(400).send({ error: "bad_id" });
    try {
      return await db.transaction(async tx => {
        const [r] = await tx.select().from(rentals).where(eq(rentals.id, id)).for("update");
        if (!r || r.archivedAt) throw new ParkingError("not_found", "Аренда не найдена.", 404);
        const sessions = await tx.select().from(parkingSessions).where(eq(parkingSessions.rentalId, id))
          .orderBy(parkingSessions.startDate, parkingSessions.id).for("update");
        return fn(tx, r, sessions, day(new Date()));
      });
    } catch (e) {
      if (!(e instanceof ParkingError)) throw e;
      return reply.code(e.status).send({ error: e.code, message: e.message });
    }
  }

  app.post<{ Params: Params }>("/:id/parking", async (req, reply) =>
    change(req, reply, async (tx, r, sessions, today) => {
      currentOnly(r);
      const d = requireInput(start, req.body);
      const { startDate, endDate } = d;
      if (startDate < day(r.startAt)) throw new ParkingError("before_issue", "Паркинг не может начаться до выдачи.", 400);
      const planned = day(r.endPlannedAt);
      if (!withinReturnDate(startDate, endDate, planned, today))
        throw new ParkingError("after_return", `Выберите паркинг на период с началом не позднее ${ru(planned)} или сначала продлите аренду.`, 400);
      const last = plus(startDate, MAX_DAYS - 1);
      if (endDate && (endDate < startDate || endDate > last))
        throw new ParkingError("bad_range", "Укажите от 1 до 7 дней.", 400);
      if (sessions.some(s => (s.days > 0 || s.status === "active") && s.startDate <= (endDate ?? last) &&
        startDate <= (!s.prepaid && s.status === "active" ? plus(s.startDate, MAX_DAYS - 1) : s.endDate)))
        throw new ParkingError("parking_overlap", "Период пересекается с другим паркингом.", 400);
      const period = endDate ? { days: distance(startDate, endDate) + 1, endDate, ended: today > endDate } :
        running(startDate, today);
      const tariff = { startDate, freeFirstDay: !d.free && d.freeFirstDay, ratePerDay: d.free ? 0 : RATE,
        paidAmount: 0, waiver: null };
      const amount = price(tariff, period.days).amount;
      if (d.payment && (!endDate || d.payment.amount > amount || (d.expectedCharge ?? d.payment.amount) !== amount)) throw changed();
      const session = {
        ...tariff, rentalId: r.id, days: period.days, endDate: period.endDate, amount,
        prepaid: !!endDate, status: period.ended ? "ended" : "active", endedAt: period.ended ? new Date() : null,
        createdByUserId: req.user.userId, createdByName: req.user.login,
      };
      const title = d.free ? "Бесплатный паркинг" : endDate ? "Паркинг на период" : "Паркинг до снятия";
      const extra = [
        ...(!endDate ? [{ label: "Лимит", value: `до ${ru(last)} включительно (7 дней)` }] : []),
        ...(d.payment ? [{ label: "Принять сразу", value: rub(d.payment.amount) + " " + paymentText(d.payment) }]
          : endDate && amount > 0 ? [{ label: "Оплата", value: "Позже, к оплате " + rub(amount) }] : []),
      ];
      const key = d.payment && !await keyRequired("parking_set") ? "parking_paid" : "parking_set";
      if (!await approve(app, req, reply, key, () => ({
        summary: `${title} · аренда #${r.id}`,
        facts: [...breakdown(r, { ...session, paidAmount: d.payment?.amount ?? 0 }, period.days), ...extra],
      }))) return;
      const [created] = await tx.insert(parkingSessions).values(session).returning();
      if (!created) throw changed();
      await shift(tx, r, created.days);
      if (!period.ended) {
        const [note] = await tx.insert(noteStickers).values({
          entity: "rental", entityId: r.id, kind: "parking", color: "blue", text: stickerText(created),
          createdByUserId: req.user.userId, createdByName: req.user.login,
        }).returning({ id: noteStickers.id });
        created.stickerId = note!.id;
        await tx.update(parkingSessions).set({ stickerId: note!.id }).where(eq(parkingSessions.id, created.id));
      }
      await record(tx, req, r, created, "parking_set", title, created.days, undefined, 0, extra);
      if (d.payment) {
        await collect(tx, req, r, [created], d.payment, created.id);
        created.paidAmount = d.payment.amount;
      }
      return { session: created };
    }));

  app.post<{ Params: Params }>("/:id/parking/:sid/end", async (req, reply) =>
    change(req, reply, async (tx, r, sessions, today) => {
      currentOnly(r);
      const s = sessions.find(x => x.id === Number(req.params.sid));
      if (!s || s.status !== "active") throw changed();
      const d = requireInput(stop, req.body ?? {});
      // Старый клиент снимает в конце текущего дня. Новый явно выбирает
      // первый день проката, включая вариант «с завтрашнего дня».
      const last = s.prepaid ? s.endDate : plus(s.startDate, MAX_DAYS - 1);
      const atReturn = "lastParkingDate" in d;
      if (atReturn && (d.lastParkingDate < s.startDate || d.lastParkingDate > d.returnDate || d.returnDate > today))
        throw new ParkingError("bad_return", "Последний день паркинга не может быть позже сдачи скутера.", 400);
      const resumeDate = atReturn ? plus(d.lastParkingDate, 1) : d.resumeDate ?? plus(today < last ? today : last, 1);
      const result = finish(s, resumeDate);
      if (s.startDate > today || !result || resumeDate > plus(today, 1))
        throw new ParkingError("bad_resume", "Проверьте первый день возобновления аренды.", 400);
      if (result.days === 0 && req.user?.role !== "director")
        throw new ParkingError("director_only", "Отменить весь паркинг может только директор.", 403);
      const { days, delta, endDate, amount, paidAmount, refund } = result;
      const patch = { days, endDate, amount, paidAmount, status: "ended", endedAt: new Date() };
      const title = atReturn ? "Паркинг завершён по " + ru(d.lastParkingDate) + " включительно" : "Аренда возобновлена с " + ru(resumeDate);
      const extra = atReturn ? [{ label: "Дата в форме возврата", value: ru(d.returnDate) }] : [];
      if (!await approve(app, req, reply, "parking_ended", () => ({
        summary: atReturn ? "Завершить паркинг по " + ru(d.lastParkingDate) + " включительно" : "Возобновить аренду с " + ru(resumeDate),
        facts: [...breakdown(r, { ...s, ...patch }, delta, s, refund), ...extra],
      }))) return;
      const [updated] = await tx.update(parkingSessions).set(patch).where(eq(parkingSessions.id, s.id)).returning();
      await shift(tx, r, delta);
      await credit(tx, r, refund);
      await syncSticker(tx, updated!);
      await record(tx, req, r, updated!, "parking_ended", title, delta, s, refund, extra, atReturn ? d : { resumeDate });
      return { session: updated, refund, endPlannedAt: plan(r, delta) };
    }));

  app.post<{ Params: Params }>("/:id/parking/:sid/forgive", async (req, reply) =>
    change(req, reply, async (tx, r, sessions) => {
      const d = requireInput(forgive, req.body);
      const s = sessions.find(x => x.id === Number(req.params.sid));
      if (!s || !s.ratePerDay || s.waiver || !s.amount || s.amount !== d.expectedAmount ||
          s.paidAmount !== d.expectedPaid || (d.mode === "balance" && !due(s))) throw changed();
      const refund = d.mode === "full" ? s.paidAmount : 0;
      const paidAmount = s.paidAmount - refund;
      const patch = { waiver: d.mode, amount: paidAmount, paidAmount };
      const title = refund ? "Паркинг стал бесплатным, оплата возвращена на депозит"
        : d.mode === "balance" ? "Списан остаток долга за паркинг" : "Списан долг за паркинг, весь период бесплатный";
      const summary = refund ? "Сделать паркинг бесплатным и вернуть " + rub(refund) + " на депозит"
        : "Списать долг за паркинг " + rub(due(s));
      const extra = [
        ...(due(s) ? [{ label: "Списать долг", value: rub(due(s)) }] : []),
        ...(s.status === "active" && !s.prepaid ? [{ label: "До снятия", value: "Без новых начислений" }] : []),
        ...(d.reason ? [{ label: "Причина", value: d.reason }] : []),
      ];
      if (!await approve(app, req, reply, "parking_forgiven", () => ({
        summary,
        facts: [...breakdown(r, { ...s, ...patch }, 0, s, refund), ...extra],
      }))) return;
      const [updated] = await tx.update(parkingSessions).set(patch).where(eq(parkingSessions.id, s.id)).returning();
      await credit(tx, r, refund);
      await syncSticker(tx, updated!);
      await record(tx, req, r, updated!, "parking_forgiven", title, 0, s, refund, extra, { reason: d.reason, forgiven: due(s) });
      return { session: updated, refund };
    }));

  app.delete<{ Params: Params }>("/:id/parking/:sid", async (req, reply) =>
    req.user?.role !== "director"
      ? reply.code(403).send({error:"director_only",message:"Только директор может отменить оформленный паркинг."})
      : change(req, reply, async (tx, r, sessions) => {
      currentOnly(r);
      const s = sessions.find(x => x.id === Number(req.params.sid));
      if (!s || s.status !== "active") throw changed();
      const cleared = { ...s, days: 0, amount: 0, paidAmount: 0, status: "ended" };
      if (!await approve(app, req, reply, "parking_deleted", () => ({
        summary: "Отменить паркинг", facts: breakdown(r, cleared, -s.days, s, s.paidAmount),
      }))) return;
      await tx.delete(parkingSessions).where(eq(parkingSessions.id, s.id));
      await shift(tx, r, -s.days);
      await credit(tx, r, s.paidAmount);
      await syncSticker(tx, s, true);
      await record(tx, req, r, cleared, "parking_deleted", "Паркинг отменён", -s.days, s, s.paidAmount);
      return { ok: true, refund: s.paidAmount };
    }));

  app.post<{ Params: Params }>("/:id/parking/pay", async (req, reply) =>
    change(req, reply, async (tx, r, sessions) => {
      const d = requireInput(pay, req.body);
      const paidAt = d.paidAt ? new Date(d.paidAt) : new Date();
      if (day(paidAt) < day(r.startAt) || day(paidAt) > day(new Date()))
        throw new ParkingError("bad_date", "Проверьте дату оплаты паркинга.", 400);
      const list = sessions.filter(s => due(s) && (!d.sessionId || s.id === d.sessionId));
      const balance = list.reduce((sum, s) => sum + due(s), 0);
      // Сверяем под блокировкой, чтобы повторное подтверждение части долга не дало второй платёж.
      if (d.amount > balance || (d.expectedDue !== undefined && d.expectedDue !== balance)) throw changed();
      if (!await approve(app, req, reply, "parking_paid", () => ({
        summary: `Аренда #${r.id} · принять за паркинг ${rub(d.amount)}`,
        facts: [{ label: "Поступление", value: ru(day(paidAt)) }, { label: "Оплата", value: paymentText(d) }, { label: "Останется за паркинг", value: rub(balance - d.amount) },
          ...list.map(s => ({ label: range(s), value: "долг " + rub(due(s)) }))],
      }))) return;
      await collect(tx, req, r, list, d, undefined, paidAt);
      return { applied: d.amount };
    }));
}
