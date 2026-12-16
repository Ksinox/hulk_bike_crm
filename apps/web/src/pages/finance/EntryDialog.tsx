import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronRight, Plus,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { duplicateCategory } from "./financeReport";
import { toast } from "@/lib/toast";
import { DatePicker } from "@/components/ui/date-picker";
import { SuggestInput } from "@/components/SuggestInput";
import { useIsMobile, useIsPhoneWidth } from "@/lib/useIsMobile";
import type { FinanceCategory, FinanceEntry, FinanceKind } from "@/lib/api/finance";
import { fmtMoney } from "./Finance";
import { MoneyInput } from "./ui";


export type EntryDraft = {
  separateFromSale?: number;
  categoryId: number | null;
  name: string;
  amount: number;
  at: string;
};

export type EntryRow = EntryDraft & { key: string };

type Step = "name" | "amount" | "category";

const todayISO = (from: string, to: string): string => {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return iso >= from && iso <= to ? iso : from;
};

/** «1 строка · 2 строки · 5 строк» — иначе интерфейс выглядит неряшливо. */
export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function dateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
  const today = new Date();
  const same =
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear();
  return same
    ? "сегодня"
    : date.toLocaleDateString("ru-RU", { day: "numeric", month: "short" }).replace(".", "");
}

export function EntryDialog({
  kind,
  categories,
  suggestions,
  sales = [],
  bounds,
  edit,
  initialCategory,
  onSaveEdit,
  onSubmitBatch,
  onAddCategory,
  onClose,
}: {
  kind: FinanceKind;
  categories: FinanceCategory[];
  suggestions: string[];
  sales?: FinanceEntry[];
  bounds: { from: string; to: string };
  /** Правка существующей строки: окно работает по одной записи. */
  initialCategory?: number;
  edit?: (EntryDraft & { id: number }) | null;
  onSaveEdit?: (d: EntryDraft & { id: number }) => Promise<void>;
  /** Записать всю пачку. */
  onSubmitBatch?: (rows: EntryDraft[]) => Promise<void>;
  onAddCategory: (name: string) => Promise<number | null>;
  onClose: () => void;
}) {
  /** Палец: крупные кнопки, без цифровых подсказок к категориям. */
  const isMobile = useIsMobile();
  /**
   * Раскладка окна: на телефоне — лист снизу во весь экран, на планшете и
   * компьютере — окно по центру. Планшет тоже «палец», но экран большой, и
   * лист во всю ширину там выглядит нелепо.
   */
  const sheet = useIsPhoneWidth();
  const cats = useMemo(() => categories.filter(c =>
    c.kind === kind && (!c.systemKey || edit?.categoryId === c.id)
  ), [categories, kind, edit?.categoryId]);
  const panel=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const prior=document.activeElement as HTMLElement | null;
    if(!panel.current?.contains(prior))panel.current?.focus();
    return ()=>prior?.focus?.();
  },[]);
  const word = kind === "income" ? "приход" : "расход";

  const [draft, setDraft] = useState<EntryDraft>(
    edit ?? { categoryId: initialCategory ?? null, name: "", amount: 0, at: todayISO(bounds.from, bounds.to) },
  );
  const [confirmed, setConfirmed] = useState("");
  const matches = kind !== 'income' ? [] : sales.filter(e => e.at === draft.at && draft.amount > 0 &&
    (e.amount === draft.amount || e.sale?.cash === draft.amount || e.sale?.transfer === draft.amount))
    .sort((a, b) => b.sale!.id - a.sale!.id);
  const matchKey = JSON.stringify([draft.at, draft.amount, draft.name, draft.categoryId, matches.map(e => e.id)]);
  const needsCheck = !!matches.length && matchKey !== confirmed;
  const [rows, setRows] = useState<EntryRow[]>([]);
  const [step, setStep] = useState<Step>(initialCategory || edit?.categoryId && cats.some(c=>c.id===edit.categoryId) ? "name" : "category");
  const [catIndex, setCatIndex] = useState(-1);
  const [dateOpen, setDateOpen] = useState(false);
  const [addingCat, setAddingCat] = useState(false);
  const [catDraft, setCatDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const choose = (categoryId?: number | null) => {
    if (!categoryId || busy) return;
    listRef.current?.scrollTo(0,0);
    setDraft(old => ({ ...old, categoryId }));
    setStep("name");
  };
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const catName = (id: number | null) => cats.find((c) => c.id === id)?.name;

  /* ── клавиатура: Esc закрывает, на шаге категории работают цифры ── */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !e.defaultPrevented) {
        e.preventDefault();
        if (addingCat) setAddingCat(false);
        else if (dateOpen) setDateOpen(false);
        else close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rows.length, addingCat, dateOpen,busy,draft]);

  useEffect(() => {
    if (step !== "category" || addingCat || busy || dateOpen) return;
    let armed = false;
    // Тот самый Enter, которым пришли с суммы, не должен выбрать категорию.
    const arm = window.setTimeout(() => {
      armed = true;
    }, 160);
    const onKey = (e: KeyboardEvent) => {
      if (!armed || e.defaultPrevented || e.target instanceof HTMLInputElement || e.altKey || e.ctrlKey || (e.key === "Enter" && e.target instanceof HTMLButtonElement)) return;
      if (/^[1-9]$/.test(e.key)) {
        const c = cats[Number(e.key) - 1];
        if (c) {
          e.preventDefault();
          choose(c.id);
        }
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setCatIndex((i) => Math.min(cats.length - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCatIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        choose(cats[catIndex]?.id ?? draft.categoryId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(arm);
      window.removeEventListener("keydown", onKey);
    };
  }, [step, catIndex, cats, draft, addingCat,dateOpen,busy]);

  useEffect(() => {
    if (step !== "category") return;
    const i = cats.findIndex((c) => c.id === draft.categoryId);
    setCatIndex(i);
  }, [step]);

  const close = () => {
    if (busy) return;
    if (!edit && (rows.length || draft.amount || draft.name.trim())) {
      const ok = window.confirm(
        "Выйти без сохранения введённых операций?",
      );
      if (!ok) return;
    }
    onClose();
  };

  /** Строка готова: правку сохраняем, новую — кладём в пачку. */
  const commit = async (d: EntryDraft) => {
    if (!d.categoryId) { setStep("category"); return; }
    if (busy || d.amount>1e9) return;
    if (rows.length>=100){toast.error("Сначала запишите 100 операций");return}
    if (!d.amount || d.amount < 0) { toast.error("Укажите сумму"); setStep("amount"); return; }
    const name = d.name.trim();
    if (!name) {
      toast.error("Напишите, за что", "Например «Масло 10W-40»");
      setStep("name");
      return;
    }
    if (needsCheck) { setStep("amount"); return; }
    const separateFromSale = matches[0]?.sale?.id;
    if (edit && onSaveEdit) {
      setBusy(true);
      try { await onSaveEdit({ ...d, name, separateFromSale, id: edit.id }); }
      catch { toast.error("Операция не изменена"); return; }
      finally { setBusy(false); }
      onClose();
      return;
    }
    setConfirmed("");
    setRows((r) => [...r, { ...d, name, separateFromSale, key: `${Date.now()}-${r.length}` }]);
    setDraft({ categoryId: null, name: "", amount: 0, at: d.at });
    setStep("category");
    // Новая строка внизу списка — показываем её.
    window.setTimeout(() => listRef.current?.scrollTo({ top: 999999, behavior: "instant" }), 60);
  };

  const submitAll = async () => {
    if (busy || !rows.length || !onSubmitBatch) return;
    setBusy(true);
    try { await onSubmitBatch(rows.map(({ key: _key, ...r }) => r)); }
    catch { toast.error("Операции не записаны"); return; }
    finally { setBusy(false); }
    onClose();
  };

  const addOne=async()=>{
    const name=catDraft.trim();
    if(!name||busy)return;
    if(duplicateCategory(categories,kind,name)){
      toast.error("Такая категория уже есть");return;
    }
    setBusy(true);
    try{
      const id=await onAddCategory(name);
      setCatDraft("");setAddingCat(false);
      if(id)choose(id);
    }catch{toast.error("Не удалось создать категорию")}
    finally{setBusy(false)}
  };
  const button=edit?"Сохранить":rows.length?"Добавить к списку":"Добавить в список";
  const nameNext=()=>{
    if(!draft.name.trim()){toast.error("Введите название операции");return}
    setStep("amount");
  };
  const caption=(edit?"Изменить ": "Новый ")+word;
  const showSubmit=!!rows.length&&!edit&&step==="category"&&!addingCat&&!draft.categoryId;
  return createPortal(
    <div className="fw-layer" onClick={e=>{if(e.target===e.currentTarget&&!busy)close()}}>
      <div className={"fd-dialog fw-entry"+(sheet?" fw-phone":"")} role="dialog" aria-modal="true" tabIndex={-1}
        ref={panel} aria-label={caption} onKeyDown={event=>{
          if(event.key!=="Tab"||busy||dateOpen)return;
          const all=Array.from(panel.current!.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),[tabindex='0']")).filter(e=>e.offsetWidth);
          if(event.shiftKey&&(event.target===all[0]||event.target===panel.current)){event.preventDefault();all.at(-1)?.focus()}
          else if(!event.shiftKey&&event.target===all.at(-1)){event.preventDefault();all[0]?.focus()}
        }}>
        <header><h2>{caption}</h2><button className="fw-entry-date" onClick={()=>setDateOpen(!dateOpen)} aria-expanded={dateOpen}>
          <Calendar size={16}/>{dateLabel(draft.at)}</button>
          <button type="button" aria-label="Закрыть" disabled={busy} onClick={close}><X size={19}/></button>
        </header>
        <div className="fw-entry-main" ref={listRef}>
          {dateOpen&&<div className="fw-entry-calendar"><DatePicker value={draft.at} clearable={false}
            onChange={v=>{setDraft({...draft,at:v??draft.at});setDateOpen(false)}}/></div>}
          <div className="fw-steps">
            {(["category","name","amount"] as const).map((id,i)=>
              <button type="button" key={id} aria-current={id===step?"step":undefined}
                disabled={i>0&&(!draft.categoryId||i===2&&!draft.name.trim())} onClick={()=>{setStep(id);setAddingCat(false)}}>
                <span>{i+1}</span>{["Категория","Название","Сумма"][i]}
              </button>)}
          </div>
          {step!=="category"&&<div className="fw-path">
            <button type="button" onClick={()=>setStep("category")}>{catName(draft.categoryId)}</button>
            {step==="amount"&&<><ChevronRight size={15}/><button type="button" onClick={()=>setStep("name")}>{draft.name}</button></>}
          </div>}
          {step==="category"&&<>
            {kind==="income"&&<p className="fw-hint">Продажи, выкуп и погашение долгов уже учтены.</p>}
            {addingCat?<div className="fw-new-cat">
              <input autoFocus className="fd-input" maxLength={120} value={catDraft} placeholder="Название категории"
                onChange={e=>setCatDraft(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void addOne()}}}/>
              <div><button className="fw-link" onClick={()=>setAddingCat(false)}>Отмена</button>
              <button className="fd-primary" disabled={busy||!catDraft.trim()} onClick={addOne}>Создать</button></div>
            </div>:<div className="fw-cat-choices">
              {cats.map((c,i)=><button type="button" key={c.id} aria-pressed={i===catIndex} onClick={()=>choose(c.id)}
                onFocus={()=>setCatIndex(i)}>
                {!isMobile&&i<9&&<kbd>{i+1}</kbd>}{c.name}
              </button>)}
              <button className="fw-link" onClick={()=>setAddingCat(true)}><Plus size={16}/>Своя категория</button>
            </div>}
          </>}
          {step==="name"&&<div className="fw-next">
            <SuggestInput autoFocus touch minChars={1} value={draft.name} suggestions={suggestions} maxLength={200}
              heading="Недавние названия" placeholder={kind==="income"?"За что пришли деньги":"На что потратили"}
              className="fd-input" aria-label="Название операции" onValueChange={name=>setDraft({...draft,name})}
              onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();nameNext()}}}/>
            <button className="fd-primary" onClick={nameNext}>Далее <ChevronRight size={16}/></button>
          </div>}
          {step==="amount"&&<>
            <label className="fw-input-money">
              <MoneyInput value={draft.amount} autoFocus onChange={amount=>setDraft({...draft,amount})}
                onEnter={()=>!busy&&commit(draft)} className="fd-input" placeholder="0"/>
              <span>₽</span>
            </label>
            {!!matches.length&&<div className="fw-conflict">
              <p>{fmtMoney(draft.amount)} уже учтены в продаже {matches[0]?.name}.</p>
              <label className="fw-check"><input type="checkbox" checked={!needsCheck}
                onChange={e=>setConfirmed(e.target.checked?matchKey:"")}/>Это другое поступление</label>
            </div>}
            {draft.amount>1e9&&<p role="alert" className="fw-error">Максимальная сумма 1 000 000 000 ₽</p>}
            <div className="fw-choices">
              <button className="fw-link" onClick={()=>setStep("name")}><ArrowLeft size={16}/>Назад</button>
              <button className="fd-primary" disabled={busy||needsCheck||draft.amount>1e9} onClick={()=>commit(draft)}>{button} <Check size={17}/></button>
            </div>
          </>}
          {!!rows.length&&<section className="fw-batch">
            <h3>К записи · {rows.length}</h3>
            {rows.map(r=><div key={r.key}>
              <button className="fw-batch-edit" title="Поправить" disabled={busy||step!=="category"||!!draft.categoryId} onClick={()=>{
                setRows(list=>list.filter(x=>x.key!==r.key));
                setDraft({categoryId:r.categoryId,name:r.name,amount:r.amount,at:r.at});
                setAddingCat(false);setStep("name");listRef.current?.scrollTo(0,0);
              }}>
                <span><b>{r.name}</b><small>{catName(r.categoryId)} · {dateLabel(r.at)}</small></span>
                <b>{fmtMoney(r.amount)}</b><Pencil size={15}/>
              </button>
              <button title="Убрать из списка" aria-label={"Убрать "+r.name} disabled={busy} onClick={()=>setRows(list=>list.filter(x=>x.key!==r.key))}><Trash2 size={17}/></button>
            </div>)}
          </section>}
        </div>
        {showSubmit&&<footer>
          <button className="fd-primary" disabled={busy} onClick={submitAll}>
            Записать {rows.length} {plural(rows.length,"строку","строки","строк")} · {fmtMoney(total)}
          </button>
        </footer>}
      </div>
    </div>,document.body,
  );
}
