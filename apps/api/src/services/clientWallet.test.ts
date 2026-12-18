import {expect, it} from "vitest";
import { walletPart,walletSchema } from "./clientWallet.js";
const payment={amount:4150,clientId:42,expectedBalance:4150};
it("согласованная сумма кошелька и доплата сходятся с ценой",()=>{
  expect(52000-walletPart(52000,payment,42)).toBe(47850);
  expect(walletPart(4150,payment,42)).toBe(4150);
  expect(walletPart(4150,undefined,null)).toBe(0);
});
it.each([null,undefined,43])("нельзя взять депозит другого клиента (%s)",id=>{
  expect(()=>walletPart(52000,payment,id)).toThrow();
});
it("не позволяет отрицательную сумму, переплату и списание сверх остатка",()=>{
  expect(walletSchema.safeParse({...payment,amount:-5}).success).toBe(false);
  expect(()=>walletPart(4149,payment,42)).toThrow();
  expect(()=>walletPart(8800,{...payment,expectedBalance:4149},42)).toThrow();
});

it("допускает частичное списание", () => {
  expect(walletPart(52000, { ...payment, amount: 2000 }, 42)).toBe(2000);
});
it.each([0, 0.1])("отклоняет сумму %s", amount => {
  expect(walletSchema.safeParse({ ...payment, amount }).success).toBe(false);
});
