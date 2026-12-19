import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Archive, Check, ChevronRight, Eye, EyeOff, GripHorizontal, Move, Pin, PinOff, Plus, StickyNote, Trash2 } from "lucide-react";
import { STICKER_COLORS, STICKER_COLOR_KEYS } from "@/components/StickerStack";
import { useStickers, useCreateSticker, useUnpinSticker, useRepinSticker, useDeleteSticker, usePlaceSticker, type NoteSticker, type StickerPlacement } from "@/lib/api/stickers";
import { confirmDialog, toast } from "@/lib/toast";
import { navigate } from "@/app/navigationStore";
import { useDashboardDrawer } from "@/pages/dashboard/DashboardDrawer";
import { ClientSheet } from "./ClientSheet";
import { anchorAt, paperAt, readAnchors } from "./clientPin";
import "./clientStickers.css";

const colorNames:Record<string,string>={yellow:"Жёлтый",orange:"Оранжевый",pink:"Розовый",green:"Зелёный",blue:"Голубой",purple:"Сиреневый"};
const date=new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Moscow"});
const tone=(n:NoteSticker)=>n.kind==="contact"&&n.color==="yellow"?"orange":n.color;
type Location={note?:NoteSticker;position:StickerPlacement};
type Panel="list"|"archive"|"draft"|null;

function PinLayer({root,notes,edit,move,busy,locate,cancel,commit,color,draft}:{
  root:HTMLElement;notes:NoteSticker[];edit:(n:NoteSticker)=>void;move:(n:NoteSticker,p:StickerPlacement)=>void;busy:boolean;
  locate:Location|null;cancel:()=>void;commit:(p:StickerPlacement)=>void;
  color:string;draft:string;
}){
  const [areas,setAreas]=useState(()=>readAnchors(root));
  const [hover,setHover]=useState<{id:number;through:boolean}|null>(null);
  const [moving,setMoving]=useState<Location|null>(null);
  const stage=useRef<HTMLDivElement>(null);
  const handle=useRef<{id:number;x:number;y:number;drag:boolean}|null>(null);
  const size=areas.card.width<480?{width:105,height:78}:areas.card.width<620?{width:132,height:88}:{width:157,height:98};

  useLayoutEffect(()=>{
    const refresh=()=>setAreas(readAnchors(root));
    const observer=new ResizeObserver(refresh);
    observer.observe(root);
    for(const node of root.querySelectorAll(".cp-head,.cp-photo,.cp-history,.cp-summary,.cp-profile,.cp-funds"))observer.observe(node);
    refresh();
    return ()=>observer.disconnect();
  },[root]);
  const placing=!!locate;
  useLayoutEffect(()=>{
    if(placing)stage.current?.focus({preventScroll:true});
  },[placing]);
  useLayoutEffect(()=>{
    if(!placing)return;
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=="Escape")return;
      e.stopPropagation();
      e.preventDefault();
      if(!busy){setMoving(null);cancel()}
    };
    window.addEventListener("keydown",escape,true);
    return ()=>window.removeEventListener("keydown",escape,true);
  },[placing,busy,cancel]);
  useLayoutEffect(()=>{
    // Текст листка пропускает указатель. Захват и чтение всегда доступны за полоску скотча.
    const point=(e:globalThis.PointerEvent|FocusEvent)=>{
      if(!(e.target instanceof Element)||handle.current)return;
      const focus=e.type==="focusin";
      if(!focus&&(e as globalThis.PointerEvent).pointerType==="touch")return;
      const rect=e.target.getBoundingClientRect();
      const x=focus?rect.x+rect.width/2:(e as globalThis.PointerEvent).clientX;
      const y=focus?rect.y+rect.height/2:(e as globalThis.PointerEvent).clientY;
      const control=e.target.closest('button,a,input,textarea,select,summary,label,[role="button"]');
      const el=Array.from(root.querySelectorAll<HTMLElement>(".cs-floating")).reverse().find(node=>{
        const r=node.getBoundingClientRect();
        return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
      });
      const id=el?Number(el.dataset.pin):0;
      const through=!!control&&!control.closest(".cs-floating");
      setHover(old=>old?.id===id&&old.through===through?old:id?{id,through}:null);
    };
    const reset=()=>setHover(null);
    root.addEventListener("pointermove",point);
    root.addEventListener("focusin",point);
    root.addEventListener("pointerleave",reset);
    return ()=>{root.removeEventListener("pointermove",point);root.removeEventListener("focusin",point);root.removeEventListener("pointerleave",reset)};
  },[root]);

  const position=(e:PointerEvent|React.MouseEvent)=>{
    const box=root.getBoundingClientRect();
    return anchorAt(areas,{x:e.clientX-box.x-root.clientLeft,y:e.clientY-box.y-root.clientTop});
  };
  const drag=(note:NoteSticker,e:PointerEvent<HTMLButtonElement>)=>{
    const start=handle.current;
    if(!start||start.id!==e.pointerId)return;
    if(!start.drag&&Math.hypot(start.x-e.clientX,start.y-e.clientY)<5)return;
    start.drag=true;
    setHover(null);
    setMoving({note,position:position(e)});
  };
  const ghost=moving??locate;
  return <>
    {notes.map(note=>{
      if(!note.placement)return null;
      const pos=paperAt(areas,note.placement,size);
      const hot=hover?.id===note.id;
      const active=hot&&!hover.through;
      return <article key={note.id} data-pin={note.id} data-color={tone(note)}
        className="cs-floating" style={{...pos,...size,transformOrigin:(pos.left<60?"left":pos.left+size.width+60>areas.card.width?"right":"center")+" "+"top"}}
        data-look={ghost?.note?.id===note.id?"moving":hot&&hover.through?"through":active?"read":"idle"}>
        <button type="button" className="cs-grip" title="Открыть или перетащить" aria-label={"Открыть стикер "+note.text.slice(0,55)} disabled={busy}
          onPointerDown={e=>{
            if(!e.isPrimary||e.button!==0)return;
            e.currentTarget.setPointerCapture(e.pointerId);
            handle.current={id:e.pointerId,x:e.clientX,y:e.clientY,drag:false};
          }}
          onPointerMove={e=>drag(note,e)}
          onPointerCancel={()=>{handle.current=null;setMoving(null)}}
          onPointerUp={e=>{
            if(handle.current?.id!==e.pointerId)return;
            const moved=handle.current.drag;
            handle.current=null;setMoving(null);setHover(null);
            if(moved)move(note,position(e));else edit(note);
          }}
          onClick={e=>{if(e.detail===0)edit(note)}}><GripHorizontal size={17}/></button>
        <p>{note.text}</p>
      </article>;
    })}
    {ghost&&<div className="cs-floating cs-ghost" data-color={ghost.note?tone(ghost.note):color}
      style={{...paperAt(areas,ghost.position,size),...size}}><p>{ghost.note?.text||draft}</p></div>}
    {locate&&<>
      <div className="cs-stage" role="button" aria-label="Выберите место для стикера" tabIndex={0} ref={stage}
        onPointerMove={e=>{if(e.pointerType==="mouse")setMoving({note:locate.note,position:position(e)})}}
        onPointerLeave={()=>setMoving(null)}
        onClick={e=>{e.stopPropagation();if(!busy){setMoving(null);commit(position(e))}}}
        onKeyDown={e=>{
          if(busy)return;
          if(e.key==="Enter"||e.key===" "){e.preventDefault();setMoving(null);commit(ghost!.position);return}
          if(!e.key.startsWith("Arrow"))return;
          e.preventDefault();
          const pt=paperAt(areas,ghost!.position,size);
          const x=pt.left+size.width/2+(e.key==="ArrowLeft"?-14:e.key==="ArrowRight"?14:0);
          const y=pt.top+14+(e.key==="ArrowUp"?-14:e.key==="ArrowDown"?14:0);
          setMoving({note:locate.note,position:anchorAt(areas,{x,y})});
        }}/>
      {createPortal(<div className="cs-guide" role="status">{busy?"Прикрепляем…":"Нажмите в нужном месте карточки"}
        <button type="button" disabled={busy} onClick={()=>{setMoving(null);cancel()}}>Отмена</button></div>,document.body)}
    </>}
  </>;
}

export function ClientStickerBoard({clientId}:{clientId:number}) {
  const {data:notes=[],isError,refetch}=useStickers("client",clientId,true);
  const create=useCreateSticker(),place=usePlaceSticker(),unpin=useUnpinSticker(),pin=useRepinSticker(),remove=useDeleteSticker();
  const drawer=useDashboardDrawer();
  const [root,setRoot]=useState<HTMLElement|null>(null);
  const launcher=useRef<HTMLDivElement>(null);
  const [panel,setPanel]=useState<Panel>(null);
  const [locate,setLocate]=useState<Location|null>(null);
  const [first,setFirst]=useState<number>();
  const [hidden,setHidden]=useState(false);
  const [draft,setDraft]=useState("");
  const [color,setColor]=useState("yellow");
  const busy=create.isPending||place.isPending||unpin.isPending||pin.isPending||remove.isPending;
  const active=notes.filter(n=>!n.dismissedAt),archived=notes.filter(n=>n.dismissedAt);
  const floating=active.filter(n=>n.placement);
  const list=panel==="archive"?archived:active;
  const ordered=[...list.filter(n=>n.id===first),...list.filter(n=>n.id!==first)];
  useLayoutEffect(()=>setRoot(launcher.current?.closest<HTMLElement>(".cp-grid")??null),[]);
  const close=()=>{if(!busy)setPanel(null)};
  const open=(note?:NoteSticker)=>{setFirst(note?.id);setPanel("list")};
  const success=()=>{
    setDraft("");setColor("yellow");setHidden(false);setLocate(null);setPanel(null);
    toast.success("Стикер прикреплён");
  };
  const fail=()=>toast.error("Не удалось сохранить стикер. Попробуйте ещё раз.");
  const save=(placement?:StickerPlacement)=>{
    if(!draft.trim()||busy)return;
    create.mutate({entity:"client",entityId:clientId,text:draft.trim(),color,kind:"note",placement},{onSuccess:success,
      onError:()=>{setLocate(null);setPanel("draft");fail()}});
  };
  const move=(note:NoteSticker,placement:StickerPlacement|null)=>{
    if(busy)return;
    place.mutate({id:note.id,clientId,placement},{onSuccess:()=>{
      setLocate(null);setHidden(false);setPanel(null);toast.success(placement?"Стикер перемещён":"Стикер в списке заметок");
    },onError:()=>{setLocate(null);fail()}});
  };
  const pick=(note?:NoteSticker)=>{
    setPanel(null);setHidden(false);
    setLocate({note,position:note?.placement??{anchor:"profile",x:0.6,y:0.6}});
    root?.querySelector(".cp-head")?.scrollIntoView({block:"nearest"});
  };
  const change=async(note:NoteSticker,erase=false)=>{
    if(busy)return;
    if(erase){
      setPanel(null);
      if(!await confirmDialog({title:"Удалить стикер?",message:note.text,confirmText:"Удалить",danger:true})){
        setPanel(note.dismissedAt?"archive":"list");return;
      }
    }
    const op=erase?remove:note.dismissedAt?pin:unpin;
    op.mutate({id:note.id},{onSuccess:()=>{
      if(note.dismissedAt&&!erase){setPanel("list");setHidden(false)}
      toast.success(erase?"Стикер удалён":note.dismissedAt?"Стикер возвращён":"Стикер снят");
    },onError:fail});
  };
  return <>
    <div className="cs-launch" ref={launcher}>
      <button type="button" onClick={()=>open()} aria-label="Заметки" title="Все заметки">
        <StickyNote size={16}/>Заметки{active.length>0&&<b>{active.length}</b>}
      </button>
      <button type="button" onClick={()=>setPanel("draft")} aria-label="Добавить стикер" title="Добавить стикер"><Plus size={17}/></button>
      {!!floating.length&&<button type="button" aria-label={hidden?"Показать стикеры":"Скрыть стикеры"} title={hidden?"Показать стикеры":"Скрыть стикеры"}
        onClick={()=>setHidden(!hidden)}>{hidden?<EyeOff size={16}/>:<Eye size={16}/>}</button>}
    </div>
    {root&&(!hidden&&floating.length>0||locate)&&<PinLayer root={root} notes={floating} busy={busy} edit={open} move={move}
      locate={locate} cancel={()=>{setPanel(locate?.note?"list":"draft");setLocate(null)}}
      commit={pos=>locate?.note?move(locate.note,pos):save(pos)} draft={draft} color={color}/>}
    {panel==="draft"&&<ClientSheet title="Новый стикер" variant="cs-compose" close={close}>
      <div className="cs-paper cs-write" data-color={color}>
        <textarea autoFocus aria-label="Текст стикера" maxLength={2000} rows={5} placeholder="Что важно помнить о клиенте?" value={draft}
          disabled={busy} onChange={e=>setDraft(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)&&draft.trim()){e.preventDefault();pick()}}}/>
        <div className="cs-palette" role="group" aria-label="Цвет стикера">
          {STICKER_COLOR_KEYS.map(c=><button type="button" key={c} title={colorNames[c]} aria-label={colorNames[c]} aria-pressed={c===color} disabled={busy}
            onClick={()=>setColor(c)}><span className={STICKER_COLORS[c]}>{c===color&&<Check size={15}/>}</span></button>)}
        </div>
      </div>
      <div className="cs-submit">
        <button type="button" onClick={()=>save()} disabled={!draft.trim()||busy}>В список</button>
        <button type="button" className="cs-primary" onClick={()=>pick()} disabled={!draft.trim()||busy}><Pin size={16}/>Выбрать место</button>
      </div>
    </ClientSheet>}
    {(panel==="list"||panel==="archive")&&<ClientSheet title={panel==="list"?"Заметки":"Снятые стикеры"} variant="cs-list" close={close}>
      <div className="cs-submit">
        <button type="button" onClick={()=>setPanel(panel==="list"?"archive":"list")}><Archive size={16}/>{panel==="list"?"Снятые · "+archived.length:"К заметкам"}</button>
        <button type="button" className="cs-primary" onClick={()=>setPanel("draft")}><Plus size={16}/>Стикер</button>
      </div>
      {isError?<button type="button" onClick={()=>void refetch()}>Загрузить ещё раз</button>:!list.length&&<p>{panel==="list"?"Нет прикреплённых заметок":"Нет снятых стикеров"}</p>}
      {ordered.map(n=><article key={n.id} data-id={n.id} className="cs-paper" data-color={tone(n)}>
        <p>{n.text}</p>
        {n.sourceRentalId!=null&&<button type="button" className="cs-link" onClick={()=>{
          close();if(drawer.inDrawer)drawer.openRentalChain(n.sourceRentalId!);else navigate({route:"rentals",rentalId:n.sourceRentalId!});
        }}>Аренда №{String(n.sourceRentalId).padStart(4,"0")} <ChevronRight size={14}/></button>}
        <small>{n.createdByName||"Сотрудник"} · {date.format(new Date(n.createdAt))}</small>
        <footer>
          {!n.dismissedAt&&<button type="button" disabled={busy} onClick={()=>pick(n)}><Move size={15}/>{n.placement?"Переместить":"Приклеить"}</button>}
          {n.placement&&!n.dismissedAt&&<button type="button" title="Вернуть в список" aria-label="Вернуть в список" disabled={busy} onClick={()=>move(n,null)}><StickyNote size={16}/></button>}
          <button type="button" disabled={busy} onClick={()=>change(n)}>{n.dismissedAt?<><Pin size={15}/>Вернуть</>:<><PinOff size={15}/>Снять</>}</button>
          <button type="button" disabled={busy} aria-label="Удалить стикер" title="Удалить стикер" onClick={()=>change(n,true)}><Trash2 size={16}/></button>
        </footer>
      </article>)}
    </ClientSheet>}
  </>;
}
