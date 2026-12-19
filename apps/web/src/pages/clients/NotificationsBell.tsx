import { useState } from "react";
import { ArrowRight, Bell, ChevronRight, MapPin, Search } from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { useUnreadChangelog } from "@/pages/whats-new/useUnreadChangelog";
import { changelog } from "@/data/changelog";
import { ClientSheet } from "./ClientSheet";
import { ResidenceSheet } from "./ClientResidence";
import { useMissingResidences, useResidenceAccess } from "./useResidence";

export function NotificationsBell({mobile=false}:{mobile?:boolean}) {
  const {unreadCount} = useUnreadChangelog();
  const allowed = useResidenceAccess();
  const {data, isError, refetch} = useMissingResidences();
  const missing = allowed && data ? data : [];
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<number>();
  const q = search.trim().toLowerCase().replace(/^№\s*/, "");
  const visible = missing.filter(c => !q || c.name.toLowerCase().includes(q) || (/^\d+$/.test(q) && c.id === Number(q)));
  const count = unreadCount + Number(missing.length > 0);
  const close = () => {setOpen(false); setSelected(undefined); setSearch("")};
  return <>
    <button className="cr-bell" data-mobile={mobile} aria-label="Уведомления" title="Уведомления" type="button"
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <Bell size={19}/>
      {count > 0 && <span>{count}</span>}
    </button>
    {open && <ClientSheet title="Уведомления" close={close} variant="cr-inbox">
      {allowed && isError ? <button className="cr-secondary" onClick={()=>refetch()}>Список не загрузился. Повторить</button>
       : allowed && !data ? <p role="status">Проверяем анкеты…</p>
       : missing.length > 0 ? <>
          <div className="cr-task"><MapPin size={19}/><strong>Уточнить адрес проживания</strong><span>{missing.length}</span></div>
          <p>Выберите клиента, чтобы записать адрес.</p>
          {(missing.length > 5 || search) && <label className="cr-search"><Search size={16}/>
            <input aria-label="Найти клиента" placeholder="Имя или номер клиента" type="search" value={search}
              onChange={e=>setSearch(e.target.value)}/>
          </label>}
          <div className="cr-list" aria-label="Клиенты без адреса проживания" role="group">
            {visible.map(c=><button type="button" key={c.id} onClick={()=>setSelected(c.id)}>
              <span>{c.name}</span><small>№{String(c.id).padStart(4,"0")}</small><ChevronRight size={16}/>
            </button>)}
            {!visible.length && <p role="status">По этому запросу клиентов нет</p>}
          </div>
          {selected != null && <ResidenceSheet id={selected} close={()=>setSelected(undefined)} />}
       </> : !unreadCount && <p>Новых уведомлений пока нет</p>}
      <div className="cr-news">
        {unreadCount > 0 && <details open={!missing.length}>
          <summary>Новых улучшений · {unreadCount}</summary>
          {changelog.slice(0,3).map(e=><p key={e.id}>{e.title}</p>)}
        </details>}
        <button type="button" className="cr-secondary" onClick={()=>{close();navigate({route:"whats-new"})}}>Что нового в CRM <ArrowRight size={16}/></button>
      </div>
    </ClientSheet>}
  </>;
}
