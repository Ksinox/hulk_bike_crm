import {describe,it,expect} from "vitest";
import {journalQuery} from "./journal.js";

describe("Отбор журнала до пагинации",()=>{
  it("совмещает роль, сотрудника, объект и период",()=>{
    expect(journalQuery.parse({role:"admin",actor:"3",from:"2026-12-01",to:"2026-12-01",
      category:"parking",subject:"rental",subjectId:"0063",through:"2500",order:"asc"}))
      .toMatchObject({actor:3,subjectId:63,through:2500});
  });
  it("закрепляет раздел при фильтрации по сделке",()=>{
    const filter = {section:"buyout", subject:"deal", subjectId:"0013", category:"payment"};
    expect(journalQuery.parse(filter)).toMatchObject({...filter,subjectId:13});
    expect(journalQuery.safeParse({...filter,section:undefined}).success).toBe(false);
    expect(journalQuery.safeParse({...filter,section:"expenses"}).success).toBe(false);
  });
  it.each([{subject:"client"},{subjectId:3},{subject:"rental",subjectId:"0"},{order:"other"},
    {from:"2026-02-29"},{from:"2026-12-16",to:"2026-12-15"},{role:"staff"},{limit:"501"},
    {category:"unknown"},{actor:-2},{offset:"-1"},{through:"1.2"}])("не заменяет неверный отбор полной лентой %o",input=>{
      expect(journalQuery.safeParse(input).success).toBe(false);
  });
})
