import type { FastifyInstance } from "fastify";
import { promisify } from "node:util";
import { gzip } from "node:zlib";

const encode = promisify(gzip);
const lists = new Set([
  "/api/debtors", "/api/clients", "/api/rentals", "/api/rentals/archived",
  "/api/rentals/debt-aggregate", "/api/rentals/parking", "/api/payments",
  "/api/scooters", "/api/sales/deals", "/api/buyout/deals", "/api/buyout/payments",
  "/api/finance/entries", "/api/finance/payroll",
]);

/** Только готовый JSON списков после проверки прав и скрытия недоступных полей. */
export function registerListCompression(app: FastifyInstance) {
  app.addHook("onSend", async (req, reply, body) => {
    if (req.method !== "GET" || reply.statusCode !== 200 || typeof body !== "string"
      || body.length < 4096 || reply.hasHeader("content-encoding")
      || !String(reply.getHeader("content-type")).startsWith("application/json")
      || !lists.has(req.routeOptions.url?.replace(/\/$/, "") ?? "")) return body;

    const vary = String(reply.getHeader("vary") ?? "");
    if (vary !== "*" && !/\baccept-encoding\b/i.test(vary))
      reply.header("vary", [vary, "Accept-Encoding"].filter(Boolean).join(", "));

    const accepted = String(req.headers["accept-encoding"] ?? "").split(",").some(entry => {
      const match = /^\s*gzip\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(entry);
      return match && Number(match[1] ?? 1) > 0;
    });
    if (!accepted) return body;
    try {
      const output = await encode(body, { level: 4 });
      reply.header("content-encoding", "gzip");
      reply.header("content-length", output.length);
      return output;
    } catch (error) {
      req.log.warn({ err: error }, "Не удалось сжать список");
      return body;
    }
  });
}
