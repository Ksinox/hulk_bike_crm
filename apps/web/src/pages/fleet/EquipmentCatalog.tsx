import { StockPanel } from "./StockPanel";
import { SectionLoader } from "@/components/SectionLoader";
import { useMemo, useState } from "react";
import "./stockDesk.css";
import { Search, Check, Loader2, Package, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import {
  useApiEquipment,
  useCreateEquipment,
  useDeleteEquipment,
  useDeleteEquipmentAvatar,
  usePatchEquipment,
  useUploadEquipmentAvatar,
  type ApiEquipmentItem,
  type CreateEquipmentInput,
} from "@/lib/api/equipment";
import { fileUrl } from "@/lib/files";
import { AvatarUpload } from "./AvatarUpload";
import { confirmDialog } from "@/lib/toast";

import { useMe } from "@/lib/api/auth";
import { Stock } from "./Stock";

export function EquipmentCatalog(props: { embedded?: boolean }) {
  const { data: me } = useMe();
  const [parts, setParts] = useState(location.hash === "#/stock");
  if (me?.role !== "admin" && me?.role !== "creator" && me?.role !== "director") return <Equipment {...props}/>;
  return <div className="hb-frame">
    <nav aria-label="Раздел склада" className="hb-stock hb-tabs" data-parts={parts}>
      {["Экипировка", "Запчасти"].map((name,i)=><button key={name}
        aria-pressed={parts===!!i} onClick={()=>setParts(!!i)}>{name}</button>)}
    </nav>
    {parts?<Stock/>:<Equipment {...props}/>}
  </div>;
}

function Equipment({ embedded = false }: { embedded?: boolean }) {
  const { data: items = [], isLoading, isError, refetch } = useApiEquipment();
  const [editing, setEditing] = useState<ApiEquipmentItem | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const sorted = useMemo(
    () =>
      [...items].sort((a, b) => {
        if (a.quickPick !== b.quickPick) return a.quickPick ? -1 : 1;
        return a.name.localeCompare(b.name, "ru");
      }),
    [items],
  );

  const [query, search] = useState("");
  const names = sorted.filter(item=>[item.name,item.note].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="hb-stock hb-catalog">
      <header className="hb-title">
        <div><h1>{embedded?"Экипировка":"Склад экипировки"}</h1>
          {!isLoading&&!isError&&<span role="status">Моделей {names.length} · Выдано {names.reduce((a,v)=>a+v.issued,0)} шт.</span>}
        </div>
        <button type="button" className="hb-primary" onClick={()=>setAddOpen(true)}><Plus size={18}/>Добавить модель</button>
      </header>
      {isLoading&&<SectionLoader label="Считаем остатки"/>}
      {isError&&<button className="hb-secondary" onClick={()=>refetch()}>Не удалось получить остатки. Обновить</button>}
      <div className="hb-list">
        <div className="hb-toolbar">
          <label className="hb-search"><Search size={18}/><input aria-label="Поиск экипировки" type="search" value={query} placeholder="Модель или примечание" onChange={e=>search(e.target.value)}/></label>
          {!isLoading&&!isError&&<span className="hb-muted">Без ревизии · {names.filter(i=>i.stockTotal==null).length}</span>}
        </div>
        <div aria-hidden className="hb-equipment hb-caption">
          <span>Модель</span><span>Тариф</span><span>Всего</span><span>Выдано</span><span>Свободно</span><span>Действия</span>
        </div>
        {names.map(it=><EquipmentCard key={it.id} item={it} onEdit={()=>setEditing(it)}/>)}
        {!names.length&&!isLoading&&!isError&&<p className="hb-empty">{query?"Модель не найдена":"Пока нет моделей. Добавьте первую."}</p>}
      </div>
      {addOpen && <EquipmentFormModal onClose={() => setAddOpen(false)} />}
      {editing && (
        <EquipmentFormModal initial={editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function EquipmentCard({
  item,
  onEdit,
}: {
  item: ApiEquipmentItem;
  onEdit: () => void;
}) {
  const del = useDeleteEquipment();
  const onDelete = async () => {
    const ok = await confirmDialog({
      title: `Удалить «${item.name}»?`,
      message: "Позиция пропадёт из каталога экипировки.",
      confirmText: "Удалить",
      danger: true,
    });
    if (ok) del.mutate(item.id);
  };
  return <EquipmentRow item={item} onEdit={onEdit} onDelete={onDelete}
    pending={del.isPending} error={del.isError ? del.error.message : undefined}/>;
}

function EquipmentRow({item,onEdit,onDelete,pending,error}:{
  item:ApiEquipmentItem;onEdit:()=>void;onDelete:()=>void;pending:boolean;error?:string;
}){
  const available=item.stockTotal==null?null:item.stockTotal-item.issued;
  return <article className="hb-equipment hb-line">
    <button className="hb-key" onClick={onEdit} type="button">
      <span className="hb-thumb">{item.avatarKey?<img alt="" src={fileUrl(item.avatarKey,{variant:"thumb"})??""}/>:<Package size={22}/>}</span>
      <span><b>{item.name}{item.quickPick&&<Star aria-label="Быстрый выбор" size={14} className="ml-1 inline fill-amber-400 text-amber-500"/>}</b>
      {item.note&&<small>{item.note}</small>}</span>
    </button>
    <span className="hb-rate">{item.isFree?"Бесплатно":item.price+" ₽/сут"}</span>
    <span className="hb-n"><small>Всего</small>{item.stockTotal??"—"}</span>
    <span className="hb-n"><small>Выдано</small>{item.issued}</span>
    <span className="hb-n" data-state={available===null?"unknown":available<=0?"empty":"ok"}><small>Свободно</small>{available??"—"}</span>
    <div className="hb-actions">
      <button type="button" onClick={onEdit} className="hb-secondary" aria-label={(available===null?"Указать количество":"Провести ревизию")+" · "+item.name}>{available===null?"Указать количество":"Провести ревизию"}</button>
      <button type="button" onClick={onEdit} className="hb-icon" aria-label={"Изменить "+item.name} title="Изменить"><Pencil size={16}/></button>
      <button type="button" onClick={onDelete} className="hb-icon hb-delete" disabled={pending||item.issued>0} aria-label={"Удалить "+item.name} title={item.issued?"Сначала верните экипировку":"Удалить"}><Trash2 size={17}/></button>
    </div>
    {error&&<p role="alert" className="col-span-full text-red-600">{error}</p>}
  </article>;
}

export function EquipmentCardView({ item, onEdit, onDelete, pending, error }: {
  item: Pick<ApiEquipmentItem, "stockTotal" | "issued" | "name" | "avatarKey" | "quickPick" | "price" | "isFree" | "note">;
  onEdit: () => void;
  onDelete: () => void;
  pending?: boolean;
  error?: string;
}) {
  return (
    <div className="relative flex min-w-0 flex-col justify-between rounded-2xl bg-surface p-4 shadow-card-sm">
      <div className="flex items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-purple-soft text-purple-ink">
          {item.avatarKey ? (
            <img src={fileUrl(item.avatarKey, { variant: "thumb" }) ?? ""} alt="" className="h-full w-full bg-white object-contain" />
          ) : (
            <Package size={22} />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <div className="truncate text-[15px] font-bold text-ink">
              {item.name}
            </div>
            {item.quickPick && (
              <Star size={12} className="text-amber-500 fill-amber-400" />
            )}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px]">
            {item.isFree ? (
              <span className="rounded-full bg-green-soft px-2 py-0.5 font-bold text-green-ink">
                бесплатно
              </span>
            ) : (
              <span className="rounded-full bg-blue-50 px-2 py-0.5 font-bold text-blue-700">
                +{item.price} ₽/сут
              </span>
            )}
          </div>
          {item.note && (
            <div className="mt-1 text-[11px] text-muted truncate">
              {item.note}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={onEdit}
            title="Изменить"
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-surface-soft text-ink-2 hover:bg-blue-50 hover:text-blue-700"
          >
            <Pencil size={13} />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title={item.issued ? "Сначала верните экипировку" : "Удалить"}
            disabled={pending || item.issued > 0}
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-surface-soft text-muted-2 hover:bg-red-soft hover:text-red-ink"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      <div className="mt-2 border-t border-border pt-3">
        <dl className="grid grid-cols-3 gap-2 text-[13px] text-muted">
          <div><dt>Всего</dt><dd className="text-lg font-bold tabular-nums text-ink">{item.stockTotal ?? "—"}</dd></div>
          <div><dt>Выдано</dt><dd className="text-lg font-bold tabular-nums text-ink">{item.issued}</dd></div>
          <div><dt>Свободно</dt><dd className={cn("text-lg font-bold tabular-nums", item.stockTotal === item.issued ? "text-red-600" : "text-ink")}>
            {item.stockTotal == null ? "—" : item.stockTotal - item.issued}</dd></div>
        </dl>
        <button type="button" onClick={onEdit} className="mt-2 min-h-11 w-full rounded-xl bg-surface-soft text-sm font-semibold text-blue hover:bg-blue-50">
          {item.stockTotal == null ? "Нужна ревизия · указать количество" : "Провести ревизию"}
        </button>
        {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}

function EquipmentFormModal({
  initial,
  onClose,
}: {
  initial?: ApiEquipmentItem;
  onClose: () => void;
}) {
  const isEdit = !!initial;
  const createMut = useCreateEquipment();
  const patchMut = usePatchEquipment();

  const [name, setName] = useState(initial?.name ?? "");
  const [isFree, setIsFree] = useState(initial?.isFree ?? true);
  const [price, setPrice] = useState(initial?.price ?? 0);
  const [quickPick, setQuickPick] = useState(initial?.quickPick ?? true);
  const [note, setNote] = useState(initial?.note ?? "");
  const [err, setErr] = useState<string | null>(null);

  const pending = createMut.isPending || patchMut.isPending;
  const [stock, setStock] = useState(initial?.stockTotal?.toString() ?? "");
  const issued = initial?.issued ?? 0;
  const valid = /^\d{1,7}$/.test(stock) && Number(stock) >= issued && Number(stock) <= 1000000;
  const canSave = name.trim().length >= 1 && (valid || (isEdit && initial.stockTotal == null && !stock));

  const submit = async () => {
    setErr(null);
    const body: CreateEquipmentInput = {
      name: name.trim(),
      ...(valid ? { stockTotal: Number(stock) } : {}),
      isFree,
      price: isFree ? 0 : price,
      quickPick,
      note: note.trim() || null,
    };
    try {
      if (isEdit) {
        await patchMut.mutateAsync({ id: initial.id, patch: body });
      } else {
        await createMut.mutateAsync(body);
      }
      onClose();
    } catch (e) {
      setErr(e instanceof Error && e.message !== "name already exists" ? e.message : "Такое название уже занято.");
    }
  };

  return (
    <StockPanel title={isEdit?"Изменить экипировку":"Новая экипировка"} close={onClose} busy={pending}>
          {isEdit && <EquipAvatarEditor item={initial} />}
          {!isEdit && (
            <div className="rounded-[10px] bg-surface-soft px-3 py-2 text-[11px] text-muted-2">
              Фото можно добавить после сохранения модели.
            </div>
          )}

          <div>
            <div className="mb-1 text-sm font-medium">
              Название
            </div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              aria-label="Название" placeholder="Шлем, цепь, термокороб…"
              className="h-12 w-full rounded-[10px] border border-border bg-white px-3 text-[15px] outline-none focus:border-blue"
            />
          </div>

          <label className="block text-sm font-semibold">
            Всего предметов, включая выданные
            <input inputMode="numeric" value={stock} onChange={e => setStock(e.target.value)}
              placeholder="По результатам пересчёта" aria-invalid={!!stock && !valid}
              className="mt-2 h-12 w-full rounded-[10px] border border-border bg-white px-3 text-base outline-none focus:border-blue" />
            <span className={cn("mt-1 block text-[13px] font-normal", stock && !valid ? "text-red-600" : "text-muted")} role="status">
              {stock && !valid ? "Укажите целое число от " + issued + " до 1 000 000" :
                "Выдано " + issued + " шт." + (valid ? " · На складе " + (Number(stock) - issued) + " шт." : "")}
            </span>
          </label>
          {/* Свой тумблер вместо системной галочки: она мелкая для пальца и
              выбивается из оформления (правило 20.09). */}
          <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[12px] border border-border px-3 text-[13.5px]">
            <Switch checked={isFree} onChange={setIsFree} label="Бесплатно" />
            <span className="min-w-0 flex-1">Бесплатно (не добавляется к стоимости аренды)</span>
          </label>

          {!isFree && (
            <div>
              <div className="mb-1 text-sm font-medium">
                Цена (₽/сут)
              </div>
              <input
                aria-label="Цена" type="number"
                value={price}
                onChange={(e) => setPrice(Math.max(0, Number(e.target.value) || 0))}
                className="h-12 w-full rounded-[10px] border border-border bg-white px-3 text-[15px] outline-none focus:border-blue"
              />
            </div>
          )}

          <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[12px] border border-border px-3 text-[13.5px]">
            <Switch checked={quickPick} onChange={setQuickPick} label="Быстрый выбор" />
            <span className="min-w-0 flex-1">Отображать в быстром выборе при создании аренды</span>
          </label>

          <div>
            <div className="mb-1 text-sm font-medium">
              Примечание
            </div>
            <textarea
              aria-label="Примечание" value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="w-full rounded-[10px] border border-border bg-white px-3 py-2 text-[13px] outline-none focus:border-blue"
            />
          </div>

          {err && (
            <div className="rounded-[10px] border border-red-400/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-ink">
              {err}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose} disabled={pending}
              className="rounded-full bg-surface-soft px-4 py-2 text-[13px] font-semibold hover:bg-border"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!canSave || pending}
              className="hb-primary"
            >
              {pending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {isEdit ? "Сохранить" : "Создать"}
            </button>
          </div>
    </StockPanel>
  );
}

function EquipAvatarEditor({ item }: { item: ApiEquipmentItem }) {
  const uploadMut = useUploadEquipmentAvatar();
  const deleteMut = useDeleteEquipmentAvatar();
  // Читаем живой avatarKey из кеша React Query — props stale после upload/delete
  const { data: all = [] } = useApiEquipment();
  const live = all.find((x) => x.id === item.id) ?? item;
  return (
    <div>
      <div className="mb-1 text-sm font-medium">
        Фото модели
      </div>
      <AvatarUpload
        avatarKey={live.avatarKey}
        avatarThumbKey={live.avatarThumbKey}
        uploading={uploadMut.isPending}
        removing={deleteMut.isPending}
        onUpload={({ full, thumb }) =>
          uploadMut.mutateAsync({ id: item.id, file: full, thumb })
        }
        onRemove={() => deleteMut.mutateAsync(item.id)}
        cropTitle={`Обрезать фото «${item.name}»`}
      />
    </div>
  );
}
