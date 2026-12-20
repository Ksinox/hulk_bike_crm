/**
 * Централизованная «Отмена» из тоста — единый механизм отката последнего
 * действия аренды для кнопки «Отменить» в тостах.
 *
 * ПРАВИЛО ДЛЯ ВСЕЙ CRM: любое ОТКАТЫВАЕМОЕ действие по аренде показываем через
 * `toastRentalDone(rental, ...)` вместо `toast.success(...)`. Тост сразу
 * у директора получает кнопку «Отменить» на 10 секунд, завязанную на откат —
 * тот же движок, что и кнопка «Откатить» в хронологии. Новые откатываемые
 * операции добавляются сюда же — ничего больше прописывать не нужно.
 */
import { api, ApiError } from "@/lib/api";
import type { ListResponse } from "@/lib/api/types";
import type { ApiPayment } from "@/lib/api/payments";
import type { ApiActivityItem } from "@/lib/api/activity";
import { toast } from "@/lib/toast";
import { queryClient } from "@/lib/queryClient";
import { subscribeRole } from "@/lib/role";
import { rentalRollbackActor } from "./rentalRollbackAccess";
import {
  computeRollbackTarget,
  executeRollbackTarget,
  type RollbackRentalRef,
} from "./RollbackLastAction";

/**
 * Откатить ПОСЛЕДНЕЕ действие аренды (для тостовой «Отмены»). Тянет свежую
 * хронологию + платежи (действие только что совершено → оно и есть последнее
 * эффективное), вычисляет цель отката тем же `computeRollbackTarget`, что и
 * кнопка в таймлайне, и выполняет `executeRollbackTarget`. Если откатывать
 * нечего (истёк день / уже откатили) — мягкая ошибка; откат всё ещё доступен в
 * хронологии события.
 */
export async function undoLastRentalAction(
  rental: RollbackRentalRef,
): Promise<void> {
  const actor = rentalRollbackActor();
  if (actor === null) return;
  try {
    const [actRes, paysRes] = await Promise.all([
      api.get<{ items: ApiActivityItem[] }>(
        `/api/activity/timeline?entity=rental&id=${rental.id}&limit=80`,
      ),
      api.get<ListResponse<ApiPayment>>(`/api/payments?rentalId=${rental.id}`),
    ]);
    if (rentalRollbackActor() !== actor) return;
    const target = computeRollbackTarget(rental, actRes.items, paysRes.items);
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
 * message)`: менеджер видит только результат, директор может отменить действие.
 */
export function toastRentalDone(
  rental: RollbackRentalRef,
  title: string,
  message?: string,
  opts?: { kind?: "success" | "info" | "warn" | "error"; parking?: boolean },
): void {
  if (opts?.parking) dismissParkingNotice(rental.id);
  const actor = rentalRollbackActor();
  if (actor === null) {
    toast[opts?.kind ?? "success"](title, message);
    return;
  }

  // Даже если уведомление удерживают наведением, кнопка не должна остаться
  // при смене учётной записи или режима просмотра.
  const clearNotice = () => {
    unsubscribeRole();
    unsubscribeAuth();
    if (parkingNotices.get(rental.id) === dismiss) parkingNotices.delete(rental.id);
  };
  const dismiss = () => {
    clearNotice();
    toast.dismiss(id);
  };
  const closeIfChanged = () => {
    if (rentalRollbackActor() !== actor) dismiss();
  };
  const id = toast.action({
    kind: opts?.kind,
    title,
    message,
    onAction: () => {
      clearNotice();
      if (rentalRollbackActor() === actor) return undoLastRentalAction(rental);
    },
    onExpire: clearNotice,
  });
  const unsubscribeRole = subscribeRole(closeIfChanged);
  const unsubscribeAuth = queryClient.getQueryCache().subscribe(({ query }) => {
    if (query.queryKey[0] === "auth") closeIfChanged();
  });
  if (opts?.parking) parkingNotices.set(rental.id, dismiss);
}
