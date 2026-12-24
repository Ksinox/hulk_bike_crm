import { useTabScroll } from "@/lib/useTabScroll";
import {PaymentComparison} from "@/pages/progress/PaymentComparison";
import { ProgressBoard } from "@/pages/progress/ProgressBoard";
import { BottomTabs } from "../BottomTabs";
import { DevTabs } from "@/pages/progress/DevTabs";
import { useDevTab } from "@/app/sectionTabs";
import { MobileWhatsNew } from "./MobileWhatsNew";

/**
 * Раздел «Развитие» на телефоне — те же две вкладки, что на компьютере:
 * «Текущие работы» (тот же ProgressBoard) и «Что уже сделано».
 */
export function MobileProgress() {
  const [tab, setTab] = useDevTab();
  const sectionScroll = useTabScroll(tab,setTab);
  return (
    <div ref={sectionScroll.ref} className="mobile-development flex flex-col gap-4 pb-6">
      <BottomTabs>
        <DevTabs tab={tab} onTab={sectionScroll.open} touch />
      </BottomTabs>
      {tab === "bugs" ? <PaymentComparison/> : tab === "now" ? <ProgressBoard /> : <MobileWhatsNew />}
    </div>
  );
}
