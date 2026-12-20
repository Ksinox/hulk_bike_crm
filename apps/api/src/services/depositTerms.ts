import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { db } from "../db/index.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DepositLot = {
  id: number; source: string; rentalId: number | null;
  creditedAt: string; expiresAt: string; amount: number; remaining: number;
};

export function depositView(balance: number, lots: DepositLot[], now: number) {
  const active = lots.filter(lot => Date.parse(lot.expiresAt) > now)
    .sort((a,b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt) || a.id-b.id);
  const unexpired = active.reduce((sum,lot) => sum + lot.remaining, 0);
  const permanent = balance - lots.reduce((sum,lot) => sum + lot.remaining, 0);
  if (permanent < 0) throw Object.assign(new Error("Проверьте баланс депозита."), {statusCode:409});
  return { available: permanent + unexpired, permanent, lots: active };
}

// Снимок одной командой, чтобы пополнение или оплата не попали только в одну часть расчёта.
export async function readDeposit(conn: Pick<Tx,"execute">, id: number) {
  const [row] = await conn.execute(sql`
    SELECT c.name, c.deposit_balance AS balance, statement_timestamp() AS stamp,
      COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'source',s.source,'rentalId',s.rental_id,
        'creditedAt',s.credited_at,'expiresAt',s.expires_at,'amount',s.amount,'remaining',s.remaining)
        ORDER BY s.expires_at,s.id) FILTER (WHERE s.id IS NOT NULL),'[]'::jsonb) AS lots
    FROM clients c LEFT JOIN wallet_surplus s ON s.client_id=c.id AND s.remaining>0
    WHERE c.id=${id} GROUP BY c.id`);
  if(!row)return null;
  const balance=Number(row.balance);
  const stamp=new Date(String(row.stamp));
  return {balance,clientName:row.name,asOf:stamp.toISOString(),
    ...depositView(balance,row.lots as DepositLot[],stamp.getTime())};
}

export type Change = {id:number;client:number;remaining:number;before:string;after:string;due:boolean};
export function termImpact(rows: Change[], current:number, days:number) {
  return {
    count:rows.length, clients:new Set(rows.map(r=>r.client)).size,
    amount:rows.reduce((sum,r)=>sum+r.remaining,0),
    immediate:rows.reduce((sum,r)=>sum+(r.due?r.remaining:0),0),
    token:createHash("sha256").update(JSON.stringify([current,days,rows])).digest("hex"),
  };
}

export async function planTerm(tx: Tx, days: number, lock=false) {
  const rows=await tx.execute(sql`
    SELECT id::int AS id,client_id::int AS client,remaining,
      expires_at::text AS before, (credited_at+${days}*interval '24 hours')::text AS after,
      (credited_at+${days}*interval '24 hours'<=statement_timestamp()) AS due
    FROM wallet_surplus
    WHERE remaining>0 AND expires_at>statement_timestamp()
      AND expires_at<>credited_at+${days}*interval '24 hours'
    ORDER BY id ${lock?sql`FOR UPDATE`:sql``}`);
  return Array.from(rows, r=>({id:Number(r.id),client:Number(r.client),remaining:Number(r.remaining),
    before:String(r.before),after:String(r.after),due:Boolean(r.due)}));
}
