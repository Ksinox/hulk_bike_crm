import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { db } from "../db/index.js";
import { clients, appSettings } from "../db/schema.js";
import { spendBalance } from "./rentalDeposit.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export const walletKey = "client_wallet";
export const operations = {
  rental:"Новая аренда", rentPayment:"Платежи и продление аренды", equipment:"Экипировка", parking:"Паркинг",
  sale:"Обычная продажа", urgent:"Срочный выкуп", buyout:"Аренда с выкупом", debt:"Погашение долга", service:"Ремонт"
};
type Operation = keyof typeof operations;
export const walletSchema = z.object({
  clientId:z.number().int().positive(), amount:z.number().int().positive(), expectedBalance:z.number().int().nonnegative()
});
export type Wallet = z.infer<typeof walletSchema>;
export function conflict(message:string):never {throw Object.assign(new Error(message),{statusCode:409,code:"wallet_conflict"})}

export async function assertAllowed(tx:Tx, op:Operation) {
  await tx.insert(appSettings).values({key:walletKey,value:"{}"}).onConflictDoNothing();
  const [setting]=await tx.select().from(appSettings).where(eq(appSettings.key,walletKey)).for("share");
  if (setting && JSON.parse(setting.value)[op]===false) conflict("Директор отключил оплату с депозита для этой операции.");
}

export function walletPart(amount:number,w:Wallet|undefined,clientId:number|null|undefined) {
  if (!w) return 0;
  if (!clientId || clientId!==w.clientId || w.amount>amount || w.expectedBalance<w.amount || w.amount<=0)
    conflict("Проверьте клиента, сумму и доступный депозит.");
  return w.amount;
}

export async function debit(tx:Tx, op:Operation, clientId:number|null|undefined, total:number,w?:Wallet) {
  if(!w) return 0;
  const amount=walletPart(total,w,clientId);
  await assertAllowed(tx,op);
  await spendBalance(tx,w.clientId,amount,w.expectedBalance);
  return amount;
}

export async function restore(tx:Tx, clientId:number|null,amount:number) {
  if(!amount)return;
  if(!clientId)conflict("Не определён владелец депозита.");
  const [updated]=await tx.update(clients).set({depositBalance:sql`${clients.depositBalance} + ${amount}`})
    .where(eq(clients.id,clientId)).returning({id:clients.id});
  if(!updated)conflict("Клиент не найден. Не удалось восстановить депозит.");
}

export function depositNote(value:number) {
  return value ? " · с депозита "+value.toLocaleString("ru-RU")+" ₽" : "";
}
