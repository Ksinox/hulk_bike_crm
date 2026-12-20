import {expect, it} from "vitest";
import {depositExpiry} from "./depositExpiry";

const minute=60000, hour=60*minute, day=24*hour;
it.each([
  [0,"Срок истёк"],
  [minute-1,"Сгорит меньше чем через минуту"],
  [minute,"Сгорит через 1 минуту"],
  [22*minute,"Сгорит через 22 минуты"],
  [12*minute,"Сгорит через 12 минут"],
  [hour,"Сгорит через 1 час"],
  [hour+minute,"Сгорит через 1 час 1 минуту"],
  [2*hour,"Сгорит через 2 часа"],
  [5*hour,"Сгорит через 5 часов"],
  [day,"Сгорит через 1 день"],
  [day+4*hour,"Сгорит через 1 день 4 часа"],
  [3*day-5000,"Сгорит через 3 дня"],
  [6*day,"Сгорит через 6 дней"],
  [11*day,"Сгорит через 11 дней"],
  [21*day,"Сгорит через 21 день"],
  [112*day,"Сгорит через 112 дней"],
] as const)("остаток %i мс → %s",(ms,label)=>expect(depositExpiry(ms)).toBe(label));
