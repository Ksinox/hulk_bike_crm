import { caseBrief } from "./caseBrief";
import type { DebtorDetail } from "@/lib/debtors/types";
import { ruDate } from "@/lib/debtors/types";
import { useState } from "react";
import { FileText } from "lucide-react";
import { useDamageReports } from "@/lib/api/damage-reports";
import { DamageActBlock } from "@/pages/rentals/rental-card/DamageActBlock";
import { ClaimDocumentPreview } from "@/pages/rentals/ClaimDocumentPreview";

/**
 * Этап 3 — связанный акт о повреждениях внутри досудебного дела: медиа-
 * доказательства (read-only блок акта: суммы/медиа/целостность ревизий) +
 * печать досудебной претензии прямо из дела.
 */
export function DamageDebtorActSection({
  closed,
  rentalId,
  reportId,
  detail,
}: {
  closed: boolean;
  rentalId: number | null;
  reportId: number;
  detail?: DebtorDetail;
}) {
  const { data, isLoading, isError, refetch } = useDamageReports(rentalId);
  const [claimOpen, setClaimOpen] = useState(false);
  const report = (data ?? []).find((r) => r.id === reportId);
  if (isLoading) return <p role="status">Загружаем акт…</p>;
  if (!report)
    return (
      <div role="alert">
        {isError ? "Не удалось загрузить акт" : "Акт №" + reportId + " недоступен"}{" "}
        <button className="dc-link" onClick={() => refetch()}>
          Повторить
        </button>
      </div>
    );
  return (
    <div className="py-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="text-[14px] font-semibold text-ink">
          Ущерб · акт №{String(reportId).padStart(4, "0")}
        </div>
        {!closed && (
          <button
            type="button"
            onClick={() => setClaimOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1.5 text-[12px] font-bold text-blue-700 transition-colors hover:bg-blue-100"
          >
            <FileText size={13} /> Печать претензии
          </button>
        )}
      </div>
      <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2 text-sub">
        <span>Акт от {ruDate(report.createdAt)}</span>
        {report.payDueDate && <span>Срок оплаты {ruDate(report.payDueDate)}</span>}
      </div>
      {(report.note || detail?.comment) && (
        <p className="mb-3 whitespace-pre-line">{detail ? caseBrief(detail, report).details : report.note}</p>
      )}
      {report.settlement && (
        <p className="mb-3">
          Сумму снизили {ruDate(report.settlement.agreedAt)} · {report.settlement.reason}
        </p>
      )}
      <DamageActBlock caseMode={closed ? "closed" : "open"} reports={[report]} />
      {claimOpen && !closed && (
        <ClaimDocumentPreview reportId={reportId} onClose={() => setClaimOpen(false)} />
      )}
    </div>
  );
}
