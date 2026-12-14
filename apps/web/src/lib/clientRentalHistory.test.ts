import { describe, it, expect } from "vitest";
import type { ApiRental } from "./api/types";
import type { ApiApplication } from "./api/clientApplications";
import { clientRentalHistory, pendingRentalDraft } from "./clientRentalHistory";

const app = {
  status: "accepted", clientId: 7, requestedDays: 7, acceptedAt: "2026-11-23T12:04:06Z",
} as ApiApplication;
const issued = {
  id: 8, clientId: 7, status: "completed", createdAt: "2026-11-23T12:06:01Z",
  startAt: "2026-11-20T12:00:00Z", archivedAt: null, archivedBy: null,
} as ApiRental;
const archived = { ...issued, archivedAt: "2026-12-15T00:00:00Z" };

describe("Предзаполнение аренды и история клиента", () => {
  it("дожидается истории, оставляет незавершённое оформление", () => {
    expect(pendingRentalDraft(app, undefined)).toBeNull();
    expect(pendingRentalDraft(app, [])).toBe(app);
    expect(pendingRentalDraft({ ...app, requestedDays: null }, [])).toBeNull();
    expect(pendingRentalDraft({ ...app, status: "rejected" }, [])).toBeNull();
  });
  it("не возвращает черновик после выдачи, сдачи и автоархива", () => {
    expect(pendingRentalDraft(app, [{ ...issued, status: "active" }])).toBeNull();
    expect(pendingRentalDraft(app, [issued])).toBeNull();
    const history = clientRentalHistory(7, [], [archived]);
    expect(history).toEqual([archived]);
    expect(pendingRentalDraft(app, history)).toBeNull();
  });
  it("не теряет новую заявку после предыдущей аренды или отменённой выдачи", () => {
    expect(pendingRentalDraft({ ...app, acceptedAt: "2026-12-16T00:00:00Z" }, [archived])).toBeTruthy();
    expect(pendingRentalDraft(app, clientRentalHistory(7, [], [{ ...archived, archivedBy: "Оператор" }]))).toBe(app);
    expect(pendingRentalDraft(app, [{ ...issued, clientId: 9 }])).toBe(app);
  });
  it("один раз учитывает аренду при обновлении кэша, исключает чужие", () => {
    expect(clientRentalHistory(7, [issued], [archived, { ...archived, id: 9, clientId: 8 }])).toEqual([issued]);
  });
});
