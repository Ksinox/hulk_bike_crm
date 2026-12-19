import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export function ClientSheet({title,close,children,variant=""}:{
  title:string;close:()=>void;children:ReactNode;variant?:string;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    el.querySelector("textarea")?.focus();
    return ()=>el.close();
  },[]);
  return createPortal(<dialog ref={dialog} className={"cp-sheet "+variant} aria-label={title}
    onKeyDown={e=>{if(e.key==="Escape")e.stopPropagation()}}
    onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)close()}}>
    <div className="cp-sheet-body">
      <header><h3>{title}</h3><button type="button" aria-label="Закрыть" onClick={close}><X size={20}/></button></header>
      {children}
    </div>
  </dialog>,document.body);
}
