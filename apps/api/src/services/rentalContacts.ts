import { z } from "zod";

export const CONTACTS_KEY = "rental_application_contacts";
export const DEFAULT_CONTACTS = {
  chatUrl: "https://chat.whatsapp.com/BMfc5SX9HcJE4oRELG1QQH?s=cl&p=i&iam=2",
  phone: "+7 995 899 58 29",
  message: "Советуем сохранить его и обращаться по этому номеру при возникновении любых вопросов.",
};

function normalizedPhone(value: string) {
  let digits = value.replace(/\D/g, "");
  if (!value.startsWith("+") && digits.length === 10) digits = "7" + digits;
  if (!value.startsWith("+") && digits.length === 11 && digits.startsWith("8")) digits = "7" + digits.slice(1);
  if (digits.startsWith("7")) {
    if (digits.length !== 11) return "";
    return digits.replace(/^7(\d{3})(\d{3})(\d{2})(\d{2})$/, "+7 $1 $2 $3 $4");
  }
  return value.startsWith("+") && /^[1-9]\d{9,14}$/.test(digits) ? "+" + digits : "";
}

export const RentalContactsSchema = z.object({
  chatUrl: z.string().trim().max(1000).refine(value => {
    try {
      const url = new URL(value);
      return /^https:\/\/[^\s\\]+$/i.test(value) && url.protocol === "https:" &&
        !url.username && !url.password && url.hostname.includes(".") && url.pathname.length > 1;
    } catch { return false; }
  }),
  phone: z.string().trim().max(35).regex(/^\+?[\d ()-]+$/).transform(normalizedPhone).pipe(z.string().min(1)),
  message: z.string().trim().min(1).max(400),
}).strict();

export function readContacts(value?: string) {
  if (value) {
    try {
      const parsed = RentalContactsSchema.safeParse(JSON.parse(value));
      if (parsed.success) return parsed.data;
    } catch { /* Старая или повреждённая запись не должна блокировать анкету. */ }
  }
  return DEFAULT_CONTACTS;
}
