import { useEffect, useRef, useState } from "react";
import { Archive, Check, ChevronLeft, ChevronRight, PhoneOff, Pin, PinOff, Plus, SquareParking, StickyNote, Trash2 } from "lucide-react";
import { STICKER_COLORS, STICKER_COLOR_KEYS } from "@/components/StickerStack";
import { useStickers, useCreateSticker, useUnpinSticker, useRepinSticker, useDeleteSticker, type NoteSticker } from "@/lib/api/stickers";
import { confirmDialog, toast } from "@/lib/toast";
import { navigate } from "@/app/navigationStore";
import { useDashboardDrawer } from "@/pages/dashboard/DashboardDrawer";
import "./clientStickers.css";

const colorNames: Record<string,string> = {
  yellow:"Жёлтый", orange:"Оранжевый", pink:"Розовый",
  green:"Зелёный", blue:"Голубой", purple:"Сиреневый",
};
const date = new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",timeZone:"Europe/Moscow"});
const fullDate = new Intl.DateTimeFormat("ru-RU",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Moscow"});

function Sticker({note, onAction, busy}:{
  note:NoteSticker; onAction:(note:NoteSticker,remove?:boolean)=>void; busy:boolean;
}) {
  const drawer=useDashboardDrawer();
  const [expanded,setExpanded]=useState(false);
  const [long,setLong]=useState(false);
  const text=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    const el=text.current;
    if(!el||expanded)return;
    const measure=()=>setLong(el.scrollHeight>el.clientHeight+1);
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return ()=>observer.disconnect();
  },[expanded,note.text]);
  const source=note.sourceRentalId;
  const pinned=!note.dismissedAt;
  const label=pinned?"Открепить стикер":"Вернуть на доску";
  const color=note.kind==="contact"&&note.color==="yellow"?"orange":note.color;
  const Icon=note.kind==="contact"?PhoneOff:note.kind==="parking"?SquareParking:null;
  return <article className="cs-paper" data-color={color}>
    <div className="cs-actions">
      <button type="button" disabled={busy} onClick={()=>onAction(note)} aria-label={label} title={label}>
        {pinned?<PinOff size={16}/>:<Pin size={16}/>}
      </button>
      <button type="button" disabled={busy} onClick={()=>onAction(note,true)} aria-label="Удалить стикер" title="Удалить стикер"><Trash2 size={15}/></button>
    </div>
    <p ref={text} className={expanded?"":"cs-clamp"}>{Icon&&<Icon size={15}/>}{note.text}</p>
    {long&&<button type="button" className="cs-link" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?"Свернуть":"Читать полностью"}</button>}
    <footer>
      {source!=null&&<button type="button" className="cs-link" onClick={()=>drawer.inDrawer?drawer.openRentalChain(source):navigate({route:"rentals",rentalId:source})}>
        Аренда №{String(source).padStart(4,"0")} <ChevronRight size={13}/>
      </button>}
      <div><span>{note.createdByName||"Сотрудник"}</span><time dateTime={note.createdAt} title={fullDate.format(new Date(note.createdAt))}>{date.format(new Date(note.createdAt))}</time></div>
    </footer>
  </article>;
}

export function ClientStickerBoard({clientId}:{clientId:number}) {
  const {data:notes=[],isError,refetch}=useStickers("client",clientId,true);
  const create=useCreateSticker();
  const unpin=useUnpinSticker();
  const pin=useRepinSticker();
  const remove=useDeleteSticker();
  const [archive,setArchive]=useState(false);
  const [composing,setComposing]=useState(false);
  const [draft,setDraft]=useState("");
  const [color,setColor]=useState("yellow");
  const [pages,setPages]=useState({prev:false,next:false});
  const rail=useRef<HTMLDivElement>(null);
  const add=useRef<HTMLButtonElement>(null);
  const busy=unpin.isPending||pin.isPending||remove.isPending;
  const archived=notes.filter(s=>s.dismissedAt).length;
  const showArchive=archive&&archived>0;
  const visible=notes.filter(s=>!!s.dismissedAt===showArchive);
  useEffect(()=>{
    const el=rail.current;
    if(!el)return;
    const measure=()=>setPages({prev:el.scrollLeft>2,next:el.scrollLeft+el.clientWidth<el.scrollWidth-2});
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll",measure,{passive:true});
    measure();
    return ()=>{observer.disconnect();el.removeEventListener("scroll",measure)};
  },[visible.length,showArchive]);
  const move=(direction:number)=>{
    const el=rail.current;
    if(!el)return;
    const step=el.children[1]?.getBoundingClientRect().left;
    if(step!=null)el.scrollBy({left:direction*(step-el.children[0]!.getBoundingClientRect().left)});
  };
  const cancel=()=>{
    setDraft("");setColor("yellow");setComposing(false);
    add.current?.focus({preventScroll:true});
  };
  const save=()=>{
    if(!draft.trim()||create.isPending)return;
    create.mutate({entity:"client",entityId:clientId,text:draft.trim(),color,kind:"note"},{
      onSuccess:()=>{cancel();setArchive(false);rail.current?.scrollTo(0,0)},
      onError:()=>toast.error("Не удалось сохранить стикер. Текст остался в форме."),
    });
  };
  const action=async(note:NoteSticker,erase=false)=>{
    if(erase&&!await confirmDialog({title:"Удалить стикер?",message:note.text,confirmText:"Удалить",danger:true}))return;
    const operation=erase?remove:note.dismissedAt?pin:unpin;
    operation.mutate({id:note.id},{
      onSuccess:()=>{
        if(note.dismissedAt&&!erase){setArchive(false);rail.current?.scrollTo(0,0)}
        if(archived===1&&note.dismissedAt)setArchive(false);
        toast.success(erase?"Стикер удалён":note.dismissedAt?"Стикер снова на доске":"Стикер перемещён в снятые");
      },
      onError:()=>toast.error("Не удалось изменить стикер"),
    });
  };
  const arrows=pages.prev||pages.next;
  return <section className="cs-board" aria-label="Доска заметок">
    <header>
      <h3><StickyNote size={17}/>{showArchive?"Снятые":"Заметки"}{visible.length>0&&<span>{visible.length}</span>}</h3>
      {!!archived&&<button className="cs-archive" type="button" onClick={()=>{setArchive(!showArchive);rail.current?.scrollTo(0,0)}} aria-pressed={showArchive}>
        <Archive size={15}/>{showArchive?"На доску":"Снятые · "+archived}
      </button>}
      {arrows&&<div className="cs-arrows">
        <button type="button" disabled={!pages.prev} aria-label="Предыдущий стикер" onClick={()=>move(-1)}><ChevronLeft size={17}/></button>
        <button type="button" disabled={!pages.next} aria-label="Следующий стикер" onClick={()=>move(1)}><ChevronRight size={17}/></button>
      </div>}
      <button type="button" className="cs-add" ref={add} aria-label="Добавить стикер" aria-expanded={composing} onClick={()=>{setArchive(false);setComposing(true)}}><Plus size={16}/><span>Стикер</span></button>
    </header>
    {composing&&<div className={"cs-composer "+STICKER_COLORS[color]}>
      <textarea autoFocus aria-label="Текст стикера" rows={3} maxLength={2000} value={draft} disabled={create.isPending}
        placeholder="Что важно помнить о клиенте?" onChange={e=>setDraft(e.target.value)}
        onKeyDown={e=>{
          if(e.key==="Escape"){e.preventDefault();e.stopPropagation();cancel()}
          if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();save()}
        }}/>
      <div className="cs-controls">
        <div className="cs-palette" role="group" aria-label="Цвет стикера">
          {STICKER_COLOR_KEYS.map(c=><button type="button" key={c} title={colorNames[c]} aria-label={colorNames[c]} aria-pressed={c===color} disabled={create.isPending} onClick={()=>setColor(c)}>
            <span className={STICKER_COLORS[c]}>{c===color&&<Check size={15}/>}</span>
          </button>)}
        </div>
        <div className="cs-submit">
          <button type="button" onClick={cancel} disabled={create.isPending}>Отмена</button>
          <button type="button" onClick={save} disabled={!draft.trim()||create.isPending}>{create.isPending?"Сохраняем…":"Прикрепить"}</button>
        </div>
      </div>
    </div>}
    {isError&&<button type="button" className="cs-retry" onClick={()=>void refetch()}>Заметки не загрузились. Повторить</button>}
    <div ref={rail} className="cs-rail" data-count={visible.length}>
      {visible.map(note=><Sticker key={note.id} note={note} onAction={action} busy={busy}/>)}
    </div>
  </section>;
}