import { SectionLoader } from "@/components/SectionLoader";
import { useSalesStockMetrics } from "@/lib/api/sales";
import { useAdminFlags } from "./SalesAccess";
import { useMemo, useState } from "react";
import { Bike, Pencil, Plus, Search, X, History, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { useApiScooters, usePatchScooter } from "@/lib/api/scooters";
import type { ApiScooter } from "@/lib/api/types";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { fileUrl } from "@/lib/files";
import "./retail.css";
import { fmt, plural } from "./salesUtils";
import { Sensitive, useSaleAccess, useSaleMasked } from "./SalesAccess";
import { useCan } from "@/lib/permissions";
import {
  AddScooterModal,
  addScooterDraftKey,
  useAddScooterReopen,
} from "@/pages/fleet/AddScooterModal";

/**
 * «В продаже» (31.08) — техника со статусом «Продаётся».
 *
 * Данные те же, что в карточке техники: пробег, комментарий, цена закупа и
 * цена продажи правятся здесь и сразу видны во вкладке «Скутеры» — это одно
 * и то же поле, а не вторая копия. Быстрая правка вынесена в маленькое окно,
 * чтобы проставить цену не открывая всю карточку.
 */

export function SalesStock({
  onOpenScooter,
  onSell,
  picker=false, initialRented="",
}: {
  initialRented?:string;
  picker?: boolean;
  onOpenScooter: (id: number) => void;
  onSell: (scooterId: number) => void;
}) {
  // 14.09: без права на прибыль нет закупа, прибыли и их колонок.
  const profitMasked=useSaleMasked("showProfit"),costMasked=useSaleMasked("showCost");
  const canProfit = useSaleAccess() && !profitMasked;
  const canCost = useSaleAccess("showCost") && !costMasked;
  const flags=useAdminFlags();
  const {data:metrics}=useSalesStockMetrics(!!(flags?.showCost||flags?.showProfit));
  const profitOf=(s:ApiScooter)=>flags?.showProfit ? metrics?.items.find(v=>v.id===s.id)?.profit : s.purchasePrice!=null && s.salePrice ? s.salePrice-s.purchasePrice : null;
  const { data: scooters = [], isLoading } = useApiScooters();
  const { data: models = [] } = useApiScooterModels();
  const [q, setQ] = useState("");
  const [model, setModel] = useState("");
  const [rented, setRented] = useState(initialRented);
  const [editing, setEditing] = useState<ApiScooter | null>(null);
  // 2.0.1: технику на продажу заводят прямо отсюда — категория уже выбрана.
  const [addOpen, setAddOpen] = useState(false);
  useAddScooterReopen(addScooterDraftKey(false), () => setAddOpen(true));

  const modelById = useMemo(
    () => new Map(models.map((m) => [m.id, m] as const)),
    [models],
  );

  const modelOptions = Array.from(new Map(scooters
    .filter(s => s.baseStatus === "for_sale" && !s.archivedAt)
    .map(s => [String(s.modelId ?? s.model), (s.modelId && modelById.get(s.modelId)?.name) || s.model])).entries());
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return scooters.map(s=>flags?.showCost?{...s,purchasePrice:metrics?.items.find(v=>v.id===s.id)?.purchasePrice??null}:s)
      .filter((s) => s.baseStatus === "for_sale" && !s.archivedAt && (!model || String(s.modelId ?? s.model) === model))
      .filter((s) => {
        if (rented && (s.exRentalSlot != null) !== (rented === "yes")) return false;
        if (!needle) return true;
        const model = s.modelId != null ? modelById.get(s.modelId) : null;
        return [s.name, s.vin, s.engineNo, s.frameNumber, s.purchaseBatch, model?.name, s.exRentalSlot && `№${s.exRentalSlot}`]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) => (b.salePrice ?? 0) - (a.salePrice ?? 0));
  }, [scooters, q, modelById, model, rented, flags, metrics]);

  const sums = useMemo(() => {
    const price = list.reduce((s, x) => s + (x.salePrice ?? 0), 0);
    const cost = list.reduce((s, x) => s + (x.purchasePrice ?? 0), 0);
    const noPrice = list.filter((x) => !x.salePrice).length;
    return { price, cost, profit: list.reduce((sum,v)=>sum+(profitOf(v)??0),0), noPrice };
  }, [list,metrics,flags]);

  const filtered=!!(model || rented || q);
  function reset() {setQ("");setModel("");setRented("")}
  return (
    <div className={cn("rs-stock",picker && "rs-picker")}>
      {!picker && <header>
        <div><h2>{fmt(list.length)} {plural(list.length,["скутер","скутера","скутеров"])}</h2>
          <span>{sums.price ? "На "+fmt(sums.price)+" ₽" : "В продаже"}{sums.noPrice>0 && " · без цены "+sums.noPrice}</span>
        </div>
        <button className="rs-action" onClick={()=>setAddOpen(true)}><Plus size={18}/>Добавить</button>
      </header>}
      <StockFilters q={q} setQ={setQ} model={model} setModel={setModel}
        modelOptions={modelOptions} rented={rented} setRented={setRented}/>
      {filtered && <div className="rs-found">Найдено {list.length}<button onClick={reset}>Сбросить фильтры</button></div>}
      {isLoading ? <SectionLoader label="Загружаем технику…"/> : !list.length ?
        <p>{filtered?"По этим условиям техники нет":"В продаже пока нет техники"}</p> : list.map(s=>{
          const m=s.modelId!=null?modelById.get(s.modelId):null;
          const photo=fileUrl(m?.avatarKey,{variant:"thumb"});
          const profit=profitOf(s);
          const title=m?.name||s.name;
          return <article key={s.id} data-stock={s.id}>
            <button className="rs-vehicle" onClick={()=>onOpenScooter(s.id)}>
              <span className="rs-photo">{photo?<img src={photo} alt=""/>:<Bike size={30}/>}</span>
              <span><strong>{title}</strong>
                {s.exRentalSlot!=null&&<em><History size={13}/>Был в аренде №{s.exRentalSlot}</em>}
                <small>{s.mileageNeedsCheck||s.mileage==null?"Сверить пробег":fmt(s.mileage)+" км"}{s.name!==title && " · "+s.name}</small>
                <small>{s.vin?"VIN "+s.vin:s.frameNumber?"Рама "+s.frameNumber:"VIN не указан"}{s.purchaseBatch && " · "+s.purchaseBatch}</small>
              </span>
            </button>
            {!picker && (canCost || canProfit) && <div className="rs-cost">
              {canCost && <span>Закупка <Sensitive metric="showCost">{s.purchasePrice!=null?fmt(s.purchasePrice)+" ₽":"—"}</Sensitive></span>}
              {canProfit && <span>Прибыль <Sensitive>{profit!=null&&s.salePrice?fmt(profit)+" ₽":"—"}</Sensitive></span>}
            </div>}
            <div className="rs-price">{s.salePrice?fmt(s.salePrice)+" ₽":"Без цены"}</div>
            {picker?<button className="rs-icon" aria-label={"Выбрать "+s.name} onClick={()=>onSell(s.id)}><ChevronRight size={20}/></button>:
              <div className="rs-controls">
                <button className="rs-icon" aria-label={"Изменить "+s.name} onClick={()=>setEditing(s)}><Pencil size={17}/></button>
                <button onClick={()=>onSell(s.id)}>Продать</button>
              </div>}
          </article>
        })}
      {!picker && !!list.length && (canCost||canProfit) && <footer>
        {canCost && <span>Закупка <Sensitive metric="showCost">{fmt(sums.cost)} ₽</Sensitive></span>}
        {canProfit && <span>Ожидаемая прибыль <Sensitive>{fmt(sums.profit)} ₽</Sensitive></span>}
      </footer>}

      {editing && (
        <QuickEditDialog scooter={editing} onClose={() => setEditing(null)} />
      )}
      {addOpen && (
        <AddScooterModal defaultCategory="sale" skipCategory onClose={() => setAddOpen(false)} />
      )}
    </div>
  );
}

/**
 * Быстрая правка того, что нужно продавцу: пробег, закуп, цена продажи,
 * партия и комментарий. Пишет в карточку техники — те же поля, что в
 * «Скутерах», второй копии данных нет.
 */
function QuickEditDialog({
  scooter,
  onClose,
}: {
  scooter: ApiScooter;
  onClose: () => void;
}) {
  const canProfit = useCan("data.profit");
  const patch = usePatchScooter();
  const [mileage, setMileage] = useState(scooter.mileageNeedsCheck ? "" : String(scooter.mileage ?? ""));
  const [purchase, setPurchase] = useState(String(scooter.purchasePrice ?? ""));
  const [sale, setSale] = useState(String(scooter.salePrice ?? ""));
  const [batch, setBatch] = useState(scooter.purchaseBatch ?? "");
  const [note, setNote] = useState(scooter.note ?? "");

  const profit = (Number(sale) || 0) - (Number(purchase) || 0);

  const save = async () => {
    try {
      await patch.mutateAsync({
        id: scooter.id,
        patch: {
          ...(mileage.trim() && (scooter.mileageNeedsCheck || Number(mileage) !== scooter.mileage) ? { mileage: Number(mileage) } : {}),
          // Без права на прибыль закуп не отправляем — поля в форме нет.
          ...(canProfit && purchase !== String(scooter.purchasePrice ?? "") ? { purchasePrice: purchase === "" ? null : Number(purchase) } : {}),
          salePrice: sale === "" ? null : Number(sale),
          purchaseBatch: batch.trim() || null,
          note: note.trim() || null,
        },
      });
      toast.success("Данные техники обновлены");
      onClose();
    } catch {
      toast.error("Не удалось сохранить");
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4 animate-backdrop-in" role="dialog" aria-modal="true" aria-label="Изменить технику" onKeyDown={e=>{if(e.key==="Escape")onClose()}}>
      <div className="w-full max-w-[460px] max-h-[92dvh] overflow-auto rounded-2xl bg-surface p-5 shadow-card-lg animate-modal-in">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[16px] font-bold text-ink">{scooter.name}</div>
            <div className="mt-0.5 text-[12px] text-muted">
              VIN {scooter.vin || "—"} · двиг. {scooter.engineNo || "—"}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть" autoFocus className="rs-icon"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <Field label="Пробег" suffix="км" value={mileage} onChange={setMileage} numeric />
          <Field label="Партия закупа" value={batch} onChange={setBatch} placeholder="Партия 3, апрель" />
          {canProfit && (
            <Sensitive block>
              <Field
                label="Цена закупа"
                suffix="₽"
                value={purchase}
                onChange={setPurchase}
                numeric
              />
            </Sensitive>
          )}
          {/* Без закупа «Цена продажи» остаётся одна в ряду — на всю ширину. */}
          <div className={cn(!canProfit && "col-span-2")}>
            <Field label="Цена продажи" suffix="₽" value={sale} onChange={setSale} numeric />
          </div>
        </div>

        {canProfit && (
          <div className="mt-3 flex items-center justify-between rounded-xl bg-surface-soft px-3 py-2 text-[12.5px]">
            <span className="text-muted">Прибыль со сделки</span>
            <Sensitive>
              <b
                className={cn(
                  "tabular-nums",
                  profit >= 0 ? "text-emerald-700" : "text-red-ink",
                )}
              >
                {profit >= 0 ? "+" : ""}
                {fmt(profit)} ₽
              </b>
            </Sensitive>
          </div>
        )}

        <label className="mt-3 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-2">
            Комментарий
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Что важно знать о состоянии, торге, комплектации"
            className="rounded-[12px] border border-border bg-surface px-3 py-2 text-[13px] outline-none focus:border-emerald-500"
          />
        </label>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[13px] font-semibold text-muted hover:text-ink"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={save}
            disabled={patch.isPending}
            className="rounded-full bg-emerald-600 px-5 py-2 text-[13px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-60"
          >
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  suffix,
  numeric,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  suffix?: string;
  numeric?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-2">
        {label}
      </span>
      <span className="relative">
        <input
          inputMode={numeric ? "numeric" : undefined}
          value={value}
          placeholder={placeholder}
          onChange={(e) =>
            onChange(numeric ? e.target.value.replace(/[^\d]/g, "") : e.target.value)
          }
          className={cn(
            "h-12 w-full rounded-[12px] border border-border bg-surface pl-3 text-base outline-none focus:border-blue",
            numeric ? "font-semibold tabular-nums" : "",
            suffix ? "pr-9" : "pr-3",
          )}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-muted-2">
            {suffix}
          </span>
        )}
      </span>
    </label>
  );
}

export function StockFilters({q,setQ,model,setModel,modelOptions,rented,setRented}:{
  q:string; setQ:(value:string)=>void; model:string; setModel:(value:string)=>void;
  modelOptions:[string,string][]; rented:string; setRented:(value:string)=>void;
}) {
  return (
    <div className="rs-tools">
      <label className="rs-find"><Search size={18}/><input aria-label="Найти технику" type="search" value={q} placeholder="VIN или номер" onChange={e=>setQ(e.target.value)}/></label>
      <select aria-label="Модель" value={model} onChange={e=>setModel(e.target.value)}>
        <option value="">Все модели</option>
        {modelOptions.map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
      <div className="rs-toggle" aria-label="История аренды" role="group">
        {[["","Все"],["yes","Был в аренде"],["no","Без аренды"]].map(([value,label])=>
          <button key={value} aria-pressed={rented===value} onClick={()=>setRented(value!)}>{label}</button>)}
      </div>
    </div>
  );
}
