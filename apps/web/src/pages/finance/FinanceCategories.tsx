import { fmtMoney } from "./Finance";
import { BudgetLine } from "./BudgetLine";
import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast, confirmDialog } from "@/lib/toast";
import {
  useCreateFinanceCategory,
  useDeleteFinanceCategory,
  useUpdateFinanceCategory,
  type FinanceCategory,
  type FinanceEntry,
  type FinanceKind,
} from "@/lib/api/finance";
import { Btn, EmptyHint, SectionCard, TextInput } from "./ui";

/**
 * Справочник категорий — то, по чему потом собирается отчёт.
 *
 * Категорию можно переименовать (движения переедут вместе с ней), пометить
 * постоянной (тогда она попадает в долю постоянных издержек) и убрать из
 * списка. Убранная категория не удаляет движения — они остаются в истории, а
 * из выпадающих списков категория просто исчезает.
 */

export function FinanceCategories({
  categories,
  entries,
}: {
  categories: FinanceCategory[];
  entries: FinanceEntry[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <Group kind="income" title="Категории прихода" categories={categories} entries={entries} />
      <Group kind="expense" title="Категории расхода" categories={categories} entries={entries} />
    </div>
  );
}

function Group({
  kind,
  title,
  categories,
  entries,
}: {
  kind: FinanceKind;
  title: string;
  categories: FinanceCategory[];
  entries: FinanceEntry[];
}) {
  const list = categories.filter((c) => c.kind === kind);
  const [budget, setBudget] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const create = useCreateFinanceCategory();
  const update = useUpdateFinanceCategory();
  const remove = useDeleteFinanceCategory();

  const limit = () => kind === "expense" && budget.trim() !== "" ? Number(budget) : null;
  const valid = () => {
    if (kind === "income" && (editId ? editName : name).trim().replace(/\s+/g," ").toLowerCase() === "продажа техники") {
      toast.error("Категория уже есть", "Продажи техники попадают в неё автоматически.");
      return false;
    }
    if (limit() == null || (/^\d+$/.test(budget) && Number(budget) <= 1e9)) return true;
    toast.error("Укажите бюджет в целых рублях");
    return false;
  };
  const limitField = kind === "expense" && <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm sm:order-none">
    Бюджет на месяц, ₽
    <input value={budget} inputMode="numeric" placeholder="Без лимита" onChange={e => setBudget(e.target.value)}
      className="h-11 w-36 rounded-xl border border-border px-3 text-base outline-none focus:border-blue" />
  </label>;
  const add = async () => {
    const n = name.trim();
    if (!n) return;
    if (!valid()) return;
    await create.mutateAsync({ kind, name: n, monthlyBudget: limit() });
    toast.success("Категория добавлена", n);
    setName("");
    setAdding(false);
  };

  const rename = async (id: number) => {
    const n = editName.trim();
    if (!n) return;
    if (!valid()) return;
    await update.mutateAsync({ id, name: n, monthlyBudget: limit() });
    toast.success("Переименовали", n);
    setEditId(null);
  };

  const drop = async (c: FinanceCategory) => {
    const used = entries.filter((e) => e.categoryId === c.id).length;
    const ok = await confirmDialog({
      title: `Убрать категорию «${c.name}»?`,
      message: used
        ? `С этой категорией записано движений: ${used}. Они останутся в истории — категория просто пропадёт из списков.`
        : "Категория пропадёт из списков. Движения с ней не записаны.",
      confirmText: "Убрать",
    });
    if (!ok) return;
    await remove.mutateAsync(c.id);
    toast.success("Категория убрана", c.name);
  };

  return (
    <SectionCard
      title={title}
      hint={
        kind === "expense"
          ? "Отметка «постоянная» — категория считается в долю постоянных издержек"
          : "Направления, по которым в организацию приходят деньги"
      }
      right={
        <Btn tone="primary" onClick={() => { setBudget(""); setEditId(null); setAdding(true); }}>
          <Plus size={16} /> Категория
        </Btn>
      }
    >
      {adding && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <TextInput
            autoFocus
            value={name}
            placeholder={kind === "income" ? "Например: Доставка" : "Например: Обучение"}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
              if (e.key === "Escape") setAdding(false);
            }}
          />
          {limitField}
          <Btn tone="primary" onClick={() => void add()} aria-label="Создать категорию">
            <Check size={16} />
          </Btn>
          <Btn onClick={() => setAdding(false)}>
            <X size={16} />
          </Btn>
        </div>
      )}

      {list.length === 0 && !adding ? (
        <EmptyHint text="Категорий пока нет." />
      ) : (
        <div className="flex flex-col gap-1.5">
          {list.map((c) => {
            const list = entries.filter(e => e.categoryId === c.id && e.kind === kind);
            return (
              <div
                key={c.id}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-white px-3 py-2"
              >
                {editId === c.id ? (
                  <>
                    <TextInput
                      autoFocus
                      value={editName}
                      className="min-w-0 flex-1"
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void rename(c.id);
                        if (e.key === "Escape") setEditId(null);
                      }}
                    />
                    {limitField}
                    <Btn tone="primary" onClick={() => void rename(c.id)} aria-label="Сохранить категорию">
                      <Check size={16} />
                    </Btn>
                    <Btn onClick={() => setEditId(null)}>
                      <X size={16} />
                    </Btn>
                  </>
                ) : (
                  <>
                    <details className="min-w-0 flex-1 basis-full sm:basis-1/2">
                      <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-ink">
                        <span className="float-right ml-2 tabular-nums">{fmtMoney(list.reduce((sum, e) => sum + e.amount, 0))}</span>
                        <span className="break-words">{c.name}</span>
                      </summary>
                      {list.length === 0 && <p className="pb-2 text-sm text-muted">За этот период операций нет</p>}
                      {list.map(e => <div key={e.id} className="flex items-start justify-between gap-2 border-t border-border py-2 text-sm">
                        <div className="min-w-0 break-words">{e.name}<div className="text-xs text-muted">{e.at.split("-").reverse().join(".")}{c.systemKey === "sale" && !e.sale && " · внесено вручную"}</div></div>
                        <b className="whitespace-nowrap tabular-nums">{fmtMoney(e.amount)}</b>
                      </div>)}
                    </details>
                    {kind === "expense" && (
                      <button
                        type="button"
                        onClick={() => {
                          void update.mutateAsync({ id: c.id, fixed: !c.fixed });
                        }}
                        className={cn(
                          "inline-flex h-9 items-center rounded-full px-3 text-[11.5px] font-semibold transition-colors",
                          c.fixed
                            ? "bg-blue-50 text-blue-700"
                            : "border border-border text-muted-2 hover:text-ink",
                        )}
                        title="Постоянная категория — считается в долю постоянных издержек"
                      >
                        {c.fixed ? "постоянная" : "переменная"}
                      </button>
                    )}
                    {c.systemKey ? (
                      <span className="text-[13px] text-muted">{c.systemKey==="buyout"?"Из аренды с выкупом":c.systemKey==="sale"?"Из раздела «Продажи»":"Из раздела «Должники»"}</span>
                    ) : <>
                    <Btn
                      className="h-10 px-3"
                      onClick={() => {
                        setEditId(c.id);
                        setEditName(c.name);
                          setAdding(false);
                          setBudget(c.monthlyBudget?.toString() ?? "");
                      }}
                    >
                      <Pencil size={14} /><span className="sr-only">Изменить {c.name}</span>
                    </Btn>
                    <Btn tone="danger" className="h-10 px-3" onClick={() => void drop(c)}>
                      <Trash2 size={14} /><span className="sr-only">Удалить {c.name}</span>
                    </Btn>
                    </>}
                    {c.monthlyBudget != null && kind === "expense" && <div className="w-full"><BudgetLine category={c} entries={list} /></div>}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}
