import { useTabScroll } from "@/lib/useTabScroll";
import {PaymentComparison} from "@/pages/progress/PaymentComparison";
import { Topbar } from "@/pages/dashboard/Topbar";
import { useDevTab } from "@/app/sectionTabs";
import { WhatsNewContent } from "@/pages/whats-new/WhatsNew";
import { ProgressBoard } from "./ProgressBoard";
import { DevTabs } from "./DevTabs";

/**
 * Раздел «Развитие» (десктоп). С 18.09 — две вкладки: «Текущие работы»
 * (доска плана, общая с мобильной версией — ProgressBoard) и «Что уже
 * сделано» (бывший отдельный раздел «Что нового»).
 */
export function Progress() {
  const [tab, setTab] = useDevTab();
  const sectionScroll = useTabScroll(tab,setTab);
  return (
    <main ref={sectionScroll.ref} className="flex min-w-0 flex-1 flex-col gap-4">
      <Topbar />
      <DevTabs tab={tab} onTab={sectionScroll.open} />
      {tab === "bugs" ? <PaymentComparison/> : tab === "now" ? (
        <div className="w-full min-w-0 pb-4">
          <ProgressBoard />
        </div>
      ) : (
        <WhatsNewContent />
      )}
    </main>
  );
}
