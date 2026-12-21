import { and, desc, eq, sql } from "drizzle-orm";
import type { db } from "../db/index.js";
import { payments, users } from "../db/schema.js";
import { localDay } from "./overdueBill.js";
import { paymentConflict } from "./rentalDeposit.js";

type Receipt = Pick<typeof payments.$inferSelect, "id" | "amount" | "method" | "type" | "note" | "createdAt" | "rollbackSnapshot"> & {operator:string|null};
type Snapshot = {pairedPaymentIds?:number[]; kind?:string; extraDays?:number; endPlannedAt?:string; receiptAmount?:number; newEnd?:string};
type Request = {amount:number; days:number; extensionAmount:number};

export function similarReceipts(rows: Receipt[], request: Request) {
  // У смешанной оплаты и совместной оплаты паркинга один чек из нескольких строк.
  const snapshot = (row:Receipt) => (row.rollbackSnapshot ?? {}) as Snapshot;
  const ids = new Set(rows.flatMap(r => snapshot(r).pairedPaymentIds ?? []));
  return rows.filter(r => !ids.has(r.id)).flatMap(r => {
    const s = snapshot(r);
    const parts = rows.filter(p => p.id===r.id || s.pairedPaymentIds?.includes(p.id));
    const total = s.receiptAmount ?? parts.reduce((a,p)=>a+p.amount,0);
    const extension = parts.filter(p => p.type==="rent" && /^продление на \d+ дн/i.test(p.note ?? ""));
    // Старые договорённости о долге перезаписывали текст примечания.
    const days = s.kind==="extend" && s.extraDays ? s.extraDays :
      Number(extension[0]?.note?.match(/^продление на (\d+) дн/i)?.[1] ?? 0);
    const extensionAmount = extension.length ? extension.reduce((a,p)=>a+p.amount,0) : days ? total : 0;
    const sameAmount = total===request.amount;
    if (!sameAmount && !(days && request.days && (days===request.days || extensionAmount===request.extensionAmount))) return [];
    const start = s.endPlannedAt && days && !parts.some(p=>p.note?.startsWith("Оплата дней просрочки"))
      ? Date.parse(s.endPlannedAt) : NaN;
    const date = (n:number)=>localDay(new Date(start+n*86400000));
    return [{id:r.id, amount:total, sameAmount, days, extensionAmount, createdAt:r.createdAt, operator:r.operator,
      method:new Set(parts.map(p=>p.method)).size>1?"mixed":r.method,
      ...(Number.isFinite(start)?{start:date(1),end:date(days)}:{})}];
  });
}

export async function lookupReceipts(conn:Pick<typeof db,"select">, rentalId:number, paidOn:string, request:Request) {
  const rows = await conn.select({id:payments.id,amount:payments.amount,method:payments.method,type:payments.type,
    note:payments.note,createdAt:payments.createdAt,operator:users.name,rollbackSnapshot:payments.rollbackSnapshot})
    .from(payments).leftJoin(users,eq(payments.receivedByUserId,users.id)).where(and(
      eq(payments.rentalId,rentalId),eq(payments.paid,true),
      sql`${payments.type} IN ('rent','fine','parking','swap_fee','equipment_fee') AND ${payments.amount}>0
        AND (${payments.paidAt} AT TIME ZONE 'Europe/Moscow')::date = ${paidOn}::date`
    )).orderBy(desc(payments.id));
  return similarReceipts(rows,request);
}

// Вторая проверка под блокировкой аренды. Подтверждение старого совпадения
// не разрешает провести новый дубль после параллельной оплаты.
export function checkMatches(matches:ReturnType<typeof similarReceipts>, confirmed:number[] = []) {
  if (matches.length!==confirmed.length || matches.some((m,i)=>m.id!==confirmed[i])) {
    paymentConflict(matches.length ? "За эту дату уже есть похожий платёж №"+matches[0]!.id+". Проверьте поступление и повторите расчёт." :
      "Список платежей изменился. Проверьте поступление ещё раз.");
  }
  return matches.length ? matches : undefined;
}
