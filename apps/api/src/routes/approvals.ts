import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { appSettings, approvalRequests, users } from "../db/schema.js";
import { logActivity } from "../services/activityLog.js";
import { isFullAccessRole } from "../auth/permissions.js";
import { loadAuthUser } from "../auth/plugin.js";
import crypto from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ApprovalBrief } from "../services/approvalBrief.js";
import {
  TOTP_PERIOD_S,
  matchTotp,
  newTotpSecret,
  totpCode,
  totpStep,
} from "../services/totp.js";

/**
 * Пункт 1 — «Ключ директора».
 *
 * Отдельный пароль, который знает только настоящий директор (роли в CRM
 * пока не разделены — все работают под директорской сессией, поэтому
 * защита действий держится именно на этом ключе, а не на роли).
 *
 * Два пути подтвердить защищённое действие:
 *  1. Оператор знает ключ → вводит его в окне → POST /verify выдаёт
 *     короткоживущий pass (JWT 5 мин) → действие уходит с заголовком
 *     `x-director-approval: pass:<jwt>`.
 *  2. Оператор ключа не знает → POST / создаёт запрос-ожидание, директор
 *     видит его (в т.ч. с телефона: очередь «висящих подтверждений» с
 *     кратким отчётом операции), вводит ключ → approve. Оператор
 *     поллит GET /:id и, получив approved, выполняет действие с
 *     `x-director-approval: req:<id>` (запрос потребляется ровно один раз).
 *
 * Хэш ключа — app_settings['director_key_hash'] (bcrypt).
 *
 * 22.10 — «Меняющийся код» вместо постоянного ключа. Директор включает его
 * в настройках: секрет хранится только на сервере, код (6 цифр) меняется
 * каждые 30 секунд и виден лишь в аккаунте директора. В этом режиме
 * постоянный ключ больше не принимается — сохранённый браузером ключ
 * перестаёт что-либо открывать. Код одноразовый, подбор ограничен.
 * Сам директор (вошёл под своей учётной записью) подтверждает одним
 * нажатием — без ключа и кода (заголовок `x-director-approval: self`,
 * роль проверяется по базе, а не по словам клиента).
 */

// Перечень серверных проверок. Неизвестные действия всегда требуют согласования.
const rules = [
  ["Возвраты клиентам", "rental_change_cash", "Выдать сдачу за неполные сутки"],
  ["Возвраты клиентам", "period_refund", "Вернуть разницу при изменении периода"],
  ["Возвраты клиентам", "equipment_cash", "Вернуть деньги за экипировку"],
  ["Возвраты клиентам", "early_cash", "Вернуть деньги при досрочной сдаче"],
  ["Возвраты клиентам", "swap_cash", "Выдать разницу за замену скутера"],
  ["Возвраты клиентам", "wallet_payout", "Выдать средства с депозита"],
  ["Паркинг", "parking_set", "Поставить на паркинг"],
  ["Аренда", "damage_settlement", "Снизить сумму ущерба или удалить акт"],
  ["Паркинг", "parking_paid", "Принять оплату"],
  ["Паркинг", "parking_edit", "Изменить платёж"],
  ["Паркинг", "parking_ended", "Завершить досрочно"],
  ["Паркинг", "parking_forgiven", "Сделать паркинг бесплатным"],
  ["Паркинг", "parking_deleted", "Отменить паркинг"],
  ["Паркинг", "parking_rollback", "Отменить операцию паркинга"],
  ["Долги и штрафы", "debt_forgive", "Списать долг за аренду с его штрафом"],
  ["Долги и штрафы", "fine_forgive", "Списать только штраф"],
  ["Долги и штрафы", "debtor_close", "Закрыть дело без полной оплаты"],
  ["Долги и штрафы", "debtor_remove", "Удалить дело должника"],
  ["Продажи", "sales_profit_reveal", "Открыть скрытые показатели во вкладке"],
  ["Финансы", "finance_edit", "Изменить приход или расход"],
  ["Продажи", "urgent_investment_remove", "Удалить или уменьшить вложение в срочный выкуп"],
  ["Финансы", "finance_delete", "Удалить одну или несколько операций"],
  ["Аренда", "rental_delete", "Удалить аренду"],
  ["Аренда", "payment_edit", "Изменить платёж за аренду"],
  ["Аренда", "rollback_late", "Отменить давнюю операцию"],
  ["Аренда с выкупом", "buyout_markups", "Изменить наценки"],
  ["Аренда с выкупом", "buyout_settle", "Снизить наценку по сроку выкупа"],
  ["Аренда с выкупом", "buyout_agreed", "Закрыть выкуп по договорённости"],
  ["Аренда с выкупом", "buyout_custom", "Назначить произвольный тариф"],
  ["Скутеры", "scooter_status_change", "Сменить статус"],
  ["Скутеры", "scooter_remove", "Снять с учёта"],
  ["Скутеры", "scooter_purge", "Удалить безвозвратно"],
  ["Скутеры", "scooter_identity_change", "Изменить идентификационные данные"],
] as const;
const boundAction = (action: string) => action.startsWith("parking_") ||
  ["damage_settlement","equipment_cash","period_refund","rental_change_cash","early_cash","swap_cash","wallet_payout","fine_forgive", "debt_forgive", "finance_edit", "finance_delete", "urgent_investment_remove", "buyout_custom", "buyout_settle", "buyout_agreed"].includes(action);
export const keyRequired = async (action: string) =>
  !rules.some(([, id]) => id === action) || await getSetting("approval:" + action) !== "off";

const TOTP_SETTING = "director_totp_secret";
const TOTP_USED_SETTING = "director_totp_used_step";

async function getSetting(key: string): Promise<string | null> {
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, key));
  return row?.value ?? null;
}
/**
 * 22.10 (заказчик): меняющийся код — это и есть система защиты, без
 * выключателя и без постоянного ключа. Секрет создаётся сам при первом
 * обращении; дальше защищённые действия всегда требуют подтверждения
 * директора — одной кнопкой из его аккаунта или кодом, который он диктует.
 */
async function getTotpSecret(): Promise<string> {
  const cur = await getSetting(TOTP_SETTING);
  if (cur) return cur;
  await db
    .insert(appSettings)
    .values({ key: TOTP_SETTING, value: newTotpSecret() })
    .onConflictDoNothing();
  return (await getSetting(TOTP_SETTING))!;
}

/** Запрос идёт из аккаунта директора (или создателя) — по базе, не по токену. */
export async function isDirectorSession(req: FastifyRequest): Promise<boolean> {
  const id = (req as unknown as { user?: { userId?: number } }).user?.userId;
  if (!id) return false;
  const u = await loadAuthUser(id);
  return !!u && u.active && isFullAccessRole(u.role);
}

/**
 * Защита от подбора кода: 6 цифр — миллион вариантов, поэтому неверные
 * попытки считаем на весь сервер (не на IP) и после 8 за 10 минут код
 * не принимаем вовсе до конца окна. Каждая неверная попытка — в журнал.
 */
const CODE_FAIL_WINDOW_MS = 10 * 60 * 1000;
const CODE_FAIL_MAX = 8;
let codeFails: number[] = [];
function codeLocked(): boolean {
  const now = Date.now();
  codeFails = codeFails.filter((t) => now - t < CODE_FAIL_WINDOW_MS);
  return codeFails.length >= CODE_FAIL_MAX;
}

type FactorResult =
  | { ok: true }
  | { ok: false; status: number; error: string; message: string };

/**
 * Проверка того, что ввёл оператор: в режиме кода — меняющийся код
 * (одноразовый), в режиме ключа — постоянный ключ.
 */
async function checkFactor(
  req: FastifyRequest,
  input: { key?: string; code?: string },
): Promise<FactorResult> {
  const secret = await getTotpSecret();
  if (codeLocked())
    return {
      ok: false,
      status: 429,
      error: "code_locked",
      message:
        "Слишком много неверных кодов. Подождите 10 минут или попросите директора подтвердить из его аккаунта.",
    };
  const code = (input.code ?? input.key ?? "").trim();
  const step = matchTotp(secret, code);
  if (step == null) {
    codeFails.push(Date.now());
    await logActivity(req, {
      entity: "settings",
      entityId: null,
      action: "director_code_wrong",
      summary: "Введён неверный код директора",
    });
    return {
      ok: false,
      status: 403,
      error: "wrong_code",
      message: "Неверный код. Код меняется каждые 30 секунд — уточните текущий.",
    };
  }
  // Одноразовость: код окна принимается один раз. Атомарно — двое
  // одновременно одним кодом не воспользуются.
  const used = await db.execute(sql`
    INSERT INTO app_settings (key, value) VALUES (${TOTP_USED_SETTING}, ${String(step)})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
    WHERE app_settings.value ~ '^[0-9]+$' AND app_settings.value::bigint < EXCLUDED.value::bigint
    RETURNING key
  `);
  const rows =
    (used as unknown as { rows?: unknown[] }).rows ?? (used as unknown as unknown[]);
  if (!Array.isArray(rows) || rows.length === 0)
    return {
      ok: false,
      status: 403,
      error: "code_used",
      message: "Этот код уже использован. Дождитесь следующего — он появится через несколько секунд.",
    };
  return { ok: true };
}

function getUser(req: FastifyRequest): { id: number | null; name: string } {
  const u = (req as unknown as { user?: { userId?: number } }).user;
  return { id: u?.userId ?? null, name: "" };
}

async function userName(id: number | null): Promise<string> {
  if (!id) return "система";
  const [u] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, id));
  return u?.name ?? "система";
}

/**
 * Требование подтверждения ключом директора для защищённого действия.
 * Возвращает true — можно выполнять; false — ответ уже отправлен (428 с
 * данными для фронта: показать окно ключа / отправить запрос директору).
 *
 * Если ключ ещё не установлен (director_key_hash отсутствует) — действия
 * НЕ блокируем: механизм включается настройкой ключа в «Настройках».
 */
/** Отпечаток запроса: метод + адрес + тело. Подтверждение годится только для него. */
function requestPrint(req: FastifyRequest): { m: string; u: string; bh: string } {
  return {
    m: req.method,
    // Предварительное согласование приёмки связано с тем же точным телом /complete.
    u: req.url.replace(/(\/rentals\/\d+\/complete)\/approval$/, "$1"),
    bh: crypto.createHash("sha256").update(JSON.stringify(req.body ?? null)).digest("hex"),
  };
}

type Ticket = { tk: 1; act: string; m: string; u: string; bh: string; brief: ApprovalBrief | null };

/**
 * describe — сводка операции для директора (что за объект, было → стало).
 * Считается только когда подтверждения ещё нет (428), и уходит подписанным
 * «билетом»: сотрудник отправляет билет директору, а сервер достаёт из него
 * описание и отпечаток запроса — подделать описание из браузера нельзя.
 */
export async function requireDirectorApproval(
  app: FastifyInstance,
  req: FastifyRequest,
  reply: FastifyReply,
  action: string,
  describe?: () => Promise<ApprovalBrief | null> | ApprovalBrief | null,
  onDecision?: (decision: { requestId?: number; directorId?: number; name: string }) => void,
): Promise<boolean> {
  const header = String(req.headers["x-director-approval"] ?? "");
  if (!await keyRequired(action)) return true;
  const parking = boundAction(action);
  if (header === "self") {
    // Директор сам, из своего аккаунта — одно нажатие «Подтвердить».
    if (await isDirectorSession(req)) {
      if (onDecision) onDecision({ directorId: req.user.userId, name: await userName(req.user.userId) });
      return true;
    }
  } else if (!parking && header.startsWith("pass:")) {
    try {
      const payload = app.jwt.verify<{ dk?: boolean; act?: string }>(
        header.slice(5),
      );
      if (payload.dk === true && (!payload.act || payload.act === action))
        return true;
    } catch {
      /* невалидный/просроченный pass — упадём в 428 ниже */
    }
  } else if (header.startsWith("req:")) {
    const id = Number(header.slice(4));
    // Подтверждение привязано к операции: директор подтвердил перенос
    // скутера №3 — этим же подтверждением нельзя сделать ничего другого.
    const [pending] = Number.isFinite(id)
      ? await db.select().from(approvalRequests).where(eq(approvalRequests.id, id))
      : [];
    const bound = (pending?.payloadJson ?? null) as { m?: string; u?: string; bh?: string } | null;
    const print = requestPrint(req);
    const sameOp = !bound?.bh || (bound.m === print.m && bound.u === print.u && bound.bh === print.bh);
    // Стоимость или срок могли поменяться, пока директор смотрел заявку.
    const approved = (pending?.detailsJson as { facts?: unknown } | null)?.facts;
    const validParking = !parking || (!!bound?.bh && pending?.requestedByUserId === req.user.userId &&
      !!approved && isDeepStrictEqual(approved, JSON.parse(JSON.stringify((await describe?.())?.facts ?? null))));
    if (Number.isFinite(id) && sameOp && validParking) {
      // Потребляем approved-запрос атомарно — повторное использование
      // того же подтверждения невозможно.
      const [row] = await db
        .update(approvalRequests)
        .set({ consumedAt: sql`now()` })
        .where(
          and(
            eq(approvalRequests.id, id),
            eq(approvalRequests.status, "approved"),
            eq(approvalRequests.action, action),
            sql`${approvalRequests.consumedAt} IS NULL`,
          ),
        )
        .returning();
      if (row) {
        onDecision?.({ requestId: row.id, directorId: row.resolvedByUserId ?? undefined,
          name: row.resolvedByName ?? "Код директора" });
        return true;
      }
    }
  }

  let brief: ApprovalBrief | null = null;
  try {
    brief = describe ? await describe() : null;
  } catch (e) {
    req.log?.warn?.({ err: e }, "approval brief failed");
  }
  const ticket = app.jwt.sign(
    { tk: 1, act: action, ...requestPrint(req), brief } as unknown as Parameters<typeof app.jwt.sign>[0],
    { expiresIn: "30m" },
  );
  // Вызывающий обработчик может завершиться без return reply. Дожидаемся всех асинхронных onSend.
  await reply.code(428).send({
    error: "director_key_required",
    action,
    message: "Действие требует подтверждения директора.",
    brief,
    ticket,
  });
  return false;
}

const FactorBody = z
  .object({
    key: z.string().min(1).max(200).optional(),
    code: z.string().min(1).max(20).optional(),
  })
  .strict();

export async function approvalsRoutes(app: FastifyInstance) {
  app.get("/policy", async (req, reply) => {
    if (!await isDirectorSession(req)) return reply.code(403).send({ error: "only_director" });
    const settings = new Map((await db.select().from(appSettings)).map(r => [r.key, r.value]));
    return rules.map(([group, id, label]) => ({ group, id, label, required: settings.get("approval:" + id) !== "off" }));
  });
  app.put<{ Params: { action: string } }>("/policy/:action", async (req, reply) => {
    if (!await isDirectorSession(req)) return reply.code(403).send({ error: "only_director" });
    const rule = rules.find(([, id]) => id === req.params.action);
    const input = z.object({ required: z.boolean() }).strict().safeParse(req.body);
    if (!rule || !input.success) return reply.code(400).send({ error: "invalid_policy" });
    const [group, id, label] = rule;
    const required = input.data.required;
    const data = { value: required ? "on" : "off", updatedByUserId: req.user.userId, updatedAt: new Date() };
    await db.insert(appSettings).values({ key: "approval:" + id, ...data })
      .onConflictDoUpdate({ target: appSettings.key, set: data });
    await logActivity(req, { entity: "user", entityId: req.user.userId, action: "settings_changed",
      summary: group + " · «" + label + "» — " + (required ? "включён ключ директора" : "ключ директора отключён"),
      meta: { action: id, required } });
    return { group, id, label, required };
  });

  /** Установлен ли ключ + сколько запросов ждут подтверждения. */
  app.post("/reveal-profit", async (req,reply) => {
    if (!req.perms?.["data.profit"]) return reply.code(403).send({error:"no_permission"});
    if (!await requireDirectorApproval(app,req,reply,"sales_profit_reveal",()=>({
      summary:"Открыть скрытые показатели в этой вкладке",
      facts:[{label:"Доступ",value:"Прибыль и закуп в продажах, аналитике и карточках техники"}],
    }))) return reply;
    return {granted:true};
  });

  app.get("/status", async (req) => {
    await getTotpSecret();
    const [cnt] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(approvalRequests)
      .where(eq(approvalRequests.status, "pending"));
    return {
      // keySet = «защита включена» — так читают старые места; она всегда есть.
      keySet: true,
      mode: "code" as const,
      isDirector: await isDirectorSession(req),
      pending: cnt?.n ?? 0,
    };
  });

  /**
   * 22.10: текущий меняющийся код — ТОЛЬКО в аккаунт директора.
   * Отдаём и момент смены, чтобы кольцо обратного отсчёта шло по часам
   * сервера, а не телефона.
   */
  app.get("/code", async (req, reply) => {
    if (!(await isDirectorSession(req)))
      return reply.code(403).send({ error: "only_director" });
    const secret = await getTotpSecret();
    const now = Date.now();
    const step = totpStep(now);
    reply.header("Cache-Control", "no-store");
    return {
      code: totpCode(secret, step),
      period: TOTP_PERIOD_S,
      serverNow: now,
      endsAt: (step + 1) * TOTP_PERIOD_S * 1000,
    };
  });

  /** Проверить ключ → короткоживущий pass для одного действия. */
  app.post(
    "/verify",
    {
      config: {
        rateLimit: { max: 10, timeWindow: "1 minute" },
      },
    },
    async (req, reply) => {
      const Body = z
        .object({
          key: z.string().min(1).max(200).optional(),
          code: z.string().min(1).max(20).optional(),
          action: z.string().max(80).optional(),
          ticket: z.string().max(8000).optional(),
        })
        .strict();
      const parsed = Body.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      let parkingTicket: Ticket | null = null;
      if (parsed.data.action && boundAction(parsed.data.action)) {
        try {
          const t = app.jwt.verify<Ticket>(parsed.data.ticket ?? "");
          if (t.tk === 1 && t.act === parsed.data.action && t.brief) parkingTicket = t;
        } catch { /* Просроченный запрос нужно повторить. */ }
        if (!parkingTicket) return reply.code(409).send({ error: "refresh_approval" });
      }
      const f = await checkFactor(req, parsed.data);
      if (!f.ok)
        return reply.code(f.status).send({ error: f.error, message: f.message });
      // Код для паркинга выдаёт разовое подтверждение ровно этого запроса.
      if (parkingTicket?.brief) {
        const t = parkingTicket;
        const me = getUser(req);
        const [row] = await db.insert(approvalRequests).values({
          action: t.act, summary: parkingTicket.brief.summary,
          detailsJson: { facts: parkingTicket.brief.facts },
          payloadJson: { m: t.m, u: t.u, bh: t.bh },
          requestedByUserId: me.id, requestedByName: await userName(me.id),
          status: "approved", resolvedAt: new Date(), resolvedByName: "Код директора",
        }).returning({ id: approvalRequests.id });
        return { ok: true, requestId: row!.id };
      }
      // Полезная нагрузка pass-токена отличается от сессионной (dk/act),
      // поэтому каст: @fastify/jwt типизирован под JwtPayload сессии.
      const pass = app.jwt.sign(
        { dk: true, act: parsed.data.action ?? null } as unknown as Parameters<
          typeof app.jwt.sign
        >[0],
        { expiresIn: "5m" },
      );
      return { ok: true, pass };
    },
  );

  /** Создать запрос на подтверждение (оператор без ключа). */
  app.post("/", async (req, reply) => {
    const Body = z
      .object({
        action: z.string().min(1).max(80),
        summary: z.string().min(1).max(500),
        details: z.array(z.string().max(300)).max(20).optional(),
        payload: z.unknown().optional(),
        /** Подписанный билет из 428: описание и отпечаток операции. */
        ticket: z.string().max(8000).optional(),
      })
      .strict();
    const parsed = Body.safeParse(req.body);
    if (!parsed.success)
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    let ticket: Ticket | null = null;
    if (parsed.data.ticket) {
      try {
        const t = app.jwt.verify<Ticket>(parsed.data.ticket);
        if (t.tk === 1 && t.act === parsed.data.action) ticket = t;
      } catch {
        /* просроченный билет — запрос без привязки, как раньше */
      }
    }
    const me = getUser(req);
    const name = await userName(me.id);
    if (boundAction(parsed.data.action) && !ticket?.brief)
      return reply.code(409).send({ error: "refresh_approval", message: "Обновите расчёт паркинга." });
    const summary = ticket?.brief?.summary ?? parsed.data.summary;
    const [row] = await db
      .insert(approvalRequests)
      .values({
        action: parsed.data.action,
        summary,
        // Новое описание — { facts, note }; старые записи — массив строк.
        detailsJson: (ticket?.brief
          ? { facts: ticket.brief.facts, note: parsed.data.details ?? [] }
          : (parsed.data.details ?? null)) as object | null,
        payloadJson: (ticket ? { m: ticket.m, u: ticket.u, bh: ticket.bh } : null) as object | null,
        requestedByUserId: me.id,
        requestedByName: name,
      })
      .returning();
    await logActivity(req, {
      entity: "approval",
      entityId: row!.id,
      action: "approval_created",
      summary: `Запрос директору: ${summary}`,
    });
    return row;
  });

  /** Очередь (для экрана директора) + история. */
  app.get<{ Querystring: { status?: string } }>("/", async (req) => {
    const status = req.query.status ?? "pending";
    const rows = await db
      .select()
      .from(approvalRequests)
      .where(
        status === "all" ? sql`true` : eq(approvalRequests.status, status),
      )
      .orderBy(desc(approvalRequests.createdAt))
      .limit(100);
    return { items: rows };
  });

  /** Один запрос — поллинг ожидания оператором. */
  app.get<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const [row] = await db
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.id, id));
    if (!row) return reply.code(404).send({ error: "not found" });
    return row;
  });

  /** Подтвердить (ввод ключа директором — где угодно, в т.ч. с телефона). */
  app.post<{ Params: { id: string } }>(
    "/:id/approve",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    },
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const parsed = FactorBody.safeParse(req.body ?? {});
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      // 22.10: директор из своего аккаунта — одним нажатием, без ключа.
      if (!(await isDirectorSession(req))) {
        const f = await checkFactor(req, parsed.data);
        if (!f.ok)
          return reply.code(f.status).send({ error: f.error, message: f.message });
      }
      const me = getUser(req);
      const name = await userName(me.id);
      const [row] = await db
        .update(approvalRequests)
        .set({
          status: "approved",
          resolvedAt: sql`now()`,
          resolvedByUserId: me.id,
          resolvedByName: name,
        })
        .where(
          and(
            eq(approvalRequests.id, id),
            eq(approvalRequests.status, "pending"),
          ),
        )
        .returning();
      if (!row)
        return reply
          .code(409)
          .send({ error: "not_pending", message: "Запрос уже обработан." });
      await logActivity(req, {
        entity: "approval",
        entityId: id,
        action: "approval_approved",
        summary: `Подтверждено директором: ${row.summary}`,
      });
      return row;
    },
  );

  /** Отклонить (тоже под ключом — чтобы решал только директор). */
  app.post<{ Params: { id: string } }>("/:id/reject", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const parsed = FactorBody.safeParse(req.body ?? {});
    if (!parsed.success)
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    if (!(await isDirectorSession(req))) {
      const f = await checkFactor(req, parsed.data);
      if (!f.ok)
        return reply.code(f.status).send({ error: f.error, message: f.message });
    }
    const me = getUser(req);
    const name = await userName(me.id);
    const [row] = await db
      .update(approvalRequests)
      .set({
        status: "rejected",
        resolvedAt: sql`now()`,
        resolvedByUserId: me.id,
        resolvedByName: name,
      })
      .where(
        and(eq(approvalRequests.id, id), eq(approvalRequests.status, "pending")),
      )
      .returning();
    if (!row) return reply.code(409).send({ error: "not_pending" });
    await logActivity(req, {
      entity: "approval",
      entityId: id,
      action: "approval_rejected",
      summary: `Отклонено директором: ${row.summary}`,
    });
    return row;
  });

  /** Оператор передумал — отменить свой pending-запрос (без ключа). */
  app.post<{ Params: { id: string } }>("/:id/cancel", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const me = getUser(req);
    const [row] = await db
      .update(approvalRequests)
      .set({ status: "cancelled", resolvedAt: sql`now()` })
      .where(
        and(
          eq(approvalRequests.id, id),
          eq(approvalRequests.status, "pending"),
          me.id != null
            ? eq(approvalRequests.requestedByUserId, me.id)
            : sql`true`,
        ),
      )
      .returning();
    if (!row) return reply.code(409).send({ error: "not_pending" });
    return row;
  });
}
