import { useState } from "react";
import { FinanceDialog } from "./FinanceDialog";
import { toast } from "@/lib/toast";
import { rankSuggestions } from "@/components/SuggestInput";
import {
  useCreateFinanceCategory,
  useCreateFinanceEntries,
  useDeleteFinanceEntries,
  useDeleteFinanceEntry,
  useRestoreFinanceEntry,
  useUpdateFinanceEntry,
  type FinanceCategory,
  type FinanceEntry,
  type FinanceKind,
} from "@/lib/api/finance";
import { fmtMoney } from "./Finance";
import { EntryDialog, plural, type EntryDraft } from "./EntryDialog";

export function FinanceFlows({
  kind, entries, categories, bounds, entry, onClose, initialCategory,
}: {
  kind: FinanceKind;
  entries: FinanceEntry[];
  categories: FinanceCategory[];
  bounds: { from: string; to: string };
  entry?: FinanceEntry;
  onClose: () => void;
  initialCategory?: number;
}) {
  const [editing, setEditing] = useState(!entry);
  const names = rankSuggestions(entries.filter(e => e.kind === kind && (e.source === "manual" || e.source === "recurring")).map(e => e.name));
  const createMany = useCreateFinanceEntries();
  const deleteMany = useDeleteFinanceEntries();
  const update = useUpdateFinanceEntry();
  const del = useDeleteFinanceEntry();
  const restore = useRestoreFinanceEntry();
  const addCategory = useCreateFinanceCategory();

  /**
   * Записать пачку: строки уходят одним запросом, в журнале одна запись, а в
   * тосте десять секунд живёт «Отменить» — откатывает всю пачку целиком.
   */
  const submitBatch = async (list: EntryDraft[]) => {
    const res = await createMany.mutateAsync(list.map(r => ({ ...r, kind })));
    const ids = (res.items ?? []).map((r) => r.id);
    const sum = list.reduce((s, r) => s + r.amount, 0);
    toast.action({
      title: `Записано ${list.length} ${plural(list.length, "строка", "строки", "строк")}`,
      message: `${kind === "income" ? "Приход" : "Расход"} на ${fmtMoney(sum)}`,
      onAction: async () => {
        if (ids.length) await deleteMany.mutateAsync(ids);
        toast.success("Отменили", "Строки убраны из раздела");
      },
    });
  };

  const saveEdit = async (d: EntryDraft & { id: number }) => {
    await update.mutateAsync(d);
    toast.success("Сохранено", `${d.name} · ${fmtMoney(d.amount)}`);
  };

  const remove = async (e: FinanceEntry) => {
    await del.mutateAsync(e.id);
    toast.action({
      title: "Строка удалена",
      message: `${e.name} · ${fmtMoney(e.amount)}`,
      onAction: async () => {
        await restore.mutateAsync(e.id);
        toast.success("Вернули", e.name);
      },
    });
  };


  if (entry && !editing) {
    return <FinanceDialog title={entry.name} onClose={onClose}>
      <div className="fd-receipt">
        <h3 className={entry.kind === "expense" ? "fd-minus" : "fd-plus"}>{entry.kind === "expense" ? "−" : "+"}{fmtMoney(entry.amount)}</h3>
        <p>{entry.at.split("-").reverse().join(".")} · {categories.find(c => c.id === entry.categoryId)?.name ?? "Без категории"}</p>
        <p>{entry.source === "recurring" ? "По расписанию" : "Внесено вручную"}</p>
        {entry.note && <p>{entry.note}</p>}
      </div>
      <div className="fd-actions">
        <button type="button" disabled={del.isPending} onClick={async () => {
          // Запрос ключа директора открывается поверх приложения после закрытия диалога.
          onClose();
          try { await remove(entry); }
          catch { toast.error("Не удалось удалить операцию"); }
        }}>Удалить</button>
        <button type="button" onClick={() => setEditing(true)}>Изменить</button>
      </div>
    </FinanceDialog>;
  }

  return (
    <EntryDialog
      kind={kind}
      categories={categories}
      suggestions={names}
      initialCategory={initialCategory}
      bounds={bounds}
      edit={entry ? { id: entry.id, categoryId: entry.categoryId, name: entry.name, amount: entry.amount, at: entry.at } : null}
      onSaveEdit={saveEdit}
      onSubmitBatch={submitBatch}
      onAddCategory={async (name) => {
        const r = await addCategory.mutateAsync({ kind, name });
        toast.success("Категория добавлена", name);
        return r.item?.id ?? null;
      }}
      onClose={onClose}
    />
  );
}
