// Номер события выдаёт сервер после успешной записи. Его можно забрать ровно один раз.
const receipts=new Map<number,{user:number;event:number;expires:number}>();
export function rememberReceipt(header:string|null) {
  if (!header || !/^\d+:\d+:\d+$/.test(header)) return;
  const [id,event,user]=header.split(":").map(Number);
  if (!id || !event || !user) return;
  for (const [key,item] of receipts) if(item.expires<=Date.now()) receipts.delete(key);
  receipts.set(id,{user,event,expires:Date.now()+10000});
}
export function takeReceipt(id:number,user:number) {
  const item=receipts.get(id);
  receipts.delete(id);
  if(item && item.user===user && item.expires>Date.now()) return item;
}
