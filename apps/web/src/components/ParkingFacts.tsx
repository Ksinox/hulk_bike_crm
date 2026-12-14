import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BriefFact } from "@/lib/directorGate";

/** Показывает согласованные сервером факты без пересчёта сумм в интерфейсе. */
export function ParkingFacts({ facts, journal = false }: { facts: BriefFact[]; journal?: boolean }) {
  return (
    <dl className={cn("min-w-0 tabular-nums", journal ? "mt-2 max-w-lg space-y-1 text-xs" : "divide-y divide-border text-[13px]")}>
      {facts.map((fact, i) => {
        const { label, value, from, to } = fact;
        const change = from != null && to != null ? [from, to]
          : ["Паркинг", "Возврат скутера", "Начислено", "Оплачено", "Долг"].includes(label)
            ? value?.split(" → ") : undefined;
        const credit = label === "На депозит клиента";
        const wide = label === "Причина" || (value?.length ?? 0) > 40 || label.length > 21;
        return (
          <div key={i} className={cn("flex flex-wrap gap-x-3 gap-y-1",
            wide ? "flex-col" : "items-baseline justify-between", !journal && "py-2",
            credit ? "font-bold text-green-ink" : "text-ink")}>
            <dt className={cn("min-w-0 [overflow-wrap:anywhere]", !credit && "text-muted")}>{label}</dt>
            <dd className={cn("min-w-0 [overflow-wrap:anywhere]", !wide && "ml-auto text-right",
              credit ? (journal ? "text-sm" : "font-display text-xl") : "font-semibold")}>
              {change?.length === 2 && wide ? (
                <span className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1">
                  <span className="font-normal text-muted">Было</span><span className="font-medium text-muted">{change[0]}</span>
                  <span className="font-normal">Стало</span><span>{change[1]}</span>
                </span>
              ) : change?.length === 2 ? (
                <span className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-0.5", !wide && "justify-end")}>
                  <span className="font-medium text-muted">{change[0]}</span>
                  <ArrowRight size={14} className="shrink-0 text-muted" aria-label="изменится на"/>
                  <span>{change[1]}</span>
                </span>
              ) : value ?? to}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
