import { expect, it } from "vitest";
import { needsExtensionReview } from "./extensionReview.js";

it("незавершённое продление уходит на сверку независимо от даты и суммы",()=>{
  for (const extraDays of [2,4,5,7]) {
    const rollbackSnapshot={kind:"extend",extraDays};
    expect(needsExtensionReview({type:"rent",paid:false,rollbackSnapshot})).toBe(true);
    expect(needsExtensionReview({type:"rent",paid:true,rollbackSnapshot})).toBe(false);
  }
});
it("не скрывает обычные начисления и доплаты",()=>{
  for(const rollbackSnapshot of [null,{}, {kind:"payment"}])
    expect(needsExtensionReview({type:"rent",paid:false,rollbackSnapshot})).toBe(false);
  expect(needsExtensionReview({type:"swap_fee",paid:false,rollbackSnapshot:{kind:"extend"}})).toBe(false);
});
