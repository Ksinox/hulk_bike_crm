import { createContext, useContext, type ReactNode, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Eye, EyeOff, GripHorizontal, Move, Pin, PinOff, Plus, StickyNote, Trash2 } from "lucide-react";
import { StickerStack, STICKER_COLORS, STICKER_COLOR_KEYS } from "@/components/StickerStack";
import { useStickers, useCreateSticker, useUnpinSticker, useRepinSticker, useDeleteSticker, usePlaceSticker, type NoteSticker, type StickerPlacement } from "@/lib/api/stickers";
import { confirmDialog, toast } from "@/lib/toast";
import { navigate } from "@/app/navigationStore";
import { useDashboardDrawer } from "@/pages/dashboard/DashboardDrawer";
import { ClientStickerFocus } from "./ClientStickerFocus";
import { ClientSheet } from "./ClientSheet";
import { anchorAt, paperAt, readAnchors } from "./clientPin";
import "./clientStickers.css";

const colorNames:Record<string,string>={yellow:"Жёлтый",orange:"Оранжевый",pink:"Розовый",green:"Зелёный",blue:"Голубой",purple:"Сиреневый"};
const date=new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Moscow"});
const tone=(n:NoteSticker)=>n.kind==="contact"&&n.color==="yellow"?"orange":n.color;
type Location={note?:NoteSticker;position:StickerPlacement};
type Board={
  bind:(el:HTMLElement|null)=>void;
  launch:ReactNode;
  shelf:ReactNode;
  history:ReactNode;
  count:number;
};
const BoardContext=createContext<Board|null>(null);

export function useClientBoard(){
  const board=useContext(BoardContext);
  if(!board)throw new Error("Нет контекста карточки клиента");
  return board;
}

export function ClientStickerLauncher(){
  return useClientBoard().launch;
}

// В открытой паре «аренда + клиент» край доски остаётся у аренды.
// На узком экране та же стопка переходит в горизонтальную ленту.
function StickerShelf({root, notes, open}:{
  root:HTMLElement;notes:NoteSticker[];open:(note:NoteSticker,el:HTMLElement)=>void;
}) {
  const [dock,setDock]=useState<{left:number;top:number;maxHeight:number}|null>(null);
  useLayoutEffect(()=>{
    const rail=root.closest("[data-rentals-rail]");
    const panel=rail?.querySelector<HTMLElement>("[data-rental-panel]");
    const viewport=root.closest(".cp-drawer,.cp-mobile");
    let frame=0;
    const sync=()=>{
      const rental=panel?.getBoundingClientRect();
      const bounds=viewport?.getBoundingClientRect() ?? root.getBoundingClientRect();
      const side=rental && panel?.parentElement?.clientWidth ? rental : bounds;
      const left=Math.round(side.left)-180;
      const top=Math.max(16,Math.round(side.top)+(side===rental?76:24));
      const maxHeight=Math.floor(Math.min(side.bottom,innerHeight)-top-12);
      const margin=rail?.getBoundingClientRect().left ?? 64;
      if (left<margin+12 || maxHeight<128 || bounds.width===0 || bounds.left>=innerWidth || root.closest(".cp-mobile")){
        setDock(null);
      }else{
        setDock(prev=>prev?.top===top&&prev.left===left&&prev.maxHeight===maxHeight?prev:{left,top,maxHeight});
      }
    };
    const request=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(sync)};
    const observer=new ResizeObserver(request);
    for(const node of [root,viewport,rail,panel?.parentElement]) if(node)observer.observe(node);
    sync();
    document.addEventListener("scroll",request,true);
    document.addEventListener("animationend",request,true);
    window.addEventListener("resize",request);
    return ()=>{
      cancelAnimationFrame(frame);observer.disconnect();
      document.removeEventListener("scroll",request,true);
      document.removeEventListener("animationend",request,true);
      window.removeEventListener("resize",request);
    };
  },[root]);
  const stack=<StickerStack stickers={notes} onOpen={open}/>;
  return dock ? createPortal(<div className="cs-dock" style={dock}>{stack}</div>,document.body)
    : <div className="cs-shelf">{stack}</div>;
}

function PinLayer({root,notes,edit,move,busy,locate,cancel,commit,color,draft}:{
  root:HTMLElement;notes:NoteSticker[];edit:(n:NoteSticker,el:HTMLElement)=>void;move:(n:NoteSticker,p:StickerPlacement)=>void;busy:boolean;
  locate:Location|null;cancel:()=>void;commit:(p:StickerPlacement)=>void;
  color:string;draft:string;
}){
  const [areas,setAreas]=useState(()=>readAnchors(root));
  const [hover,setHover]=useState<{id:number;through:boolean}|null>(null);
  // Перетаскивание и выбор места по клику имеют разное время жизни.
  const [dragging,setDragging]=useState<Location|null>(null);
  const [cursor,setCursor]=useState<StickerPlacement|null>(null);
  const submitted=useRef(false);
  const stage=useRef<HTMLDivElement>(null);
  const surface=useRef<HTMLDivElement>(null);
  const [landing,setLanding]=useState<Location|null>(null);
  useLayoutEffect(()=>{if(!busy)setLanding(null)},[busy]);
  const didDrag=useRef(false);
  const handle=useRef<{id:number;x:number;y:number;drag:boolean}|null>(null);
  const size={width:areas.card.width<480?164:200};
  const stamp=(n:NoteSticker)=><small><span>{n.createdByName||"Сотрудник"}</span><time dateTime={n.createdAt}>{date.format(new Date(n.createdAt))}</time></small>;

  useLayoutEffect(()=>{
    const refresh=()=>setAreas(readAnchors(root));
    const observer=new ResizeObserver(refresh);
    observer.observe(root);
    for(const node of root.querySelectorAll(".cp-head,.cp-photo,.cp-history,.cp-summary,.cp-profile,.cp-funds"))observer.observe(node);
    refresh();
    return ()=>observer.disconnect();
  },[root]);
  // Слой вне overflow-контейнера позволяет бумаге заходить на соседнюю колонку.
  useLayoutEffect(()=>{
    const layer=surface.current!;
    const scroller=root.closest(".cp-drawer,.cp-mobile");
    let frame=0;
    const sync=()=>{
      const box=root.getBoundingClientRect();
      const bounds=scroller?.getBoundingClientRect();
      const top=box.top+root.clientTop;
      const left=box.left+root.clientLeft;
      const cutTop=bounds&&top<bounds.top?bounds.top-top:0;
      const cutBottom=bounds&&box.bottom>bounds.bottom?box.bottom-bounds.bottom:0;
      Object.assign(layer.style,{
        transform:"translate3d("+left+"px,"+top+"px,0)",
        width:root.clientWidth+"px",height:root.clientHeight+"px",
        visibility:box.width>0&&box.bottom>0&&box.top<innerHeight?"visible":"hidden",
        clipPath:"inset("+(cutTop||-100)+"px -95px "+(cutBottom||-125)+"px -95px)",
      });
    };
    const request=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(sync)};
    const observer=new ResizeObserver(request);
    observer.observe(root);
    for(let node=root.parentElement;node&&node!==document.body;node=node.parentElement)observer.observe(node);
    sync();
    document.addEventListener("animationend",request,true);
    document.addEventListener("scroll",request,true);
    window.addEventListener("resize",request);
    return ()=>{
      cancelAnimationFrame(frame);observer.disconnect();
      document.removeEventListener("animationend",request,true);
      document.removeEventListener("scroll",request,true);
      window.removeEventListener("resize",request);
    };
  },[root]);
  const placing=!!locate;
  useLayoutEffect(()=>{
    submitted.current=false;
    setCursor(null);
    if(placing)stage.current?.focus({preventScroll:true});
  },[placing]);
  const attach=(target:StickerPlacement)=>{
    // isPending обновляется на следующем рендере. Повторный клик может прийти раньше.
    if(!locate||busy||submitted.current)return;
    submitted.current=true;
    setCursor(target);
    commit(target);
  };
  useLayoutEffect(()=>{
    if(!placing)return;
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=="Escape")return;
      e.stopPropagation();
      e.preventDefault();
      if(!busy&&!submitted.current)cancel();
    };
    window.addEventListener("keydown",escape,true);
    return ()=>window.removeEventListener("keydown",escape,true);
  },[placing,busy,cancel]);
  useLayoutEffect(()=>{
    // Если под листком кнопка, пропускаем указатель к ней. Скотч остаётся доступным.
    const point=(e:globalThis.PointerEvent|FocusEvent)=>{
      if(!(e.target instanceof Element)||handle.current)return;
      const focus=e.type==="focusin";
      if(!focus&&(e as globalThis.PointerEvent).pointerType==="touch")return;
      const rect=e.target.getBoundingClientRect();
      const x=focus?rect.x+rect.width/2:(e as globalThis.PointerEvent).clientX;
      const y=focus?rect.y+rect.height/2:(e as globalThis.PointerEvent).clientY;
      const grip=e.target.closest(".cs-grip");
      const el=Array.from(surface.current!.querySelectorAll<HTMLElement>("[data-pin]")).reverse().find(node=>{
        const r=node.getBoundingClientRect();
        return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
      });
      const control=!el||grip?null:document.elementsFromPoint(x,y).find(node=>
        !node.closest(".cs-floating,.cp-photo")&&node.closest('button,a,input,textarea,select,summary,label,[role="button"]'));
      const id=el?Number(el.dataset.pin):0;
      const through=!!control&&!control.closest(".cs-floating");
      setHover(old=>old?.id===id&&old.through===through?old:id?{id,through}:null);
    };
    const reset=()=>setHover(null);
    document.addEventListener("pointermove",point);
    document.addEventListener("focusin",point);
    document.documentElement.addEventListener("pointerleave",reset);
    return ()=>{
      document.removeEventListener("pointermove",point);
      document.removeEventListener("focusin",point);
      document.documentElement.removeEventListener("pointerleave",reset);
    };
  },[root]);

  const position=(e:PointerEvent|React.MouseEvent)=>{
    const box=root.getBoundingClientRect();
    return anchorAt(areas,{x:Math.max(33,Math.min(areas.card.width-33,e.clientX-box.x-root.clientLeft)),
      y:Math.max(18,Math.min(areas.card.height-26,e.clientY-box.y-root.clientTop))});
  };
  const drag=(note:NoteSticker,e:PointerEvent<HTMLElement>)=>{
    const start=handle.current;
    if(!start||start.id!==e.pointerId)return;
    if(!start.drag&&Math.hypot(start.x-e.clientX,start.y-e.clientY)<5)return;
    start.drag=true;
    didDrag.current=true;
    setHover(null);
    setDragging({note,position:position(e)});
  };
  const cancelDrag=(e:PointerEvent<HTMLElement>)=>{
    if(handle.current?.id!==e.pointerId)return;
    handle.current=null;
    setDragging(null);
    setHover(null);
  };
  const ghost=locate?{note:locate.note,position:cursor??locate.position}:dragging;
  return <>
    {createPortal(<div className="cs-surface" ref={surface} data-mobile={!!root.closest(".cp-mobile")} data-placing={placing}>
    {notes.map(note=>{
      if(!note.placement)return null;
      const placement=landing?.note?.id===note.id?landing.position:note.placement;
      const pos=paperAt(areas,placement,size);
      const hot=hover?.id===note.id;
      const active=hot&&!hover.through;
      return <article key={note.id+"-"+placement.anchor+"-"+placement.x+"-"+placement.y} data-pin={note.id} data-color={tone(note)}
        className="cs-floating" style={{...pos,...size,transformOrigin:(pos.left<60?"left":pos.left+size.width+60>areas.card.width?"right":"center")+" "+"top"}}
        data-look={ghost?.note?.id===note.id?"moving":hot&&hover.through?"through":active?"read":"idle"}
          onPointerDown={e=>{
            if(!e.isPrimary||e.button!==0||busy||ghost)return;
            didDrag.current=false;
            e.currentTarget.setPointerCapture(e.pointerId);
            handle.current={id:e.pointerId,x:e.clientX,y:e.clientY,drag:false};
          }}
          onPointerMove={e=>drag(note,e)}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
          onPointerUp={e=>{
            if(handle.current?.id!==e.pointerId)return;
            const moved=handle.current.drag;
            cancelDrag(e);
            if(moved){
              const target=position(e);
              setLanding({note,position:target});move(note,target);
            }
          }}
          onClick={e=>{if(!busy&&!landing&&!ghost&&(e.detail===0||(!didDrag.current&&e.detail===1)))edit(note,e.currentTarget)}}>
        <button type="button" className="cs-grip" title="Открыть или перетащить" aria-label={"Открыть стикер "+note.text.slice(0,55)} disabled={busy}>
          <GripHorizontal size={17}/></button>
        <p>{note.text}</p>{stamp(note)}
      </article>;
    })}
    {ghost&&<div className="cs-floating cs-ghost" data-color={ghost.note?tone(ghost.note):color}
      style={{...paperAt(areas,ghost.position,size),...size}}><p>{ghost.note?.text||draft}</p>{ghost.note&&stamp(ghost.note)}</div>}
    </div>,document.body)}
    {locate&&<>
      <div className="cs-stage" role="button" aria-label="Выберите место для стикера" tabIndex={0} ref={stage}
        onPointerMove={e=>{if(e.pointerType==="mouse"&&!submitted.current)setCursor(position(e))}}
        onPointerLeave={()=>{if(!submitted.current)setCursor(null)}}
        onClick={e=>{e.stopPropagation();attach(position(e))}}
        onKeyDown={e=>{
          if(busy||submitted.current)return;
          if(e.key==="Enter"||e.key===" "){e.preventDefault();attach(cursor??locate.position);return}
          if(!e.key.startsWith("Arrow"))return;
          e.preventDefault();
          const pt=paperAt(areas,cursor??locate.position,size);
          const x=pt.left+size.width/2+(e.key==="ArrowLeft"?-14:e.key==="ArrowRight"?14:0);
          const y=pt.top+8+(e.key==="ArrowUp"?-14:e.key==="ArrowDown"?14:0);
          setCursor(anchorAt(areas,{x,y}));
        }}/>
      {createPortal(<div className="cs-guide" role="status">{busy?"Прикрепляем…":"Нажмите в нужном месте карточки"}
        <button type="button" disabled={busy} onClick={()=>{if(!submitted.current)cancel()}}>Отмена</button></div>,document.body)}
    </>}
  </>;
}

export function ClientStickerBoard({clientId,children}:{clientId:number;children:ReactNode}) {
  const {data:notes=[],isError,isLoading,refetch}=useStickers("client",clientId,true);
  const create=useCreateSticker(),place=usePlaceSticker(),unpin=useUnpinSticker(),pin=useRepinSticker(),remove=useDeleteSticker();
  const drawer=useDashboardDrawer();
  const [root,setRoot]=useState<HTMLElement|null>(null);
  const [panel,setPanel]=useState<"draft"|number|null>(null);
  const [locate,setLocate]=useState<Location|null>(null);
  const [archiveChoice,setArchive]=useState<boolean>();
  const [hidden,setHidden]=useState(false);
  const [draft,setDraft]=useState("");
  const [color,setColor]=useState("yellow");
  const busy=create.isPending||place.isPending||unpin.isPending||pin.isPending||remove.isPending;
  const active=notes.filter(n=>!n.dismissedAt);
  const archived=notes.filter(n=>n.dismissedAt).sort((a,b)=>b.dismissedAt!.localeCompare(a.dismissedAt!));
  const floating=active.filter(n=>n.placement);
  const automatic=active.filter(n=>!n.placement&&n.id!==locate?.note?.id);
  const archive=archiveChoice??(!active.length&&archived.length>0);
  const list=archive?archived:active;
  const detail=notes.find(n=>n.id===panel);
  const close=()=>{if(!busy)setPanel(null)};
  const origin=useRef<HTMLElement|null>(null);
  const open=(note:NoteSticker,el:HTMLElement)=>{origin.current=el;setPanel(note.id)};
  const success=()=>{
    setDraft("");setArchive(false);setColor("yellow");setHidden(false);setLocate(null);setPanel(null);
    toast.success("Стикер прикреплён");
  };
  const fail=()=>toast.error("Не удалось сохранить стикер. Попробуйте ещё раз.");
  const submitting=useRef(false);
  const save=(placement?:StickerPlacement)=>{
    if(!draft.trim()||busy||submitting.current)return;
    submitting.current=true;
    create.mutate({entity:"client",entityId:clientId,text:draft.trim(),color,kind:"note",placement},{onSuccess:success,
      onError:()=>{setLocate(null);setPanel("draft");fail()},
      onSettled:()=>{submitting.current=false}});
  };
  const move=(note:NoteSticker,placement:StickerPlacement|null)=>{
    if(busy)return;
    place.mutate({id:note.id,clientId,placement},{onSuccess:()=>{
      setLocate(null);setHidden(false);setPanel(null);
    },onError:()=>{setLocate(null);fail()}});
  };
  const pick=(note?:NoteSticker)=>{
    setPanel(null);setHidden(false);
    setLocate({note,position:note?.placement??{anchor:"profile",x:0.6,y:0.6}});
    root?.querySelector(".cp-head")?.scrollIntoView({block:"nearest"});
  };
  const change=async(note:NoteSticker,erase=false)=>{
    if(busy)return;
    const previous=panel;
    setPanel(null);
    if(erase&&!await confirmDialog({title:"Удалить стикер?",message:note.text,confirmText:"Удалить",danger:true})){
      setPanel(previous);return;
    }
    const op=erase?remove:note.dismissedAt?pin:unpin;
    op.mutate({id:note.id},{onSuccess:()=>{
      if(note.dismissedAt&&!erase){setHidden(false);setArchive(false)}
      if(!note.dismissedAt&&!erase&&active.length===1)setArchive(true);
      toast.success(erase?"Стикер удалён":note.dismissedAt?"Заметка прикреплена":"Заметка откреплена");
    },onError:fail});
  };
  const entry=(n:NoteSticker)=><article key={n.id} data-id={n.id} className="cs-paper" data-color={tone(n)}>
    <p tabIndex={0}>{n.text}</p>
    <div className="cs-by">
      <small>{n.createdByName||"Сотрудник"} · {date.format(new Date(n.createdAt))}</small>
      {n.sourceRentalId!=null&&<button type="button" className="cs-link" onClick={()=>{
        close();if(drawer.inDrawer)drawer.openRentalChain(n.sourceRentalId!);else navigate({route:"rentals",rentalId:n.sourceRentalId!});
      }}>Аренда №{String(n.sourceRentalId).padStart(4,"0")} <ChevronRight size={14}/></button>}
    </div>
    {n.dismissedAt&&<small>Откреплено {date.format(new Date(n.dismissedAt))}{n.dismissedByName&&" · "+n.dismissedByName}</small>}
    <footer>
      {!n.dismissedAt&&<button type="button" disabled={busy} onClick={()=>pick(n)}><Move size={15}/>{n.placement?"Переместить":"Выбрать место"}</button>}
      {!n.dismissedAt&&n.placement&&<button type="button" disabled={busy} onClick={()=>move(n,null)}>В стопку</button>}
      <button type="button" disabled={busy} onClick={()=>change(n)}>{n.dismissedAt?<><Pin size={15}/>Прикрепить</>:<><PinOff size={15}/>Открепить</>}</button>
      <button type="button" disabled={busy} aria-label="Удалить стикер" title="Удалить стикер" onClick={()=>change(n,true)}><Trash2 size={16}/></button>
    </footer>
  </article>;
  const launch=<div className="cs-launch">
    <button type="button" onClick={()=>setPanel("draft")} aria-label="Добавить стикер" title="Добавить стикер"><StickyNote size={16}/>Стикер<Plus size={15}/></button>
    {!!active.length&&<button type="button" aria-label={hidden?"Показать стикеры":"Скрыть стикеры"} title={hidden?"Показать стикеры":"Скрыть стикеры"}
      onClick={()=>setHidden(!hidden)}>{hidden?<EyeOff size={17}/>:<Eye size={17}/>}</button>}
  </div>;
  const preview=(note:NoteSticker)=>{
    const created=new Date(note.createdAt);
    const by=note.createdByName||"Сотрудник";
    return <article key={note.id} data-id={note.id} className="cs-paper cs-tile" data-color={tone(note)}>
      <button type="button" className="cs-preview" aria-haspopup="dialog" onClick={e=>open(note,e.currentTarget)}
        aria-label={"Открыть заметку: "+note.text}>
        <span className="cs-message"><span className="cs-abstract">{note.text}</span>
        {note.sourceRentalId!=null&&<span className="cs-origin">Аренда №{String(note.sourceRentalId).padStart(4,"0")}</span>}
        </span>
        <span className="cs-stamp" title={by+" · "+date.format(created)}>
          <span>{by}</span><time dateTime={note.createdAt}>{date.format(created)}</time><ChevronRight size={14}/>
        </span>
      </button>
    </article>;
  };
  const history=<div className="cs-history">
    <div className="cs-filter" role="group" aria-label="Статус заметки">
      <button type="button" aria-pressed={!archive} onClick={()=>setArchive(false)}>Прикреплённые <span>{active.length}</span></button>
      <button type="button" aria-pressed={archive} onClick={()=>setArchive(true)}>Откреплённые <span>{archived.length}</span></button>
    </div>
    {isError?<button type="button" onClick={()=>void refetch()}>Загрузить ещё раз</button>:
      isLoading?<p role="status">Загружаем заметки…</p>:
      !list.length?<p>{archive?"Нет откреплённых заметок":"Нет прикреплённых заметок"}</p>:
      <div className="cs-entries">{list.map(preview)}</div>}
  </div>;
  const shelf=root&&!hidden&&automatic.length>0&&!locate
    ? <StickerShelf root={root} notes={automatic} open={open}/> : null;
  return <BoardContext.Provider value={{bind:setRoot,launch,shelf,history,count:notes.length}}>
    {children}
    {root&&(!hidden&&floating.length>0||locate)&&createPortal(<PinLayer root={root} notes={floating} busy={busy} edit={open} move={move}
      locate={locate} cancel={()=>{setPanel(locate?.note?.id??"draft");setLocate(null)}}
      commit={pos=>locate?.note?move(locate.note,pos):save(pos)} draft={draft} color={color}/>,root)}
    {detail&&<ClientStickerFocus origin={origin.current} archived={!!detail.dismissedAt} close={close}>{entry(detail)}</ClientStickerFocus>}
    {panel==="draft"&&<ClientSheet title="Новый стикер" variant="cs-compose" close={close}>
      <div className="cs-paper cs-write" data-color={color}>
        <textarea autoFocus aria-label="Текст стикера" maxLength={2000} rows={5} placeholder="Что важно помнить о клиенте?" value={draft}
          disabled={busy} onChange={e=>setDraft(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)&&draft.trim()){e.preventDefault();save()}}}/>
        <div className="cs-palette" role="group" aria-label="Цвет стикера">
          {STICKER_COLOR_KEYS.map(c=><button type="button" key={c} title={colorNames[c]} aria-label={colorNames[c]} aria-pressed={c===color} disabled={busy}
            onClick={()=>setColor(c)}><span className={STICKER_COLORS[c]}>{c===color&&<Check size={15}/>}</span></button>)}
        </div>
      </div>
      <div className="cs-submit">
        <button type="button" className="cs-pick" onClick={()=>pick()} disabled={!draft.trim()||busy}><Move size={16}/>Выбрать место</button>
        <button type="button" className="cs-primary" onClick={()=>save()} disabled={!draft.trim()||busy}><Pin size={16}/>Прикрепить</button>
      </div>
    </ClientSheet>}
  </BoardContext.Provider>;
}
