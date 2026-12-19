import type { SaleDeal } from "@/lib/api/sales";
import type { ApiScooter } from "@/lib/api/types";

export const segmentLabels = {
  all: "Все", urgent: "Срочный выкуп", fresh: "Беспробежная техника", former: "Бывшая аренда",
};
export type Segment = keyof typeof segmentLabels;
export type SegmentProps = {segment: Segment; onSegment: (s: Segment) => void};
type Vehicle = Pick<ApiScooter, "id" | "exRentalSlot" | "baseStatus" | "archivedAt" | "salePrice">;
type Deal = Pick<SaleDeal, "id" | "urgent" | "status" | "price" | "scooterId">;

export function vehicleSegment(s: Pick<Vehicle,"exRentalSlot">): "former" | "fresh" {
  return s.exRentalSlot != null ? "former" : "fresh";
}

// Для истории берём и архивные скутеры. Место в парке, название и пробег
// не идентифицируют конкретную технику.
export function segmentIndex(fleet: Vehicle[]) {
  const byId = new Map(fleet.map(s => [s.id,vehicleSegment(s)]));
  return (d: Deal) => d.urgent ? "urgent" : d.scooterId == null ? undefined : byId.get(d.scooterId);
}

export function stockList(fleet: Vehicle[], deals: Deal[]) {
  const regular = fleet.filter(s=>s.baseStatus === "for_sale" && !s.archivedAt)
    .map(s=>({ segment:vehicleSegment(s), price:s.salePrice ?? 0 }));
  // Для СВ сама карточка закупки — единица наличия, в общем парке её нет.
  const urgent = deals.filter(d=>d.urgent && (d.status === "draft" || d.status === "contract"))
    .map(d=>({segment:"urgent" as const, price:d.price}));
  return [...regular,...urgent];
}

export function segmentCounts(values: (Segment|undefined)[]) {
  const counts = {all:values.length, urgent:0, fresh:0, former:0, unknown:0};
  for (const v of values) {
    if (!v) counts.unknown++;
    else if (v !== "all") counts[v]++;
  }
  return counts;
}
