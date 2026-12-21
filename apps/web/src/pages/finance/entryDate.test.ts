import { describe, expect, it } from "vitest";
import { displayDate, readEntryDate } from "./entryDateValue";

describe("Дата финансовой операции",()=>{
  it("принимает число, полную дату и вставку без разделителей",()=>{
    for(const input of ["7","07","07.02.2028","7.2.2028","07022028","2028-02-07"])
      expect(readEntryDate(input,"2028-02-29")).toBe("2028-02-07");
    expect(readEntryDate("31.12.2026","2027-01-02")).toBe("2026-12-31");
    expect(displayDate("2028-02-29")).toBe("29.02.2028");
  });
  it("отвергает невозможное число, пустую и незавершённую дату",()=>{
    for(const date of ["","0","31","32","29.02.2026","31.04.2026","11.13.2026","02.12","00000000"])
      expect(readEntryDate(date,"2026-04-14")).toBe("");
  });
});
