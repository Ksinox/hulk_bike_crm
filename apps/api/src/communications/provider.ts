import { z } from "zod";
export class Issue extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export const explain = (e: unknown) =>
  e instanceof Issue
    ? e.message
    : e instanceof z.ZodError
      ? "Изменился формат данных источника. Проверьте подключение."
      : "Нет связи с источником. Повторите позже.";
export const channels = ["avito", "max", "telegram", "whatsapp"] as const;
export type Channel = (typeof channels)[number];
export const channelNames = {
  avito: "Авито",
  max: "MAX",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
};
export const slotSchema = z.object({
  provider: z.enum(channels).default("avito"),
  mediaHosts: z.array(z.string().regex(/^[a-z0-9.-]+$/)).default([]),
  org: z.string().min(1),
  key: z.string().regex(/^[a-z0-9_-]{1,60}$/),
  label: z.string().min(1).max(80),
  url: z
    .string()
    .url()
    .refine((value) => {
      const u = new URL(value);
      return (
        !u.username &&
        !u.password &&
        !u.search &&
        !u.hash &&
        (u.protocol === "https:" ||
          (u.protocol === "http:" && u.hostname === "127.0.0.1"))
      );
    }),
  token: z.string().min(32),
  test: z.boolean().default(false),
  allowPhoneLookup: z.boolean().default(false),
});
export type Slot = z.infer<typeof slotSchema>;
const id = z.string().trim().min(1).max(200);
const url = z
  .string()
  .url()
  .refine((value) => {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      /(^|\.)avito(st)?\.(ru|com)$/.test(u.hostname)
    );
  })
  .nullish();
const photo = z.union([
  url.unwrap().unwrap(),
  z.string().regex(/^http:\/\/127\.0\.0\.1:19878\/lab\/jog[13]\.webp$/),
]);
const listing = z.object({
  photos: z.array(photo).max(40),
  description: z.string().max(20000),
  location: z.string().max(300).optional(),
});
const capabilities = z.object({
  text: z.boolean(),
  images: z.boolean(),
  receipts: z.boolean(),
  phoneLookup: z.boolean().optional(),
});
const media = z.string().url().nullish();
function checkMedia(s: Slot, value?: string | null) {
  if (!value) return;
  const u = new URL(value);
  if (s.test && photo.safeParse(value).success) return;
  if (
    u.protocol === "https:" &&
    !u.username &&
    !u.password &&
    !u.port &&
    (s.mediaHosts.includes(u.hostname) ||
      (s.provider === "avito" && url.safeParse(value).success))
  )
    return;
  throw new Issue("Недопустимый адрес изображения.");
}
const session = z.object({
  id,
  name: id,
  avatar: media,
  capabilities,
  provider: z.enum(channels).default("avito"),
});
const chat = z.object({
  id,
  name: id,
  person: id.nullish(),
  avatar: media,
  updated: z.number().int().positive(),
  item: z
    .object({
      title: z.string().max(500).optional(),
      price: z.string().max(80).optional(),
      photo: photo.nullish(),
      firstContact: z.boolean().optional(),
      url,
    })
    .default({}),
});
const entry = z.object({
  id,
  kind: z.enum(["in", "out"]),
  stamp: z.number().int().positive(),
  body: z.string().max(16000),
  picture: media,
  state: z.enum(["sent", "delivered", "read"]).default("sent"),
});
export type Chat = z.infer<typeof chat>;
export type Entry = z.infer<typeof entry>;
export type Session = z.infer<typeof session>;
export interface Provider {
  id: Channel;
  lookup?(
    slot: Slot,
    account: string,
    phone: string,
  ): Promise<"available" | "unavailable" | "unknown">;
  connect(slot: Slot): Promise<Session>;
  disconnect(slot: Slot, account: string): Promise<void>;
  chats(slot: Slot, account: string, offset: number): Promise<Chat[]>;
  history(
    slot: Slot,
    account: string,
    thread: string,
    offset: number,
  ): Promise<Entry[]>;
  listing?(
    slot: Slot,
    account: string,
    thread: string,
  ): Promise<z.infer<typeof listing>>;
  send(
    slot: Slot,
    account: string,
    thread: string,
    nonce: string,
    body: string,
    image?: string,
  ): Promise<string>;
}
export const pageSize = 50;
// Контракт собственного адаптера. Ни адрес, ни токен не задаются из браузера.
export class ChannelBridge implements Provider {
  constructor(readonly id: Channel) {}
  private async call(s: Slot, path: string, body?: object) {
    if (s.provider !== this.id)
      throw new Issue("Канал источника изменился.", 409);
    const r = await fetch(s.url.replace(/\/$/, "") + "/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        authorization: "Bearer " + s.token,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(path === "availability" ? 4000 : 10000),
    });
    if (!r.ok) {
      const errors: Record<number, string> = {
        401: "Войдите в источник и переподключите аккаунт.",
        403: "Нет разрешения на обмен сообщениями.",
        409: "Аккаунт источника изменился.",
        429: "Лимит запросов. Повторим позже.",
      };
      throw new Issue(
        errors[r.status] ?? "Источник недоступен. Проверьте подключение.",
        r.status === 429 || r.status >= 500 ? 502 : 409,
      );
    }
    if (r.status === 204) return null;
    const result = await r.json();
    if (path !== "disconnect" && (result?.provider ?? "avito") !== this.id)
      throw new Issue("Канал источника изменился.", 409);
    return result;
  }
  async connect(s: Slot) {
    const profile = session.parse(await this.call(s, "session"));
    checkMedia(s, profile.avatar);
    return profile;
  }
  async lookup(s: Slot, account: string, phone: string) {
    if (!s.allowPhoneLookup || this.id === "avito")
      throw new Issue("Проверка номера не подключена.");
    const result = await this.call(s, "availability", { account, phone });
    return z
      .object({
        account: z.literal(account),
        phone: z.literal(phone),
        status: z.enum(["available", "unavailable", "unknown"]),
      })
      .parse(result).status;
  }
  async disconnect(s: Slot, account: string) {
    await this.call(s, "disconnect", { account });
  }
  async listing(s: Slot, account: string, thread: string) {
    if (this.id !== "avito") throw new Issue("Объявление недоступно.", 404);
    const query = new URLSearchParams({ account, thread });
    const result = listing
      .extend({ account: z.literal(account), thread: z.literal(thread) })
      .parse(await this.call(s, "listing?" + query));
    if (!s.test && result.photos.some((p) => !p.startsWith("https:")))
      throw new Issue("Недопустимый адрес фото.");
    return result;
  }
  async chats(s: Slot, account: string, offset: number) {
    const query = new URLSearchParams({
      account,
      offset: String(offset),
      limit: String(pageSize),
    });
    const rows = z
      .object({
        account: z.literal(account),
        items: z.array(chat).max(pageSize),
      })
      .parse(await this.call(s, "threads?" + query)).items;
    if (
      !s.test &&
      rows.some((r) => r.item.photo && !r.item.photo.startsWith("https:"))
    )
      throw new Issue("Недопустимый адрес фото.");
    for (const row of rows) {
      checkMedia(s, row.avatar);
      if (this.id !== "avito")
        row.item = { firstContact: row.item.firstContact };
    }
    return rows;
  }
  async history(s: Slot, account: string, thread: string, offset: number) {
    const query = new URLSearchParams({
      account,
      thread,
      offset: String(offset),
      limit: String(pageSize),
    });
    const rows = z
      .object({
        account: z.literal(account),
        thread: z.literal(thread),
        items: z.array(entry).max(pageSize),
      })
      .parse(await this.call(s, "history?" + query)).items;
    for (const row of rows) checkMedia(s, row.picture);
    return rows;
  }
  async send(
    s: Slot,
    account: string,
    thread: string,
    nonce: string,
    body: string,
    image?: string,
  ) {
    return z
      .object({
        account: z.literal(account),
        thread: z.literal(thread),
        nonce: z.literal(nonce),
        id,
      })
      .parse(
        await this.call(s, "send", { account, thread, nonce, body, image }),
      ).id;
  }
}

export class AvitoBridge extends ChannelBridge {
  constructor() {
    super("avito");
  }
}
