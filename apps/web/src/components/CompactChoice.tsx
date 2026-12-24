import { ChevronDown } from "lucide-react";

type Option<T> = { id: T; label: string; count?: number };

/** Системный выбор на телефоне. Видимая подпись и счётчик отражают активный фильтр. */
export function CompactChoice<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const active = options.find(o => o.id === value);
  return (
    <label className="relative flex min-h-11 min-w-0 flex-1 items-center justify-between gap-1 rounded-xl bg-surface px-3 text-[14px] font-semibold text-ink shadow-card-sm focus-within:ring-2 focus-within:ring-blue-500/60">
      <span className="truncate">{active?.label}</span>
      {active?.count != null && <span className="ml-auto tabular-nums text-blue-700">{active.count}</span>}
      <ChevronDown size={16} className="shrink-0 text-muted" aria-hidden />
      <select aria-label={label} value={value} onChange={event => onChange(event.target.value as T)}
        className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0">
        {options.map(o => <option key={o.id} value={o.id}>{o.label}{o.count != null ? " · " + o.count : ""}</option>)}
      </select>
    </label>
  );
}
