import { History } from "lucide-react";
import { useMemo, useState } from "react";
import { useApiClients } from "@/lib/api/clients";
import { useSaleDeals } from "@/lib/api/sales";
import { useBuyoutDeals } from "@/lib/api/buyout";
import { Journal } from "./Journal";
import type { DealInfo, Section } from "./dealJournalModel";

function SalesLog({close}: {close: () => void}) {
  const {data} = useSaleDeals();
  return <DealLog section="sales" deals={data?.items} close={close} />;
}
function BuyoutLog({close}: {close: () => void}) {
  const {data} = useBuyoutDeals();
  return <DealLog section="buyout" deals={data?.items} close={close} />;
}

// При открытии локального журнала не нужны аренды, их архив и все должники.
function DealLog({section,deals,close}: {section: Section; deals?: DealInfo[]; close: () => void}) {
  const {data} = useApiClients();
  const names = useMemo(() => new Map(data?.map(c => [c.id,c.name])), [data]);
  return <Journal section={section} deals={deals} onClose={close} resolveContext={item => {
    const id = item.links?.clientId;
    const name = id && names.get(id);
    return id && name ? {client:{id,name}} : undefined;
  }}/>;
}

export function DealJournalButton({ section, compact }: { section: "sales" | "buyout"; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const title = section === "sales" ? "Журнал продаж" : "Журнал выкупов";
  return <>
    <button type="button" aria-label={title} title={title} aria-haspopup="dialog"
      className={compact
        ? "grid size-11 shrink-0 place-items-center rounded-full text-muted active:bg-surface-soft"
        : "flex min-h-11 items-center gap-2 rounded-2xl border border-border bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-soft"}
      onClick={() => setOpen(true)}>
      <History size={compact ? 20 : 17}/>{!compact && "Журнал"}
    </button>
    {open && (section === "sales" ? <SalesLog close={() => setOpen(false)}/> : <BuyoutLog close={() => setOpen(false)}/>)}
  </>;
}
