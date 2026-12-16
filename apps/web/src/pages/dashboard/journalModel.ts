import type { ApiActivityItem } from "@/lib/api/activity";

const zone = "Europe/Moscow";
const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
const clock = new Intl.DateTimeFormat("ru-RU", { timeZone: zone, hour: "2-digit", minute: "2-digit" });

export const journalDay = (at: Date | string = new Date()) => calendar.format(new Date(at));
export const journalTime = (at: string) => clock.format(new Date(at));
export function recentDays(days: number, now = new Date()) {
  const to = journalDay(now);
  const from = new Date(to + "T00:00:00Z");
  from.setUTCDate(from.getUTCDate() - days + 1);
  return { from: from.toISOString().slice(0, 10), to };
}
export function displayDate(iso: string, short = false) {
  return new Date(iso + "T12:00:00Z").toLocaleDateString("ru-RU", {
    timeZone: zone, day: "numeric", month: short ? "short" : "long",
    year: iso.slice(0,4) === journalDay().slice(0,4) ? undefined : "numeric",
  });
}

export type JournalEntry = { item: ApiActivityItem; request?: ApiActivityItem };
export function journalSections(items: ApiActivityItem[]) {
  const sections: { date: string; entries: JournalEntry[] }[] = [];
  const seen = new Set<number>();
  for (const item of items) {
    // Пока загружается следующая страница, в журнал могут добавить записи.
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const date = journalDay(item.createdAt);
    if (sections.at(-1)?.date !== date) sections.push({ date, entries: [] });
    const entries = sections.at(-1)!.entries;
    const prev = entries.at(-1);
    // В API новые записи идут первыми. Пара должна совпасть по ID, а не по тексту.
    if (item.entity === "approval" && item.action === "approval_created" && item.entityId != null &&
        prev && !prev.request && prev.item.entity === "approval" && prev.item.entityId === item.entityId &&
        ["approval_approved", "approval_rejected"].includes(prev.item.action)) {
      prev.request = item;
    } else entries.push({ item });
  }
  return sections;
}
