import { expect, it } from "vitest";
import { getClientDetails, type Client } from "./clients";

it.each([5,10,15,17,300])("анкета №%i использует только сведения из базы", id=>{
  const details=getClientDetails({id, birthDate:"1992-11-18",passportSeries:"1111",passportNumber:"555555",
    passportRegistration:"Тестовый адрес",debt:2000,rents:4} as Client);
  expect(details.birth).toBe("18.11.1992");
  expect(details.passport.ser).toBe("1111");
  expect(details.passport.num).toBe("555555");
  expect(details.regAddr).toBe("Тестовый адрес");
  expect(details.incidents).toEqual([]);
  expect(details.rentals).toEqual([]);
});
