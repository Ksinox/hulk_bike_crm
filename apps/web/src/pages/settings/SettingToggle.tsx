import { CircleHelp } from "lucide-react";
import { useId, useState } from "react";

export function SettingToggle({label,help,checked,pending,change}:{
  label:string; help:string; checked:boolean; pending:boolean; change:()=>void;
}){
  const [open,toggle]=useState(false);
  const id=useId();
  return <div className="account-switch">
    <div className="flex items-center gap-1">
      <span className="min-w-0 text-[14px] font-semibold leading-snug">{label}</span>
      <button type="button" className="grid size-10 shrink-0 place-items-center rounded-xl text-muted hover:bg-blue-50 hover:text-blue-600 aria-expanded:text-blue-600"
        aria-label={"Что изменится · "+label} aria-controls={id} aria-expanded={open} onClick={()=>toggle(!open)}><CircleHelp size={17}/></button>
      <button type="button" className="ml-auto grid min-h-11 w-12 shrink-0 place-items-center rounded-xl disabled:opacity-60" aria-label={label}
        role="switch" aria-checked={checked} aria-describedby={id} disabled={pending} onClick={change}>
        <span className={"flex h-6 w-11 rounded-full p-0.5 motion-safe:transition-colors "+(checked?"bg-blue-600":"bg-muted-2")}>
          <span className={"size-5 rounded-full bg-white shadow-sm motion-safe:transition-transform "+(checked?"translate-x-5":"")}/>
        </span>
      </button>
    </div>
    <p className="mb-2 rounded-xl bg-blue-50 px-3 py-2 text-[13px] leading-relaxed text-blue-900" id={id} hidden={!open}>{help}</p>
  </div>;
}
