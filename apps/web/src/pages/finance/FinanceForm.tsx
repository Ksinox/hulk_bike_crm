import { useState, type ReactNode } from "react";
import { AlertCircle, ChevronRight, Trash2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import { FinanceDialog } from "./FinanceDialog";

export function useSaving(){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function save(fn:()=>Promise<void>){
    if (busy) return;
    setBusy(true);
    setError("");
    try { await fn(); }
    catch (e) {
      const message = e instanceof ApiError ? (e.body as {message?:string}|null)?.message : null;
      setError(e instanceof ApiError && e.status===428 ? "Изменения не подтверждены. Проверьте сумму и повторите." :
        message || "Не удалось сохранить. Проверьте данные и повторите.");
    } finally {setBusy(false)}
  }
  return {busy,error,setError,save};
}

export function Editor({title,children,onClose,onSave,state,submit="Сохранить",remove,warning,disabled=false}:{
  title:string; children:ReactNode; onClose:()=>void; onSave:()=>void; state:ReturnType<typeof useSaving>;
  submit?:string;remove?:{label:string;detail:string;run:()=>void}; warning?:string; disabled?:boolean;
}){
  const [confirm,setConfirm]=useState(false);
  const close=()=>{ if(confirm) { setConfirm(false);state.setError("") } else onClose() };
  // Пока выполняется запрос, фокус должен быть доступен окну согласования директора.
  if(state.busy) return <div className="fw-wait" role="status">Сохраняем изменения…</div>;
  return <FinanceDialog title={confirm&&remove?remove.label+"?":title} onClose={close}>
    <form className="fw-form" onSubmit={e=>{e.preventDefault(); if(!confirm&&!disabled) onSave()}}
      onChange={()=>state.setError("")}>
      {confirm&&remove ? <p>{remove.detail}</p> : children}
      {!confirm && warning && <div className="fw-hint">{warning}</div>}
      {state.error && <p role="alert" className="fw-error"><AlertCircle size={18}/>{state.error}</p>}
      <div className="fw-submit">
        {confirm&&remove ? <>
          <button type="button" className="fw-link" onClick={close}>Отмена</button>
          <button type="button" className="fd-primary fw-alert" onClick={remove.run}>{remove.label}</button>
        </>:<>
          {remove&&<button type="button" className="fw-delete" title={remove.label} aria-label={remove.label}
            onClick={()=>{state.setError("");setConfirm(true)}}><Trash2 size={19}/></button>}
          <button className="fd-primary" disabled={disabled}>{submit}</button>
        </>}
      </div>
    </form>
  </FinanceDialog>;
}

export function Amount({label,value,onChange,max=1e9,percent=false,placeholder="0",required=false}:{
  label:string;value:string;onChange:(s:string)=>void;max?:number;percent?:boolean;placeholder?:string;required?:boolean
}){
  const bad=!!value && (!/^\d+$/.test(value)||Number(value)>max);
  return <label>{label}
    <span className="fw-amount">
      <input className="fd-input" inputMode="numeric" placeholder={placeholder} value={value}
        aria-invalid={bad} required={required} onChange={e=>onChange(e.target.value.replace(/\s/g,""))}
        onFocus={e=>e.currentTarget.select()} aria-label={label}/>
      <span>{percent?"%":"₽"}</span>
    </span>
    {bad&&<span className="fw-error">Целое число от 0 до {max.toLocaleString("ru-RU")}</span>}
  </label>;
}

export function Jump({children,onClick}:{children:ReactNode;onClick:()=>void}){
  return <button className="fw-jump" type="button" onClick={onClick}>{children}<ChevronRight size={17}/></button>;
}

export const invalidAmount=(v:string,max=1e9)=>v!==""&&(!/^\d+$/.test(v)||Number(v)>max);
export const fullDate=(iso:string)=>iso.split("-").reverse().join(".");
export const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase();
