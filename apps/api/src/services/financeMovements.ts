export function reservedIncomeName(name: string) {
  return ["продажа техники","погашение долгов","аренда с выкупом"].includes(name.trim().replace(/\s+/g, " ").toLowerCase());
}

// Встроенные категории остаются доступными для ручного ввода.
// Источник записи определяет способ учёта, независимо от названия и суммы.
export function includeMovement(row: {kind: string; source: string}) {
  return row.kind === "expense" || (row.kind === "income" && row.source === "manual");
}
