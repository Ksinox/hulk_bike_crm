import { useEffect } from "react";
import { cn } from "@/lib/utils";

/**
 * Способ расчёта — единый для всей CRM (фидбэк 01.09).
 *
 * Деньги в бизнесе приходят и уходят тремя способами: наличными, переводом
 * или смешанно. Для смешанного мало пометки «смешанный» — нужны сами доли,
 * иначе кассу не свести. Поэтому компонент всегда отдаёт наверх и способ, и
 * сумму наличными; переводом — остаток, он считается сам.
 */
export type PayMethod = "cash" | "transfer" | "mixed";

export const PAY_METHOD_LABEL: Record<PayMethod, string> = {
  cash: "Наличными",
  transfer: "Переводом",
  mixed: "Смешанно",
};

/** Разбивка суммы по способу — одна формула на весь проект. */
export function splitByMethod(total: number, method: PayMethod, cashInput: number) {
  const cash =
    method === "cash" ? total : method === "transfer" ? 0 : clamp(cashInput, 0, total);
  return { cash, transfer: total - cash };
}

function clamp(v: number, min: number, max: number) {
  return Math.min(Math.max(v, min), max);
}

export function PayMethodPicker({
  total,
  method,
  onMethod,
  cash,
  onCash,
  compact,
  touch,
}: {
  /** Полная сумма операции — из неё вычитается наличная часть. */
  total: number;
  method: PayMethod;
  onMethod: (m: PayMethod) => void;
  /** Сколько наличными (значимо только для «смешанно»). */
  cash: number;
  onCash: (v: number) => void;
  compact?: boolean;
  /** Телефон и планшет: кнопки и поля по 44px (2.0.2). */
  touch?: boolean;
}) {
  const { cash: cashPart } = splitByMethod(total, method, cash);

  // При переходе в «смешанно» подставляем половину — так оператору почти
  // всегда остаётся поправить одну цифру, а не вводить с нуля.
  useEffect(() => {
    if (method === "mixed" && cash <= 0 && total > 0) onCash(Math.floor(total / 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-1 rounded-full bg-surface-soft p-1">
        {(Object.keys(PAY_METHOD_LABEL) as PayMethod[]).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => onMethod(id)}
            className={cn(
              "flex-1 rounded-full font-semibold transition-colors",
              touch ? "min-h-11 text-[14px]" : compact ? "py-1.5 text-[12px]" : "py-2 text-[13px]",
              method === id ? "bg-surface text-ink shadow-card-sm" : "text-muted",
            )}
          >
            {PAY_METHOD_LABEL[id]}
          </button>
        ))}
      </div>

      {method === "mixed" && (
        <MixedSplitFields total={total} cash={cashPart} onCash={onCash} touch={touch} />
      )}
    </div>
  );
}

/**
 * 2.1: доли смешанной оплаты — сколько наличными (вводится), сколько
 * переводом (остаток, считается сам). Для экранов со своим рядом кнопок
 * способа (паркинг, залог, экипировка): кнопка «Смешанно» + этот блок.
 */
export function MixedSplitFields({
  total,
  cash,
  onCash,
  touch,
  labelClassName = "text-[10.5px] font-bold uppercase tracking-wider text-muted-2",
}: {
  total: number;
  cash: number;
  onCash: (v: number) => void;
  touch?: boolean;
  labelClassName?: string;
}) {
  const cashPart = clamp(cash, 0, total);
  const transfer = total - cashPart;
  // Первый показ — половина: оператору остаётся поправить одну цифру.
  useEffect(() => {
    if (cash <= 0 && total > 0) onCash(Math.floor(total / 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="flex flex-col gap-1">
        <span className={labelClassName}>
          Наличными
        </span>
        <input
          inputMode="numeric"
          data-mixed-cash
          value={cashPart ? String(cashPart) : ""}
          onChange={(e) =>
            onCash(clamp(Number(e.target.value.replace(/[^\d]/g, "")) || 0, 0, total))
          }
          className={cn(
            "min-w-0 rounded-xl border border-border bg-surface px-3 font-bold tabular-nums outline-none focus:border-emerald-500",
            touch ? "h-11 text-[16px]" : "h-10 text-[14px]",
          )}
        />
      </label>
      <div className="flex flex-col gap-1">
        <span className={labelClassName}>
          Переводом
        </span>
        <div
          className={cn(
            "flex items-center rounded-xl bg-surface-soft px-3 font-bold tabular-nums text-ink",
            touch ? "h-11 text-[16px]" : "h-10 text-[14px]",
          )}
        >
          {transfer.toLocaleString("ru-RU")} ₽
        </div>
      </div>
    </div>
  );
}
