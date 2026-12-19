import { expect, it } from "vitest";
import type { ApiEquipmentItem } from "@/lib/api/equipment";
import type { ApiScooterModel } from "@/lib/api/scooter-models";
import { rentalGear, rentalModel, rentalProgress } from "./clientRentalView";

const start = "2026-12-12T12:00:00+03:00";
const end = "2026-12-19T12:00:00+03:00";
const at = (date: string)=>rentalProgress(start,end,Date.parse(date));

it("считает деления от выдачи до планового возврата, включая продление",()=>{
  const now=Date.parse("2026-12-15T12:00:00+03:00");
  expect(rentalProgress(start,end,now)).toMatchObject({elapsed:3/7,segments:7,label:"Осталось 4 дня",state:"active"});
  expect(rentalProgress(start,"2026-12-22T12:00:00+03:00",now)).toMatchObject({elapsed:0.3,segments:10,label:"Осталось 7 дней"});
});
it("предупреждает по московской дате и отличает просрочку от возврата сегодня",()=>{
  expect(at("2026-12-17T20:59Z")?.state).toBe("active");
  expect(at("2026-12-17T21:00Z")?.label).toBe("Возврат завтра");
  expect(at("2026-12-18T21:00Z")?.label).toBe("Возврат сегодня");
  expect(at("2026-12-19T09:00Z")?.state).toBe("soon");
  expect(at("2026-12-19T09:01Z")).toMatchObject({state:"late",elapsed:1});
});
it("не рисует отрицательный прогресс, невозможный период и сотни делений",()=>{
  expect(at("2026-12-10T00:00Z")?.elapsed).toBe(0);
  expect(rentalProgress(end,start,0)).toBeNull();
  expect(rentalProgress(start,"",0)).toBeNull();
  expect(rentalProgress(start,"2027-03-19T12:00:00+03:00",Date.parse(end))?.segments).toBe(1);
});
it("не подставляет картинку другой модели по старому типу, если есть идентификатор",()=>{
  const models=[{id:1,name:"Yamaha Jog"},{id:2,name:"Aima"}] as ApiScooterModel[];
  expect(rentalModel({modelId:2,model:"jog"},models)?.id).toBe(2);
  expect(rentalModel({modelId:15,model:"jog"},models)).toBeUndefined();
  expect(rentalModel({modelId:null,model:"jog"},models)?.id).toBe(1);
});
it("сохраняет состав и повторы, не подменяет удалённую позицию одноимённой",()=>{
  const catalog=[{id:4,name:"Цепь"},{id:8,name:"Шлем"}] as ApiEquipmentItem[];
  const items = [8,4,8,7].map(itemId=>({itemId,name:itemId===4?"Цепь":"Шлем",price:0,free:true}));
  expect(rentalGear({equipment:["Дождевик"],equipmentJson:items},catalog).map(g=>g.item?.id)).toEqual([8,4,8,undefined]);
  expect(rentalGear({equipment:[]},catalog)).toHaveLength(0);
});
it("для старой выдачи использует только однозначное совпадение названия",()=>{
  const gear=[{id:1,name:"Шлем"},{id:4,name:"Цепь"},{id:7,name:"Цепь"}] as ApiEquipmentItem[];
  expect(rentalGear({equipment:["шлем ","цепь","зонт"]},gear).map(g=>g.item?.id)).toEqual([1,undefined,undefined]);
});
it("показывает календарные дни до возврата в полдень, независимо от часа просмотра",()=>{
  const due="2026-12-25T12:00:00+03:00";
  const progress=(stamp:string)=>rentalProgress("2026-12-18T12:00:00+03:00",due,Date.parse(stamp));
  expect(progress("2026-12-18T20:59Z")?.label).toBe("Осталось 7 дней");
  expect(progress("2026-12-18T21:00Z")?.label).toBe("Осталось 6 дней");
  expect(progress("2026-12-19T20:59Z")?.label).toBe("Осталось 6 дней");
  expect(progress("2026-12-25T08:59Z")?.label).toBe("Возврат сегодня");
  expect(progress("2026-12-25T09:00:01Z")?.state).toBe("late");
});
