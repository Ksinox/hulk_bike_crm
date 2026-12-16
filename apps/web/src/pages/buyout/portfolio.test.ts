import {it,expect} from "vitest";
import {coverage,clientRating,localDay} from "./portfolio";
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
it("черновик не даёт взноса, неоплаченные будущие строки не дают рейтинг",()=>{
 const d={clientId:1,status:"active",downPayment:10000,progress:{paid:0,overdueAmount:0},schedule:[{amount:12000,paidAmount:0,dueDate:"2027-01-17"}]} as BuyoutDeal;
 expect(clientRating([d,{...d,status:"draft"}],"2026-12-17")[0]).toMatchObject({paid:10000,score:null});
 expect(clientRating([d],"2027-01-18")[0]).toMatchObject({late:1,days:1});
})
