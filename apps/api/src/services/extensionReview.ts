import { sql } from "drizzle-orm";
import { payments } from "../db/schema.js";

// Старая форма сначала продлевала договор, затем подтверждала платёж.
// Незавершённая запись требует сверки. Она не доказывает ни долг, ни поступление.
export const collectiblePayment = sql<boolean>`NOT (
  ${payments.type} = 'rent' AND ${payments.paid} = false
  AND ${payments.rollbackSnapshot}->>'kind' IS NOT DISTINCT FROM 'extend'
)`;

export function needsExtensionReview(p: Pick<typeof payments.$inferSelect,"type"|"paid"|"rollbackSnapshot">) {
  return p.type === "rent" && !p.paid && (p.rollbackSnapshot as {kind?:string}|null)?.kind === "extend";
}
