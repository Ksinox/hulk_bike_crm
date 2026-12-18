import { cn } from "@/lib/utils";
import type { MetricValue } from "./metrics";

export function MetricPeriods({ periods, dark, compact, row, plan }: {
  periods: NonNullable<MetricValue["periods"]>;
  dark?: boolean; compact?: boolean; row?: boolean; plan?: number | null;
}) {
  return (
    <div className={cn("flex items-center tabular-nums", row ? "shrink-0 gap-3" : "min-h-0 flex-1 justify-between")}>
      {periods.map((point, index) => (
        <div key={point.label} className={cn("min-w-0 text-center", !row && "flex-1",
          index > 0 && !row && (dark ? "border-l border-white/15" : "border-l border-border"))}>
          <div className={cn("whitespace-nowrap font-medium", dark ? "text-white/75" : "text-muted")}
            style={{ fontSize: row ? ".76em" : compact ? 11 : "clamp(9px, min(5.3cqw, 12cqh), 19px)" }}>{point.label}</div>
          <div className={cn("font-display font-extrabold leading-tight", point.primary && !dark ? "text-blue-700" : dark ? "text-white" : "text-ink")}
            style={{ fontSize: row ? "1.12em" : compact ? 21 : "clamp(13px, min(10cqw, 27cqh), 58px)" }}>
            {point.value}{point.primary && !!plan && <span className="text-[.64em] font-semibold opacity-80">/{plan}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
