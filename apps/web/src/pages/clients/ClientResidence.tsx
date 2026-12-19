import { useRef, useState } from "react";
import { ChevronRight, MapPin, Pencil, Check } from "lucide-react";
import { toast } from "@/lib/toast";
import { usePatchClient } from "@/lib/api/clients";
import { residenceSource, useMissingResidences, useResidence, useResidenceAccess } from "./useResidence";
import { ClientSheet } from "./ClientSheet";
import "./clientOverview.css";
import "./residence.css";

export function ResidenceField({registration, value, onChange, source, invalid, autoFocus = false}: {
  registration: string; value: string; onChange: (address: string) => void;
  source?: string; invalid?: boolean; autoFocus?: boolean;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const same = !!value.trim() && value.trim() === registration.trim();
  return <div className={invalid?"cr-field cf-invalid":"cr-field"}>
    <label htmlFor="client-residence">Фактический адрес проживания</label>
    <textarea id="client-residence" ref={area} value={value} rows={2} maxLength={500}
      aria-invalid={invalid || undefined} autoFocus={autoFocus}
      placeholder="Город, улица, дом, квартира"
      onChange={event => onChange(event.target.value)} />
    {invalid && <small role="alert">Проверьте адрес проживания</small>}
    {registration.trim() && <button type="button" aria-pressed={same} onClick={() => {
      onChange(same ? "" : registration.trim());
      if (same) area.current?.focus();
    }}><span>{same && <Check size={14} />}</span>Совпадает с регистрацией</button>}
    {source && <small>{source}</small>}
  </div>;
}

export function ResidenceButton({id, compact=false}: {id:number; compact?:boolean}) {
  const allowed = useResidenceAccess();
  const missing = useMissingResidences().data?.some(c => c.id === id);
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  const title = missing ? "Уточнить адрес проживания" : "Адрес проживания";
  return <>
    <button type="button" className={compact ? "db-btn cr-pin" : "cr-contact"} data-missing={!!missing}
      onClick={() => setOpen(true)} title={title} aria-label={title} aria-haspopup="dialog">
      <MapPin size={compact ? 17 : 14} />
      {!compact && (missing ? "Уточнить адрес" : "Адрес")}
    </button>
    {open && <ResidenceSheet key={id} id={id} close={() => setOpen(false)} />}
  </>;
}

export function ResidenceSheet({id, close, reason}: {id:number; close:()=>void; reason?:string}) {
  const {data, isError, refetch} = useResidence(id);
  const [draft, setDraft] = useState<string>();
  const [confirmClear, setConfirmClear] = useState(false);
  const patch = usePatchClient();
  const editing = !!data && (!data.address || draft !== undefined);
  const value = draft ?? data?.address ?? "";
  const invalid = !!value.trim() && !/[\p{L}\p{N}]/u.test(value);
  const changed = value.trim() !== (data?.address ?? "");
  const save = () => {
    if (patch.isPending || !changed || invalid) return;
    if (!value.trim() && !confirmClear) { setConfirmClear(true); return; }
    patch.mutate({id, patch:{liveAddress: value.trim() || null}}, {onSuccess: () => {
      toast.success(value.trim() ? "Адрес проживания сохранён" : "Адрес нужно уточнить");
      close();
    }});
  };
  return <ClientSheet title="Адрес проживания" variant="cr-dialog" close={() => {if (!patch.isPending) close()}}>
    {isError ? <button className="cr-secondary" onClick={()=>refetch()}>Адрес не загрузился. Повторить</button>
    : !data ? <p role="status">Загружаем адрес…</p>
    : <>
      <div className="cr-client">{data.name} <span>№{String(id).padStart(4,"0")}</span></div>
      {!editing && <div className="cr-current"><MapPin size={18}/><div>
        <strong>{data.address}</strong><small>{residenceSource(data)}</small>
      </div></div>}
      {data.registration && <div className="cr-reg"><small>Адрес регистрации</small>{data.registration}</div>}
      {editing && <fieldset disabled={patch.isPending}>
        {!data.address && <p className="cr-hint">{reason ?? "Уточните у клиента, где он сейчас живёт."}</p>}
        <ResidenceField value={value} registration={data.registration ?? ""} invalid={invalid}
          autoFocus onChange={text=>{setDraft(text);setConfirmClear(false)}}/>
      </fieldset>}
      {confirmClear && <p className="cr-hint">Старый адрес станет неактуальным. Перед выдачей или продлением потребуется уточнить адрес.</p>}
      {patch.isError && <p role="alert">Не удалось сохранить адрес. Повторите попытку.</p>}
      <div className="cr-footer">
        {editing ? <>
          <button type="button" disabled={patch.isPending} className="cr-secondary" onClick={close}>Отмена</button>
          <button type="button" className="cr-primary" disabled={patch.isPending || invalid || !changed} onClick={save}>
            {patch.isPending ? "Сохраняем…" : confirmClear ? "Убрать адрес" : "Сохранить"}
          </button>
        </> : <button type="button" className="cr-primary" onClick={()=>setDraft(value)}><Pencil size={16}/>Изменить адрес</button>}
      </div>
    </>}
  </ClientSheet>;
}

export function ResidenceReminder({open}: {open:()=>void}) {
  return <button className="cr-reminder" type="button" onClick={open}>
    <MapPin size={17}/><span>Адрес проживания не указан. Уточните его у клиента.</span><ChevronRight size={17}/>
  </button>;
}

export function ResidenceAlert({id}: {id:number}) {
  const [open,setOpen] = useState(false);
  const title = "Уточнить фактический адрес проживания";
  return <>
    <button type="button" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-800 hover:bg-amber-100"
      title={title} aria-label={title} aria-haspopup="dialog" onClick={()=>setOpen(true)}><MapPin size={18}/></button>
    {open && <ResidenceSheet id={id} close={()=>setOpen(false)}/>}
  </>;
}
