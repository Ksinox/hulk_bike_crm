import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { bridge } from "./bridge.mjs";
const folder = existsSync(new URL("../server", import.meta.url))
  ? "../server"
  : "../../apps/api/src/communications";
const { AvitoBridge, ChannelBridge, slotSchema } = await import(
  folder + "/provider.ts"
);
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

test("Канал и адресат привязаны к источнику даже при одинаковом ID чата", async (t) => {
  const tokens = {
    telegram: randomUUID(),
    max: randomUUID(),
    whatsapp: randomUUID(),
  };
  const server = bridge(tokens, 0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  for (const [provider, token] of Object.entries(tokens)) {
    const api = new ChannelBridge(provider);
    const slot = slotSchema.parse({
      org: "lab",
      key: provider,
      provider,
      token,
      label: provider,
      test: true,
      url,
    });
    assert.equal((await api.connect(slot)).provider, provider);
    const wrong = provider === "max" ? "whatsapp" : "max";
    await assert.rejects(
      api.history({ ...slot, token: tokens[wrong] }, wrong, "chat-2", 0),
      /Канал/,
    );
    await assert.rejects(
      api.connect({
        ...slot,
        token: provider === "max" ? tokens.whatsapp : tokens.max,
      }),
      /Канал/,
    );
    await assert.rejects(api.listing(slot, provider, "chat-2"), /недоступно/);
    assert.equal((await api.chats(slot, provider, 0))[0].item.title, undefined);
    await api.send(slot, provider, "chat-2", "same-nonce", "Ответ " + provider);
  }
  for (const [provider, token] of Object.entries(tokens)) {
    const slot = slotSchema.parse({
      org: "lab",
      key: provider,
      provider,
      token,
      label: provider,
      test: true,
      url,
    });
    const history = await new ChannelBridge(provider).history(
      slot,
      provider,
      "chat-2",
      0,
    );
    assert.deepEqual(
      history.filter((m) => m.body.startsWith("Ответ ")).map((m) => m.body),
      ["Ответ " + provider],
    );
  }
});

test("Проверка номеров без отправки, запрет подмены и частичные ответы", async (t) => {
  const { availability, normalizePhone } = await import(
    folder + "/availability.ts"
  );
  const { Engine } = await import(folder + "/engine.ts");
  assert.equal(normalizePhone("8 (900) 000-00-00"), "+79000000000");
  assert.equal(normalizePhone("900 000 00 00"), "+79000000000");
  assert.equal(normalizePhone("телефон"), null);
  const tokens = {
    max: randomUUID(),
    telegram: randomUUID(),
    whatsapp: randomUUID(),
  };
  const server = bridge(tokens, 0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  const slots = Object.entries(tokens).map(([provider, token]) =>
    slotSchema.parse({
      provider,
      org: "lab",
      key: provider,
      label: provider,
      url,
      token,
      test: true,
      allowPhoneLookup: true,
    }),
  );
  const accounts = slots.map(({ provider }) => ({
    provider,
    slot: provider,
    remote: provider,
    capabilities: { phoneLookup: true },
  }));
  const engine = new Engine({
    org: "lab",
    slots,
    provider: new AvitoBridge(),
    additionalProviders: slots.map((s) => new ChannelBridge(s.provider)),
  });
  const rows = await availability(engine, accounts, [
    "+1 (202) 555-0131",
    "+12025550132",
    "+12025550133",
    "12",
    null,
  ]);
  assert.deepEqual(
    rows[0].channels.map((c) => c.status),
    ["available", "unknown", "unavailable"],
  );
  assert.deepEqual(
    rows[1].channels.map((c) => c.status),
    ["unavailable", "available", "available"],
  );
  assert.deepEqual(
    rows[2].channels.map((c) => c.status),
    ["unknown", "error", "unknown"],
  );
  assert.equal(rows[3].invalid, true);
  const service = engine.provider("max");
  await assert.rejects(service.lookup(slots[0], "other", "+12025550131"));
  await assert.rejects(
    service.lookup(
      { ...slots[0], allowPhoneLookup: false },
      "max",
      "+12025550131",
    ),
  );
  const disabled = await availability(
    engine,
    accounts.map((a) => ({ ...a, capabilities: {} })),
    ["+12025550131"],
  );
  assert(disabled[0].channels.every((c) => c.status === "unsupported"));
});
