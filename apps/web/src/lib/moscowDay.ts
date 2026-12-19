/** Границы дня в CRM определяются по Москве, в API время передаётся в UTC. */
export function moscowDay(value: Date | string): string {
  const ms = typeof value === "string" ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + 3 * 3600000).toISOString().slice(0, 10);
}
