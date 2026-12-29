import {expect, it} from "vitest";
import {clientPayment, paymentInfo} from "./clientPayment";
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

const info=(meta:unknown,action="payment",entity="rental")=>
  paymentInfo({meta,action,entity,summary:""} as ApiActivityItem);

it("сверяет три источника с итогом одной операции и не прибавляет split повторно",()=>{
  const result=info({amount:1000,method:"mixed",cash:400,transfer:300,depositSpent:300,split:{cash:400,transfer:300}});
  expect(result?.total).toBe(1000);
  expect(result?.parts).toEqual([
    {kind:"cash",label:"Наличные",amount:400},
    {kind:"transfer",label:"Безнал",amount:300},
    {kind:"deposit",label:"Депозит",amount:300},
  ]);
});

it("читает суммы из прежних форматов без дублирования источников",()=>{
  expect(info({amount:800,method:"mixed",cashAmount:300},"security_topped_up")?.parts.map(p=>p.amount)).toEqual([300,500]);
  expect(info({method:"transfer",received:600,depositSpent:400},"created")?.parts.map(p=>p.amount)).toEqual([600,400]);
  expect(info({amount:800,cash:300,transfer:500},"service_order_advance","service_order")?.parts.map(p=>p.amount)).toEqual([300,500]);
  expect(info({amount:800,parts:[{method:"card",amount:350},{method:"transfer",amount:450}]})?.parts)
    .toEqual([{kind:"transfer",label:"Безнал",amount:800}]);
  expect(info({amount:500,cashPart:300,transferPart:200},"payment","buyout")?.parts.map(p=>p.amount)).toEqual([300,200]);
});

it("не придумывает доли, если их нет или они не сходятся",()=>{
  for (const meta of [{method:"mixed"},{cash:300,transfer:400},{cash:-1,transfer:1001},{depositSpent:1100,method:"cash"},{cash:"1000"}]) {
    expect(info({amount:1000,...meta})).toMatchObject({total:1000,parts:[]});
  }
  expect(info({payNow:false,totalDelta:200},"equipment_changed")).toBeUndefined();
});
