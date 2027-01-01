import { SectionLoader } from "@/components/SectionLoader";
import { useMemo, useState } from "react";
import { Check, Loader2, Package, Pencil, Plus, Star, Trash2, X } from "lucide-react";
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
  return <div className="min-w-0">
    <nav aria-label="Раздел склада" className="mb-2 flex flex-wrap gap-2">
      {["Экипировка", "Запчасти"].map((name,i)=><button key={name}
        aria-pressed={parts===!!i} onClick={()=>setParts(!!i)}
        className={cn("min-h-11 rounded-xl px-3 text-sm font-bold",parts===!!i?"bg-ink text-surface":"bg-surface text-ink")}>{name}</button>)}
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

  return (
    <div className="flex min-w-0 flex-col gap-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-ink">{embedded ? "Экипировка" : "Склад"}</h1>
        <button type="button" onClick={() => setAddOpen(true)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-blue px-4 text-sm font-bold text-white hover:bg-blue-700">
          <Plus size={16} /> Добавить модель
        </button>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        {!embedded && <h2 className="text-base font-bold">Экипировка</h2>}
        {!isLoading && !isError && <span className="text-sm text-muted" role="status">
          Моделей {items.length} · Выдано {items.reduce((a, v) => a + v.issued, 0)} шт.
        </span>}
      </div>
      {isLoading && <SectionLoader label="Считаем остатки"/>}
      {isError && <button className="min-h-11 text-blue" onClick={() => refetch()}>Не удалось получить остатки. Обновить</button>}
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {sorted.map((it) => (
          <EquipmentCard
            key={it.id}
            item={it}
            onEdit={() => setEditing(it)}
          />
        ))}
        {sorted.length === 0 && !isLoading && !isError && (
          <div className="col-span-full rounded-2xl bg-surface p-8 text-center text-muted shadow-card-sm">
            <Package size={24} className="mx-auto mb-2" />
            Пока ни одной позиции. Добавьте первую.
          </div>
        )}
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
  return <EquipmentCardView item={item} onEdit={onEdit} onDelete={onDelete}
    pending={del.isPending} error={del.isError ? del.error.message : undefined}/>;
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
    <div
      className="fixed inset-0 z-[100] flex items-stretch justify-center overflow-y-auto bg-ink/55 p-0 backdrop-blur-sm sm:items-start sm:p-6"
    >
      <div
        className="min-h-[100dvh] w-full overflow-hidden rounded-none bg-surface shadow-card-lg sm:mt-16 sm:min-h-0 sm:max-w-[440px] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border bg-surface-soft px-5 py-3">
          <div className="text-[15px] font-bold">
            {isEdit ? "Изменить экипировку" : "Новая экипировка"}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-2 hover:bg-white hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>
        <div className="flex flex-col gap-4 px-5 py-5">
          {isEdit && <EquipAvatarEditor item={initial} />}
          {!isEdit && (
            <div className="rounded-[10px] bg-surface-soft px-3 py-2 text-[11px] text-muted-2">
              Фото можно добавить после сохранения модели.
            </div>
          )}

          <div>
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-2">
              Название
            </div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              placeholder="Шлем, цепь, термокороб…"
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
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-2">
                Цена (₽/сут)
              </div>
              <input
                type="number"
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
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-2">
              Примечание
            </div>
            <textarea
              value={note}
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
              onClick={onClose}
              className="rounded-full bg-surface-soft px-4 py-2 text-[13px] font-semibold hover:bg-border"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!canSave || pending}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold transition-colors",
                !canSave || pending
                  ? "cursor-not-allowed bg-surface-soft text-muted-2"
                  : "bg-ink text-white hover:bg-blue-600",
              )}
            >
              {pending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {isEdit ? "Сохранить" : "Создать"}
            </button>
          </div>
        </div>
      </div>
    </div>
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
      <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-2">
        Аватарка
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
        cropTitle={`Кропнуть аватарку «${item.name}»`}
      />
    </div>
  );
}
