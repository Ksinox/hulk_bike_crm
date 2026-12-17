import { memo } from "react";
import { rental } from "./RentalScenes";
import { sales } from "./SalesScenes";
import { buyout } from "./BuyoutScenes";
import { money } from "./FinanceScenes";
import { debt } from "./DebtorScenes";
import { journal } from "./JournalScenes";
import type { MotionCue } from "./demoModel";

const content = { ...rental, ...sales, ...buyout, ...money, ...debt, ...journal };
export type PanelName = keyof typeof content;

// Только компоненты представления. В DOM попадают окна текущего сценария.
// Слой недоступен для нажатий, ввода, табуляции и отправки форм.
export const CrmScene = memo(function CrmScene({steps}: {steps:MotionCue[]}) {
  const names = new Set(steps.map(step => step.panel as PanelName));
  return <div ref={el => { if (el) el.inert = true; }} className="motion-studio" data-crm="">
    {[...names].map(name => <div key={name} data-scene={name} className="motion-plate">
      {content[name]}
    </div>)}
  </div>;
});
