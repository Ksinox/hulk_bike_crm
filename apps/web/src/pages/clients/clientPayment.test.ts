import {expect, it} from "vitest";
import {clientPayment} from "./clientPayment";
import type {ApiActivityItem} from "@/lib/api/activity";

const method=(meta:unknown,action="payment",entity="rental",summary="")=>
  clientPayment({meta,action,entity,summary} as ApiActivityItem);

it("показывает способ приёма платежа, включая старые карты",()=>{
  expect(method({method:"cash"})).toBe("Наличные");
  expect(method({method:"transfer"},"payment","damage_report")).toBe("Безнал");
  expect(method({method:"card"},"parking_paid")).toBe("Безнал");
  expect(method({method:"cash",depositSpent:300,received:0},"created")).toBe("Депозит");
  expect(method({method:"deposit"},"deposit_withheld")).toBe("Депозит");
  expect(method({method:"mixed",cash:300,transfer:0,depositSpent:200,amount:500},"rental_extended")).toBe("Наличные + Депозит");
  expect(method({method:"mixed",amount:600,parts:[{method:"cash",amount:200},{method:"transfer",amount:400}]},"debt_payment")).toBe("Наличные + Безнал");
  expect(method({method:"card",amount:600,parts:[{method:"cash",amount:200}]},"debt_payment")).toBe("Способ не указан");
});
it("учитывает взнос, продажу, заказ-наряд и оплату дела",()=>{
  expect(method({downPayment:500,cash:0,transfer:500},"signed","buyout")).toBe("Безнал");
  expect(method({amount:500,cashPart:300,transferPart:200},"payment","buyout")).toBe("Наличные + Безнал");
  expect(method({price:500,cash:0,transfer:300,depositSpent:200},"signed","sale_deal")).toBe("Безнал + Депозит");
  expect(method({amount:500,transfer:500},"service_order_created","service_order")).toBe("Безнал");
  expect(method(null,"payment_received","debtor","D-023: внеплановый платёж · 500 ₽ (смешанно: наличными 180 ₽ + переводом 320 ₽)")).toBe("Наличные + Безнал");
  expect(method({amount:500,cash:100,transfer:150,depositSpent:250},"payment_received","debtor")).toBe("Наличные + Безнал + Депозит");
});
it("не приписывает способ оплаты отменам, скидкам, выдаче без оплаты и запискам",()=>{
  for (const action of ["payment_rolled_back","payment_edited","payment_method_changed","note_added"]) expect(method({method:"cash"},action)).toBe("");
  expect(method({amount:0,method:"deposit"},"service_order_paid","service_order")).toBe("");
  expect(method({},"created")).toBe("");
  expect(method({amount:300})).toBe("Способ не указан");
});
