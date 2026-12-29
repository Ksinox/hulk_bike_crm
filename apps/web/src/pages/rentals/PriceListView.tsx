import { parseWholeRubles } from "@/lib/wholeRubles";
import { ApiError } from "@/lib/api";
import { useState } from "react";
import {
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  X,
  Sparkles,
  Loader2,
  RefreshCcw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Picker } from "@/components/ui/picker";
import { isTouchPrimary } from "@/lib/useIsMobile";
import { useMe } from "@/lib/api/auth";
import { useCan } from "@/lib/permissions";
import { Switch } from "@/components/ui/switch";
import { matchWords, suggestKey } from "@/components/SuggestInput";
import { toast } from "@/lib/toast";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import {
  type ApiPriceGroup,
  type ApiPriceItem,
  type PriceKind,
  priceZones,
  splitPriceGroup,
  useApiPriceList,
  useCreatePriceGroup,
  useCreatePriceItem,
  useDeletePriceGroup,
  useDeletePriceItem,
  usePatchPriceGroup,
  usePatchPriceItem,
  useSeedPriceList,
  useReseedPriceList,
} from "@/lib/api/price-list";

function fmt(n: number | null) {
  if (n == null) return "—";
  return n.toLocaleString("ru-RU") + " ₽";
}

/**
 * Прейскурант. Список групп → внутри каждой таблица позиций.
 * Права на группы и позиции проверяются раздельно.
 */
/** На пальце иконки-кнопки должны быть не меньше 44px, на мыши — компактные. */
const TOUCH_HIT = isTouchPrimary()
  ? "inline-flex h-11 w-11 items-center justify-center"
  : "";
/** То же для кнопок с текстом: высота под палец. */
const TOUCH_TALL = isTouchPrimary() ? "min-h-[44px]" : "";

export function PriceListView() {
  const me = useMe();
  const canEdit = me.data?.role === "director" || me.data?.role === "creator";
  const canWrite = canEdit || me.data?.role === "admin";
  const list = useApiPriceList();
  const seed = useSeedPriceList();
  const reseed = useReseedPriceList();
  const createGroup = useCreatePriceGroup();
  const models = useApiScooterModels();

  const [creatingGroup, setCreatingGroup] = useState(false);
  /**
   * Два прайса в одном экране (06.09): «ущерб» — по моделям нашей техники
   * (им считают акт повреждений), «работы» — для сторонних ремонтов, там
   * модель ни при чём. Разделены, чтобы механик не искал замену вариатора
   * среди штрафов.
   */
  const [kind, setKind] = useState<PriceKind>("damage");
  // 2.0.2: в прайсе запчастей сотни позиций — нужен поиск.
  const [q, setQ] = useState("");
  const [zone, setZone] = useState<string | null>(null);
  const canCost = useCan("data.repairProfit");

  if (list.isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-muted-2">
        <Loader2 size={16} className="animate-spin" /> Загружаем прейскурант…
      </div>
    );
  }

  const allGroups = list.data ?? [];
  const kindGroups = allGroups.filter((g) => (g.kind ?? "damage") === kind);
  const needle = suggestKey(q);
  const zones = priceZones(kindGroups);
  const groups = needle
    ? kindGroups
        .map((g) => ({ ...g, items: g.items.filter((i) => matchWords(`${i.name} ${g.name}`, needle)) }))
        .filter((g) => g.items.length > 0 || matchWords(g.name, needle))
    : zone
      ? kindGroups.filter((g) => splitPriceGroup(g.name).zone === zone)
      : kindGroups;

  const empty = kindGroups.length === 0;

  return (
    <div className="flex flex-col gap-3 [&_input:focus]:outline-none [&_input:focus]:border-blue-500 [&_input:focus]:ring-2 [&_input:focus]:ring-blue-500/20 [&_input[aria-invalid=true]]:border-red-500 [&_input[aria-invalid=true]:focus]:ring-red-500/15 [&_button:focus-visible]:outline-blue-500">
      <div className="flex flex-wrap items-center gap-2">
      <div className="grid w-full grid-cols-3 gap-1 rounded-2xl bg-surface-soft p-1 sm:flex sm:w-fit sm:rounded-full">
        {(
          [
            { id: "damage" as const, label: "Прайс ущерба" },
            { id: "service" as const, label: "Прайс работ" },
            { id: "part" as const, label: "Прайс запчастей" },
          ]
        ).map((k) => (
          <button
            key={k.id}
            type="button"
            data-price-tab={k.id}
            aria-pressed={kind === k.id}
            onClick={() => {
              setKind(k.id);
              setCreatingGroup(false);
              setQ("");
              setZone(null);
            }}
            className={cn(
              "inline-flex flex-col items-center justify-center rounded-xl py-1 text-[13px] font-bold transition-colors sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-4 sm:py-2",
              TOUCH_TALL,
              kind === k.id ? "bg-surface text-blue-700 shadow-card-sm" : "text-muted hover:text-ink",
            )}
          >
            <span className="hidden sm:inline">{k.label}</span>
            <span className="sm:hidden">{{ damage: "Ущерб", service: "Работы", part: "Запчасти" }[k.id]}</span>
            <span
              className={cn(
                "tabular-nums",
                kind === k.id ? "text-blue-600" : "text-muted",
              )}
            >
              {allGroups
                .filter((g) => (g.kind ?? "damage") === k.id)
                .reduce((n, g) => n + g.items.length, 0)}
            </span>
          </button>
        ))}
      </div>
      {!empty && (
        <div className="relative ml-auto w-full sm:w-[300px]">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            type="search"
            aria-label="Поиск по прейскуранту"
            placeholder={kind === "part" ? "Запчасть или модель" : "Найти позицию"}
            className="h-10 w-full rounded-full bg-surface pl-9 pr-3 text-[13px] shadow-card-sm outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>
      )}
      </div>

      <p className="px-1 text-[13px] leading-snug text-muted">
        {kind === "damage"
          ? "По этим ценам рассчитывается ущерб в аренде."
          : "Цену можно изменить в заказ-наряде. Новые позиции из ремонта появятся в группе «Добавлено из ремонтов»."}
        {kind === "part" && canCost && " Закуп учитывается в прибыли."}
        {canEdit && " Изменения прайса сразу видны всем."}
      </p>

      {empty && kind === "part" && (
        <div className="flex flex-col items-center gap-2 rounded-[14px] border border-dashed border-border px-6 py-10 text-center">
          <div className="text-[14px] font-semibold text-ink">Прайс запчастей пока пуст</div>
          <div className="max-w-[440px] text-[12.5px] leading-relaxed text-muted">
            Заведите группу (например «Двигатель» или «Пластик») и добавьте в неё
            запчасти с закупом и ценой. Запчасти, вписанные в ремонтах, появятся
            здесь сами.
          </div>
        </div>
      )}

      {zones.length > 1 && !needle && (
        <div className="flex flex-wrap gap-1.5" data-zone-chips>
          {[null, ...zones].map((zn) => (
            <button
              key={zn ?? "all"}
              type="button"
              onClick={() => setZone(zn)}
              className={cn(
                "rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors",
                zone === zn ? "bg-ink text-white" : "bg-surface text-ink-2 shadow-card-sm hover:text-ink",
              )}
            >
              {zn ?? "Все зоны"}
            </button>
          ))}
        </div>
      )}

      {needle && groups.length === 0 && (
        <div className="rounded-[14px] border border-dashed border-border px-6 py-8 text-center text-[13px] text-muted">
          Ничего не нашли по «{q}».
        </div>
      )}

      {empty && kind === "service" && (
        <div className="flex flex-col items-center gap-2 rounded-[14px] border border-dashed border-border px-6 py-10 text-center">
          <div className="text-[14px] font-semibold text-ink">
            Прайс работ пока пуст
          </div>
          <div className="max-w-[440px] text-[12.5px] leading-relaxed text-muted">
            Заведите группу (например «Двигатель» или «Ходовая») и добавьте в
            неё строки: «Замена вариатора — 1 500 ₽». Потом в заказ-наряде их
            будет видно списком.
          </div>
        </div>
      )}

      {empty && kind === "damage" && (
        <div className="flex flex-col items-center gap-3 rounded-[14px] border border-dashed border-border py-10">
          <div className="text-[14px] font-semibold text-ink">
            Прейскурант пока пуст
          </div>
          {canEdit ? (
            <button
              type="button"
              disabled={seed.isPending}
              onClick={async () => {
                try {
                  const r = await seed.mutateAsync();
                  if (r.skipped) {
                    toast.info("Уже заполнен", r.message ?? "");
                  } else {
                    toast.success("Готово", "Прейскурант заполнен из шаблона");
                  }
                } catch (e) {
                  toast.error(
                    "Не удалось заполнить",
                    (e as Error).message ?? "",
                  );
                }
              }}
              className="inline-flex items-center gap-2 rounded-[10px] bg-ink px-4 py-2 text-[13px] font-bold text-white hover:bg-blue-600 disabled:opacity-50"
            >
              <Sparkles size={14} />
              {seed.isPending ? "Заполняем…" : "Заполнить из шаблона"}
            </button>
          ) : (
            <div className="text-[12px] text-muted-2">
              Попроси директора заполнить прейскурант.
            </div>
          )}
        </div>
      )}

      {/* Группы в 2 колонки на широком экране — Yamaha Gear и Yamaha Jog
          стоят рядом, дальше остальные группы тоже в 2 колонки. Это
          компактнее и в скролл влезает больше. На мобильном — 1 колонка. */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {groups.map((g, gi) => {
          const gz = splitPriceGroup(g.name).zone;
          const prev = gi > 0 ? splitPriceGroup(groups[gi - 1]!.name).zone : null;
          return (
          <div key={g.id} className="contents">
          {gz && gz !== prev && (
            <div className="pt-2 font-display text-[18px] font-extrabold text-ink lg:col-span-2" data-zone-head>
              {gz}
            </div>
          )}
          <PriceGroupCard
            group={g}
            canWrite={canWrite}
            canEdit={canEdit}
            withCost={kind === "part" && canCost}
            moveTargets={!canEdit || kind === "damage" ? [] : kindGroups}
            modelOptions={models.data ?? []}
          />
          </div>
          );
        })}
      </div>

      {canEdit && !empty && (
        <div className="flex flex-wrap items-center gap-2">
          {creatingGroup ? (
            <NewGroupForm
              kind={kind}
              modelOptions={kind !== "damage" ? [] : (models.data ?? [])}
              allGroups={groups}
              onCancel={() => setCreatingGroup(false)}
              onSave={async (input) => {
                try {
                  await createGroup.mutateAsync(input);
                  setCreatingGroup(false);
                } catch (e) {
                  toast.error(
                    "Не удалось добавить группу",
                    (e as Error).message ?? "",
                  );
                }
              }}
              busy={createGroup.isPending}
            />
          ) : (
            <>
              <button
                type="button"
                onClick={() => setCreatingGroup(true)}
                className={cn("inline-flex items-center gap-2 rounded-[10px] border border-dashed border-border px-3 py-2 text-[12px] font-semibold text-ink-2 hover:border-ink hover:text-ink", TOUCH_TALL)}
              >
                <Plus size={14} /> Добавить группу
              </button>
              {/* Пересоздание из шаблона относится только к прайсу ущерба —
                  на вкладке работ такой кнопки быть не должно. */}
              {kind === "damage" && (
              <button
                type="button"
                disabled={reseed.isPending}
                onClick={async () => {
                  if (
                    !confirm(
                      "Снести весь текущий прейскурант и пересоздать из шаблона v2?\n\n" +
                        "ВНИМАНИЕ: все правки и созданные вами группы/позиции потеряются. " +
                        "Используйте, если хотите начать с чистой структуры (одна группа = одна модель).",
                    )
                  )
                    return;
                  try {
                    await reseed.mutateAsync();
                    toast.success(
                      "Пересоздано",
                      "Прейскурант v2 заполнен из шаблона",
                    );
                  } catch (e) {
                    toast.error(
                      "Не удалось пересоздать",
                      (e as Error).message ?? "",
                    );
                  }
                }}
                className={cn("inline-flex items-center gap-2 rounded-[10px] border border-dashed border-border px-3 py-2 text-[12px] font-semibold text-muted-2 hover:border-red-soft hover:text-red-600", TOUCH_TALL)}
                title="Снести и пересоздать прейскурант из шаблона v2"
              >
                <RefreshCcw size={12} />
                Пересоздать из шаблона
              </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* =================== Группа =================== */

function PriceGroupCard({
  group,
  canWrite,
  canEdit,
  withCost,
  moveTargets,
  modelOptions,
}: {
  group: ApiPriceGroup;
  canWrite: boolean;
  canEdit: boolean;
  /** Колонка «Закуп» (прайс запчастей, есть право на прибыль ремонтов). */
  withCost: boolean;
  /** Группы того же прайса — куда можно перенести позицию. */
  moveTargets: ApiPriceGroup[];
  modelOptions: { id: number; name: string }[];
}) {
  const [editingHeader, setEditingHeader] = useState(false);
  const [addingItem, setAddingItem] = useState(false);

  const patchGroup = usePatchPriceGroup();
  const deleteGroup = useDeletePriceGroup();
  const createItem = useCreatePriceItem();

  const linkedModel = group.scooterModelId
    ? modelOptions.find((m) => m.id === group.scooterModelId)
    : null;

  return (
    <div className="rounded-[14px] border border-border bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        {editingHeader ? (
          <GroupHeaderEdit
            group={group}
            modelOptions={modelOptions}
            busy={patchGroup.isPending}
            onCancel={() => setEditingHeader(false)}
            onSave={async (patch) => {
              try {
                await patchGroup.mutateAsync({ id: group.id, patch });
                setEditingHeader(false);
              } catch (e) {
                toast.error(
                  "Не удалось сохранить",
                  (e as Error).message ?? "",
                );
              }
            }}
          />
        ) : (
          <>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="break-words text-[14px] font-bold text-ink">{splitPriceGroup(group.name).sub}</div>
                {linkedModel && (
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">
                    {linkedModel.name}
                  </span>
                )}
                {!linkedModel && group.kind === "damage" && (
                  <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-2">
                    общая
                  </span>
                )}
                <span className="text-[11px] font-semibold tabular-nums text-muted-2">{group.items.length}</span>
              </div>
              {group.hasTwoPrices && (
                <div className="text-[11px] text-muted-2">
                  две колонки цен: {group.priceALabel} / {group.priceBLabel}
                </div>
              )}
            </div>
            {canEdit && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setEditingHeader(true)}
                  className={cn("rounded-[8px] p-1.5 text-muted-2", TOUCH_HIT, "hover:bg-surface-soft hover:text-ink")}
                  title="Изменить"
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      !confirm(
                        `Удалить группу «${group.name}» вместе со всеми позициями?`,
                      )
                    )
                      return;
                    try {
                      await deleteGroup.mutateAsync(group.id);
                    } catch (e) {
                      toast.error(
                        "Не удалось удалить",
                        (e as Error).message ?? "",
                      );
                    }
                  }}
                  className={cn("rounded-[8px] p-1.5 text-muted-2", TOUCH_HIT, "hover:bg-red-soft hover:text-red-600")}
                  title="Удалить"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px] max-sm:block max-sm:[&_tbody]:block">
          <thead className="max-sm:sr-only bg-surface-soft text-[11px] uppercase tracking-wider text-muted-2">
            <tr>
              <th className="px-3 py-1.5 text-left font-semibold">Позиция</th>
              {withCost && (
                <th className="w-[110px] px-3 py-1.5 text-right font-semibold">Закуп</th>
              )}
              <th className="w-[120px] px-3 py-1.5 text-right font-semibold">
                {group.kind === "part" ? "Цена клиенту" : group.priceALabel}
              </th>
              {group.hasTwoPrices && (
                <th className="w-[140px] px-3 py-1.5 text-right font-semibold">
                  {group.priceBLabel}
                </th>
              )}
              {canWrite && <th className="w-[80px] px-3 py-1.5"></th>}
            </tr>
          </thead>
          <tbody>
            {group.items.map((it) => (
              <PriceItemRow
                key={it.id + "-" + it.updatedAt}
                item={it}
                hasTwoPrices={group.hasTwoPrices}
                labelA={group.kind === "part" ? "Цена клиенту" : group.priceALabel}
                labelB={group.priceBLabel ?? "Цена 2"}
                withCost={withCost}
                moveTargets={moveTargets}
                canEdit={canWrite}
              />
            ))}
            {group.items.length === 0 && (
              <tr>
                <td
                  colSpan={(group.hasTwoPrices ? 4 : 3) + (withCost ? 1 : 0)}
                  className="px-3 py-4 text-center text-[12px] text-muted-2"
                >
                  Пока пусто
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {canWrite && (
        <div className="border-t border-border px-3 py-2">
          {addingItem ? (
            <NewItemForm
              withCost={withCost}
              hasTwoPrices={group.hasTwoPrices}
              priceALabel={group.kind === "part" ? "Цена клиенту" : group.priceALabel}
              priceBLabel={group.priceBLabel}
              busy={createItem.isPending}
              onCancel={() => setAddingItem(false)}
              onSave={async (input) => {
                try {
                  await createItem.mutateAsync({
                    groupId: group.id,
                    sortOrder: Math.max(-1, ...group.items.map(i => i.sortOrder)) + 1,
                    ...input,
                  });
                  setAddingItem(false);
                } catch (e) {
                  if (e instanceof ApiError && e.status === 428) return;
                  toast.error(
                    "Не удалось добавить",
                    (e as Error).message ?? "",
                  );
                }
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setAddingItem(true)}
              className={cn("inline-flex items-center gap-1.5 rounded-[8px] px-2 py-1 text-[12px] font-semibold text-blue-700 hover:bg-blue-50", TOUCH_TALL)}
            >
              <Plus size={12} /> Добавить позицию
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* =================== Строка позиции =================== */

function PriceItemRow({
  labelA, labelB,
  item,
  hasTwoPrices,
  withCost,
  moveTargets,
  canEdit,
}: {
  labelA: string;
  labelB: string;
  item: ApiPriceItem;
  hasTwoPrices: boolean;
  withCost: boolean;
  moveTargets: ApiPriceGroup[];
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [c, setC] = useState<string>(item.cost == null ? "" : String(item.cost));
  const [groupId, setGroupId] = useState(item.groupId);
  const [a, setA] = useState<string>(
    item.priceA == null ? "" : String(item.priceA),
  );
  const [b, setB] = useState<string>(
    item.priceB == null ? "" : String(item.priceB),
  );

  const patch = usePatchPriceItem();
  const del = useDeletePriceItem();

  const error = parseWholeRubles(a).error || (hasTwoPrices && parseWholeRubles(b).error) || (withCost && parseWholeRubles(c).error);
  const save = async () => {
    if (!name.trim() || error || patch.isPending || del.isPending) return;
    try {
      await patch.mutateAsync({
        id: item.id,
        patch: {
          name: name.trim(),
          priceA: parseWholeRubles(a).value,
          priceB: hasTwoPrices ? parseWholeRubles(b).value : null,
          ...(withCost ? { cost: parseWholeRubles(c).value } : {}),
          ...(groupId !== item.groupId ? { groupId } : {}),
        },
      });
      setEditing(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) return;
      toast.error("Не удалось сохранить", (e as Error).message ?? "");
    }
  };

  const simplePrice = !withCost && !hasTwoPrices;
  const removeButton = (
    <button
      type="button"
      onClick={async () => {
        if (!confirm(`Удалить позицию «${item.name}»?`)) return;
        try {
          await del.mutateAsync(item.id);
        } catch (e) {
          if (e instanceof ApiError && e.status === 428) return;
          toast.error(
            "Не удалось удалить",
            (e as Error).message ?? "",
          );
        }
      }}
      disabled={del.isPending || patch.isPending}
      className={cn("grid place-items-center rounded-lg p-1.5 text-muted hover:bg-red-soft hover:text-red-600", TOUCH_HIT, editing ? "mr-auto text-red-600 sm:hidden" : "max-sm:hidden")}
      aria-label={"Удалить «"+item.name+"»"} title="Удалить"
    >
      <Trash2 size={16} />
    </button>
  );

  if (editing) {
    return (
      <>
      <tr className="border-t border-border bg-blue-50/30 max-sm:grid max-sm:grid-cols-1 max-sm:[&_button]:min-h-11 max-sm:[&_button]:min-w-11 max-sm:[&_input]:min-h-11">

        <td className="px-3 py-1.5">
          <input
            autoFocus maxLength={200} aria-label="Название позиции"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-[8px] border border-border bg-white px-2 py-1 text-[13px]"
          />
          {moveTargets.length > 1 && (
            <label className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
              Группа
              <span className="min-w-0 flex-1">
                <Picker
                  size="sm"
                  value={groupId}
                  onChange={setGroupId}
                  options={moveTargets.map((g) => ({ value: g.id, label: g.name }))}
                />
              </span>
            </label>
          )}
        </td>
        {withCost && (
          <td className="px-3 py-1.5 align-top">
            <span className="mb-1 block text-xs text-muted sm:hidden">{"Закуп"}</span>
            <input
              value={c}
              aria-invalid={!!parseWholeRubles(c).error}
              onChange={(e) => setC(e.target.value)}
              inputMode="numeric"
              placeholder="—"
              aria-label="Закуп"
              className="w-full rounded-[8px] border border-border bg-white px-2 py-1 text-right text-[13px] tabular-nums"
            />
          </td>
        )}
        <td className="px-3 py-1.5 align-top">
          <span className="mb-1 block text-xs text-muted sm:hidden">{labelA}</span>
            <input aria-label={labelA}
            value={a} aria-invalid={!!parseWholeRubles(a).error}
            onChange={(e) => setA(e.target.value)}
            inputMode="numeric"
            placeholder="—"
            className="w-full rounded-[8px] border border-border bg-white px-2 py-1 text-right text-[13px] tabular-nums"
          />
        </td>
        {hasTwoPrices && (
          <td className="px-3 py-1.5">
            <span className="mb-1 block text-xs text-muted sm:hidden">{labelB}</span>
            <input aria-label={labelB}
              value={b} aria-invalid={!!parseWholeRubles(b).error}
              onChange={(e) => setB(e.target.value)}
              inputMode="numeric"
              placeholder="—"
              className="w-full rounded-[8px] border border-border bg-white px-2 py-1 text-right text-[13px] tabular-nums"
            />
          </td>
        )}
        <td className="px-3 py-1.5">
          <div className="flex justify-end gap-1">
            {removeButton}
            <button
              type="button"
              onClick={save}
              disabled={patch.isPending || del.isPending || !name.trim() || !!error}
              className="inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-blue-600 p-1.5 text-white hover:bg-blue-700 disabled:opacity-50 max-sm:px-3"
              title="Сохранить"
            >
              <Save size={14} /><span className="sm:hidden">Сохранить</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setName(item.name);
                setA(item.priceA == null ? "" : String(item.priceA));
                setB(item.priceB == null ? "" : String(item.priceB));
                setC(item.cost == null ? "" : String(item.cost));
                setGroupId(item.groupId);
              }}
              className="rounded-[8px] bg-surface-soft p-1.5 text-ink-2 hover:bg-surface"
              title="Отмена"
            >
              <X size={12} />
            </button>
          </div>
        </td>
      </tr>
      {error && <tr className="max-sm:block"><td colSpan={3 + Number(hasTwoPrices) + Number(withCost)} role="alert" className="px-3 pb-2 text-[13px] text-red-600 max-sm:block">{error}</td></tr>}
      </>
    );
  }

  return (
    <tr className={cn(
      "border-t border-border hover:bg-surface-soft/40 max-sm:grid max-sm:items-center max-sm:[&_button]:min-h-11 max-sm:[&_button]:min-w-11 max-sm:[&_td]:px-2 max-sm:[&_td]:py-0.5",
      simplePrice
        ? "max-sm:grid-cols-[minmax(0,1fr)_auto_auto] max-sm:py-1 max-sm:[&_td:last-child]:px-0"
        : "max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:[&_td:not(:last-child)]:col-start-1 max-sm:py-2",
    )}>
      <td className={cn("px-3 py-1.5 text-ink max-sm:break-words max-sm:text-[14px]", !simplePrice && "max-sm:font-semibold")}>{item.name}</td>
      {withCost && (
        <td className="px-3 py-1.5 text-right tabular-nums text-muted max-sm:flex max-sm:justify-between max-sm:gap-1"><span className="sm:hidden">Закуп</span>{fmt(item.cost ?? null)}</td>
      )}
      <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-ink max-sm:whitespace-nowrap max-sm:flex max-sm:justify-between max-sm:gap-1">
        {!simplePrice && <span className="text-left font-normal text-muted sm:hidden">{labelA}</span>}
        {fmt(item.priceA)}
      </td>
      {hasTwoPrices && (
        <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-ink max-sm:whitespace-nowrap max-sm:flex max-sm:justify-between max-sm:gap-1">
        <span className="text-left font-normal text-muted sm:hidden">{labelB}</span>
        {fmt(item.priceB)}
        </td>
      )}
      {canEdit && (
        <td className={cn("px-3 py-1.5", !simplePrice && "max-sm:col-start-2 max-sm:row-start-1 max-sm:row-span-3")}>
          <div className="flex justify-end gap-1">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className={cn("rounded-[8px] p-1.5 text-muted max-sm:size-11 max-sm:grid max-sm:place-items-center max-sm:[&_svg]:size-4", TOUCH_HIT, "hover:bg-surface-soft hover:text-ink")}
              aria-label={"Изменить «"+item.name+"»"} title="Изменить"
            >
              <Pencil size={12} />
            </button>
            {removeButton}
          </div>
        </td>
      )}
    </tr>
  );
}

/* =================== Формы =================== */

function NewItemForm({
  withCost,
  hasTwoPrices,
  priceALabel,
  priceBLabel,
  busy,
  onCancel,
  onSave,
}: {
  withCost: boolean;
  hasTwoPrices: boolean;
  priceALabel: string;
  priceBLabel: string | null;
  busy: boolean;
  onCancel: () => void;
  onSave: (input: {
    name: string;
    priceA: number | null;
    priceB: number | null;
    cost?: number | null;
  }) => void;
}) {
  const [name, setName] = useState("");
  const [cost, setCost] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");

  const error = parseWholeRubles(a).error || (hasTwoPrices && parseWholeRubles(b).error) || (withCost && parseWholeRubles(cost).error);

  return (
    <form className="grid grid-cols-2 items-center gap-2 [&_input]:min-w-0 [&_input]:w-full [&_input]:min-h-11 [&_button]:min-h-11 sm:flex sm:flex-wrap sm:[&_input]:w-32"
      onSubmit={event => {
        event.preventDefault();
        if (!busy && name.trim() && !error) onSave({
          name: name.trim(),
          priceA: parseWholeRubles(a).value,
          priceB: hasTwoPrices ? parseWholeRubles(b).value : null,
          ...(withCost ? {cost: parseWholeRubles(cost).value} : {}),
        });
      }}>
      {error && <p role="alert" className="col-span-2 w-full text-[13px] text-red-600">{error}</p>}
      <input
        autoFocus maxLength={200} aria-label="Название позиции"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Название позиции"
        className="col-span-2 sm:basis-48 sm:flex-1 rounded-[8px] border border-border bg-white px-2 py-1 text-[13px]"
      />
      {withCost && (
        <input
          value={cost} aria-invalid={!!parseWholeRubles(cost).error}
          onChange={(e) => setCost(e.target.value)}
          inputMode="numeric"
          aria-label="Закуп" placeholder="Закуп"
          className="w-[100px] rounded-[8px] border border-border bg-white px-2 py-1 text-right text-[13px] tabular-nums"
        />
      )}
      <input
        value={a} aria-invalid={!!parseWholeRubles(a).error}
        onChange={(e) => setA(e.target.value)}
        inputMode="numeric"
        aria-label={priceALabel} placeholder={priceALabel}
        className={cn(!withCost && !hasTwoPrices && "col-span-2", "w-[120px] rounded-[8px] border border-border bg-white px-2 py-1 text-right text-[13px] tabular-nums")}
      />
      {hasTwoPrices && (
        <input
          value={b} aria-invalid={!!parseWholeRubles(b).error}
          onChange={(e) => setB(e.target.value)}
          inputMode="numeric"
          aria-label={priceBLabel ?? "Цена 2"} placeholder={priceBLabel ?? "Цена 2"}
          className="w-[120px] rounded-[8px] border border-border bg-white px-2 py-1 text-right text-[13px] tabular-nums"
        />
      )}
      <button
        type="submit"
        disabled={busy || !name.trim() || !!error}
        className="rounded-[8px] bg-ink px-3 py-1 text-[12px] font-bold text-white hover:bg-blue-600 disabled:opacity-50"
      >
        Сохранить
      </button>
      <button
        type="button"
        disabled={busy} onClick={onCancel}
        className="rounded-[8px] bg-surface-soft px-3 py-1 text-[12px] font-semibold text-ink-2 hover:bg-surface"
      >
        Отмена
      </button>
    </form>
  );
}

function GroupHeaderEdit({
  group,
  modelOptions,
  busy,
  onCancel,
  onSave,
}: {
  group: ApiPriceGroup;
  modelOptions: { id: number; name: string }[];
  busy: boolean;
  onCancel: () => void;
  onSave: (patch: {
    name: string;
    hasTwoPrices: boolean;
    priceALabel: string;
    priceBLabel: string | null;
    scooterModelId: number | null;
  }) => void;
}) {
  const [name, setName] = useState(group.name);
  const [twoPrices, setTwoPrices] = useState(group.hasTwoPrices);
  const [labelA, setLabelA] = useState(group.priceALabel);
  const [labelB, setLabelB] = useState(group.priceBLabel ?? "");
  const [modelId, setModelId] = useState<number | null>(group.scooterModelId);

  return (
    <div className="flex flex-1 flex-wrap items-center gap-2">
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Название группы"
        className="min-w-[180px] flex-1 rounded-[8px] border border-border bg-white px-2 py-1 text-[13px] font-semibold"
      />
      {group.kind === "damage" && (
        <>
          <span className="w-[220px]" title="Привязка к модели скутера">
            <Picker
              size="sm"
              value={modelId ?? 0}
              onChange={(v) => setModelId(v === 0 ? null : v)}
              options={[
                { value: 0, label: "Без привязки (общая)" },
                ...modelOptions.map((m) => ({ value: m.id, label: m.name })),
              ]}
            />
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-ink-2">
            <Switch checked={twoPrices} onChange={setTwoPrices} label="Две колонки цен" />
            две колонки цен
          </label>
        </>
      )}
      <input
        value={labelA}
        onChange={(e) => setLabelA(e.target.value)}
        placeholder="Заголовок 1"
        className="w-[120px] rounded-[8px] border border-border bg-white px-2 py-1 text-[12px]"
      />
      {twoPrices && (
        <input
          value={labelB}
          onChange={(e) => setLabelB(e.target.value)}
          placeholder="Заголовок 2"
          className="w-[120px] rounded-[8px] border border-border bg-white px-2 py-1 text-[12px]"
        />
      )}
      <button
        type="button"
        disabled={busy || !name.trim()}
        onClick={() =>
          onSave({
            name: name.trim(),
            hasTwoPrices: twoPrices,
            priceALabel: labelA.trim() || "Цена",
            priceBLabel: twoPrices ? labelB.trim() || null : null,
            scooterModelId: modelId,
          })
        }
        className="rounded-[8px] bg-ink px-3 py-1 text-[12px] font-bold text-white hover:bg-blue-600 disabled:opacity-50"
      >
        Сохранить
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="rounded-[8px] bg-surface-soft px-3 py-1 text-[12px] font-semibold text-ink-2 hover:bg-surface"
      >
        Отмена
      </button>
    </div>
  );
}

function NewGroupForm({
  kind = "damage",
  modelOptions,
  allGroups,
  busy,
  onCancel,
  onSave,
}: {
  /** Вид прайса: у работ и запчастей модели нет, поэтому селектор модели скрыт. */
  kind?: PriceKind;
  modelOptions: { id: number; name: string }[];
  allGroups: ApiPriceGroup[];
  busy: boolean;
  onCancel: () => void;
  onSave: (input: {
    name: string;
    hasTwoPrices: boolean;
    priceALabel: string;
    priceBLabel: string | null;
    scooterModelId: number | null;
    copyItemsFromGroupId: number | null;
    copyWithPrices: boolean;
    kind?: PriceKind;
  }) => void;
}) {
  const [name, setName] = useState("");
  const [twoPrices, setTwoPrices] = useState(false);
  const [labelA, setLabelA] = useState("Цена");
  const [labelB, setLabelB] = useState("");
  const [modelId, setModelId] = useState<number | null>(null);
  const [copyFrom, setCopyFrom] = useState<number | null>(null);
  const [copyWithPrices, setCopyWithPrices] = useState(true);

  return (
    <div
      className={cn(
        "flex w-full flex-col gap-2 rounded-[14px] border border-border bg-blue-50/30 p-3",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Название группы"
          className="min-w-[200px] flex-1 rounded-[8px] border border-border bg-white px-2 py-1 text-[13px] font-semibold"
        />
        {kind === "damage" && (
          <span className="w-[220px]" title="Привязка к модели скутера">
            <Picker
              size="sm"
              value={modelId ?? 0}
              onChange={(v) => setModelId(v === 0 ? null : v)}
              options={[
                { value: 0, label: "Без привязки (общая)" },
                ...modelOptions.map((m) => ({ value: m.id, label: m.name })),
              ]}
            />
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {kind === "damage" && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-ink-2">
            <Switch checked={twoPrices} onChange={setTwoPrices} label="Две колонки цен" />
            две колонки цен (legacy)
          </label>
        )}
        <input
          value={labelA}
          onChange={(e) => setLabelA(e.target.value)}
          placeholder="Заголовок 1"
          className="w-[120px] rounded-[8px] border border-border bg-white px-2 py-1 text-[12px]"
        />
        {twoPrices && (
          <input
            value={labelB}
            onChange={(e) => setLabelB(e.target.value)}
            placeholder="Заголовок 2"
            className="w-[120px] rounded-[8px] border border-border bg-white px-2 py-1 text-[12px]"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-2">
          Скопировать позиции из:
        </span>
        <span className="w-[260px]">
          <Picker
            size="sm"
            value={copyFrom ?? 0}
            onChange={(v) => setCopyFrom(v === 0 ? null : v)}
            options={[
              { value: 0, label: "— не копировать —" },
              ...allGroups.map((g) => ({
                value: g.id,
                label: `${g.name} (${g.items.length} поз.)`,
              })),
            ]}
          />
        </span>
        {copyFrom != null && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-ink-2">
            <Switch checked={copyWithPrices} onChange={setCopyWithPrices} label="Копировать с ценами" />
            копировать с ценами
          </label>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || !name.trim()}
          onClick={() =>
            onSave({
              name: name.trim(),
              hasTwoPrices: twoPrices,
              priceALabel: labelA.trim() || "Цена",
              priceBLabel: twoPrices ? labelB.trim() || null : null,
              scooterModelId: kind !== "damage" ? null : modelId,
              copyItemsFromGroupId: copyFrom,
              copyWithPrices,
              kind,
            })
          }
          className="rounded-[8px] bg-ink px-3 py-1 text-[12px] font-bold text-white hover:bg-blue-600 disabled:opacity-50"
        >
          Создать группу
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-[8px] bg-surface-soft px-3 py-1 text-[12px] font-semibold text-ink-2 hover:bg-surface"
        >
          Отмена
        </button>
      </div>
    </div>
  );
}
