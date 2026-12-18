import { it,expect } from "vitest";
import { segmentIndex,segmentCounts,stockList } from "./saleSegments";
const s = {id:1,baseStatus:"for_sale" as const,salePrice:67000,exRentalSlot:null,archivedAt:null};
const fleet = [s,{...s,id:2,exRentalSlot:7},{...s,id:3,archivedAt:"2026-12-15",exRentalSlot:7}];
const d = {id:1,urgent:true,scooterId:null,price:65000,status:"draft" as const};
it("считает только наличную технику, не умножает её на число договоров",()=>{
  const units=stockList(fleet,[d,{...d,id:2,status:"contract"},{...d,id:3,status:"cancelled"},
    {...d,id:4,status:"signed"},{...d,id:5,urgent:false,scooterId:1}]);
  expect(segmentCounts(units.map(s=>s.segment))).toEqual({all:4,urgent:2,fresh:1,former:1,unknown:0});
});
it("различает бывшую аренду и обычную продажу, в том числе в архиве",()=>{
  const classify=segmentIndex(fleet);
  const values=[d,...[1,2,3].map(scooterId=>({...d,urgent:false,scooterId}))].map(classify);
  expect(values).toEqual(["urgent","fresh","former","former"]);
  expect(classify({...d,urgent:false})).toBeUndefined();
});
