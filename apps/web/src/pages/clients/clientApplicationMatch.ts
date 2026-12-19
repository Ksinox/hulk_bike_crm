import type { ApiApplication } from "@/lib/api/clientApplications";

type Identity = { name: string | null; phone: string | null };
type Candidate = Pick<ApiApplication,"id"|"status"|"clientId"|"name"|"phone"|"purpose"|"birthDate"|"passportSeries"|"passportNumber">;
type Input = Identity & { birth?:string; passSer?:string; passNum?:string };

function phoneKey(phone: string | null) {
  const digits = (phone ?? "").replace(/\D/g,"").replace(/^8(?=\d{10}$)/,"7");
  return digits.length === 11 ? digits : "";
}
function nameKey(name: string | null) {
  return (name ?? "").trim().replace(/\s+/g," ").toLocaleLowerCase("ru");
}

export function matchQuery(person: Identity, disabled: boolean) {
  const name = nameKey(person.name);
  if (disabled || !phoneKey(person.phone) || !name.includes(" ")) return "";
  // API ищет подстроку. Берём часть имени только для запроса, затем
  // проверяем обе полные строки независимо от пробелов и формата телефона.
  return name.split(" ").find(part => /^[\p{L}-]{3,}$/u.test(part)) ?? "";
}

export function sameApplicant(person: Input, app: Candidate) {
  if (!phoneKey(person.phone) || phoneKey(person.phone) !== phoneKey(app.phone)) return false;
  if (!nameKey(person.name).includes(" ") || nameKey(person.name) !== nameKey(app.name)) return false;
  if (person.birth && app.birthDate && person.birth.split(".").reverse().join("-") !== app.birthDate) return false;
  if (person.passSer && app.passportSeries && person.passSer !== app.passportSeries) return false;
  if (person.passNum && app.passportNumber && person.passNum !== app.passportNumber) return false;
  return true;
}

export function matchingApplication<T extends Candidate>(person: Input, list: T[], disabled: boolean): T | null {
  // У выключенного useQuery могут остаться данные общей ленты из кэша.
  if (!matchQuery(person,disabled)) return null;
  const matches = list.filter(a => (a.status === "new" || a.status === "viewed") &&
    a.clientId == null && a.purpose !== "sale" && sameApplicant(person,a));
  return matches.length === 1 ? matches[0] : null;
}
