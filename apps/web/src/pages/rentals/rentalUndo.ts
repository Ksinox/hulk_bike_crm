import { api, ApiError } from "@/lib/api";
import type { ListResponse } from "@/lib/api/types";
import type { ApiPayment } from "@/lib/api/payments";
import type { ApiActivityItem } from "@/lib/api/activity";
import { toast } from "@/lib/toast";
import { queryClient } from "@/lib/queryClient";
import { subscribeRole } from "@/lib/role";
import { takeReceipt } from "@/lib/rentalReceipt";
import { invAll as invalidateOperations } from "./rentalsStore";
import { quickUndoActor, rentalRollbackActor } from "./rentalRollbackAccess";
import {
  computeRollbackTarget,
  executeRollbackTarget,
  type RollbackRentalRef,
} from "./RollbackLastAction";

export async function undoLastRentalAction(
  rental: RollbackRentalRef, receipt?:ReturnType<typeof takeReceipt>,
): Promise<void> {
  const actor = receipt ? quickUndoActor() : rentalRollbackActor();
  if(receipt && (actor!==receipt.user || receipt.expires<=Date.now())) return;
  if (actor === null) return;
  try {
    const [actRes, paysRes] = await Promise.all([
      api.get<{ items: ApiActivityItem[] }>(
        `/api/activity/timeline?entity=rental&id=${rental.id}&limit=80`,
      ),
      api.get<ListResponse<ApiPayment>>(`/api/payments?rentalId=${rental.id}`),
    ]);
    if ((receipt ? quickUndoActor() : rentalRollbackActor()) !== actor) return;
    const target = computeRollbackTarget(rental, actRes.items, paysRes.items);
    if (receipt) {
      if (!target || target.anchorId!==receipt.event) {
        toast.error("Операция изменилась", "Проверьте журнал вместе с директором.");
        return;
      }
      const quickActivityId=receipt.event;
      const path="/api/rentals/"+rental.id+"/rollback-";
      if (target.kind==="completed") await api.post(path+"completion",{quickActivityId});
      else if ("paymentId" in target) await api.post(path+"payment",{quickActivityId,paymentId:target.paymentId});
      else await api.post(path+"action",{quickActivityId,activityId:target.activityId});
      invalidateOperations();
      toast.success("Действие отменено","Обе записи сохранены в журнале");
      return;
    }
    if (!target) {
      toast.error("Отменить не вышло", "Откат доступен в хронологии события");
      return;
    }
    await executeRollbackTarget(rental, target, { parkScope: "both" });
    toast.success("Действие отменено");
  } catch (e) {
    toast.error(
      "Не удалось отменить",
      e instanceof ApiError ? e.message : ((e as Error)?.message ?? ""),
    );
  }
}

// При переходе прямо из постановки на паркинг в приёмку вместо быстрого
// отката есть явная отмена периода в форме. Остальные уведомления не трогаем.
const parkingNotices = new Map<number, () => void>();
export function dismissParkingNotice(rentalId: number) {
  parkingNotices.get(rentalId)?.();
  parkingNotices.delete(rentalId);
}

/**
 * ЕДИНАЯ точка для тостов об успешной откатываемой операции по аренде.
 * Вместо `toast.success(title, message)` — `toastRentalDone(rental, title,
 * message)`: быстрая отмена администратора привязана к записи сервера.
 */
export function toastRentalDone(
  rental: RollbackRentalRef,
  title: string,
  message?: string,
  opts?: { kind?: "success" | "info" | "warn" | "error"; parking?: boolean },
): void {
  if (opts?.parking) dismissParkingNotice(rental.id);
  const actor = quickUndoActor();
  const receipt = actor!==null && rentalRollbackActor()===null ? takeReceipt(rental.id,actor) : undefined;
  if (actor === null || (!receipt && rentalRollbackActor()===null)) {
    toast[opts?.kind ?? "success"](title, message);
    return;
  }

  // Даже если уведомление удерживают наведением, кнопка не должна остаться
  // при смене учётной записи или режима просмотра.
  let timer: ReturnType<typeof setTimeout>|undefined;
  const clearNotice = () => {
    clearTimeout(timer);
    unsubscribeRole();
    unsubscribeAuth();
    if (parkingNotices.get(rental.id) === dismiss) parkingNotices.delete(rental.id);
  };
  const dismiss = () => {
    clearNotice();
    toast.dismiss(id);
  };
  const closeIfChanged = () => {
    if (quickUndoActor() !== actor) dismiss();
  };
  const id = toast.action({
    kind: opts?.kind,
    title,
    message,
    onAction: () => {
      clearNotice();
      if (quickUndoActor() === actor) return undoLastRentalAction(rental,receipt);
    },
    onExpire: clearNotice,
  });
  const unsubscribeRole = subscribeRole(closeIfChanged);
  const unsubscribeAuth = queryClient.getQueryCache().subscribe(({ query }) => {
    if (query.queryKey[0] === "auth") closeIfChanged();
  });
  if(receipt) timer=setTimeout(dismiss,Math.max(0,receipt.expires-Date.now()));
  if (opts?.parking) parkingNotices.set(rental.id, dismiss);
}
