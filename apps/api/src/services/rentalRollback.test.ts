import Fastify from "fastify";
import { describe, it, expect, vi } from "vitest";
import { registerListCompression } from "./listCompression.js";
import { rentalsRoutes } from "../routes/rentals.js";


vi.mock("../db/index.js", () => ({ db: {} }));

describe("Откат аренды", () => {
  it.each(["admin", "creator", "mechanic"])("отказывает %s до чтения БД и отвечает единожды", async role => {
    const app = Fastify();
    registerListCompression(app);
    let replies=0;
    app.addHook("onSend", async (_req, _reply, payload)=>{
      replies++;
      await new Promise(resolve=>setTimeout(resolve,2));
      return payload;
    });
    app.addHook("onRequest", async req=>{ Object.assign(req, { user: { role, userId:1 } }); });
    await app.register(rentalsRoutes, {prefix:"/api/rentals"});

    try {
      const paths=["1/rollback-payment","1/rollback-action","1/rollback-completion"];
      for (const [index,path] of paths.entries()) {
        const res=await app.inject({url:"/api/rentals/"+path, method:"POST", payload:{}});
        expect(res.statusCode).toBe(403);
        expect(res.json().error).toBe("director_only");
        expect(replies).toBe(index+1);
      }
      const resume=await app.inject({url:"/api/rentals/bad/revert-completion",method:"POST",payload:{}});
      expect(resume.statusCode).toBe(role==="mechanic" ? 403 : 400);
    } finally { await app.close(); }
  });
});
