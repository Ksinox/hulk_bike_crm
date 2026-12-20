import { sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { paymentConflict, spendBalance } from "./rentalDeposit.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Срок фиксируется при зачислении, даже если платёж внесли задним числом.
export async function registerSurplus(tx:Tx, clientId:number, rentalId:number|null, amount:number, source:"period"|"surplus"|"swap"|"early"|"parking"|"prepayment") {
  // Новый срок вступает в силу между пополнениями, а не в середине одного из них.
  await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(81237, 1)`);
  const [lot] = await tx.execute(sql`
    INSERT INTO wallet_surplus(client_id,rental_id,amount,remaining,source,expires_at)
    VALUES (${clientId},${rentalId},${amount},${amount},${source},
      now()+interval '24 hours' * COALESCE((SELECT value::int FROM app_settings WHERE key='surplus_days'),7))
    RETURNING id::int,expires_at`);
  if(!lot) paymentConflict();
  return {id:Number(lot.id), expiresAt:lot.expires_at};
}

export async function reverseSwapCredit(tx:Tx,clientId:number,amount:number,lotId:number,source:"swap"|"surplus"|"early"|"parking"="swap") {
  const [lot] = await tx.execute(sql`
    SELECT s.id FROM clients c JOIN wallet_surplus s ON s.client_id=c.id
    WHERE c.id=${clientId} AND s.id=${lotId} AND s.source=${source} AND s.remaining=${amount}
      AND s.expires_at>clock_timestamp() FOR UPDATE OF c`);
  if(!lot) paymentConflict("Сумма уже использована или срок её действия истёк. Сверьте депозит.");
  await tx.execute(sql`SELECT set_config('crm.wallet_debit',${String(lotId)},true)`);
  await spendBalance(tx,clientId,amount);
  await tx.execute(sql`SELECT set_config('crm.wallet_debit','',true)`);
}

export async function expireSurplus(){
  await db.transaction(async tx=>{
    // Блокируем клиента до чтения остатка. Другой экземпляр API пропустит занятые строки.
    const rows=await tx.execute(sql`SELECT id FROM clients WHERE id IN
      (SELECT client_id FROM wallet_surplus WHERE remaining>0 AND expires_at<=now())
      ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED`);
    if(!rows.length)return;
    await tx.execute(sql`SELECT set_config('crm.wallet_debit','expiry',true)`);
    for(const row of rows) {
      await tx.execute(sql`
        WITH due AS (
          SELECT client_id, sum(remaining)::int AS amount,
            jsonb_agg(jsonb_build_object('id',id,'rentalId',rental_id,'amount',remaining,
              'source',source,'creditedAt',credited_at,'expiresAt',expires_at) ORDER BY expires_at,id) AS lots
          FROM wallet_surplus WHERE remaining>0 AND client_id=${row.id} AND expires_at<=now() GROUP BY client_id
        ), changed AS (
          UPDATE clients c SET deposit_balance=c.deposit_balance-d.amount FROM due d
          WHERE c.id=d.client_id AND c.deposit_balance>=d.amount
          RETURNING c.id,c.deposit_balance,d.amount,d.lots
        )
        INSERT INTO activity_log(entity,entity_id,action,summary,meta)
        SELECT 'client',id,'deposit_expired','Истёк срок части депозита −'||amount||' ₽',
          jsonb_build_object('lots',lots,'before',deposit_balance+amount,'after',deposit_balance)
        FROM changed`);
    }
  });
}

export function scheduleSurplusExpiry(){
  const tick=()=>expireSurplus().catch(e=>console.error("wallet-expiry",e.message));
  void tick();
  setInterval(tick,30_000).unref();
}
