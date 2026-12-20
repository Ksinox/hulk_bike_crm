import {it,expect} from "vitest";
import {returnSummary} from "./returnSummary";

it("считает возвраты по дате сдачи, без отмен, дублей и промежуточных продлений",()=>{
  const row={id:1,status:"completed" as const,scooter:"Jog",endActual:"27.12.2026",returnReason:" Дорого "};
  const items=[row,row,{...row,id:2,endActual:"02.01.2027",returnReason:"дорого"},
    {...row,id:3,status:"cancelled" as const},{...row,id:4,status:"active" as const},
    {...row,id:5,endActual:"26.12.2026"},{...row,id:6,endActual:undefined},
    {...row,id:7,returnReason:" "},{...row,id:8},{...row,id:9,parentRentalId:8,scooter:"Другой"}];
  expect(returnSummary(items,"02.01.2027",7,r=>r.scooter==="Jog")).toEqual({
    total:3,missing:1,items:[{name:"Дорого",count:2},{name:"Без указания причины",count:1}]});
  expect(returnSummary(items,"02.01.2027",1).total).toBe(1);
  expect(returnSummary(items,"02.01.2027",0).total).toBe(5);
});
