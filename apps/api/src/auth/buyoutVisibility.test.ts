import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { registerRedaction } from "./redact.js";
import { effectivePermissions } from "./permissions.js";

const flags = vi.hoisted(() => ({ showCost: false, showProfit: true, showCommission: true }));
vi.mock("../services/salesVisibility.js", () => ({ salesAccess: async () => flags }));

const record = { id: 1, total: 130000, purchasePrice: 67000, investments: [{ cost: 9000 }] };

async function response(role: string, showCost: boolean, path = "/api/buyout/deals", personal = false) {
  flags.showCost = showCost;
  const app = Fastify();
  app.addHook("onRequest", async req => {
    Object.assign(req, { user: { role }, perms: effectivePermissions(role, { "data.profit": personal }) });
  });
  registerRedaction(app);
  app.get(path, async () => ({ items: [record] }));
  try {
    const res = await app.inject({ url: path + "?page=1" });
    expect(res.statusCode).toBe(200);
    return res.json().items[0];
  } finally {
    await app.close();
  }
}

describe("Окупаемость выкупа", () => {
  it("скрывает закупку и вложения даже при открытой марже, не меняет исходный ответ", async () => {
    expect(await response("admin", false)).toEqual({ id: 1, total: 130000 });
    expect(await response("director", false)).toEqual(record);
    expect(record.purchasePrice).toBe(67000);
  });
  it("учитывает доступ администратора и его отзыв", async () => {
    expect(await response("admin", true)).toEqual(record);
    expect(await response("admin", false)).not.toHaveProperty("purchasePrice");
    expect(await response("admin", false, "/api/buyout/deals", true)).toEqual(record);
  });
  it("разрешение на просмотр закупки в выкупах не меняет доступ к парку и другим маршрутам", async () => {
    for (const path of ["/api/scooters", "/api/buyout/deals/1"]) {
      expect(await response("admin", true, path)).not.toHaveProperty("purchasePrice");
    }
  });
});
