import type { ApiActivityItem } from "@/lib/api/activity";
import { useCan } from "@/lib/permissions";
import { useSensitiveRevealed } from "@/lib/sensitive";

// Разблокировка общей вкладки «Продажи» не меняет кэш последней ленты.
// Сервер передаёт исходные сведения только при наличии права на них.
export function useJournalAccess() {
  const revealed = useSensitiveRevealed();
  const allowed = useCan("data.profit");
  return revealed && allowed;
}

export function visibleAction(
  row: ApiActivityItem,
  revealed: boolean,
): ApiActivityItem {
  if (!row.saleDetails || !revealed) return row;
  return {
    ...row,
    summary: row.saleDetails.summary,
    meta: row.saleDetails.meta,
  };
}
