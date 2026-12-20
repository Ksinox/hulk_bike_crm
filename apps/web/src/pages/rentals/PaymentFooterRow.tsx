import {cn} from "@/lib/utils";

export function FooterRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "red" | "green";
}) {
  const labelClass =
    tone === "red"
      ? "text-red-ink"
      : tone === "green"
        ? "text-green-ink"
        : "text-muted";
  const valueClass =
    tone === "red"
      ? "text-red-ink"
      : tone === "green"
        ? "text-green-ink"
        : "text-ink-2";
  return (
    <div className="flex items-center justify-between">
      <span className={labelClass}>{label}</span>
      <span className={cn("tabular-nums font-semibold", valueClass)}>{value}</span>
    </div>
  );
}
