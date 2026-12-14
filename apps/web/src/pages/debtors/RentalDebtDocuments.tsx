import { useState } from "react";
import { FileText } from "lucide-react";
import { DocumentPreviewModal } from "@/pages/rentals/DocumentPreviewModal";

export function RentalDebtDocuments({ caseId, rentalId, remaining }: {
  caseId: number; rentalId: number; remaining: number;
}) {
  const [kind, setKind] = useState<"claim" | "receipt">();
  const base = (import.meta.env.VITE_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
  const url = base + "/api/debtors/" + caseId + "/rental-document?kind=" + kind;
  const labels = { claim: "Досудебная претензия", receipt: "Расписка" };
  return <section className="rounded-2xl bg-surface p-4 shadow-card-sm">
    <h3 className="text-sm font-bold">Долг за аренду №{rentalId} · {remaining.toLocaleString("ru-RU")} ₽</h3>
    <p className="mb-3 mt-1 text-[13px] text-muted">Скутер сдан. Новые дни аренды не начисляются.</p>
    <div className="flex flex-wrap gap-2">
      {(["claim", "receipt"] as const).map(key =>
        <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-surface-soft px-3 text-sm font-semibold text-blue"
          key={key} onClick={() => setKind(key)}><FileText size={16} />{labels[key]}</button>)}
    </div>
    {kind && <DocumentPreviewModal title={labels[kind] + " · №" + rentalId} htmlUrl={url}
      docxUrl={url + "&format=docx"} docxFilename={labels[kind] + " №" + rentalId + ".doc"} onClose={() => setKind(undefined)} />}
  </section>;
}
