import type { ApiRental } from "./api/types";
import type { ApiApplication } from "./api/clientApplications";

/** Автоархив периода остаётся в истории. Удалённые вручную аренды не считаем. */
export function rentalHistory(live: ApiRental[], archive: ApiRental[], clientId?: number) {
  const rows = new Map<number, ApiRental>();
  for (const r of archive) {
    if ((clientId == null || r.clientId === clientId) && !r.archivedBy && r.status === "completed") rows.set(r.id, r);
  }
  for (const r of live) {
    if ((clientId == null || r.clientId === clientId) && !r.archivedBy) rows.set(r.id, r);
  }
  return [...rows.values()].sort((a, b) => b.id - a.id);
}

export function clientRentalHistory(clientId: number | null | undefined, live: ApiRental[], archive: ApiRental[]) {
  return clientId == null ? [] : rentalHistory(live, archive, clientId);
}

/** Выдача может быть проведена из заявки, карточки или напрямую из «Аренд».
 * Сравниваем время создания сделки, а не изменяемую дату начала аренды. */
export function pendingRentalDraft(
  app: ApiApplication | null,
  history: ApiRental[] | undefined,
) {
  if (!history || !app || app.status !== "accepted" || app.clientId == null) return null;
  if (app.requestedModel == null && !app.requestedModelName && app.requestedDays == null &&
      !app.requestedEquipmentIds?.length && !app.requestedStartDate) return null;
  const accepted = Date.parse(app.acceptedAt ?? app.submittedAt ?? app.createdAt);
  const issued = history.some(r => r.clientId === app.clientId && (
    r.status === "active" || Date.parse(r.createdAt) >= accepted
  ));
  return issued ? null : app;
}
