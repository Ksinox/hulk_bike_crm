import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

type Props={children:ReactNode;origin:HTMLElement|null;close:()=>void;archived:boolean};

// Система фокуса и Escape остаются нативными, визуально увеличивается сам лист.
export function ClientStickerFocus({children,origin,close,archived}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  const leaving=useRef(false);
  const frames=()=>{
    if(!origin?.isConnected||!ref.current||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const a=origin.getBoundingClientRect();
    const b=ref.current.getBoundingClientRect();
    if(!a.width||!b.width)return;
    const dx=a.left+a.width/2-b.left-b.width/2;
    const dy=a.top+a.height/2-b.top-b.height/2;
    const scale=Math.min(1,a.width/b.width,a.height/b.height);
    return [
      {transform:"translate("+dx+"px,"+dy+"px) rotate(-3deg) scale("+scale+")",opacity:.8},
      {transform:"translate(0,0) rotate(.6deg) scale(1.02)",opacity:1,offset:.81},
      {transform:"none",opacity:1},
    ];
  };
  useLayoutEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    const path=frames();
    if(path)dialog.animate(path,{duration:340,easing:"cubic-bezier(.16,.76,.32,1)"});
    return ()=>dialog.close();
  },[origin]);
  const dismiss=()=>{
    if(leaving.current)return;
    const sheet=ref.current;
    const path=frames();
    if(!sheet||!path){close();return}
    leaving.current=true;
    const animation=sheet.animate([path[2]!,path[0]!],{duration:190,easing:"ease-in",fill:"forwards"});
    animation.onfinish=()=>{leaving.current=false;close()};
  };
  return createPortal(<dialog ref={ref} className="cs-focus" aria-label={archived?"Откреплённая заметка":"Прикреплённая заметка"}
    onKeyDown={e=>{if(e.key==="Escape")e.stopPropagation()}}
    onCancel={e=>{e.preventDefault();dismiss()}}
    onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)dismiss()}}>
    <div className="cs-focus-inner">
      <button type="button" className="cs-close" aria-label="Закрыть" onClick={dismiss}><X size={20}/></button>
      {children}
    </div>
  </dialog>,document.body);
}
