import { useState } from "react";

const rub = (n: number) => n.toLocaleString("ru-RU") + " ₽";

export function useParkingAmount(total: number) {
  const [edit, setEdit] = useState<{total: number; text: string}>();
  const text = edit?.total === total ? edit.text : String(total);
  const invalid = total > 0 && (Number(text) < 1 || Number(text) > total);
  return {
    total, text, invalid, amount: invalid ? 0 : Number(text),
    change(value: string) {
      if (/^[0-9]*$/.test(value)) setEdit({total, text: value});
    },
  };
}

export function ParkingAmount({value, disabled, onEdit}: {
  value: ReturnType<typeof useParkingAmount>; disabled?: boolean; onEdit?: () => void;
}) {
  const {total, text, invalid, amount} = value;
  return <div data-parking-amount className="rounded-xl bg-surface-soft px-3 py-2.5 text-[13px] tabular-nums">
    <label className="flex items-center justify-between gap-2 font-semibold">
      <span>За паркинг сейчас<span className="block text-xs font-normal text-muted">Из {rub(total)}</span></span>
      <span className="relative">
        <input aria-label="За паркинг сейчас" inputMode="numeric" maxLength={9}
          className="h-11 w-28 rounded-xl border border-border bg-surface pl-2 pr-7 text-right text-base outline-none focus:ring-2 focus:ring-blue-500 aria-invalid:border-red-500"
          value={text} disabled={disabled} aria-invalid={invalid} onFocus={e => e.currentTarget.select()}
          onChange={e => { value.change(e.target.value); onEdit?.(); }} />
        <span className="pointer-events-none absolute right-3 top-3 text-muted">₽</span>
      </span>
    </label>
    <div aria-live="polite" className="mt-1 text-xs">
      {invalid ? <span className="text-red-ink">Введите от 1 до {rub(total)}</span> :
        <span className="flex justify-between gap-2 text-ink-2">Останется за паркинг<b>{rub(total - amount)}</b></span>}
    </div>
  </div>;
}
