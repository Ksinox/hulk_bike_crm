import { appSettings } from "../db/schema.js";
import { CONTACTS_KEY, readContacts } from "../services/rentalContacts.js";
import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  clientApplicationFiles,
  clientApplications,
} from "../db/schema.js";
import {
  makeFileKey,
  removeObject,
  getObjectStream,
  statObject,
} from "../storage/index.js";
import { putObjectWithImageVariants, variantKey } from "../storage/image.js";
import { logActivity } from "../services/activityLog.js";

/**
 * Публичный API для заявок (анкет) клиентов.
 * Регистрируется ВНЕ блока с requireAuth (см. apps/api/src/index.ts).
 *
 * Поток:
 *  1. POST   /applications              — создаёт draft, возвращает {id, uploadToken}
 *  2. PATCH  /applications/:id          — обновляет поля (header X-Upload-Token)
 *  3. POST   /applications/:id/files    — multipart, kind + file
 *  4. DELETE /applications/:id/files/:kind
 *  5. POST   /applications/:id/submit   — финальная отправка, токен сжигается
 *
 * Защита от спама: rate-limit per-IP, honeypot-поле, mime-whitelist на файлах.
 */

const ClientSourceEnum = z.enum(["avito", "repeat", "ref", "maps", "other"]);

/** Поля, которые клиент может заполнить через публичную форму. */
const ApplicationFieldsBody = z
  .object({
    name: z.string().min(1).max(200).optional().nullable(),
    phone: z.string().min(1).max(30).optional().nullable(),
    extraPhone: z.string().max(30).optional().nullable(),
    isForeigner: z.boolean().optional(),
    passportRaw: z.string().max(2000).optional().nullable(),
    birthDate: z.string().optional().nullable(),
    passportSeries: z.string().max(10).optional().nullable(),
    passportNumber: z.string().max(20).optional().nullable(),
    passportIssuedOn: z.string().optional().nullable(),
    passportIssuer: z.string().max(500).optional().nullable(),
    passportDivisionCode: z.string().max(20).optional().nullable(),
    passportRegistration: z.string().max(500).optional().nullable(),
    liveAddress: z.string().max(500).optional().nullable(),
    sameAddress: z.boolean().optional(),
    /** Зачем пришёл: аренда (по умолчанию) или покупка — у покупателя
     *  своя анкета без модели/экипировки/срока и водительских прав. */
    purpose: z.enum(["rent", "sale"]).optional(),
    /** Откуда узнал — клиент выбирает на отдельном шаге анкеты.
     *  При convert копируется в clients.source. */
    source: ClientSourceEnum.optional().nullable(),
    sourceCustom: z.string().max(200).optional().nullable(),
    /** G3: предзаявка на аренду — модель и срок, которые выбрал клиент. */
    requestedModel: z
      .enum(["jog", "gear", "honda", "tank"])
      .optional()
      .nullable(),
    /** Точное имя выбранной модели из каталога (для отображения в заявке).
     *  requestedModel — грубый enum, это — реальное имя («Yamaha Jog»…). */
    requestedModelName: z.string().max(120).optional().nullable(),
    requestedDays: z.number().int().min(1).max(365).optional().nullable(),
    requestedEquipmentIds: z
      .array(z.number().int().positive())
      .max(20)
      .optional()
      .nullable(),
    requestedStartDate: z.string().optional().nullable(),
    /** Honeypot — реальные клиенты это поле не видят и не заполняют. */
    honeypot: z.string().max(100).optional().nullable(),
  })
  .strict();

const FileKindEnum = z.enum([
  "passport_main",
  "passport_reg",
  "license",
  "selfie",
]);

/** Принимаем только изображения. PDF убран — менеджеру неудобно
 *  смотреть документы как PDF в модалке заявки. На клиенте HEIC уже
 *  конвертируется в JPEG (PhotoUpload), но оставляем в whitelist на
 *  случай если конверсия упала и клиент льёт оригинал. */
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

const TOKEN_TTL_HOURS = 24;
const MAX_FILE_SIZE = 15 * 1024 * 1024;

function generateToken(): string {
  return randomBytes(24).toString("base64url");
}

function tokenExpiry(): Date {
  return new Date(Date.now() + TOKEN_TTL_HOURS * 60 * 60 * 1000);
}

/** Проверка X-Upload-Token. Возвращает заявку или null если невалиден/истёк. */
async function authorizeByToken(applicationId: number, token: string | undefined) {
  if (!token) return null;
  const [row] = await db
    .select()
    .from(clientApplications)
    .where(eq(clientApplications.id, applicationId));
  if (!row) return null;
  if (row.uploadToken !== token) return null;
  if (!row.uploadTokenExpiresAt) return null;
  if (row.uploadTokenExpiresAt.getTime() < Date.now()) return null;
  return row;
}

export async function publicApplicationsRoutes(app: FastifyInstance) {
  // Общедоступны только три поля анкеты, без автора и остальных настроек CRM.
  app.get("/rental-contacts", async (_req, reply) => {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings)
      .where(eq(appSettings.key, CONTACTS_KEY));
    reply.header("Cache-Control", "no-store");
    return readContacts(row?.value);
  });

  /* POST /api/public/applications
   * Создаёт черновик. Honeypot-поле непустое → возвращаем фейк-id (бот не поймёт).
   * Лимит на IP щедрый: за NAT/Wi-Fi точкой кафе/офиса могут быть десятки клиентов. */
  app.post<{ Body: unknown }>(
    "/applications",
    { config: { rateLimit: { max: 60, timeWindow: "1 hour" } } },
    async (req, reply) => {
      const parsed = ApplicationFieldsBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      }

      // Honeypot-проверка: настоящий клиент это поле не заполняет
      if (parsed.data.honeypot && parsed.data.honeypot.trim().length > 0) {
        return reply
          .code(201)
          .send({ applicationId: 0, uploadToken: "blocked" });
      }

      const token = generateToken();
      const expiresAt = tokenExpiry();
      const userAgent = (req.headers["user-agent"] ?? "").toString().slice(0, 500);
      const ipAddress = (req.ip ?? "").toString().slice(0, 64);

      const [row] = await db
        .insert(clientApplications)
        .values({
          status: "draft",
          ...stripHoneypot(parsed.data),
          uploadToken: token,
          uploadTokenExpiresAt: expiresAt,
          userAgent,
          ipAddress,
        })
        .returning({ id: clientApplications.id });

      if (!row) return reply.code(500).send({ error: "insert failed" });

      return reply.code(201).send({
        applicationId: row.id,
        uploadToken: token,
        expiresAt: expiresAt.toISOString(),
      });
    },
  );

  /* PATCH /api/public/applications/:id
   * Обновляет поля черновика. X-Upload-Token обязателен.
   * Только status='draft' (после submit правки запрещены). */
  app.patch<{ Params: { id: string }; Body: unknown }>(
    "/applications/:id",
    { config: { rateLimit: { max: 240, timeWindow: "1 hour" } } },
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return reply.code(400).send({ error: "bad id" });
      }
      const token = req.headers["x-upload-token"];
      const tokenStr = Array.isArray(token) ? token[0] : token;
      const app = await authorizeByToken(id, tokenStr);
      if (!app) return reply.code(401).send({ error: "invalid_token" });
      if (app.status !== "draft") {
        return reply.code(409).send({ error: "already_submitted" });
      }

      const parsed = ApplicationFieldsBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      }

      if (parsed.data.purpose && parsed.data.purpose !== app.purpose)
        return reply.code(400).send({ error: "purpose_change" });
      await db
        .update(clientApplications)
        .set({
          ...stripHoneypot(parsed.data),
          updatedAt: new Date(),
        })
        .where(eq(clientApplications.id, id));

      return reply.code(200).send({ ok: true });
    },
  );

  /* POST /api/public/applications/:id/files (multipart)
   * Загрузка одного файла (kind + file). Если файл этого kind уже есть — старый удаляется. */
  app.post<{ Params: { id: string } }>(
    "/applications/:id/files",
    { config: { rateLimit: { max: 120, timeWindow: "1 hour" } } },
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return reply.code(400).send({ error: "bad id" });
      }
      const tokenHeader = req.headers["x-upload-token"];
      const token = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
      const application = await authorizeByToken(id, token);
      if (!application) return reply.code(401).send({ error: "invalid_token" });
      if (application.status !== "draft") {
        return reply.code(409).send({ error: "already_submitted" });
      }

      if (application.purpose === "sale") return reply.code(400).send({ error: "no_sale_uploads" });
      const parts = req.parts({
        limits: { fileSize: MAX_FILE_SIZE, files: 1 },
      });
      let kind: string | null = null;
      let fileBuf: Buffer | null = null;
      let fileName = "file";
      let mimeType = "application/octet-stream";

      for await (const part of parts) {
        if (part.type === "file") {
          fileBuf = await part.toBuffer();
          fileName = part.filename;
          mimeType = part.mimetype;
        } else if (part.type === "field" && part.fieldname === "kind") {
          kind = String(part.value);
        }
      }

      const parsedKind = FileKindEnum.safeParse(kind);
      if (!parsedKind.success) {
        return reply.code(400).send({ error: "bad_kind" });
      }
      if (!fileBuf) {
        return reply.code(400).send({ error: "file_required" });
      }
      if (!ALLOWED_MIME.has(mimeType.toLowerCase())) {
        return reply.code(415).send({
          error: "unsupported_media_type",
          allowed: Array.from(ALLOWED_MIME),
        });
      }

      // v0.4.38: put → insert → delete старого. Раньше сначала удаляли
      // старый файл, потом пытались записать новый — если MinIO моргнёт
      // на putObject, старый уже стёрт, новый не сохранён, в БД пусто.
      // Клиент может закрыть вкладку и заявка повисит без фотки.
      const [existing] = await db
        .select()
        .from(clientApplicationFiles)
        .where(
          and(
            eq(clientApplicationFiles.applicationId, id),
            eq(clientApplicationFiles.kind, parsedKind.data),
          ),
        );

      const fileKey = makeFileKey(
        `applications/${id}/${parsedKind.data}`,
        fileName,
      );
      // 1) Записываем новый файл в MinIO + варианты (view/thumb для image/*).
      await putObjectWithImageVariants(fileKey, fileBuf, mimeType);

      // 2) Если был старый — удаляем запись из БД и файл из MinIO,
      //    но только после того как новая загрузка прошла успешно
      if (existing) {
        await db
          .delete(clientApplicationFiles)
          .where(eq(clientApplicationFiles.id, existing.id));
        await removeObject(existing.fileKey).catch(() => {
          /* старый MinIO-объект мог уже исчезнуть */
        });
      }

      // 3) Создаём новую запись
      const [row] = await db
        .insert(clientApplicationFiles)
        .values({
          applicationId: id,
          kind: parsedKind.data,
          fileKey,
          fileName,
          mimeType,
          size: fileBuf.length,
        })
        .returning({
          id: clientApplicationFiles.id,
          kind: clientApplicationFiles.kind,
          fileName: clientApplicationFiles.fileName,
          size: clientApplicationFiles.size,
        });

      // Тронем updatedAt у заявки — менеджеру виден последний апдейт.
      await db
        .update(clientApplications)
        .set({ updatedAt: new Date() })
        .where(eq(clientApplications.id, id));

      return reply.code(201).send(row);
    },
  );

  /* DELETE /api/public/applications/:id/files/:kind
   * Удалить ранее загруженный файл (для перезагрузки). */
  app.delete<{ Params: { id: string; kind: string } }>(
    "/applications/:id/files/:kind",
    { config: { rateLimit: { max: 60, timeWindow: "1 hour" } } },
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return reply.code(400).send({ error: "bad id" });
      }
      const tokenHeader = req.headers["x-upload-token"];
      const token = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
      const application = await authorizeByToken(id, token);
      if (!application) return reply.code(401).send({ error: "invalid_token" });
      if (application.status !== "draft") {
        return reply.code(409).send({ error: "already_submitted" });
      }

      const parsedKind = FileKindEnum.safeParse(req.params.kind);
      if (!parsedKind.success) {
        return reply.code(400).send({ error: "bad_kind" });
      }

      const [existing] = await db
        .select()
        .from(clientApplicationFiles)
        .where(
          and(
            eq(clientApplicationFiles.applicationId, id),
            eq(clientApplicationFiles.kind, parsedKind.data),
          ),
        );
      if (!existing) return reply.code(404).send({ error: "not_found" });

      await removeObject(existing.fileKey).catch(() => {
        /* файл мог уже исчезнуть */
      });
      await db
        .delete(clientApplicationFiles)
        .where(eq(clientApplicationFiles.id, existing.id));

      return reply.code(200).send({ ok: true });
    },
  );

  /* GET /api/public/applications/:id/files/:kind?token=...&variant=thumb|view
   * #84/#85: отдать ранее загруженное фото — для предпросмотра при возврате
   * на фото-шаг и миниатюр на экране подтверждения. Авторизация — upload-токен
   * в query (тег <img> не умеет слать заголовки). После submit токен обнуляется,
   * поэтому доступ закрывается автоматически. */
  app.get<{
    Params: { id: string; kind: string };
    Querystring: { token?: string; variant?: "thumb" | "view" };
  }>(
    "/applications/:id/files/:kind",
    { config: { rateLimit: { max: 600, timeWindow: "1 hour" } } },
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return reply.code(400).send({ error: "bad id" });
      }
      const application = await authorizeByToken(id, req.query.token);
      if (!application) return reply.code(401).send({ error: "invalid_token" });

      const parsedKind = FileKindEnum.safeParse(req.params.kind);
      if (!parsedKind.success) {
        return reply.code(400).send({ error: "bad_kind" });
      }

      const [existing] = await db
        .select()
        .from(clientApplicationFiles)
        .where(
          and(
            eq(clientApplicationFiles.applicationId, id),
            eq(clientApplicationFiles.kind, parsedKind.data),
          ),
        );
      if (!existing) return reply.code(404).send({ error: "not_found" });

      // Вариант (thumb/view) с фолбэком на оригинал — как у аватарок моделей.
      let key = existing.fileKey;
      let meta;
      if (req.query.variant === "thumb" || req.query.variant === "view") {
        const derived = variantKey(existing.fileKey, req.query.variant);
        try {
          meta = await statObject(derived);
          key = derived;
        } catch {
          try {
            meta = await statObject(existing.fileKey);
          } catch {
            return reply.code(404).send({ error: "not_found" });
          }
        }
      } else {
        try {
          meta = await statObject(existing.fileKey);
        } catch {
          return reply.code(404).send({ error: "not_found" });
        }
      }

      const stream = await getObjectStream(key);
      reply
        .header("Content-Type", meta.mimeType)
        .header("Content-Length", meta.size)
        // Приватные документы клиента — не кешировать в общих прокси.
        .header("Cache-Control", "private, max-age=30")
        .header("Cross-Origin-Resource-Policy", "cross-origin");
      return reply.send(stream);
    },
  );

  /* POST /api/public/applications/:id/submit
   * Финальная отправка. Серверная валидация обязательных полей.
   * После успеха: status='new', uploadToken обнуляется (правки запрещены). */
  app.post<{ Params: { id: string } }>(
    "/applications/:id/submit",
    { config: { rateLimit: { max: 30, timeWindow: "1 hour" } } },
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return reply.code(400).send({ error: "bad id" });
      }
      const tokenHeader = req.headers["x-upload-token"];
      const token = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
      const application = await authorizeByToken(id, token);
      if (!application) return reply.code(401).send({ error: "invalid_token" });
      if (application.status !== "draft") {
        return reply.code(409).send({ error: "already_submitted" });
      }

      // Соберём список ошибок валидации
      const issues: string[] = [];
      if (!application.name?.trim()) issues.push("name");
      if (application.purpose !== "sale" && !application.phone?.trim()) issues.push("phone");
      if (!application.birthDate) issues.push("birthDate");

      const sameAddr = application.sameAddress ?? true;
      if (application.purpose !== "sale" && !sameAddr && !application.liveAddress?.trim()) {
        issues.push("liveAddress");
      }

      const files = await db
        .select()
        .from(clientApplicationFiles)
        .where(eq(clientApplicationFiles.applicationId, id));
      const haveKinds = new Set(files.map((f) => f.kind));

      if (application.isForeigner) {
        if (!application.passportRaw?.trim()) issues.push("passportRaw");
        if (application.purpose !== "sale" && !haveKinds.has("passport_main")) issues.push("file:passport_main");
        if (application.purpose !== "sale" && !haveKinds.has("selfie")) issues.push("file:selfie");
      } else {
        if (!application.passportSeries?.trim()) issues.push("passportSeries");
        if (!application.passportNumber?.trim()) issues.push("passportNumber");
        if (!application.passportIssuedOn) issues.push("passportIssuedOn");
        if (!application.passportIssuer?.trim()) issues.push("passportIssuer");
        if (!application.passportRegistration?.trim())
          issues.push("passportRegistration");
        if (application.purpose !== "sale" && !haveKinds.has("passport_main")) issues.push("file:passport_main");
        if (application.purpose !== "sale" && !haveKinds.has("passport_reg")) issues.push("file:passport_reg");
        if (application.purpose !== "sale" && !haveKinds.has("selfie")) issues.push("file:selfie");
      }
      /*
       * Фото ВУ — только для аренды (баг 01.09).
       *
       * В анкете покупателя шага с правами нет вовсе: человек покупает
       * технику, а не садится на прокатную. Сервер же требовал ВУ у всех —
       * и заявка на продажу упиралась в «file:license» без единого способа
       * это исправить со стороны клиента.
       */
      if (application.purpose !== "sale" && !haveKinds.has("license")) {
        issues.push("file:license");
      }

      if (issues.length > 0) {
        return reply.code(400).send({ error: "incomplete", missing: issues });
      }

      await db
        .update(clientApplications)
        .set({
          status: "new",
          submittedAt: new Date(),
          uploadToken: null,
          uploadTokenExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(clientApplications.id, id));

      // Лог в активность — для ленты на дашборде менеджеров
      await logActivity(req, {
        entity: "client",
        entityId: id,
        action: "application_submitted",
        summary: `Новая заявка от «${application.name}»${application.phone?" · "+application.phone:""}`,
      });

      return reply.code(200).send({ ok: true });
    },
  );
}

/** Вырезает honeypot из тела перед записью в БД (поле для ботов, не часть данных). */
function stripHoneypot<T extends { honeypot?: string | null }>(data: T) {
  const { honeypot, ...rest } = data;
  void honeypot;
  return rest;
}
