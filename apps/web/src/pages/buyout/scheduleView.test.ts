import {describe,expect,it} from "vitest";
import {scheduleView} from "./scheduleView";

const rows=[1000,1000,250,0,0].map((paidAmount,i)=>({
  id:i+1,dealId:1,seq:i+1,amount:i===3?0:1000,paidAmount,
  paidAt:null,note:null,dueDate:"2026-12-0"+(i+1),
}));

describe("Порядок взносов в карточке",()=>{
  it("оставляет частичный взнос первым и переносит снятые и внесённые вниз",()=>{
    const {plan,past}=scheduleView(rows,true);
    expect(plan.map(r=>r.id)).toEqual([3,5]);
    expect(past.map(r=>r.id)).toEqual([4,2,1]);
    expect(rows.map(r=>r.id)).toEqual([1,2,3,4,5]);
    expect(plan[0]!.amount-plan[0]!.paidAmount).toBe(750);
  });
  it("показывает исходные даты при выборе хронологии",()=>{
    expect(scheduleView(rows,false)).toEqual({plan:rows,past:[]});
  });
  it("показывает закрытый график в обратном порядке и не создаёт лишних строк",()=>{
    expect(scheduleView(rows.slice(0,2),true)).toEqual({plan:[],past:[rows[1],rows[0]]});
    expect(scheduleView([],true)).toEqual({plan:[],past:[]});
  });
});
