import {DisclosureSummary} from "@/components/ui/DisclosureSummary";
import { useId, useState } from "react";
import { BadgeCheck, ChevronDown, Handshake, ShieldCheck } from "lucide-react";
import { ApiError } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { useSettleDamage, type ApiDamageReport } from "@/lib/api/damage-reports";
import { isSecurityCredit } from "@/lib/clientTurnover";
import { toast } from "@/lib/toast";
import { cn, formatRub as rub } from "@/lib/utils";

type Props = { report: ApiDamageReport; multiple: boolean; closed: boolean };

export function DamageSettlement({ report, multiple, closed }: Props) {
  const { data: me } = useMe();
  const [editing, setEditing] = useState(false);
  const id = useId();
  const agreement = report.settlement;
  const canEdit = me && me.role !== "mechanic" && !closed && report.debt > 0;
  if (!agreement && !canEdit) {
    if (closed || !report.total || report.paidSum + report.depositCovered < report.total) return null;
    return (
      <details className="text-xs text-muted">
        <DisclosureSummary className="cursor-pointer rounded-xl py-2 font-semibold">Снижение после полной оплаты{multiple ? " · акт №" + report.id : ""}</DisclosureSummary>
        Платёж уже проведён. Для снижения нужна отдельная сверка возврата или зачёта с директором. Прежний платёж не меняется.
      </details>
    );
  }
  return (
    <div className="min-w-0" data-settlement={report.id}>
      {agreement && (
        <details className="mb-2 rounded-xl bg-green-soft px-3 py-2.5 text-[12px] text-green-ink">
          <summary className="flex min-h-7 cursor-pointer flex-wrap items-center gap-1.5">
            <BadgeCheck aria-hidden size={16} />
            <strong>Согласовано{multiple ? " · акт №" + report.id : ""}</strong>
            <span className="ml-auto tabular-nums"><s>{rub(agreement.originalTotal)}</s> → <b>{rub(agreement.amount)}</b></span>
            <ChevronDown aria-hidden size={14} className="crm-chevron" />
          </summary>
          <div className="mt-1 break-words border-t border-current/10 pt-2">
            <b>Снижение на {rub(agreement.discount)}</b>
            <p className="mt-1 whitespace-pre-line">{agreement.reason}</p>
            <p className="mt-1">Подтвердил {agreement.approvedBy ?? agreement.actorName} · {new Date(agreement.agreedAt).toLocaleDateString("ru-RU", { timeZone:"Europe/Moscow" })}</p>
          </div>
        </details>
      )}
      {canEdit && !editing && (
        <button type="button" aria-expanded="false" aria-controls={id} onClick={() => setEditing(true)}
          className="flex min-h-11 w-full flex-wrap items-center justify-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-[13px] font-bold text-blue-700 transition-colors hover:bg-blue-100">
          <Handshake size={17} aria-hidden />По договорённости
          {multiple && <span className="text-[12px] font-semibold">Акт №{report.id} · {rub(report.debt)}</span>}
        </button>
      )}
      {editing && <SettlementForm id={id} report={report} available={!!canEdit} onClose={() => setEditing(false)} />}
    </div>
  );
}

function SettlementForm({ report, available, id, onClose }: {
  report: ApiDamageReport; available: boolean; id: string; onClose: () => void;
}) {
  const save = useSettleDamage();
  const [start] = useState(report);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const value = Number(amount);
  const legacy = (start.payments ?? []).reduce((s,p) => s + (p.paid && isSecurityCredit(p) ? p.amount : 0), 0);
  const paid = start.paidSum - legacy;
  const deposit = start.depositCovered + legacy;
  const credited = paid + deposit;
  const stale = !available || report.total !== start.total || report.paidSum !== start.paidSum ||
    report.depositCovered !== start.depositCovered;
  const issue = stale ? "Акт или оплата изменились. Закройте расчёт и откройте заново."
    : !amount ? null
    : !/^\d+$/.test(amount) ? "Укажите целую сумму в рублях."
    : value < credited ? "Уже зачтено " + rub(credited) + ". Нужна отдельная сверка возврата или зачёта. Прошлый платёж не меняется."
    : value >= start.total ? "Новый итог должен быть меньше " + rub(start.total) + "."
    : null;
  const valid = !!amount && !issue;
  const ready = valid && reason.trim().length >= 3 && !save.isPending;
  const submit = async () => {
    if (!ready) return;
    try {
      const updated = await save.mutateAsync({ reportId: start.id, amount: value, reason: reason.trim(),
        expectedTotal: start.total, expectedPaid: start.paidSum, expectedDeposit: start.depositCovered });
      toast.success("Сумма по акту снижена", "К оплате " + rub(updated.debt));
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) return;
      toast.error("Сумма не изменена", e instanceof Error ? e.message : "Обновите акт и попробуйте ещё раз.");
    }
  };
  return (
    <div id={id} role="group" aria-label="По договорённости" className="space-y-3 rounded-2xl border border-blue-200 bg-surface p-3 text-[13px] text-ink">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 className="flex items-center gap-2 font-bold"><Handshake size={17} className="text-blue-600" aria-hidden />По договорённости</h4>
        <span className="text-xs text-muted">Акт №{start.id}</span>
      </div>
      <dl className="space-y-1.5 rounded-xl bg-surface-soft p-3 tabular-nums">
        <div className="flex justify-between gap-2"><dt>Сумма по акту</dt><dd className="font-bold">{rub(start.total)}</dd></div>
        <div className="flex justify-between gap-2"><dt>Уже оплачено</dt><dd>{rub(paid)}</dd></div>
        {deposit > 0 && <div className="flex justify-between gap-2"><dt>Из залога</dt><dd>{rub(deposit)}</dd></div>}
        <div className="flex justify-between gap-2"><dt>К оплате сейчас</dt><dd className="font-bold">{rub(start.debt)}</dd></div>
      </dl>
      <label className="block font-semibold">
        Новый итог по акту
        <span className={cn("mt-1.5 flex h-11 items-center gap-2 rounded-xl border px-3 focus-within:ring-2 focus-within:ring-blue-500",
          issue ? "border-red-500" : "border-border-strong")}>
          <input className="h-full min-w-0 flex-1 bg-transparent text-right text-[17px] font-bold outline-none"
            aria-label="Новый итог по акту" inputMode="numeric" autoComplete="off" disabled={save.isPending}
            maxLength={14} value={amount} placeholder={"от " + credited.toLocaleString("ru-RU")}
            onChange={e => setAmount(e.target.value.replace(/\s/g,""))} aria-invalid={!!issue} aria-describedby={id + "-hint"} />
          <span className="text-muted">₽</span>
        </span>
      </label>
      <p className={cn("text-xs leading-relaxed",issue ? "text-red-ink" : "text-muted")} id={id + "-hint"} aria-live="polite">
        {issue || "Укажите общую сумму с учётом уже внесённых денег. Для частичной оплаты используйте «Принять платёж»."}
      </p>
      <label className="block font-semibold">
        Причина снижения
        <textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={500} minLength={3}
          placeholder="Что согласовали с клиентом" rows={2} disabled={save.isPending}
          className="mt-1.5 block w-full resize-y rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] font-normal outline-none focus:ring-2 focus:ring-blue-500 sm:text-[14px]" />
      </label>
      <div className="space-y-1 text-right tabular-nums" aria-live="polite">
        <div className="flex items-center justify-between gap-2 text-muted"><span>Снижение</span><strong className="text-green-ink">{valid ? "−" + rub(start.total - value) : "—"}</strong></div>
        <div className="flex items-center justify-between gap-2 font-semibold"><span>Останется по акту</span><strong className="font-display text-[20px]">{valid ? rub(value - credited) : "—"}</strong></div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className="min-h-11 rounded-xl bg-surface-soft px-3 font-semibold" onClick={onClose} disabled={save.isPending}>Отмена</button>
        <button type="button" disabled={!ready} onClick={submit}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 font-bold text-white disabled:opacity-50">
          <ShieldCheck size={16} aria-hidden className="shrink-0" />{save.isPending ? "Согласование…" : "Согласовать снижение"}
        </button>
      </div>
    </div>
  );
}
