import { afterAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import { gunzipSync } from "node:zlib";
import { registerListCompression } from "./listCompression.js";

const app = Fastify();
const data = { items: Array.from({ length: 300 }, (_, id) => ({ id, name: "Тестовый клиент", remaining: 1000 })) };
app.addHook("preSerialization", async (_req, reply, value) => {
  reply.header("vary", "Origin");
  return value === data ? { items: data.items.map(({ id, name }) => ({ id, name })) } : value;
});
registerListCompression(app);
app.register(async api => {
  api.get("/", async () => data);
  api.post("/", async () => data);
  api.get("/export", async () => data);
}, { prefix: "/api/debtors" });
app.get("/api/rentals", async () => ({ items: [] }));
afterAll(() => app.close());

describe("Передача больших списков", () => {
  it("сжимает после фильтрации, сохраняет CORS и длину в байтах", async () => {
    const res = await app.inject({ url: "/api/debtors?workspace=1", headers: { "accept-encoding": "br, gzip, deflate" } });
    expect(res.headers.vary).toBe("Origin, Accept-Encoding");
    expect(res.headers["content-encoding"]).toBe("gzip");
    expect(Number(res.headers["content-length"])).toBe(res.rawPayload.length);
    const json = JSON.parse(gunzipSync(res.rawPayload).toString());
    expect(json.items).toHaveLength(300);
    expect(json.items[0]).toEqual({id: 0, name: "Тестовый клиент"});
    expect(res.rawPayload.length).toBeLessThan(4096);
  });
  it.each(["", "gzip;q=0.00, *", "identity", "br"])("учитывает ограничения клиента %s", async encoding => {
    const res = await app.inject({ url: "/api/debtors", headers: { "accept-encoding": encoding } });
    expect(res.headers["content-encoding"]).toBeUndefined();
    expect(res.json().items).toHaveLength(300);
  });
  it("оставляет компактные ответы, другие маршруты и запись без изменений", async () => {
    for (const url of ["/api/rentals", "/api/debtors/export", "/api/debtors"]) {
      const res = await app.inject({ url, method: url.endsWith("debtors") ? "POST" : "GET", headers: { "accept-encoding": "gzip" } });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-encoding"]).toBeUndefined();
    }
  });
});
