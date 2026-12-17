import { describe, expect, it } from "vitest";
import { journalMatches } from "./journalSearch";

const clients = [
  { id: 8, name:"Алёна Морозова", phone:"+7 000 111-22-33", extraPhone:"80001234567" },
  { id: 14, name:"Алексей Морозов", phone:"+7 000 222-11-11", extraPhone:null }
];
const contracts = [
  { id: 14, clientId:8, startAt:"2026-04-04", archivedAt:"2026-06-04" },
  { id: 141, clientId:14, startAt:"2026-06-07", archivedAt:null }
];
const search = (q: string) => journalMatches(q, clients, contracts);
describe("Поиск по журналу", () => {
  it("разделяет номер аренды и клиента, не подмешивает другие номера", () => {
    expect(search("№0014").people).toEqual([]);
    expect(search("#14").contracts).toEqual([contracts[0]]);
    expect(search("Клиент №0014").people).toEqual([clients[1]]);
    expect(search("Клиент №0014").contracts).toEqual([]);
    expect(search("0014").contracts).toEqual([contracts[0]]);
    expect(search("14").people).toEqual([clients[1]]);
    expect(search("14").rentalFirst).toBe(true);
    expect(search("аренда 0014").contracts).toEqual([contracts[0]]);
  });
  it("находит по частям имени, ё и архивной аренде", () => {
    expect(search("МОРОЗ   алена").people).toEqual([clients[0]]);
    expect(search("алёна").contracts).toEqual([contracts[0]]);
    expect(search("  ").contracts).toHaveLength(0);
  });
  it("ищет по двум телефонам без учёта форматирования", () => {
    for(const text of ["8 (000) 111-22-33", "+70001234567", "2233"]) {
      expect(search(text).people).toEqual([clients[0]]);
      expect(search(text).contracts).toEqual([contracts[0]]);
    }
  });
});
