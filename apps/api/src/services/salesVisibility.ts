import { z } from "zod";
import { db } from "../db/index.js";
import { appSettings } from "../db/schema.js";
import { eq } from "drizzle-orm";

export const visibility = z.object({
  showCost: z.boolean(), showProfit: z.boolean(), showCommission: z.boolean()
}).strict();
export const visibilityKey = "sales:admin-visibility";
export const hidden = {showCost:false, showProfit:false, showCommission:false};
export async function salesAccess() {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, visibilityKey));
  if (!row) return hidden;
  const parsed = visibility.safeParse(JSON.parse(row.value));
  return parsed.success ? parsed.data : hidden;
}
