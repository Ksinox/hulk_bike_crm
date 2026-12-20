import { useEffect, useState } from "react";
import { Bug, Hammer, Sparkles } from "lucide-react";
import { SectionTabs } from "@/components/SectionTabs";
import { type DevTab } from "@/app/sectionTabs";
import { useUnreadChangelog } from "@/pages/whats-new/useUnreadChangelog";
import { countFreshProgress } from "./useFreshProgress";
import { PROGRESS_SEEN_EVENT } from "./useProgressSeen";

/**
 * Вкладки раздела «Развитие» (18.09): «Текущие работы» — доска того, что
 * делается сейчас; «Что уже сделано» — бывший раздел «Что нового», выпуски
 * «было → стало». На вкладке — сколько нового там с прошлого захода.
 */
export function DevTabs({ tab, onTab, touch = false }: { tab: DevTab; onTab: (t: DevTab) => void; touch?: boolean }) {
  const { unreadCount } = useUnreadChangelog();
  const [fresh, setFresh] = useState(countFreshProgress);
  useEffect(() => {
    const recount = () => setFresh(countFreshProgress());
    recount();
    window.addEventListener(PROGRESS_SEEN_EVENT, recount);
    return () => window.removeEventListener(PROGRESS_SEEN_EVENT, recount);
  }, [tab]);
  return (
    <>
    <SectionTabs<DevTab>
      attr="dev-tab"
      touch={touch}
      value={tab==="bugs"?"now":tab}
      onChange={(t) => {
        onTab(t);
        window.scrollTo({ top: 0 });
      }}
      tabs={[
        { id: "now", label: "Текущие работы", icon: Hammer, badge: fresh },
        { id: "done", label: touch?"Готово":"Что уже сделано", icon: Sparkles, badge: unreadCount },

      ]}
    />
    {tab!=="done"&&<nav aria-label="Текущие работы" className="mx-auto flex w-full max-w-[440px] gap-1 rounded-2xl bg-surface p-1 shadow-card-sm">
      {(["now","bugs"] as const).map(t=>{
        const Icon=t==="bugs"?Bug:Hammer;
        return <button key={t} type="button" data-dev-subtab={t} aria-pressed={tab===t} onClick={()=>onTab(t)}
          className={"inline-flex min-h-11 flex-auto items-center justify-center gap-1.5 rounded-xl px-2 text-[13px] font-semibold focus-visible:ring-2 sm:text-sm focus-visible:outline-blue-400 "+(tab===t?"bg-blue-50 text-blue-700":"text-muted hover:bg-surface-soft")}>
          <Icon size={16}/>{t==="bugs"?"Исправленные баги":"Задачи"}
        </button>
      })}
    </nav>}
    </>
  );
}
