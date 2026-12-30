import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {useMe} from "@/lib/api/auth";
import {api} from "@/lib/api";
import {toast} from "@/lib/toast";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Play, RotateCcw, ArrowLeft, ChevronLeft, ChevronRight, CircleHelp, Maximize2, Search, X } from "lucide-react";
import { currentProgressItems as items, type ProgressItem, type StoryImage } from "@/data/progress";
import { ViewedFilter } from "./ViewedFilter";
import { useProgressSeen, type ViewFilter } from "./useProgressSeen";
import { demos } from "./demos";
import { Lightbox, shotSrc } from "./ProgressImage";
import { DemoLoop } from "./DemoLoop";
import "./development.css";

const compactSize = "(max-width: 979px)";
const findText = (s: string) => s.toLowerCase().replaceAll("ё", "е").trim();
function match(it: ProgressItem, query: string) {
  const demo = demos[it.id];
  if (/^№?\d+$/.test(query)) return it.num === query.replace("№", "");
  if (/^тз\s*\d+$/.test(query)) return demo?.requests.includes(Number(query.replace(/\D/g, "")));
  return findText([it.title, demo?.area, it.quote, demo?.variants.map(v => v.label).join(" ")].join(" ")).includes(query);
}

export function DevelopmentStudio({ period, status }: { period: string; status: (item: ProgressItem) => string }) {
  const uid=useMe().data?.id;
  const queryKey=["task-checks",uid];
  const qc=useQueryClient();
  const checks=useQuery({queryKey,enabled:!!uid,queryFn:()=>api.get<Record<string,string>>("/api/users/me/checks")});
  const verified=(t:ProgressItem)=>checks.data?.[t.id]===(t.updatedAt??"1");
  const check=useMutation({
    mutationFn:(t:ProgressItem)=>api.put("/api/users/me/checks",{id:t.id,version:t.updatedAt??"1",checked:!verified(t)}),
    onSuccess:()=>qc.invalidateQueries({queryKey}),
    onError:()=>toast.error("Отметка не сохранилась. Повторите попытку."),
  });
  const control=(t:ProgressItem)=> <label className="relative flex min-h-11 min-w-11 cursor-pointer items-center justify-center" title={verified(t)?"Снять отметку":"Отметить как проверенную"}>
    <input type="checkbox" className="peer sr-only" aria-label={"Проверено · "+t.title}
      disabled={!checks.data||check.isPending} checked={verified(t)} onChange={()=>check.mutate(t)}/>
    <span aria-hidden className="grid size-[22px] place-items-center rounded-[7px] border-[1.5px] border-slate-400 text-transparent transition-colors peer-checked:border-blue-600 peer-checked:bg-blue-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400 peer-focus-visible:ring-offset-2">
      <Check size={16} strokeWidth={3}/>
    </span>
  </label>;
  const { isFresh, markSeen,markMany } = useProgressSeen();
  const [filter,setFilter]=useState<ViewFilter>("all");
  const fresh=items.filter(it=>isFresh(it.id,it.updatedAt)).length;
  const [query, setQuery] = useState("");
  const [compact, setCompact] = useState(() => matchMedia(compactSize).matches);
  const [show, setShow] = useState(!compact);
  const [replay, restart] = useState(0);
  const [zoom, setZoom] = useState<StoryImage | null>(null);
  const [details, setDetails] = useState(false);
  const [current, setCurrent] = useState<string | undefined>(compact ? undefined : items[0]?.id);
  const [variants, setVariants] = useState<Record<string, number>>({});
  const modal = useRef<HTMLDialogElement>(null);
  const info = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const results = items.filter(it=>match(it,findText(query))&&(filter==="all"||
    (filter==="new"?(isFresh(it.id,it.updatedAt)||(show&&current===it.id)):!isFresh(it.id,it.updatedAt))));
  const item = results.find(it => it.id === current) ?? results[0];
  const index = results.findIndex(it => it.id === item?.id);
  const demo = item && demos[item.id];
  const selected = (item && variants[item.id]) ?? 0;
  const scenario = demo?.variants[selected];
  const steps = [
    ...(item?.story ?? []),
    ...(item?.shots ?? []).map(shot => ({
      text: shot.caption === item.title ? "" : shot.caption,
      link: undefined,
      imgs: [
        ...(shot.before ? [{src:shot.before, label:"Было"}] : []),
        ...(shot.after ? [{src:shot.after, label:shot.before ? "Стало" : undefined}] : []),
      ],
    })),
  ];
  const visible = show && !!item;
  const full = visible && compact;
  useEffect(() => {
    const media = matchMedia(compactSize);
    const resize = () => { setCompact(media.matches); setShow(true); };
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  useLayoutEffect(() => {
    const el = modal.current;
    if (!el || !visible) return;
    if (full) el.showModal();
    else el.show();
    return () => el.close();
  }, [visible, full]);
  useEffect(() => {
    if (!visible || !item) return;

    const row = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (row && list.current) {
      const area = list.current.getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      if (bounds.top < area.top || bounds.bottom > area.bottom) list.current.scrollTop += bounds.top - area.top - 12;
    }
  }, [visible, item, markSeen]);
  const changeFilter=(f:ViewFilter)=>{
    setFilter(f);setCurrent(undefined);setShow(!compact);
    if(list.current)list.current.scrollTop=0;
  };
  const leave = () => {
    if (compact) {
      setShow(false);
      requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus());
    }
  };
  const pick = (target: ProgressItem) => { setCurrent(target.id); setShow(true); restart(n => n + 1); };
  return (
    <div className="dev-studio">
      <section className="dev-browser" aria-label="Задачи текущего периода">
        <header>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-bold text-lg">Задачи <span className="text-sm font-medium text-muted">{results.length}</span></h2>
            <span className="text-[13px] font-semibold tabular-nums text-blue-700">Проверено {items.filter(verified).length} из {items.length}</span>
          </div>
          <div className="mb-3 mt-1 text-[13px] text-muted">{period}</div>
          <ViewedFilter value={filter} fresh={fresh} total={items.length} change={changeFilter}
            all={()=>{markMany(items);changeFilter("seen")}}/>
          <div className="dev-search">
            <Search size={17} aria-hidden/>
            <input ref={search} type="text" inputMode="search" aria-label="Поиск по задачам" placeholder="Найти задачу"
              onChange={e => { setQuery(e.target.value); if (list.current) list.current.scrollTop = 0; }} value={query} />
            {query && <button aria-label="Очистить поиск" onClick={() => { setQuery(""); search.current?.focus(); }}><X size={16}/></button>}
          </div>
        </header>
        <ul ref={list} onKeyDown={e => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          if(!(e.target instanceof HTMLButtonElement))return;
          const all = [...e.currentTarget.querySelectorAll("button")];
          e.preventDefault();
          all[all.indexOf(e.target as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
        }}>
          {results.map(it => (
            <li className="flex items-center border-b border-border last:border-0" key={it.id} id={"progress-item-" + it.id}>
              <button className="min-w-0 flex-1" onClick={() => pick(it)} aria-current={item === it && (!compact || current === it.id || visible) || undefined}>
                <span>{it.num ?? it.id}</span>
                <span>{it.title}</span>
                {isFresh(it.id, it.updatedAt) && <i aria-label="Обновлено"/>}
                {compact && <ChevronRight className="text-muted" size={16}/>}
              </button>
              {control(it)}
            </li>
          ))}
        </ul>
        {!item && <p className="px-5 py-3 text-sm text-muted">{filter==="new"&&!fresh?"Все задачи просмотрены":filter==="seen"&&!query?"Вы ещё не смотрели задачи":"Задачи не найдены"}</p>}
      </section>
      {!item && !compact && <div className="dev-empty">{query?"Попробуйте другой запрос":"Выберите другую вкладку"}</div>}
      {visible && <dialog ref={modal} aria-label="Показ задачи" className="dev-viewer"
        onCancel={e => {
          // React передаёт сюда и Escape из вложенного окна с описанием.
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          leave();
        }}>
        <header className="dev-title">
          {full && <button aria-label="К списку задач" onClick={leave}><ArrowLeft size={21}/></button>}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-muted">{demo?.area ?? "Задача"} · №{item.num ?? item.id}</div>
            <h2>{item.title}</h2>
          </div>
          {control(item)}
          <button aria-label="Описание задачи" title="Описание задачи" onClick={() => { setDetails(true); info.current?.showModal(); }}><CircleHelp size={20}/></button>
        </header>
        {scenario ? <DemoLoop key={item.id + ":" + selected + ":" + replay} scenario={scenario} covered={details}
          onViewed={()=>{setCurrent(item.id);markSeen(item.id,item.updatedAt)}}
          controls={demo && demo.variants.length>1&&<div role="group" aria-label="Сценарии" className="dev-cases">
            {demo.variants.map((v,i)=><button type="button" key={v.label} aria-pressed={i===selected}
              onClick={()=>{if(i===selected)restart(n=>n+1);setVariants(prev=>({...prev,[item.id]:i}))}}>
              {i===selected?<RotateCcw size={19}/>:<Play size={19}/>}
              <span><small>{i===selected?"Повторить":"Показать"}</small>{v.label}</span>
            </button>)}
          </div>}/> : <div className="dev-empty">{item.note ?? status(item)}</div>}
        {compact && <footer>
          <button aria-label="Предыдущая задача" disabled={index <= 0} onClick={() => pick(results[index - 1]!)}><ChevronLeft size={17}/>Назад</button>
          <span>{index + 1} из {results.length}</span>
          <button aria-label="Следующая задача" disabled={index + 1 >= results.length} onClick={() => pick(results[index + 1]!)}>Дальше<ChevronRight size={17}/></button>
        </footer>}
        <dialog ref={info} className="dev-detail" aria-label="О задаче" onClose={e => { if (e.target === e.currentTarget) setDetails(false); }}>
          <div className="dev-detail-bar flex justify-between items-center text-muted text-sm">
            <div>{demo?.requests.length ? "ТЗ №" + demo.requests.join(", ") + " · " : ""}{status(item)}</div>
            <button aria-label="Закрыть описание" onClick={() => info.current?.close()}><X size={20}/></button>
          </div>
          <h3 className="font-display font-bold text-xl">{item.title}</h3>
          {item.quote && <blockquote>{item.quote}</blockquote>}
          {item.note && <p>{item.note}</p>}
          {steps.map((step, i) => <div key={i}>{step.text && <p>{step.text}</p>}
            {step.link && <a className="block text-blue-600" href={step.link.href}>{step.link.label}</a>}
            {!!step.imgs?.length && <div className="dev-shots">
              {step.imgs.map((img, n) => <button key={img.src} type="button" aria-haspopup="dialog"
                aria-label={`Открыть снимок ${i+1}.${n+1} · ${img.label ?? item.title}`}
                onClick={() => setZoom(img)}>
                <img loading="lazy" src={shotSrc(img.src)} alt={img.label ?? "Снимок экрана"}/>
                <span>{img.label ?? "Открыть снимок"}<Maximize2 size={15}/></span>
              </button>)}
            </div>}
          </div>)}
          {zoom && <Lightbox img={zoom} onClose={() => setZoom(null)}/>}
        </dialog>
      </dialog>}
    </div>
  );
}
