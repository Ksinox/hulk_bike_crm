import { describe, expect, it } from "vitest";
import { checkMatches, similarReceipts } from "./similarReceipts.js";

const row={id:71, amount:3500, type:"rent" as const, method:"transfer" as const,
  createdAt:new Date(),operator:null,note:"Продление без погашения долга",rollbackSnapshot:{
    kind:"extend",extraDays:7,endPlannedAt:"2026-12-11T09:41:00Z"}};
const request={amount:3500,days:7,extensionAmount:3500};

describe("Сверка поступлений одной аренды за одну дату",()=>{
  it("восстанавливает срок при договорённости вместо примечания",()=>{
    expect(similarReceipts([row],request)[0]).toMatchObject({days:7,start:"2026-12-12",end:"2026-12-18"});
  });
  it("сверяет сумму при смене срока и даже без описания",()=>{
    const match=similarReceipts([{...row,note:null,rollbackSnapshot:null}],{...request,days:5});
    expect(match).toHaveLength(1);
    expect(()=>checkMatches(match)).toThrow(/№71/);
    expect(checkMatches(match,[71])).toEqual(match);
  });
  it("сохраняет предупреждение при изменении тарифа на тот же срок",()=>{
    expect(similarReceipts([row],{...request,amount:4200,extensionAmount:4200})).toHaveLength(1);
  });
  it("суммирует доли одного чека и не считает их отдельными платежами",()=>{
    const parts=[{...row,amount:2000,rollbackSnapshot:{pairedPaymentIds:[70]}},
      {...row,id:70,amount:1500,method:"cash" as const,rollbackSnapshot:null}];
    expect(similarReceipts(parts,request)).toMatchObject([{id:71,amount:3500,method:"mixed"}]);
    expect(similarReceipts(parts,{amount:1500,days:0,extensionAmount:0})).toEqual([]);
  });
  it("не принимает подтверждение старого платежа за подтверждение нового",()=>{
    const match=similarReceipts([{...row,id:72},row],request);
    expect(()=>checkMatches(match,[71])).toThrow();
    expect(()=>checkMatches(match,[72,72])).toThrow();
    expect(()=>checkMatches([], [71])).toThrow();
    expect(checkMatches([],[])).toBeUndefined();
  });
});
