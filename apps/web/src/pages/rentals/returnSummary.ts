import type { Rental } from "@/lib/mock/rentals";

type Row=Pick<Rental,"status"|"endActual"|"returnReason"|"id"|"parentRentalId"|"scooter">;

export function endShown(r: Pick<Rental, "status" | "endActual" | "endPlanned">){
  return r.status==="completed"||r.status==="completed_damage"?r.endActual:r.endPlanned;
}

function day(date:string){
  const [d,m,y]=date.split(".").map(Number);
  return Date.UTC(y!,m!-1,d!)/86400000;
}

export function returnSummary(rows:Row[],today:string,period:number,include:(r:Row)=>boolean=()=>true){
  const parents=new Set(rows.map(r=>r.parentRentalId));
  const returns=new Map<number,Row>();
  const end=day(today);
  for(const row of rows){
    if(parents.has(row.id)||!include(row)||!row.endActual||!["completed","completed_damage"].includes(row.status))continue;
    const age=end-day(row.endActual);
    if(!Number.isFinite(age)||age<0||(period>0&&age>=period))continue;
    returns.set(row.id,row);
  }
  const counts=new Map<string,{name:string;count:number}>();
  let missing=0;
  for(const row of returns.values()){
    const name=row.returnReason?.trim().replace(/\s+/g," ");
    if(!name){missing++;continue}
    const key=name.toLocaleLowerCase("ru");
    const item=counts.get(key)??{name,count:0};
    item.count++;counts.set(key,item);
  }
  const items=Array.from(counts.values()).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"ru"));
  if(missing)items.push({name:"Без указания причины",count:missing});
  return {total:returns.size,items,missing};
}
