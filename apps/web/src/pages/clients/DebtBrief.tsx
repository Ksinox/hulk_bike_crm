import { navigate } from "@/app/navigationStore";
import { TYPE_LABEL, type DebtorCaseSummary } from "@/lib/debtors/types";
import { money, num } from "../debtors/account";
export function DebtBrief({ cases }: { cases: DebtorCaseSummary[] }) {
  const active = cases.filter((x) => x.active);
  if (!active[0]) return null;
  return (
    <button
      type="button"
      className="grid w-full min-w-0 grid-cols-1 gap-2 rounded-2xl border border-red-100 bg-red-50 p-4 text-left text-sm text-ink transition-colors hover:border-red-300"
      onClick={() => navigate({ route: "debtors", debtorId: active[0]!.id })}
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-base text-red-800">
          В делах {money(active.reduce((sum, c) => sum + c.totalAmount - c.paid, 0))}
        </strong>
        <b className="text-blue-700">Открыть дело →</b>
      </span>
      {active.map((c) => (
        <span key={c.id} className="flex min-w-0 justify-between gap-2">
          <span className="min-w-0">
            {c.damageReportId
              ? "Ущерб · акт " + num(c.damageReportId)
              : c.relatedRentalId
                ? "Аренда " + num(c.relatedRentalId)
                : TYPE_LABEL[c.type]}
            {c.comment && <span className="block truncate text-xs text-muted">{c.comment}</span>}
          </span>
          <b className="shrink-0 whitespace-nowrap">{money(c.totalAmount - c.paid)}</b>
        </span>
      ))}
    </button>
  );
}
