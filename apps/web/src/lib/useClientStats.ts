import { useMemo } from "react";
import { useClientRentalHistory } from "@/lib/api/rentals";
import { useApiPayments } from "@/lib/api/payments";
import { clientTurnover } from "./clientTurnover";

export function useClientStats(clientId: number | null | undefined) {
  const history = useClientRentalHistory(clientId);
  const payments = useApiPayments();
  const totals = useMemo(() => clientTurnover(history.rows, payments.data ?? []),
    [history.rows, payments.data]);
  const failed = history.failed || payments.isError;
  const ready = history.ready && payments.isSuccess;
  return { ...totals, ready, failed, pendingLabel: failed ? "Нет данных" : "…" };
}

export type ClientStats = ReturnType<typeof useClientStats>;
