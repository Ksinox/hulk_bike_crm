import {it,expect} from "vitest";
import {paymentScale,coverage,clientRating,localDay} from "./portfolio";
import type {BuyoutDeal} from "@/lib/api/buyout";

it("дата окупаемости учитывает взнос и частичные платежи ровно один раз",()=>{
 const rows=[10000,12000,12000,12000,8000,1000,51000].map((amount,i)=>({id:i,amount,paidAt:"2026-12-1"+i+"T21:15:00Z"}));
 const before=coverage(55000,rows.slice(0,5));
 expect(before).toMatchObject({left:1000,hit:null});
 const after=coverage(55000,[...rows.reverse(),rows[4]!]);
 expect(after).toMatchObject({left:0,received:106000,excess:51000,hit:{id:5}});
 expect(localDay(after!.hit!.paidAt)).toBe("2026-12-16");
 expect(coverage(null,rows)).toBeNull();
});
it("порог и заполнение не совпадают раньше времени даже при одинаковом проценте",()=>{
 const before=paymentScale(54999,106000,55000);
 expect(Math.round(before.fill)).toBe(Math.round(before.point!));
 expect(before.fill).toBeLessThan(before.point!);
 expect(before.covered).toBe(false);
 const at=paymentScale(55000,106000,55000);
 expect(at.fill).toBe(at.point);
 expect(at.covered).toBe(true);
 const after=paymentScale(60500,106000,55000);
 expect(after.point).toBe(at.point);
 expect(after.fill).toBeGreaterThan(at.point!);
 expect(after.covered).toBe(true);
});
it("цена после скидки определяет конец шкалы, убыточный выкуп не получает ложную отметку",()=>{
 expect(paymentScale(50000,50000,55000)).toEqual({fill:100,point:null,covered:false});
 expect(paymentScale(55000,55000,55000)).toEqual({fill:100,point:100,covered:true});
 expect(paymentScale(60000,60000,45000)).toEqual({fill:100,point:75,covered:true});
});
it("без доступа, закупки или суммы договора маркера нет",()=>{
 for(const cost of [undefined,null,0,-1]) expect(paymentScale(4000,8000,cost)).toEqual({fill:50,point:null,covered:false});
 expect(paymentScale(0,0,500)).toEqual({fill:0,point:null,covered:false});
});
it("черновик не даёт взноса, неоплаченные будущие строки не дают рейтинг",()=>{
 const d={clientId:1,status:"active",downPayment:10000,progress:{paid:0,overdueAmount:0},schedule:[{amount:12000,paidAmount:0,dueDate:"2027-01-17"}]} as BuyoutDeal;
 expect(clientRating([d,{...d,status:"draft"}],"2026-12-17")[0]).toMatchObject({paid:10000,score:null});
 expect(clientRating([d],"2027-01-18")[0]).toMatchObject({late:1,days:1});
})
