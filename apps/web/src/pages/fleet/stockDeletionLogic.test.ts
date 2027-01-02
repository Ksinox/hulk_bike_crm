import { describe, expect, it } from "vitest";
import { deletionEvent, deletionPayload, type Deletion } from "./stockDeletionLogic";

const active: Deletion = {
  id: null, part: 7, name: "Амортизатор", sku: "AM-1", has_photo: true,
  status: "active", reason: null, author: null, created: null, total: 3,
  balances: [{id: 1, name: "Склад", quantity: 3}], revision: "v1", blocked: null,
};
const waiting: Deletion = {...active, id: "14", status: "waiting", reason: "Дубликат"};

describe("Удаление товаров", () => {
  it("требует причину и сохраняет версию при прямом удалении или запросе", () => {
    for (const action of ["request", "delete"] as const) {
      const manager = action === "delete";
      for (const reason of ["", "    ", "я".repeat(501)]) {
        expect(deletionPayload(active, action, manager, reason)).toBeNull();
      }
      expect(deletionPayload(active, action, manager, "  Дубликат  ")).toEqual({
        part: 7, action, revision: "v1", reason: "Дубликат",
      });
      expect(deletionPayload(active, action, !manager, "Дубликат")).toBeNull();
    }
  });

  it("при рассмотрении запроса передаёт его номер, исходную причину не подменяет", () => {
    for (const action of ["delete", "reject"] as const) {
      expect(deletionPayload(waiting, action, true, "Другая причина")).toEqual({
        part: 7, id: 14, action, revision: "v1",
      });
      expect(deletionPayload(waiting, action, false)).toBeNull();
    }
    expect(deletionPayload(waiting, "request", false, "Повтор")).toBeNull();
  });

  it("не удаляет товар с открытой выдачей, позволяет отклонить запрос", () => {
    const blocked = {...waiting, blocked: "Закройте выдачу"};
    expect(deletionPayload(blocked, "delete", true)).toBeNull();
    expect(deletionPayload(blocked, "reject", true)?.action).toBe("reject");
  });

  it("восстановить можно только удалённую запись с известным номером", () => {
    expect(deletionPayload(waiting, "restore", true)).toBeNull();
    const archived: Deletion = {...waiting, status: "deleted"};
    expect(deletionPayload(archived, "restore", false)).toBeNull();
    expect(deletionPayload({...archived, id:null}, "restore", true)).toBeNull();
    expect(deletionPayload(archived, "restore", true)).toEqual({
      part: 7, id: 14, revision: "v1", action: "restore",
    });
  });

  it("отличает удаление и отмену от обычных движений", () => {
    expect(deletionEvent("restore_part")).toBe("Восстановление товара");
    expect(deletionEvent("delete_part")).toBe("Удаление товара");
    expect(deletionEvent("repair_use")).toBeUndefined();
  });
});
