import type { ApiClient, ApiRental } from "@/lib/api/types";

export type JournalSubject = {
  kind: "client" | "rental" | "deal";
  id: number;
  label: string;
};
export const journalNumber = (id: number) => "№" + String(id).padStart(4, "0");
const words = (value: string) =>
  value.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
const digits = (value: string) =>
  value.replace(/\D/g, "").replace(/^8(?=\d{10}$)/, "7");
type Person = Pick<ApiClient, "id" | "name" | "phone" | "extraPhone">;
type Contract = Pick<ApiRental, "id" | "clientId" | "startAt" | "archivedAt">;

export function journalMatches(
  raw: string,
  clients: Person[],
  rentals: Contract[],
) {
  const text = words(raw);
  const onlyClient = /^клиент\s*[№#]?\s*\d+$/.test(text);
  const numeric = /^(?:(?:клиент|аренда)\s*)?[№#]?\s*0*(\d+)$/i.exec(text);
  const id = numeric ? Number(numeric[1]) : null;
  const onlyRental = /^(?:аренда\s*\d|[№#]|аренда\s*[№#])/i.test(text);
  const phone = /^[+\d()\s-]+$/.test(text) ? digits(text) : "";
  const parts = text.split(" ");
  const matchesPhone = (c: Person) =>
    phone.length >= 4 &&
    [c.phone, c.extraPhone].some((p) => p && digits(p).includes(phone));
  const people =
    !text || onlyRental
      ? []
      : clients
          .filter(
            (c) =>
              c.id === id ||
              matchesPhone(c) ||
              (!phone && parts.every((s) => words(c.name).includes(s))),
          )
          .sort(
            (a, b) =>
              Number(b.id === id) - Number(a.id === id) ||
              a.name.localeCompare(b.name, "ru"),
          );
  const byClient = new Set(
    people.filter((c) => !numeric || matchesPhone(c)).map((c) => c.id),
  );
  const contracts = [...new Map(rentals.map((r) => [r.id, r])).values()]
    .filter((r) => !onlyClient && (r.id === id || byClient.has(r.clientId)))
    .sort(
      (a, b) =>
        Number(b.id === id) - Number(a.id === id) ||
        b.startAt.localeCompare(a.startAt),
    );
  return {
    people,
    contracts,
    rentalFirst: id !== null && contracts[0]?.id === id,
  };
}
