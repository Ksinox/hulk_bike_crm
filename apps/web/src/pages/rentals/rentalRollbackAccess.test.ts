import {rememberReceipt} from "@/lib/rentalReceipt";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authKeys } from "@/lib/api/auth";
import { queryClient } from "@/lib/queryClient";
import { setRole } from "@/lib/role";
import { toast } from "@/lib/toast";
import { api } from "@/lib/api";
import { canRollbackRental, requireRentalRollback } from "./rentalRollbackAccess";
import { toastRentalDone, undoLastRentalAction } from "./rentalUndo";
import { reopenCompletedRental, rollbackCompletion, rollbackAction, rollbackLastPayment } from "./rentalsStore";

const rental = { id: 17, status: "active" } as const;

afterEach(() => {
  queryClient.clear();
  setRole("director");
  vi.restoreAllMocks();
});

describe("Откат операций аренды", () => {
  it.each(["admin", "creator", "mechanic", "accountant", undefined] as const)(
    "не даёт право роли %s даже в режиме директора", role => {
      expect(canRollbackRental(role, "director")).toBe(false);
      expect(canRollbackRental(role, "admin")).toBe(false);
    },
  );

  it("без квитанции скрывает отмену у менеджера и не запрашивает историю для отката", async () => {
    queryClient.setQueryData(authKeys.me, { id: 3, role: "admin" });
    const action = vi.spyOn(toast, "action");
    const result = vi.spyOn(toast, "info").mockReturnValue("message");
    const get = vi.spyOn(api, "get").mockRejectedValue(new Error("Не вызывать"));
    toastRentalDone(rental, "Оплачено", "Паркинг", { kind: "info" });
    expect(result).toHaveBeenCalledWith("Оплачено", "Паркинг");
    expect(action).not.toHaveBeenCalled();
    await undoLastRentalAction(rental);
    expect(get).not.toHaveBeenCalled();
    expect(requireRentalRollback).toThrow("директору");
  });

  it("даёт одну быструю отмену только по своей квитанции, оставляет историю директору",()=>{
    queryClient.setQueryData(authKeys.me,{id:3,role:"admin"});
    const action=vi.spyOn(toast,"action").mockReturnValue("receipt");
    vi.spyOn(toast,"success").mockReturnValue("done");
    rememberReceipt("17:44:2");
    toastRentalDone(rental,"Оплачено");
    expect(action).not.toHaveBeenCalled();
    rememberReceipt("17:45:3");
    toastRentalDone(rental,"Оплачено");
    toastRentalDone(rental,"Оплачено");
    expect(action).toHaveBeenCalledOnce();
    action.mock.calls[0]![0].onExpire?.();
    expect(requireRentalRollback).toThrow("директору");
  });

  it("отделяет возврат в активные через меню от отмены из хронологии", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({});
    queryClient.setQueryData(authKeys.me, { id: 3, role: "admin" });
    await expect(rollbackLastPayment(17, 1)).rejects.toThrow("директору");
    await expect(rollbackAction(17, 2)).rejects.toThrow("директору");
    await expect(rollbackCompletion(17)).rejects.toThrow("директору");
    expect(post).not.toHaveBeenCalled();
    await reopenCompletedRental(17);
    expect(post).toHaveBeenLastCalledWith("/api/rentals/17/revert-completion", {});
    queryClient.setQueryData(authKeys.me, { id: 4, role: "director" });
    await rollbackCompletion(17);
    expect(post).toHaveBeenLastCalledWith("/api/rentals/17/rollback-completion", {});
  });

  it.each(["режима просмотра", "учётной записи"])("убирает кнопку сразу после смены %s", async change => {
    queryClient.setQueryData(authKeys.me, { id: 3, role: "director" });
    const action = vi.spyOn(toast, "action").mockReturnValue("receipt");
    const dismiss = vi.spyOn(toast, "dismiss");
    const get = vi.spyOn(api, "get").mockRejectedValue(new Error("Не вызывать"));
    expect(requireRentalRollback).not.toThrow();
    toastRentalDone(rental, "Оплачено", "Паркинг", { parking: true });
    expect(action).toHaveBeenCalledOnce();
    if (change === "режима просмотра") setRole("admin");
    else queryClient.setQueryData(authKeys.me, { id: 4, role: "director" });
    expect(dismiss).toHaveBeenCalledWith("receipt");
    await action.mock.calls[0]![0].onAction();
    expect(get).not.toHaveBeenCalled();
  });
});
