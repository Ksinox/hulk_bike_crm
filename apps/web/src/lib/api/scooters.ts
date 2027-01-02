import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCan } from "@/lib/permissions";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import type { ApiScooter, ListResponse } from "./types";

export const scootersKeys = {
  all: ["scooters"] as const,
  list: () => [...scootersKeys.all, "list"] as const,
  byId: (id: number) => [...scootersKeys.all, "detail", id] as const,
};

export function useApiScooters() {
  return useQuery({
    queryKey: scootersKeys.list(),
    queryFn: () =>
      api.get<ListResponse<ApiScooter>>("/api/scooters").then((r) => r.items),
  });
}

export function useApiScooter(id: number | null) {
  return useQuery({
    queryKey: id == null ? scootersKeys.all : scootersKeys.byId(id),
    queryFn: () => api.get<ApiScooter>(`/api/scooters/${id}`),
    enabled: id != null,
  });
}

/** Пункт 15: состояние арендных мест. */
export type SlotsState = {
  total: number;
  used: { slot: number; id: number; name: string }[];
  free: number[];
  /** Правки 7.0 (п.5): у электро свой ряд номеров. */
  electric?: { total: number; used: { slot: number; id: number; name: string }[]; free: number[] };
};

export type SlotPool = "petrol" | "electric";

/** Номера нужного ряда: бензин — верхний уровень ответа, электро — свой. */
export function slotsOf(
  state: SlotsState | undefined,
  pool: SlotPool,
): { total: number; used: { slot: number; id: number; name: string }[]; free: number[] } {
  if (!state) return { total: 0, used: [], free: [] };
  if (pool === "electric") return state.electric ?? { total: 0, used: [], free: [] };
  return { total: state.total, used: state.used, free: state.free };
}

export function useRentalSlots() {
  return useQuery({
    queryKey: [...scootersKeys.all, "slots"] as const,
    queryFn: () => api.get<SlotsState>("/api/scooters/slots"),
  });
}

/** Релиз 2.0.1: партия техники одной транзакцией. */
export type BatchUnitInput = {
  vin?: string | null;
  engineNo?: string | null;
  year?: number | null;
  color?: string | null;
  mileage?: number;
  rentalSlot?: number | null;
  marketValue?: number | null;
  salePrice?: number | null;
  note?: string | null;
};
export type BatchInput = {
  modelId: number;
  baseStatus: ApiScooter["baseStatus"];
  purchaseBatch?: string | null;
  purchaseDate?: string | null;
  purchasePrice?: number | null;
  isPartner?: boolean;
  investorId?: number | null;
  enableModelPurpose?: boolean;
  units: BatchUnitInput[];
};
/** Ошибка по строке партии — форма подсвечивает ячейку. */
export type BatchRowError = { index: number; field: string; message: string };

export function useAddScootersBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BatchInput) =>
      api.post<{ items: ApiScooter[] }>("/api/scooters/batch", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: scootersKeys.all });
      qc.invalidateQueries({ queryKey: ["scooter-models"] });
    },
  });
}

/** Куда можно перевести единицы партии (2.0.3) — как категории мастера. */
export type BatchTarget = "rental_pool" | "for_sale" | "buyout" | "ready";

/**
 * Правка партии после создания (2.0.3). `ids` — все единицы партии, как их
 * видит окно; поля, которых нет, не меняются.
 */
export type BatchEditInput = {
  ids: number[];
  batch: string;
  rename?: string;
  /** Правки 7.0 (п.15): свой закуп по каждой модели партии. */
  purchaseByModel?: { modelId: number | null; price: number | null }[];
  purchaseDate?: string | null;
  purchasePrice?: number | null;
  salePrice?: number | null;
  /** Раскладка по статусам: у каждой единицы — одно направление. */
  moves?: { to: BatchTarget; ids: number[] }[];
  enableModelPurpose?: boolean;
};

export type BatchEditResult = {
  items: ApiScooter[];
  changed: number;
  statusChanged: number;
  /** Арендные номера, выданные при переводе в аренду. */
  slots: number[];
};

export function useEditBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BatchEditInput) => api.post<BatchEditResult>("/api/scooters/batch/edit", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: scootersKeys.all });
      qc.invalidateQueries({ queryKey: ["scooter-models"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
    },
  });
}

/**
 * «Отменить» после добавления партии — только свою и в первые 10 минут.
 * Обычная функция, не хук: к нажатию «Отменить» окно уже закрыто.
 */
export async function undoScootersBatch(ids: number[]): Promise<number> {
  const res = await api.post<{ deleted: number }>("/api/scooters/batch/undo", { ids });
  await queryClient.invalidateQueries({ queryKey: scootersKeys.all });
  return res.deleted;
}

/** Вся техника вместе с архивом — чтобы сразу видеть занятую раму. */
export function useApiScootersWithArchive(enabled = true) {
  return useQuery({
    queryKey: [...scootersKeys.all, "with-archive"] as const,
    queryFn: () =>
      api
        .get<ListResponse<ApiScooter>>("/api/scooters?includeArchived=1")
        .then((r) => r.items),
    enabled,
    staleTime: 30_000,
  });
}

export function useSetSlotsTotal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (arg: number | { total: number; pool?: SlotPool }) =>
      api.post<{ total: number }>(
        "/api/scooters/slots-total",
        typeof arg === "number" ? { total: arg } : arg,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: scootersKeys.all }),
  });
}

/** Пункт 11: общий процент инвестора + техника с персональным. */
export type PartnerShareState = {
  value: number;
  custom: { id: number; name: string; share: number | null }[];
};

export function usePartnerShare() {
  // 14.09: без права на доли сервер отвечает 403 — не спрашиваем вовсе.
  const canShares = useCan("data.partnerShares");
  return useQuery({
    queryKey: [...scootersKeys.all, "partner-share"] as const,
    queryFn: () => api.get<PartnerShareState>("/api/scooters/partner-share"),
    enabled: canShares,
  });
}

export function useSetPartnerShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { value: number; mode: "default" | "apply_all" }) =>
      api.post<{ value: number; reset: number }>(
        "/api/scooters/partner-share",
        args,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: scootersKeys.all }),
  });
}

export type CreateScooterInput = {
  name: string;
  model: ApiScooter["model"];
  /** FK на scooter_models — источник тарифов/аватарки */
  modelId?: number | null;
  vin?: string | null;
  engineNo?: string | null;
  frameNumber?: string | null;
  /** Пункт 15: желаемое место в арендном парке (из свободных). */
  rentalSlot?: number | null;
  /** Пункт 11: партнёрская техника (свойство единицы, не модели). */
  isPartner?: boolean;
  /** Процент инвестора по единице; null → общий из настроек. */
  partnerShare?: number | null;
  /** Правки 2.0, п.7: инвестор — техника заводится через него. */
  investorId?: number | null;
  year?: number | null;
  color?: string | null;
  mileage?: number;
  baseStatus?: ApiScooter["baseStatus"];
  purchaseDate?: string | null;
  purchasePrice?: number | null;
  marketValue?: number | null;
  /** Блок «Продажи»: цена, по которой единица выставлена в продажу. */
  salePrice?: number | null;
  /** Партия закупа — «Партия 3, апрель 2026». */
  purchaseBatch?: string | null;
  lastOilChangeMileage?: number | null;
  note?: string | null;
};

export type PatchScooterInput = Partial<CreateScooterInput> & { breakdownReason?: string };

export function useCreateScooter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateScooterInput) =>
      api.post<ApiScooter>("/api/scooters", input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: scootersKeys.all });
    },
  });
}

export function usePatchScooter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { id: number; patch: PatchScooterInput }) =>
      api.patch<ApiScooter>(`/api/scooters/${args.id}`, args.patch),
    onSuccess: (row) => {
      qc.invalidateQueries({ queryKey: scootersKeys.all });
      qc.invalidateQueries({queryKey:["sales","stock-metrics"]});
      qc.setQueryData(scootersKeys.byId(row.id), row);
    },
  });
}

/** Архивированные скутеры (скрыты из основного списка). */
export function useApiScootersArchived() {
  return useQuery({
    queryKey: [...scootersKeys.all, "archived"] as const,
    queryFn: () =>
      api
        .get<ListResponse<ApiScooter>>("/api/scooters/archived")
        .then((r) => r.items),
  });
}

export function useArchiveScooter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { id: number; reason?: string }) =>
      api.delete<ApiScooter>(
        `/api/scooters/${args.id}`,
        args.reason ? { reason: args.reason } : undefined,
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: scootersKeys.all });
    },
  });
}

export function useRestoreScooter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      api.post<ApiScooter>(`/api/scooters/${id}/restore`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: scootersKeys.all });
    },
  });
}

export function usePurgeScooter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      api.post<ApiScooter>(`/api/scooters/${id}/purge`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: scootersKeys.all });
    },
  });
}
