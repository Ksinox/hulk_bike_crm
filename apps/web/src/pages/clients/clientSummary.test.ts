import { expect, it } from "vitest";
import { returnInfo, lastReturn } from "./clientSummary";

it("дедлайн меняет день и цвет по московскому времени возврата",()=>{
  const iso="2026-12-19T00:10:00+03:00";
  expect(returnInfo(iso,Date.parse("2026-12-18T20:59Z"))).toEqual({when:"Завтра",at:"00:10",overdue:false});
  expect(returnInfo(iso,Date.parse("2026-12-18T21:01Z"))).toEqual({when:"Сегодня",at:"00:10",overdue:false});
  expect(returnInfo(iso,Date.parse("2026-12-18T21:11Z"))?.overdue).toBe(true);
});
it("последняя сдача выбирается по факту, включая досрочный возврат",()=>{
  const base={id:1,status:"completed" as const,endPlannedAt:"2026-12-22",endActualAt:"2026-12-19"};
  expect(lastReturn([{...base,id:8,endActualAt:"2026-12-17"},base,{...base,id:9,status:"active"}])?.id).toBe(1);
  expect(lastReturn([])).toBeUndefined();
});
