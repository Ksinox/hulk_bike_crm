import type { SaleDeal } from "@/lib/api/sales";
import { saleStatusLabel } from "./salesUtils";
import { costOf, investment, matchesDeal } from "./urgentModel";

export type Column = "model" | "date" | "cost" | "parts" | "total" | "result";
export type Rules = Partial<Record<Column,{from:string;to:string}>>;
export const addedOn = (d:SaleDeal) => new Date(d.createdAt).toLocaleDateString("sv-SE",{timeZone:"Europe/Moscow"});
export function filterUrgent(rows:SaleDeal[],rules:Rules,sold:boolean,profit:boolean){
  return rows.filter(d=>(Object.keys(rules) as Column[]).every(k=>{
    const rule=rules[k];
    if(!rule)return true;
    const {from,to}=rule;
    if(k==="model")return matchesDeal(d,from);
    if(k==="result" && !(sold&&profit))return !from||saleStatusLabel(d)===from;
    if(k==="date")return (!from||addedOn(d)>=from)&&(!to||addedOn(d)<=to);
    const n=k==="cost"?d.urgentCost??0:k==="parts"?investment(d):k==="total"?(sold?d.price:costOf(d)):d.price-costOf(d);
    return (!from||n>=Number(from))&&(!to||n<=Number(to));
  }));
}
