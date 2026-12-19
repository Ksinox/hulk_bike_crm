import type { WalletPayment } from "@/pages/rentals/DepositChoice";
/**
 * v0.8.0 — паркинг (пауза аренды).
 *
 * Сессия паркинга сдвигает плановый возврат аренды вперёд на свои дни и
 * стоит льготно: 1-е сутки бесплатно, далее 250 ₽/сут (макс 7 суток).
 * Неоплаченный остаток попадает в долг (см. debt-aggregate.parkingBalance).
 */
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const PARKING_RATE_PER_DAY = 250;
export const PARKING_MAX_DAYS = 7;

export type ParkingSession = {
  id: number;
  rentalId: number;
  /** YYYY-MM-DD */
  startDate: string;
  /** YYYY-MM-DD */
  endDate: string;
  days: number;
  ratePerDay: number;
  waiver: "balance" | "full" | null;
  freeFirstDay: boolean;
  /** true — предоплаченный фиксированный период (дни закреплены); false — открытый. */
  prepaid: boolean;
  amount: number;
  paidAmount: number;
  status: "active" | "ended";
  createdByName: string | null;
  createdAt: string;
  endedAt: string | null;
};

/** Стоимость паркинга: при freeFirstDay 1-е сутки бесплатно, далее 250 ₽/сут. */
export function parkingAmount(days: number, freeFirstDay = true): number {
  if (days <= 0) return 0;
  return freeFirstDay
    ? PARKING_RATE_PER_DAY * Math.max(0, days - 1)
    : PARKING_RATE_PER_DAY * days;
}

export const parkingKeys = {
  all: ["parking-sessions"] as const,
};

export function useParkingSessions() {
  return useQuery({
    queryKey: parkingKeys.all,
    queryFn: () =>
      api
        .get<{ items: ParkingSession[] }>("/api/rentals/parking")
        .then((r) => r.items.filter(s => s.status === "active" || s.days > 0)),
    staleTime: 30_000,
  });
}

/** Сессии паркинга конкретной аренды (отсортированы по началу). */
export function useRentalParking(rentalId: number | null | undefined) {
  const { data: all = [], ...rest } = useParkingSessions();
  const sessions = useMemo(
    () =>
      all
        .filter((s) => s.rentalId === rentalId)
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [all, rentalId],
  );
  return { sessions, ...rest };
}

function useInvalidateParking() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: parkingKeys.all });
    for (const key of ["stickers", "payments", "revenue", "return-quote"])
      qc.invalidateQueries({ queryKey: [key] });
    qc.invalidateQueries({ queryKey: ["rentals"] });
    qc.invalidateQueries({ queryKey: ["rentals-archived"] });
    qc.invalidateQueries({ queryKey: ["debt-aggregate"] });
    qc.invalidateQueries({ queryKey: ["rental-debt"] });
    qc.invalidateQueries({ queryKey: ["debtors"] });
    qc.invalidateQueries({ queryKey: ["clients"] });
    qc.invalidateQueries({ queryKey: ["activity"] });
  };
}

export function useCreateParking() {
  const invalidate = useInvalidateParking();
  return useMutation({
    // Открытый паркинг — дата начала; предоплата — ещё endDate (фикс. период).
    mutationFn: (args: {
      rentalId: number;
      startDate: string;
      /** Задан → предоплаченный фиксированный период [startDate, endDate]. */
      endDate?: string;
      freeFirstDay: boolean;
      free?: boolean;
      expectedCharge?: number;
      payment?: { wallet?: WalletPayment; amount: number; method: "cash" | "transfer" | "deposit" | "mixed"; cashAmount?: number };
    }) =>
      api.post<{ session: ParkingSession }>(
        `/api/rentals/${args.rentalId}/parking`,
        {
          startDate: args.startDate,
          freeFirstDay: args.freeFirstDay,
          free: args.free,
          expectedCharge: args.expectedCharge,
          payment: args.payment,
          ...(args.endDate ? { endDate: args.endDate } : {}),
        },
      ),
    onSuccess: invalidate,
  });
}

export function useForgiveParking() {
  const invalidate = useInvalidateParking();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ session, mode, reason }: { session: ParkingSession; mode: "balance" | "full"; reason: string }) =>
      api.post<{ session: ParkingSession; refund: number }>(
        `/api/rentals/${session.rentalId}/parking/${session.id}/forgive`,
        { mode, reason, expectedAmount: session.amount, expectedPaid: session.paidAmount },
      ),
    onSuccess: async ({ session }) => {
      // Не предлагать менеджеру принять уже списанный долг, пока обновляется расчёт.
      await qc.cancelQueries({ queryKey: parkingKeys.all });
      qc.setQueryData<ParkingSession[]>(parkingKeys.all, old => old?.map(s => s.id === session.id ? session : s));
      invalidate();
    },
  });
}

export function useEndParking() {
  const invalidate = useInvalidateParking();
  return useMutation({
    // refund — излишек предоплаты при раннем возврате (упал на депозит клиента).
    mutationFn: (args: { rentalId: number; sessionId: number } &
        ({ resumeDate: string } | { lastParkingDate: string; returnDate: string })) =>
      api.post<{ session: ParkingSession; refund?: number }>(
        `/api/rentals/${args.rentalId}/parking/${args.sessionId}/end`,
        "resumeDate" in args ? { resumeDate: args.resumeDate } : { lastParkingDate: args.lastParkingDate, returnDate: args.returnDate },
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteParking() {
  const invalidate = useInvalidateParking();
  return useMutation({
    mutationFn: (args: { rentalId: number; sessionId: number }) =>
      api.delete<{ ok: true; refund: number }>(
        `/api/rentals/${args.rentalId}/parking/${args.sessionId}`,
      ),
    onSuccess: invalidate,
  });
}

/** Принять оплату паркинга (FIFO по сессиям). */
export function usePayParking() {
  const invalidate = useInvalidateParking();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      rentalId: number;
      amount: number;
      sessionId?: number;
      expectedDue?: number;
      wallet?: WalletPayment;
      method?: "cash" | "card" | "transfer" | "deposit" | "mixed";
      /** 2.1: при «смешанно» — сколько наличными. */
      cashAmount?: number;
    }) =>
      api.post<{ applied: number }>(`/api/rentals/${args.rentalId}/parking/pay`, {
        amount: args.amount,
        sessionId: args.sessionId,
        expectedDue: args.expectedDue,
        wallet: args.wallet,
        method: args.method,
        cashAmount: args.method === "mixed" ? args.cashAmount : undefined,
      }),
    onSuccess: () => {
      invalidate();
      // Платёж по паркингу → обновить выручку/«за всё время».
      qc.invalidateQueries({ queryKey: ["payments"] });
      qc.invalidateQueries({ queryKey: ["revenue"] });
    },
  });
}

/** Сумма неоплаченного паркинга по аренде. */
export function unpaidParkingTotal(sessions: ParkingSession[]): number {
  return sessions.reduce(
    (s, p) => s + Math.max(0, p.amount - p.paidAmount),
    0,
  );
}
