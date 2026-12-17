import { describe, expect, it } from "vitest";
import { contractChanged, salePaymentError } from "./retailSale.js";
const deal = {status:"contract", updatedAt:new Date(), price:81000, manualBuyer:false, clientId:1, scooterId:12};
describe("Обычная продажа", () => {
  it.each([undefined, 0, 81000, 81001])("не принимает неверное разделение платежа %s", payCash => {
    expect(salePaymentError(deal,{payMethod:"mixed",payCash})).toBe("invalid_split");
  });
  it("разрешает две ненулевые части, наличные или перевод", () => {
    expect(salePaymentError(deal,{payMethod:"mixed",payCash:35000})).toBeNull();
    expect(salePaymentError(deal,{payMethod:"cash",payCash:81000})).toBeNull();
    expect(salePaymentError(deal,{payMethod:"transfer",payCash:0})).toBeNull();
  });
  it("не проводит оплату черновика и устаревшей версии", () => {
    expect(salePaymentError({...deal,status:"draft"},{})).toBe("contract_required");
    expect(salePaymentError(deal,{expectedUpdatedAt:new Date(0).toISOString()})).toBe("stale_deal");
  });
  it("отличает правку комментария от замены техники, цены и покупателя", () => {
    expect(contractChanged(deal,{price:81000,comment:"новый"})).toBe(false);
    for(const v of [{scooterId:13},{price:80000},{manualBuyer:true,clientId:null}]) expect(contractChanged(deal,v)).toBe(true);
  });
});
