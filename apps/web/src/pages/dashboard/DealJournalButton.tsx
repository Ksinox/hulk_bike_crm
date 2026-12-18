import { History } from "lucide-react";
import { useState } from "react";
import { FullJournalModal } from "./ActivityFeed";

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
    {open && <FullJournalModal section={section} onClose={() => setOpen(false)}/>}
  </>;
}
