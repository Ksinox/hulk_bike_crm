import {expect,it} from "vitest";
import {mergeRules,overrides} from "./approvalPolicy.js";
import {effectivePermissions} from "./permissions.js";
it("ввод цены не открывает ранее сохранённую цену и прибыль",()=>{
 const p=effectivePermissions("admin",{"fleet.purchaseEntry":true});
 expect(p["fleet.purchaseEntry"]).toBe(true);
 expect(p["data.profit"]).toBe(false);
 expect(effectivePermissions("admin",{})["fleet.purchaseEntry"]).toBe(false);
});
it("согласования наследуются, включаются и сбрасываются индивидуально",()=>{
 const stored=mergeRules({"fleet.purchaseEntry":true},{parking_paid:false,debt_adjust:true,unknown:false});
 expect(overrides(stored)).toEqual({parking_paid:false,debt_adjust:true});
 expect(mergeRules(stored,{parking_paid:null})).toEqual({"fleet.purchaseEntry":true,"approval.debt_adjust":true});
});

it("согласование прайса настраивается отдельно и не отключает защиту остатка долга",()=>{
 const stored=mergeRules({},{price_item_write:false,rental_balance_correction:false});
 expect(overrides(stored)).toEqual({price_item_write:false});
 expect(overrides(mergeRules(stored,{price_item_write:null}))).toEqual({});
});
