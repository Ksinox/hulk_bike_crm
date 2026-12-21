import { describe,it,expect } from "vitest";
import { totalsByDate } from "./overviewLayout";
import type { Operation } from "./financeReport";

describe("Динамика итогов обзора",()=>{
  const row = (at:string,kind:Operation["kind"],amount:number):Operation =>
    ({at,kind,amount,description:"",name:"",category:"",group:"",key:at});
  it("сводит даты, начальные начисления и последний день без потери сумм",()=>{
    const a=row("2027-01-01","income",1300);
    const list=totalsByDate([a,row("2026-12-15","expense",1200),a,row("2027-01-02","expense",50)],"2026-12-31","2027-01-02");
    expect(list).toEqual([{x:0,income:0,expense:0},{x:1/3,income:0,expense:1200},
      {x:2/3,income:2600,expense:1200},{x:1,income:2600,expense:1250}]);
  });
  it("пустой период и один день",()=>{
    const date="2026-12-21";
    expect(totalsByDate([],date,date).at(-1)).toEqual({x:1,income:0,expense:0});
    expect(totalsByDate([row(date,"income",100)],date,date).at(-1)).toEqual({x:1,income:100,expense:0});
  });
});
