import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Minus, Plus, Search, X } from "lucide-react";
import { useApiEquipment } from "@/lib/api/equipment";
import { useApiClient } from "@/lib/api/clients";
import { cn } from "@/lib/utils";
import type { Rental } from "@/lib/mock/rentals";
import { toast } from "@/lib/toast";
import { DepositChoice, useDepositChoice } from "./DepositChoice";
import { EquipmentThumb } from "./rental-card/EquipmentInlinePicker";
import { equipmentChangeAsync } from "./rentalsStore";

const rub = (n: number) => n.toLocaleString("ru-RU") + " ₽";
const methods = [["cash","Наличные"], ["transfer","Перевод"], ["mixed","Разделить"]] as const;

// Дополнительная выдача. Уже выданные предметы не меняем — замена и возврат доступны на самой плитке.
export function EquipmentChangeDialog({ rental, onClose }: { rental: Rental; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [initial] = useState(rental);
  const [filter, setFilter] = useState("");
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [payNow, setPayNow] = useState(false);
  const [method, setMethod] = useState<typeof methods[number][0] | null>(null);
  const [split, setSplit] = useState("");
  const [checkout, setCheckout] = useState(false);
  const catalog = useApiEquipment();
  const client = useApiClient(initial.clientId);
  const items = catalog.data ?? [];
  const previous = initial.equipmentJson ?? [];
  const selected = items.filter(i => quantities[i.id] > 0);
  const visible = checkout ? selected : items.filter(i => i.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const msk = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const diff = (Date.parse(initial.endPlanned.split(".").reverse().join("-")) - Date.parse(msk)) / 86400000;
  const days = Math.max(0, diff);
  const added = selected.flatMap(i => Array.from({ length: quantities[i.id] }, () =>
    ({ itemId: i.id, name: i.name, price: i.isFree ? 0 : i.price, free: i.isFree })));
  const daily = added.reduce((s, i) => s + i.price, 0);
  const total = daily * days;
  const wallet = useDepositChoice(initial.clientId, client.data?.depositBalance ?? 0, payNow ? total : 0, "equipment");
  const due = wallet.due;
  const shortage = selected.some(i => i.stockTotal != null && i.issued + quantities[i.id] > i.stockTotal);
  const invalid = shortage || !added.length || saving || catalog.isError || !Number.isFinite(total)
    || (checkout && payNow && (wallet.invalid || (due > 0 && (!method || (method === "mixed" && !(+split > 0 && +split < due))))));

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { dialog.close(); document.body.style.overflow = prev; };
  }, []);
  const change = (id: number, step: number) => {
    setError("");
    setQuantities(q => ({ ...q, [id]: Math.max(0, (q[id] || 0) + step) }));
  };
  const submit = async () => {
    if (invalid) return;
    if (total && !checkout) {
      setCheckout(true);
      ref.current?.querySelector("section")?.scrollTo(0, 0);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await equipmentChangeAsync({
        rentalId: initial.id, previous, addOnly: true, newEquipmentJson: [...previous, ...added],
        expectedDelta: total, payNow: !!total && payNow,
        clientDeposit: wallet.amount || undefined, expectedBalance: wallet.amount ? wallet.balance : undefined,
        method: payNow && due && method ? method : undefined,
        cashAmount: method === "mixed" && due ? +split : undefined,
      });
      toast.success("Экипировка выдана", !total ? "Без доплаты" : payNow ? `Оплачено ${rub(total)}` : `К оплате по аренде ${rub(total)}`);
      onClose();
    } catch (e) {
      setError((e as Error).message || "Проверьте комплект и повторите выдачу");
      void catalog.refetch();
      void client.refetch();
      setSaving(false);
    }
  };

  return createPortal(<dialog ref={ref} aria-labelledby="kit-title" data-kit
    onCancel={e => { e.preventDefault(); if (!saving) onClose(); }}
    onKeyDown={e => { if (e.key === "Escape") e.stopPropagation(); }}
    onClick={e => { if (e.target === e.currentTarget && !saving) onClose(); }}
    className="fixed inset-0 m-auto mt-auto mb-0 max-h-[94dvh] w-full max-w-[500px] overflow-hidden rounded-t-[24px] bg-surface p-0 text-ink shadow-2xl backdrop:bg-ink/35 sm:mb-auto sm:rounded-[24px]">
    <div className="flex max-h-[94dvh] flex-col">
      <header className="shrink-0 px-5 pt-4 pb-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 id="kit-title" className="text-xl font-bold">{checkout ? "Доплата за экипировку" : "Добавить экипировку"}</h2>
            <div className="mt-1 text-[13px] text-muted">Аренда №{String(initial.id).padStart(4,"0")} · до {initial.endPlanned}</div>
          </div>
          <button type="button" disabled={saving} onClick={onClose} aria-label="Закрыть" className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-soft text-ink-2 hover:bg-border"><X size={19}/></button>
        </div>
        {!checkout && items.length > 5 && <label className="mt-4 flex h-11 items-center gap-2 rounded-xl bg-surface-soft px-3 text-muted focus-within:ring-2 focus-within:ring-blue-600">
          <Search size={18}/><input aria-label="Поиск экипировки" type="search" value={filter} onChange={e => setFilter(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none" placeholder="Найти предмет"/>
        </label>}
      </header>
      <section className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-2">
        {catalog.isLoading ? <p className="py-6 text-center">Проверяем наличие…</p> : catalog.isError
          ? <button type="button" className="min-h-12 text-blue-700" onClick={() => void catalog.refetch()}>Загрузить каталог ещё раз</button>
          : !visible.length && <p className="py-6 text-center text-muted">Ничего не найдено</p>}
        <div className="divide-y divide-border">
          {visible.map(it => {
            const count = quantities[it.id] ?? 0;
            const issued = previous.filter(e => e.itemId ? e.itemId === it.id : e.name === it.name).length;
            const free = it.stockTotal == null ? null : Math.max(0,it.stockTotal - it.issued);
            const blocked = diff < 0 && !it.isFree && it.price > 0;
            const maxed = blocked || (free != null && count >= free);
            const hint = blocked ? "Сначала продлите аренду" : free === 0 ? "Нет на складе" : [
              it.isFree || !it.price ? "Бесплатно" : rub(it.price) + "/сут",
              free != null && `Свободно ${free}`, issued && `Выдано ${issued}`,
            ].filter(Boolean).join(" · ");
            return <div key={it.id} className="flex min-h-[68px] items-center gap-2 py-2">
              <div className="size-10 shrink-0 overflow-hidden rounded-xl"><EquipmentThumb item={{itemId: it.id, name: it.name, free: it.isFree}}/></div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold [overflow-wrap:anywhere]">{it.name}{checkout && count > 1 ? ` × ${count}` : ""}</div>
                <div className={cn("mt-0.5 text-xs", free === 0 || blocked ? "text-orange-ink" : "text-muted")}>{hint}</div>
              </div>
              {checkout ? <b className="text-sm tabular-nums">{rub((it.isFree ? 0 : it.price) * count * days)}</b>
              : <div className={cn("flex items-center rounded-2xl text-blue-700", count ? "bg-blue-600 text-white" : "bg-blue-50")}>
                {count > 0 && <>
                  <button type="button" aria-label={`Убрать: ${it.name}`} onClick={() => change(it.id,-1)} className="grid size-11 place-items-center"><Minus size={17}/></button>
                  <b aria-live="polite" className="min-w-4 text-center text-sm tabular-nums">{count}</b>
                </>}
                <button type="button" aria-label={`Добавить: ${it.name}`} onClick={() => change(it.id,1)} disabled={maxed}
                  className="grid size-11 place-items-center rounded-2xl transition-colors hover:bg-blue-700/10 disabled:opacity-40"><Plus size={19}/></button>
              </div>}
            </div>;
          })}
        </div>
        {checkout && <>
          <div className="my-3 flex min-h-12 rounded-2xl bg-surface-soft p-1">
            {["В долг по аренде","Оплатить сейчас"].map((label,i) => <button key={i} type="button" disabled={saving}
              aria-pressed={payNow === !!i} onClick={() => setPayNow(!!i)} className={cn("min-h-11 flex-1 rounded-xl text-sm font-semibold",
                payNow === !!i ? "bg-surface text-blue-700 shadow-card-sm" : "text-ink-2")}>{label}</button>)}
          </div>
          {payNow && <div className="space-y-3 pb-2">
            <DepositChoice value={wallet} disabled={saving}/>
            {due > 0 && <div className="grid grid-cols-3 gap-1">
              {methods.map(([id,label]) => <button key={id} type="button" disabled={saving || (id === "mixed" && due < 2)}
                onClick={() => setMethod(id)} aria-pressed={method === id}
                className={cn("min-h-11 rounded-xl border text-[13px] font-semibold", method === id ? "border-blue-600 bg-blue-600 text-white" : "border-border hover:border-blue-300")}>{label}</button>)}
            </div>}
            {due > 0 && method === "mixed" && <label className="flex flex-wrap items-center justify-between gap-2 text-sm">Наличные
              <input inputMode="numeric" value={split} onChange={e => setSplit(e.target.value.replace(/\D/g,"").slice(0,9))} className="min-h-11 w-24 rounded-xl border border-border px-2 text-right text-base"/>
              <span>{+split > 0 && +split < due ? `Перевод ${rub(due - +split)}` : `От 1 до ${rub(due-1)}`}</span>
            </label>}
          </div>}
        </>}
      </section>
      <footer className="shrink-0 border-t border-border px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
        {(error || shortage) && <div role="alert" className="mb-2 text-sm text-red-700">{shortage ? "Комплект превышает остаток на складе" : error}</div>}
        {!!added.length && <div aria-live="polite" className="mb-3 flex items-center justify-between gap-2">
          <div className="text-sm text-ink-2">{total ? `${days} дн. × ${rub(daily)}` : "Без доплаты"}</div>
          <b className="text-xl tabular-nums">{rub(total)}</b>
        </div>}
        <div className="flex gap-2">
          {checkout && <button type="button" disabled={saving} onClick={() => {setCheckout(false);setFilter("");setError("");}} className="min-h-12 rounded-2xl bg-surface-soft px-4 font-semibold">Назад</button>}
          <button type="button" disabled={invalid} onClick={submit} className="min-h-12 flex-1 rounded-2xl bg-blue-600 px-2 text-[15px] font-bold text-white transition-colors hover:bg-blue-700 disabled:bg-surface-soft disabled:text-muted">
            {saving ? "Сохраняем…" : !added.length ? "Выберите экипировку" : !checkout && total ? `Далее · ${added.length} шт.`
              : checkout && payNow ? due ? `Выдать и принять ${rub(due)}` : "Выдать и списать с депозита"
              : <><Check size={17} className="mr-1 inline"/>{checkout ? "Выдать в долг" : `Выдать · ${added.length} шт.`}</>}
          </button>
        </div>
      </footer>
    </div>
  </dialog>,document.body);
}
