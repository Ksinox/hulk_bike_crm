import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { bridge } from "./bridge.mjs";
const folder = existsSync(new URL("../server", import.meta.url))
  ? "../server"
  : "../../apps/api/src/communications";
const { AvitoBridge, slotSchema } = await import(folder + "/provider.ts");
test("Профили, страницы, неверный отправитель, повтор, отказ", async (t) => {
  const token = randomUUID();
  const second = randomUUID();
  const server = bridge({ north: token, city: second }, 0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  const s = slotSchema.parse({
    org: "qa",
    key: "test",
    label: "Тест",
    url,
    token,
    test: true,
  });
  const api = new AvitoBridge();
  assert.equal((await api.connect(s)).id, "north");
  assert.equal((await api.chats(s, "north", 0)).length, 50);
  assert.equal((await api.chats(s, "north", 50)).length, 24);
  const n = randomUUID();
  await assert.rejects(api.send(s, "city", "chat-0", n, "test"), /изменился/);
  const result = await api.send(s, "north", "chat-0", n, "test");
  assert.equal(await api.send(s, "north", "chat-0", n, "test"), result);
  assert.equal(
    (await api.history(s, "north", "chat-0", 0)).filter((m) => m.id === result)
      .length,
    1,
  );
  await assert.rejects(
    api.send(s, "north", "chat-0", randomUUID(), "[error]"),
    /разрешения/,
  );
  await assert.rejects(api.connect({ ...s, token: randomUUID() }), /Войдите/);
  assert.equal(
    slotSchema.safeParse({ ...s, url: "http://example.org" }).success,
    false,
  );
  const city = { ...s, token: second };
  const msg = await api.send(s, "north", "chat-2", randomUUID(), "check");
  assert.ok(
    (await api.history(city, "city", "chat-2", 0)).some(
      (m) => m.id === msg && m.kind === "in",
    ),
  );
  const reply = await api.send(city, "city", "chat-2", randomUUID(), "answer");
  assert.ok(
    (await api.history(s, "north", "chat-2", 0)).some(
      (m) => m.id === reply && m.kind === "in",
    ),
  );
  assert.equal((await api.listing(s, "north", "chat-2")).photos.length, 2);
  await api.disconnect(s, "north");
});
