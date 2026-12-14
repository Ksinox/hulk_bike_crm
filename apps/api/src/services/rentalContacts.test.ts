import { describe, expect, it } from "vitest";
import { DEFAULT_CONTACTS, RentalContactsSchema, readContacts } from "./rentalContacts.js";

describe("Контакты анкеты аренды", () => {
  it("возвращает только публичные поля и сохраняет параметры приглашения", () => {
    expect(readContacts()).toEqual(DEFAULT_CONTACTS);
    const changed = { ...DEFAULT_CONTACTS, message: "Напишите нам", phone: "8 (999) 123-45-67" };
    expect(readContacts(JSON.stringify(changed))).toEqual({ ...changed, phone: "+7 999 123 45 67" });
    expect(readContacts("not-json")).toEqual(DEFAULT_CONTACTS);
  });
  it.each([
    { chatUrl: "http://example.org/chat" }, { chatUrl: "javascript:alert(1)" },
    { chatUrl: "https://name:password@example.org/chat" }, { chatUrl: "https://chat.whatsapp.com/" },
    { phone: "+7 999" }, { phone: "номер +79991234567" }, { message: "  " }, { message: "x".repeat(401) },
    { extra: "непубличное поле" },
  ])("не сохраняет ошибочные настройки %o", patch => {
    expect(RentalContactsSchema.safeParse({ ...DEFAULT_CONTACTS, ...patch }).success).toBe(false);
  });
});
