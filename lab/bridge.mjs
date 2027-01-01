import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
const names = [
  "Иван Петров",
  "Анна Мельникова",
  "Рустам Ахметов",
  "Никита Волков",
  "Михаил",
  "Ольга Смирнова",
  "Артур Ганиев",
  "Алексей Иванов",
  "Дмитрий",
  "Константин",
];
const phrases = [
  "Можно забрать сегодня после шести?",
  "А залог какой?",
  "Сколько за неделю с доставкой?",
  "Есть ещё свободные на выходные?",
  "А шлем входит в стоимость?",
  "Спасибо, тогда до завтра!",
  "Подскажите адрес, пожалуйста",
  "На месяц можно взять?",
  "А в дождь можно ездить?",
  "Хорошо, я уточню и напишу.",
];
export function bridge(tokens, port = 19878) {
  const data = new Map(),
    sent = new Map();
  const sources = {
    north: ["avito", "Север", 0, 0],
    city: ["avito", "Центр", 4, 15],
    telegram: ["telegram", "Telegram", 1, 3],
    max: ["max", "MAX", 3, 6],
    whatsapp: ["whatsapp", "WhatsApp", 6, 12],
  };
  for (const [a, token] of Object.entries(tokens)) {
    const [provider, alias, shift, minutes] = sources[a];
    const chats = Array.from({ length: a === "north" ? 74 : 8 }, (_, i) => {
      const k = (i + shift) % 10,
        name = names[k],
        updated =
          Date.now() - i * (a === "north" ? 540000 : 3120000) - minutes * 60000;
      const chat = {
        id: "chat-" + i,
        person: (provider === "avito" ? a : "user") + "-" + i,
        name,
        updated,
        item: {
          title: i % 2 ? "Аренда Yamaha Gear" : "Аренда Yamaha Jog",
          firstContact: i % 4 === 1,
          photo: i % 2 ? null : "http://127.0.0.1:19878/lab/jog1.webp",
          price: i % 2 ? "600 ₽/сут" : "500 ₽/сут",
        },
      };
      const messages = Array.from({ length: i === 0 ? 145 : 4 }, (_, j) => ({
        id: "m" + j,
        kind: j % 3 === 2 ? "out" : "in",
        state: j === 0 && i % 3 === 0 ? "sent" : "read",
        stamp: updated - j * 3600000,
        body:
          j === 0
            ? phrases[k]
            : j % 3 === 2
              ? "Здравствуйте! Да, есть свободный скутер."
              : j % 3 === 1
                ? "Интересует аренда на несколько дней."
                : "Здравствуйте! Объявление актуально?",
      }));
      if (provider !== "avito") {
        chat.item = { firstContact: k % 4 === 1 };
        messages.splice(1);
      }
      if (i % 4 === 1) messages.splice(1);
      if (i === 2 && provider === "avito") {
        const lines = [
          "Сколько будет за неделю с доставкой?",
          "А вы можете привезти скутер к метро?",
          "Добрый день! Да, свободен. Когда хотите забрать?",
          "Здравствуйте, подскажите, этот скутер ещё свободен?",
        ];
        messages.forEach((m, j) => {
          m.body = lines[j];
          m.stamp = updated - j * 90000;
        });
      }
      return { chat, messages };
    });
    data.set(token, { a, chats, provider, alias });
  }
  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const send = (v, code = 200) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(v));
    };
    if (/^\/lab\/jog[13]\.webp$/.test(url.pathname)) {
      res.writeHead(200, {
        "Content-Type": "image/webp",
        "Cache-Control": "public,max-age=3600",
      });
      return res.end(
        readFileSync(new URL("." + url.pathname.slice(4), import.meta.url)),
      );
    }
    const source = data.get(req.headers.authorization?.replace(/^Bearer /, ""));
    if (!source) return send({}, 401);
    const { a, chats, provider, alias } = source;
    if (url.pathname === "/v1/session")
      return send({
        id: a,
        name: alias,
        provider,
        avatar:
          provider === "avito"
            ? "http://127.0.0.1:19878/lab/" +
              (a === "north" ? "jog1" : "jog3") +
              ".webp"
            : null,
        capabilities: {
          text: true,
          images: true,
          receipts: true,
          phoneLookup: provider !== "avito",
        },
      });
    let raw = "";
    for await (const part of req) raw += part;
    const args = raw ? JSON.parse(raw) : Object.fromEntries(url.searchParams);
    const { account, thread, nonce, body, image } = args;
    if (account !== a) return send({}, 409);
    if (
      url.pathname === "/v1/availability" &&
      req.method === "POST" &&
      provider !== "avito"
    ) {
      const phone = args.phone;
      const cases = {
        "+12025550131": {
          max: "available",
          telegram: "unknown",
          whatsapp: "unavailable",
        },
        "+12025550132": {
          max: "unavailable",
          telegram: "available",
          whatsapp: "available",
        },
      };
      if (phone === "+12025550133" && provider === "telegram")
        return send({}, 503);
      return send({
        account,
        provider,
        phone,
        status: cases[phone]?.[provider] ?? "unknown",
      });
    }
    const slice = (items) =>
      items.slice(+args.offset, +args.offset + +args.limit);
    if (url.pathname === "/v1/disconnect") return send({});
    if (url.pathname === "/v1/threads")
      return send({
        account,
        provider,
        items: slice(
          chats.map((x) => x.chat).sort((a, b) => b.updated - a.updated),
        ),
      });
    const target = chats.find((x) => x.chat.id === thread);
    if (!target) return send({}, 404);
    if (url.pathname === "/v1/listing" && provider === "avito")
      return send({
        account,
        thread,
        location: "Москва · самовывоз или доставка",
        description:
          "Скутер для поездок по городу и работы в доставке. Перед выдачей проверяем тормоза, свет и давление в шинах.\n\nВ стоимость входят шлем и замок. Срок аренды от суток.\n\nЗалог — 2 000 ₽. Для оформления возьмите паспорт и водительское удостоверение.",
        photos: target.chat.item.photo
          ? [target.chat.item.photo, "http://127.0.0.1:19878/lab/jog3.webp"]
          : [],
      });
    if (url.pathname === "/v1/history")
      return send({ account, provider, thread, items: slice(target.messages) });
    if (url.pathname === "/v1/send" || url.pathname === "/lab/incoming") {
      if (body === "[error]") return send({}, 403);
      const key = JSON.stringify([account, thread, nonce]);
      if (!sent.has(key)) {
        const id = randomUUID(),
          stamp = Date.now();
        target.messages.unshift({
          id,
          stamp,
          kind: url.pathname === "/v1/send" ? "out" : "in",
          body: body || (image ? "Фото" : ""),
        });
        target.chat.updated = stamp;
        if (url.pathname === "/v1/send") target.chat.item.firstContact = false;
        if (
          provider === "avito" &&
          thread === "chat-2" &&
          url.pathname === "/v1/send"
        ) {
          const other = [...data.values()]
            .find((x) => x.provider === provider && x.a !== a)
            ?.chats.find((x) => x.chat.id === thread);
          if (other) {
            other.messages.unshift({
              id,
              stamp,
              kind: "in",
              body: body || "Фото",
            });
            other.chat.updated = stamp;
          }
        }
        sent.set(key, { account, provider, thread, nonce, id });
      }
      return send(sent.get(key));
    }
    send({}, 404);
  }).listen(port, "127.0.0.1");
}
