import {it,expect} from "vitest";
import {filterUrgent} from "./urgentFilters";
import type {SaleDeal} from "@/lib/api/sales";
const bike={urgent:true,id:1,modelName:"Jog",vin:"QA-123",createdAt:"2026-12-19T21:05:00Z",soldAt:"2026-12-27T18:00:00Z",urgentCost:35000,
  investments:[{name:"Ремонт",amount:2200},{name:"Логистика",amount:1200}],price:52000,status:"signed"} as SaleDeal;
const rule=(from:string,to="")=>({from,to});
it("дата закупки по Москве независима от даты продажи, условия пересекаются",()=>{
  expect(filterUrgent([bike],{model:rule("qa-123"),date:rule("2026-12-20","2026-12-20"),result:rule("13600","13600"),parts:rule("3400"),total:rule("52000")},true,true)).toHaveLength(1);
  expect(filterUrgent([bike],{date:rule("2026-12-27")},true,false)).toHaveLength(0);
  expect(filterUrgent([bike],{result:rule("13601")},true,true)).toHaveLength(0);
});
it("отличает договор от свободной техники, суммирует закуп и вложения",()=>{
  const draft={...bike,status:"draft" as const};
  expect(filterUrgent([draft,{...bike,status:"contract"}],{result:rule("В продаже"),total:rule("38400","38400")},false,false)).toEqual([draft]);
});
