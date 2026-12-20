import {describe,expect,it} from "vitest";
import {depositView,termImpact,type DepositLot} from "./depositTerms.js";

const day = 86400000;
const start = Date.UTC(2026,11,15,12);
function lot(id:number,amount:number,offset:number):DepositLot{
  return {id,amount,remaining:amount,rentalId:1,source:"surplus",
    creditedAt:new Date(start+offset*day).toISOString(),
    expiresAt:new Date(start+(offset+7)*day).toISOString()};
}
describe("Депозит клиента",()=>{
  const first=lot(1,1500,0),second=lot(2,3500,2);
  it("сначала показывает ближайшую дату и не объединяет суммы",()=>{
    expect(depositView(5000,[second,first],start+4*day)).toMatchObject({available:5000,permanent:0,lots:[first,second]});
  });
  it("по истечении семи суток исключает только первый остаток до фоновой проводки",()=>{
    expect(depositView(5000,[first,second],start+7*day)).toEqual({available:3500,permanent:0,lots:[second]});
  });
  it("отделяет старые средства без срока от остатка частично использованного пополнения",()=>{
    expect(depositView(4200,[{...first,remaining:500},second],start+8*day)).toMatchObject({available:3700,permanent:200});
  });
  it("не завышает доступную сумму при расхождении",()=>{
    expect(()=>depositView(1200,[first],start)).toThrow();
  });
  it("при изменении остатка или срока требует новый расчёт",()=>{
    const row={id:1,client:1,remaining:500,before:first.expiresAt,after:first.creditedAt,due:true};
    const impact=termImpact([row,{...row,id:2,remaining:3500,due:false}],7,3);
    expect(impact).toMatchObject({clients:1,count:2,amount:4000,immediate:500});
    const {token}=termImpact([row],7,3);
    expect(token).not.toBe(termImpact([{...row,remaining:400}],7,3).token);
    expect(token).not.toBe(termImpact([{...row,due:false}],7,3).token);
    expect(token).not.toBe(termImpact([row],7,4).token);
  });
});