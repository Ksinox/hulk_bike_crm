import type { BuyoutDeal, BuyoutPaymentRow } from "@/lib/api/buyout";

type Receipt = Pick<BuyoutPaymentRow, "id" | "amount" | "paidAt">;
const business = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Moscow",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
export function localClock(iso?:string) {
  return business.format(iso ? new Date(iso) : new Date()).replace(" ", "T");
}
export function localDay(iso?:string) {return localClock(iso).slice(0,10)}
export const signed = (d:Pick<BuyoutDeal,"signedAt"|"status">) => !!d.signedAt || ["active","closed","defaulted"].includes(d.status);
export const refNo = (id:number) => "№"+String(id).padStart(4,"0");

export function buyoutCost(deal: Pick<BuyoutDeal, "purchasePrice" | "investments">) {
  if (!deal.purchasePrice || deal.purchasePrice <= 0) return null;
  return deal.purchasePrice + (deal.investments ?? []).reduce((sum, item) => sum + item.cost, 0);
}

// Порог определяем по поступлениям за всю жизнь договора. Ни начисления,
// ни скидки не являются поступлением. Фильтр периода применяется к найденной дате.
export function coverage<T extends Receipt>(cost:number|null|undefined, payments:T[]) {
  if(!cost || cost<=0) return null;
  let received=0;
  let hit:T|null=null;
  const unique = new Map(payments.map(p=>[p.id,p]));
  for(const p of [...unique.values()].sort((a,b)=>Date.parse(a.paidAt)-Date.parse(b.paidAt)||a.id-b.id)){
    received+=p.amount;
    if(received>=cost && !hit)hit=p;
  }
  return {cost, received, left:Math.max(cost-received,0), excess:Math.max(0,received-cost),hit};
}

// Заполнение и отметка привязаны к одной сумме в рублях. Округление только для подписи.
export function paymentScale(paid:number, total:number, cost?:number|null) {
  const fill = total > 0 ? Math.min(100, Math.max(0, paid / total * 100)) : 0;
  if (!cost || cost <= 0 || cost > total) return { fill, point:null, covered:false };
  return { fill, point:cost / total * 100, covered:paid >= cost };
}

export function clientRating(deals:BuyoutDeal[],today=localDay()){
  const byClient=new Map<number,{id:number;name:string;phone:string;list:BuyoutDeal[];paid:number;onTime:number;late:number;days:number;overdue:number}>();
  for (const d of deals) {
    if(!d.clientId||!signed(d)) continue;
    const c=byClient.get(d.clientId)??{id:d.clientId,name:d.clientName||"Клиент",phone:d.clientPhone||"",list:[] as BuyoutDeal[],paid:0,onTime:0,late:0,days:0,overdue:0};
    c.list.push(d);
    c.paid+=d.downPayment+d.progress.paid;
    if(d.status==="active")c.overdue+=d.progress.overdueAmount;
    for(const row of d.schedule) {
      if(!row.amount)continue;
      const closed=row.paidAmount>=row.amount;
      if(closed && !row.paidAt || !closed && d.status!=="active")continue;
      const at=closed ? localDay(row.paidAt!) : today;
      const days=(Date.parse(at)-Date.parse(row.dueDate))/86400000;
      if(days>0){c.late++;c.days+=days}
      else if(closed)c.onTime++;
    }
    byClient.set(d.clientId,c);
  }
  return [...byClient.values()].map(c=>{
    const n=c.onTime+c.late;
    return {...c,score:n?Math.max(0,Math.round(c.onTime/n*100-Math.min(30,c.days/n*2))):null};
  }).sort((a,b)=>b.overdue-a.overdue||(b.score??-1)-(a.score??-1)||b.paid-a.paid);
}

// Разница накопленной прибыли за месяц. Поздний ремонт может уменьшить
// прибыль текущего месяца, не меняя предыдущие отчёты и не создавая платёж.
export function buyoutProfit(deals: Pick<BuyoutDeal,"id"|"status"|"purchasePrice"|"investments">[],
  rows:(Receipt & {dealId:number})[]) {
  const relevant=deals.filter(d=>d.status==="closed"||d.status==="active");
  const monthly=new Map<string,Map<number,number>>();
  const receipts=new Map<number,Map<string,number>>();
  for(const p of new Map(rows.map(row=>[row.id,row])).values()){
    const month=localDay(p.paidAt).slice(0,7);
    const byMonth=receipts.get(p.dealId)??new Map<string,number>();
    byMonth.set(month,(byMonth.get(month)??0)+p.amount);
    receipts.set(p.dealId,byMonth);
  }
  let missing=0,total=0;
  for(const d of relevant){
    if(!d.purchasePrice||d.purchasePrice<0){missing++;continue}
    const net=receipts.get(d.id)??new Map<string,number>();
    for(const entry of d.investments??[]){
      const month=entry.date.slice(0,7);
      net.set(month,(net.get(month)??0)-entry.cost);
    }
    let balance=-d.purchasePrice;
    for(const [month,amount] of [...net].sort(([x],[y])=>x.localeCompare(y))){
      const delta=Math.max(0,balance+amount)-Math.max(0,balance);
      balance+=amount;
      if(!delta)continue;
      total+=delta;
      const items=monthly.get(month)??new Map<number,number>();
      items.set(d.id,delta);
      monthly.set(month,items);
    }
  }
  return {total,missing,known:relevant.length-missing,months:[...monthly].sort(([x],[y])=>y.localeCompare(x))
    .map(([month,items])=>({month,items,amount:[...items.values()].reduce((s,n)=>s+n,0)}))};
}
