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
 const stored=mergeRules({"fleet.purchaseEntry":true},{fine_forgive:false,debt_adjust:true,unknown:false});
 expect(overrides(stored)).toEqual({fine_forgive:false,debt_adjust:true});
 expect(mergeRules(stored,{fine_forgive:null})).toEqual({"fleet.purchaseEntry":true,"approval.debt_adjust":true});
});
