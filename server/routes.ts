import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import sharp from "sharp";
import {
  Engine,
  settings,
  type Options,
  type Actor,
  type Thread,
} from "./engine.js";
import { Issue, explain, channels } from "./provider.js";
import { availability, type LookupAccount } from "./availability.js";
const uuid = z.string().uuid();
const identity = z.number().int().positive();
const threadParams = (req: FastifyRequest) =>
  z.object({ id: uuid }).parse(req.params).id;
const patch = z
  .object({
    assignee: identity.nullable(),
    tags: z.string().max(200),
    stage: z.enum(["Новое", "В работе", "Ждём клиента", "Завершено"]),
    archived: z.boolean(),
    starred: z.boolean(),
  })
  .partial()
  .strict();
const filters = z.object({
  q: z.string().max(100).default(""),
  account: uuid.optional(),
  provider: z.enum(channels).optional(),
  filter: z.string().default("all"),
  offset: z.coerce.number().int().nonnegative().default(0),
  client: z.coerce.number().positive().optional(),
  deal: z.coerce.number().positive().optional(),
  rental: z.coerce.number().positive().optional(),
});
const send = z
  .object({
    account: uuid,
    nonce: uuid,
    kind: z.enum(["note", "out"]),
    body: z.string().trim().max(4000),
    image: z.string().max(2800000).optional(),
  })
  .strict();
async function sanitize(data: string) {
  try {
    if (!/^[A-Za-z0-9+/]+=*$/.test(data)) throw new Error();
    const image = sharp(Buffer.from(data, "base64"), {
      limitInputPixels: 16000000,
    });
    if (
      !["jpeg", "png", "webp"].includes((await image.metadata()).format ?? "")
    )
      throw new Error();
    return (
      await image
        .rotate()
        .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
        .jpeg()
        .toBuffer()
    ).toString("base64");
  } catch {
    throw new Issue("Выберите изображение JPG, PNG или WebP до 2 МБ и 16 Мп.");
  }
}
export async function registerInbox(app: FastifyInstance, options: Options) {
  const { db, host, org } = options;
  const engine = new Engine(options);
  const actor = (req: FastifyRequest, manage = false) => {
    const u = host.actor(req);
    if (u.org !== org || (manage && !u.manage))
      throw new Issue("Недостаточно прав.", 403);
    return u;
  };
  const access = (u: Actor) =>
    db`a.org=${u.org} and a.provider in ${db([...engine.providers.keys()])} and (${u.manage} or (a.enabled and a.settings->'members' @> ${JSON.stringify([u.id])}::jsonb))`;
  async function thread(req: FastifyRequest) {
    const u = actor(req);
    const [t] =
      await db`select t.*,a.provider,a.enabled,a.capabilities,a.settings from msg_threads t join msg_accounts a on a.id=t.account where t.id=${threadParams(req)} and ${access(u)}`;
    if (!t) throw new Issue("Диалог недоступен.", 404);
    return t as Thread & {
      enabled: boolean;
      capabilities: { images: boolean; text: boolean };
      settings: unknown;
    };
  }
  const audit = async (
    u: Actor,
    account: string,
    action: string,
    id: string | null = null,
  ) => {
    await db`insert into msg_audit(account,actor,action,thread) values(${account},${u.id},${action},${id})`;
    await engine.changed(org);
  };
  app.setErrorHandler((err, req, reply) => {
    const issue =
      err instanceof Issue
        ? err
        : err instanceof z.ZodError
          ? new Issue("Проверьте заполненные поля.")
          : new Issue("Операция не выполнена. Повторите позже.", 500);
    if (issue.status === 500)
      req.log.error(
        { code: (err as { code?: string }).code },
        "Ошибка модуля сообщений",
      );
    return reply.code(issue.status).send({ message: issue.message });
  });
  const listeners = new Set<() => void>();
  const subscription = await db.listen("msg_updates", (value) => {
    if (value === org) for (const emit of listeners) emit();
  });
  const run = (sendOnly = false) =>
    void engine
      .tick(sendOnly)
      .catch(() => app.log.error("Ошибка синхронизации сообщений"));
  const syncTimer = setInterval(() => run(), 15000),
    outTimer = setInterval(() => run(true), 2000);
  run();
  app.addHook("onClose", async () => {
    clearInterval(syncTimer);
    clearInterval(outTimer);
    await subscription.unlisten();
  });
  app.get("/events", async (req, reply) => {
    actor(req);
    for (const [name, value] of Object.entries(reply.getHeaders()))
      if (value !== undefined) reply.raw.setHeader(name, value);
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    });
    stream.write("retry: 4000\n\n");
    const emit = () => stream.write("data: refresh\n\n");
    listeners.add(emit);
    const timer = setInterval(() => stream.write(": ping\n\n"), 20000);
    const expiry = setTimeout(() => stream.end(), 120000);
    stream.on("close", () => {
      clearInterval(timer);
      clearTimeout(expiry);
      listeners.delete(emit);
    });
  });
  app.post("/clients/:id/availability", async (req, reply) => {
    const u = actor(req);
    const { id } = z
      .object({ id: z.coerce.number().int().positive() })
      .parse(req.params);
    z.object({})
      .strict()
      .parse(req.body ?? {});
    const phones = await host.clientPhones?.(u, id);
    if (!phones) throw new Issue("Карточка недоступна.", 404);
    const accounts = await db<
      LookupAccount[]
    >`select a.provider,a.slot,a.remote,a.capabilities from msg_accounts a
      where a.enabled and a.provider in ('max','whatsapp','telegram') and ${access(u)}`;
    reply.header("Cache-Control", "private, no-store");
    return {
      numbers: await availability(engine, accounts, phones),
      checkedAt: Date.now(),
    };
  });
  app.get("/summary", async (req) => {
    const u = actor(req);
    const accounts =
      await db`select a.id,a.slot,a.provider,a.alias,a.name,a.avatar,a.enabled,a.synced,a.error,a.capabilities,a.settings,
 (select count(*)::int from msg_messages m join msg_threads t on t.id=m.thread where t.account=a.id and not t.archived and m.unread) unread
 from msg_accounts a where ${access(u)} order by a.name`;
    const people = accounts.length || u.manage ? await host.people(org) : [];
    const slots = u.manage
      ? options.slots
          .filter((s) => s.org === org)
          .map(({ key, label, test, provider }) => ({
            key,
            label,
            test,
            provider,
          }))
      : [];
    return {
      accounts: accounts.map((a) => ({
        ...a,
        test: options.slots.some(
          (s) =>
            s.org === org &&
            s.key === a.slot &&
            s.provider === a.provider &&
            s.test,
        ),
        settings: settings.parse(a.settings),
      })),
      people,
      slots,
      manage: u.manage,
    };
  });
  app.post("/connect", async (req) => {
    const u = actor(req, true),
      s = engine.slot(org, z.object({ slot: z.string() }).parse(req.body).slot);
    const provider = engine.provider(s.provider);
    const profile = await provider.connect(s).catch((e) => {
      throw new Issue(explain(e), 502);
    });
    const [a] =
      await db`insert into msg_accounts(org,provider,slot,remote,name,avatar,capabilities)
 values(${org},${provider.id},${s.key},${profile.id},${profile.name},${profile.avatar ?? null},${JSON.stringify(profile.capabilities)})
 on conflict(org,provider,slot) do update set enabled=true,error=null,name=excluded.name,avatar=excluded.avatar,capabilities=excluded.capabilities
 where msg_accounts.remote=excluded.remote returning id`.catch((e) => {
        if (e.code === "23505")
          throw new Issue("Этот аккаунт уже подключён.", 409);
        throw e;
      });
    if (!a)
      throw new Issue(
        "Обнаружен другой профиль. Подключите его отдельно.",
        409,
      );
    await audit(u, a.id, "Подключение");
    run();
    return { id: a.id };
  });
  app.post("/accounts/:id", async (req) => {
    const u = actor(req, true);
    const [a] =
      await db`select * from msg_accounts a where a.id=${threadParams(req)} and ${access(u)}`;
    if (!a) throw new Issue("Аккаунт недоступен.", 404);
    const data = z
      .union([
        z.object({ disconnect: z.literal(true) }),
        z.object({ alias: z.string().trim().max(60), settings }),
      ])
      .parse(req.body);
    if ("disconnect" in data) {
      await db.begin(async (tx) => {
        await tx`update msg_accounts set enabled=false where id=${a.id}`;
        await tx`update msg_messages set state='failed',failure='Подключение отключено',attachment=null where thread in(select id from msg_threads where account=${a.id}) and state='queued'`;
      });
      await audit(u, a.id, "Отключение");
      const revoked = await Promise.resolve()
        .then(() =>
          engine
            .provider(a.provider)
            .disconnect(engine.slot(org, a.slot, a.provider), a.remote),
        )
        .then(
          () => true,
          () => false,
        );
      return { revoked };
    }
    const people = await host.people(org);
    const ids = people.map((p) => p.id);
    if (
      data.settings.members.some((id) => !ids.includes(id)) ||
      (data.settings.assignee &&
        !people.some((p) => p.id === data.settings.assignee && p.manage) &&
        !data.settings.members.includes(data.settings.assignee))
    )
      throw new Issue("Проверьте доступ ответственного.");
    await db`update msg_accounts set alias=${data.alias},settings=${JSON.stringify(data.settings)} where id=${a.id}`;
    await audit(u, a.id, "Настройки доступа и автоматизации");
    return { ok: true };
  });
  app.get("/threads", async (req) => {
    const u = actor(req),
      { account, provider, filter, q, offset, client, deal, rental } =
        filters.parse(req.query);
    return db`select t.*,a.provider,m.unread from msg_threads t join msg_accounts a on a.id=t.account
 cross join lateral (select count(*)::int unread from msg_messages where thread=t.id and unread) m
 where ${access(u)} and a.enabled
 ${account ? db`and t.account=${account}` : db``}
 ${provider ? db`and a.provider=${provider}` : db``}
 ${client ? db`and t.client_id=${client}` : db``} ${deal ? db`and t.deal_id=${deal}` : db``} ${rental ? db`and t.rental_id=${rental}` : db``}
 ${client || deal || rental ? db`` : db`and t.archived=${filter === "archive"}`}
 ${filter === "mine" ? db`and t.assignee=${u.id}` : filter === "free" ? db`and t.assignee is null` : filter === "unread" ? db`and m.unread>0` : filter === "star" ? db`and t.starred` : filter === "waiting" ? db`and t.waiting` : db``}
 ${q ? db`and concat_ws(' ',t.name,t.item->>'title',t.tags,t.preview) ilike ${"%" + q + "%"}` : db``}
 order by t.updated desc,t.id limit 60 offset ${offset}`;
  });
  app.get("/threads/:id/listing", async (req) => {
    const t = await thread(req);
    const provider = engine.provider(t.provider);
    if (!t.enabled || t.provider !== "avito" || !provider.listing)
      throw new Issue("Объявление недоступно.", 404);
    const [a] =
      await db`select slot,remote from msg_accounts where id=${t.account} and org=${org} and enabled`;
    if (!a) throw new Issue("Аккаунт отключён.", 409);
    try {
      return await provider.listing(
        engine.slot(org, a.slot, t.provider),
        a.remote,
        t.remote,
      );
    } catch (e) {
      throw new Issue(explain(e), 502);
    }
  });
  app.get("/threads/:id", async (req) => {
    const t = await thread(req),
      u = actor(req);
    const { before, q } = z
      .object({
        before: z.coerce.number().int().positive().optional(),
        q: z.string().max(80).default(""),
      })
      .parse(req.query);
    const messages =
      await db`select id,kind,author,body,picture,stamp,state,unread,failure,nonce from msg_messages where thread=${t.id}
 ${before ? db`and (stamp,id)<(select stamp,id from msg_messages where thread=${t.id} and id=${before})` : db``}
 order by stamp desc,id desc limit 60`;
    const log =
      await db`select actor,action,at from msg_audit where thread=${t.id} order by id desc limit 12`;
    return { thread: t, messages, log, context: await host.context(u, t, q) };
  });
  app.post("/threads/:id/older", async (req) => {
    const t = await thread(req);
    if (!t.enabled) throw new Issue("Аккаунт отключён.");
    await engine.pull(t.id, true).catch((e) => {
      throw new Issue(explain(e), 502);
    });
    return { ok: true };
  });
  app.post("/threads/:id/read", async (req) => {
    const t = await thread(req),
      { through } = z.object({ through: identity }).parse(req.body);
    const result =
      await db`update msg_messages set unread=false where thread=${t.id} and unread and id<=${through}`;
    if (result.count) await engine.changed(org);
    return { ok: true };
  });
  app.post("/threads/:id/change", async (req) => {
    const t = await thread(req),
      u = actor(req);
    const data = patch.parse(req.body);
    if (!Object.keys(data).length) throw new Issue("Нет изменений.");
    if (data.assignee && !(await engine.authorized(t.account, data.assignee)))
      throw new Issue("У сотрудника нет доступа к аккаунту.");
    await db`update msg_threads set ${db(data)} where id=${t.id}`;
    await audit(
      u,
      t.account,
      data.stage ??
        (data.assignee !== undefined
          ? "Смена ответственного"
          : data.archived !== undefined
            ? "Архив"
            : "Обновление диалога"),
      t.id,
    );
    return { ok: true };
  });
  app.post("/threads/:id/crm", async (req) => {
    const t = await thread(req),
      u = actor(req);
    await db.begin(async (tx) => {
      const [current] = await tx<
        Thread[]
      >`select * from msg_threads where id=${t.id} for update`;
      await host.action(tx, u, { ...current!, provider: t.provider }, req.body);
    });
    await audit(u, t.account, "Связи с CRM и задачи", t.id);
    return { ok: true };
  });
  app.post("/threads/:id/messages", { bodyLimit: 3000000 }, async (req) => {
    const t = await thread(req),
      u = actor(req),
      d = send.parse(req.body);
    if (d.account !== t.account || !t.enabled)
      throw new Issue("Проверьте аккаунт отправки.", 409);
    if (
      (!d.body && !d.image) ||
      (d.image && (d.kind === "note" || !t.capabilities.images)) ||
      (d.kind === "out" && !t.capabilities.text)
    )
      throw new Issue("Формат сообщения недоступен.");
    const image = d.image ? await sanitize(d.image) : null;
    const [row] =
      await db`insert into msg_messages(thread,author,kind,body,nonce,stamp,state,attachment)
 values(${t.id},${u.id},${d.kind},${d.body},${d.nonce},${Date.now()},${d.kind === "note" ? "internal" : "queued"},${image})
 on conflict(thread,nonce) do nothing returning id`;
    if (row) {
      await audit(
        u,
        t.account,
        d.kind === "note" ? "Заметка" : "Ответ в очереди",
        t.id,
      );
      if (d.kind === "out") run(true);
    }
    return { ok: true };
  });
}
