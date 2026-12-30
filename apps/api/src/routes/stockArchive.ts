import { sql } from "drizzle-orm";
import type { db } from "../db/index.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Line = { p: number };
type Document = { k?: string; cancel?: string; fulfilled?: unknown; lines?: Line[] };
type Book = { docs?: Document[]; drafts?: Document[] };

export function archiveReference(book: Book, index: number) {
  const links = (d: Document) => Array.isArray(d.lines) && d.lines.some(l => l.p === index);
  if (Array.isArray(book.drafts) && book.drafts.some(links))
    return "Позиция в черновике. Сначала завершите его или уберите из него товар.";
  if (book.docs?.some(d => (d.k === "order" || d.k === "quote") && !d.cancel && !d.fulfilled && links(d)))
    return "Есть открытый заказ. Завершите или отмените его в разделе «Заказы».";
  return "";
}

// The caller locks the part before a write. Closed pairs and completed documents are history.
export async function archiveReview(tx: Tx, part: number, actor: number) {
  const issues = await tx.execute(sql`
    SELECT m.location_id, l.name AS location, u.name AS employee, m.actor=${actor} AS mine,
           sum(CASE WHEN m.kind='issue' THEN m.amount ELSE -m.amount END)::int AS quantity
    FROM stock_moves m JOIN users u ON u.id=m.actor JOIN stock_locations l ON l.id=m.location_id
    WHERE m.part=${part} AND m.kind IN ('issue','return')
    GROUP BY m.actor,u.name,m.location_id,l.name
    HAVING sum(CASE WHEN m.kind='issue' THEN m.amount ELSE -m.amount END)<>0
    ORDER BY mine DESC,l.name,u.name`);
  const balances = await tx.execute(sql`
    SELECT l.id,l.name,l.workshop,CASE WHEN l.id=1 THEN p.quantity ELSE b.quantity END AS quantity
    FROM stock_parts p CROSS JOIN stock_locations l
    LEFT JOIN stock_location_balances b ON b.part=p.id AND b.location_id=l.id
    WHERE p.id=${part} AND (CASE WHEN l.id=1 THEN p.quantity ELSE b.quantity END)<>0 ORDER BY l.id`);
  // The desk indexes all parts (including archived records) in ascending id order.
  const [book] = await tx.execute(sql`
    SELECT body->'docs' AS docs, body->'drafts' AS drafts,
      (SELECT count(*)::int FROM stock_parts WHERE id<${part}) AS idx
    FROM stock_desk WHERE singleton`);
  if (!book) throw new Error("Склад ещё не готов");
  const reference = archiveReference(book as Book, Number(book.idx));
  return { issues, balances, reference };
}
