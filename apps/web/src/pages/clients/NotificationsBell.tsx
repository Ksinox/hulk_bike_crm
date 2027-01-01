import {MessageLinks,useMessageCount} from "@/pages/Messages";
import {DisclosureSummary} from "@/components/ui/DisclosureSummary";
import { useState } from "react";
import { ArrowRight, Bell } from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { useUnreadChangelog } from "@/pages/whats-new/useUnreadChangelog";
import { changelog } from "@/data/changelog";
import { ClientSheet } from "./ClientSheet";

export function NotificationsBell({mobile=false}:{mobile?:boolean}) {
  const {unreadCount} = useUnreadChangelog();
  const [open, setOpen] = useState(false);
  const count = unreadCount+useMessageCount(true);
  const close = () => setOpen(false);
  return <>
    <button className="cr-bell" data-mobile={mobile} aria-label="Уведомления" title="Уведомления" type="button"
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <Bell size={19}/>
      {count > 0 && <span>{count}</span>}
    </button>
    {open && <ClientSheet title="Уведомления" close={close} variant="cr-inbox">
      <MessageLinks close={close}/>
      {!count && <p>Новых уведомлений пока нет</p>}
      <div className="cr-news">
        {unreadCount > 0 && <details open>
          <DisclosureSummary>Новых улучшений · {unreadCount}</DisclosureSummary>
          {changelog.slice(0,3).map(e=><p key={e.id}>{e.title}</p>)}
        </details>}
        <button type="button" className="cr-secondary" onClick={()=>{close();navigate({route:"whats-new"})}}>Что нового в CRM <ArrowRight size={16}/></button>
      </div>
    </ClientSheet>}
  </>;
}
