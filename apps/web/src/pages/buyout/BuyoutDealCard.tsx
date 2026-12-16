import { useState } from "react";
import {
  Ban,
  Check,
  ChevronRight,
  FileText,
  Printer,
  Trash2,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast, confirmDialog } from "@/lib/toast";
import { PaymentDialog } from "./PaymentDialog";
import { useMe } from "@/lib/api/auth";
import {
  buyoutContractUrl,
  useBuyoutPayments,
  useBuyoutToDebtors,
  useCancelBuyoutDeal,
  useDeleteBuyoutDeal,
  BUYOUT_STATUS_CLASS,
  BUYOUT_STATUS_LABEL,
  type BuyoutDeal,
} from "@/lib/api/buyout";
import { fmt, ruDate } from "@/pages/sales/salesUtils";
import { BuyoutContractPreview } from "./BuyoutContractPreview";
import { navigate } from "@/app/navigationStore";

/**
 * Карточка сделки выкупа (01.09).
 *
 * Главное здесь — график: видно, что уже закрыто, что просрочено и что
 * ближайшее. Приём платежа гасит ближайшие непогашенные строки, поэтому
 * оператору не нужно выбирать, «за какой месяц» деньги: он просто вводит
 * сумму. Отдельная кнопка — полное досрочное погашение остатка.
 */

export function BuyoutDealCard({
  deal,
  onClose,
  onContinue,
  onOpenScooter,
}: {
  deal: BuyoutDeal;
  onClose: () => void;
  onContinue: (id: number) => void;
  onOpenScooter: (scooterId: number) => void;
}) {
  const { data: me } = useMe();
  const isDirector = me?.role === "director" || me?.role === "creator";
  const detail = useBuyoutPayments(deal.id);
  const cancel = useCancelBuyoutDeal();
  const del = useDeleteBuyoutDeal();
  const [payOpen, setPayOpen] = useState<"regular" | "close" | null>(null);
  const settlement = deal.earlySettlement;
  // 23.10: «Передать в «Должники»» — окно с обязательным комментарием.
  const toDebtors = useBuyoutToDebtors();
  const [debtorsOpen, setDebtorsOpen] = useState(false);
  const [debtorsComment, setDebtorsComment] = useState("");
  /** Договор в окне CRM (06.09, п.12). */
  const [contractOpen, setContractOpen] = useState(false);

  const p = deal.progress;
  const unfinished = deal.status === "draft" || deal.status === "contract";
  const active = deal.status === "active";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-start gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-[19px] font-extrabold text-ink">
              Аренда с выкупом #{String(deal.id).padStart(4, "0")}
            </h2>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-bold",
                BUYOUT_STATUS_CLASS[deal.status],
              )}
            >
              {BUYOUT_STATUS_LABEL[deal.status]}
            </span>
            {p.overdueCount > 0 && active && (
              <span className="rounded-full bg-red-soft px-2 py-0.5 text-[11px] font-bold text-red-ink">
                просрочка {p.overdueDays} дн · {fmt(p.overdueAmount)} ₽
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[12px] text-muted">
            {deal.clientName ?? "клиент не указан"}
            {deal.clientPhone && ` · ${deal.clientPhone}`}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-2 hover:bg-surface-soft hover:text-ink"
        >
          <X size={18} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="flex flex-col gap-3">
          {/* Прогресс выкупа */}
          <section className="rounded-2xl bg-surface-soft/50 p-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-2">
                Выплачено
              </span>
              <span className="font-display text-[22px] font-extrabold tabular-nums text-ink">
                {p.percent}%
              </span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-700",
                  deal.status === "closed"
                    ? "bg-emerald-500"
                    : p.overdueCount > 0
                      ? "bg-red"
                      : "bg-blue-600",
                )}
                style={{ width: `${p.percent}%` }}
              />
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
              <Mini label="Внесено" value={`${fmt(p.paid + deal.downPayment)} ₽`} />
              <Mini label="Остаток" value={`${fmt(p.left)} ₽`} accent />
              <Mini
                label="Платежей"
                value={`${p.paidCount} из ${deal.schedule.length || deal.paymentsCount}`}
              />
            </div>
            {active && p.nextDue && (
              <div className="mt-2.5 rounded-xl bg-surface px-3 py-2 text-[12.5px] text-muted">
                Ближайший платёж{" "}
                <b className="text-ink">{fmt(p.nextDue.amount)} ₽</b> ·{" "}
                {ruDate(p.nextDue.date)}
              </div>
            )}
          </section>

          {/* Условия */}
          <Section title="Условия сделки">
            {settlement && <>
              <Row label="Стоимость по договору" value={fmt(deal.total) + " ₽"} />
              <Row label={"Перерасчёт · " + ruDate(settlement.date)} value={"−" + fmt(settlement.reduction) + " ₽"} />
            </>}
            <Row label="Выкупная стоимость" value={fmt(settlement?.finalTotal ?? deal.total) + " ₽"} />
            <Row
              label="Из них наценка"
              value={settlement ? fmt(deal.markup - settlement.reduction) + " ₽ за " + settlement.elapsed + " дн."
                : `${fmt(deal.markup)} ₽ за ${deal.termMonths} мес`}
            />
            <Row label="Первоначальный взнос" value={`${fmt(deal.downPayment)} ₽`} />
            <Row
              label="График"
              value={
                settlement ? "Закрыт досрочно" : deal.customSchedule?.length || (deal.schedule.length > 1 && new Set(deal.schedule.map((r) => r.amount)).size > 2)
                  ? `${deal.schedule.length || deal.paymentsCount} платежей по своему графику`
                  : `${deal.paymentsCount} × ${fmt(deal.paymentAmount)} ₽ ${deal.period === "week" ? "еженедельно" : "ежемесячно"}`
              }
            />
            <Row
              label="Метка на технике"
              value={deal.airtagConfirmed ? "установлена" : "не подтверждена"}
            />
          </Section>

          {/* Техника */}
          <Section title="Техника">
            <button
              type="button"
              disabled={deal.scooterId == null}
              onClick={() => deal.scooterId != null && onOpenScooter(deal.scooterId)}
              className="flex w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-surface-soft/60 disabled:cursor-default"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold text-ink">
                  {deal.modelName || deal.scooterName || "—"}
                </span>
                <span className="block text-[12px] text-muted">
                  VIN {deal.vin || "—"}
                  {deal.engineNo && ` · двиг. ${deal.engineNo}`}
                </span>
              </span>
              {deal.scooterId != null && (
                <ChevronRight size={16} className="shrink-0 text-muted-2" />
              )}
            </button>
          </Section>

          {/* График платежей */}
          {deal.schedule.length > 0 && (
            <Section title={`График платежей · ${deal.schedule.length}`}>
              <div className="max-h-[320px] overflow-y-auto">
                {deal.schedule.map((r) => {
                  const original = settlement?.changes.find(c => c.id === r.id)?.original;
                  const closed = r.paidAmount >= r.amount;
                  const overdue =
                    !closed && new Date(`${r.dueDate}T23:59:59`) < new Date();
                  return (
                    <div
                      key={r.id}
                      className="flex items-center gap-3 border-b border-border/50 px-4 py-2 last:border-b-0"
                    >
                      <span
                        className={cn(
                          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                          closed
                            ? "bg-emerald-100 text-emerald-700"
                            : overdue
                              ? "bg-red-soft text-red-ink"
                              : "bg-surface-soft text-muted-2",
                        )}
                      >
                        {closed ? <Check size={12} /> : r.seq}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-semibold text-ink">
                          {ruDate(r.dueDate)}
                        </span>
                        {original != null && <span className="block text-xs text-emerald-700">
                          Снижение на {fmt(original - r.amount)} ₽
                        </span>}
                        {r.paidAmount > 0 && !closed && (
                          <span className="block text-[11px] text-muted">
                            внесено {fmt(r.paidAmount)} из {fmt(r.amount)} ₽
                          </span>
                        )}
                        {overdue && (
                          <span className="block text-[11px] font-semibold text-red-ink">
                            просрочен
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-[13px] font-bold tabular-nums",
                          closed && !original ? "text-muted-2 line-through" : "text-ink",
                        )}
                      >
                        {r.amount ? fmt(r.amount) + " ₽" : "Снят"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Section>
          )}

          {/* История платежей */}
          {(detail.data?.payments.length ?? 0) > 0 && (
            <Section title="Поступления">
              {detail.data!.payments.map((pay) => (
                <div
                  key={pay.id}
                  className="flex items-center gap-3 border-b border-border/50 px-4 py-2 last:border-b-0"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-semibold text-ink">
                      {pay.kind === "down_payment"
                        ? "Первоначальный взнос"
                        : pay.kind === "early_full"
                          ? "Досрочное погашение остатка"
                          : pay.kind === "early_partial"
                            ? "Платёж досрочно"
                            : "Платёж"}
                    </span>
                    <span className="block text-[11px] text-muted-2">
                      {ruDate(pay.paidAt)} · {pay.method === "mixed"
                        ? fmt(pay.cashAmount) + " ₽ наличными и " + fmt(pay.transferAmount) + " ₽ переводом"
                        : pay.method === "cash" ? "Наличными" : "Переводом"}
                      {pay.note && pay.kind !== "down_payment" ? ` · ${pay.note}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-[13px] font-bold tabular-nums text-emerald-700">
                    +{fmt(pay.amount)} ₽
                  </span>
                </div>
              ))}
            </Section>
          )}

          {/* Дисциплина клиента */}
          {detail.data && detail.data.discipline.onTime + detail.data.discipline.late > 0 && (
            <div className="rounded-2xl bg-surface-soft/50 px-4 py-3 text-[12.5px] text-muted">
              Платёжная дисциплина:{" "}
              <b className="text-ink">{detail.data.discipline.score} из 100</b> ·
              вовремя {detail.data.discipline.onTime}, с опозданием{" "}
              {detail.data.discipline.late}
              {detail.data.discipline.late > 0 &&
                ` (в среднем на ${detail.data.discipline.avgLateDays} дн)`}
            </div>
          )}

          {deal.cancelReason && (
            <div className="rounded-xl bg-red-soft px-3 py-2.5 text-[12.5px] text-red-ink">
              {deal.status === "defaulted" ? "Аренда с выкупом прервана" : "Сделка отменена"} ·
              причина: {deal.cancelReason}
            </div>
          )}

          {/* Документы */}
          <Section title="Документы">
            <div className="flex flex-wrap gap-2 px-4 py-3">
              <button
                type="button"
                onClick={() => setContractOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-white"
              >
                <Printer size={14} /> Договор
              </button>
              {contractOpen && (
                <BuyoutContractPreview dealId={deal.id} onClose={() => setContractOpen(false)} />
              )}
              <button
                type="button"
                onClick={() => window.open(buyoutContractUrl(deal.id, "docx"), "_blank")}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-surface-soft px-4 text-[12.5px] font-semibold text-ink"
              >
                <FileText size={14} /> Word
              </button>
            </div>
          </Section>
        </div>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {unfinished && (
          <button
            type="button"
            onClick={() => onContinue(deal.id)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-blue-600 px-5 text-[13px] font-bold text-white"
          >
            Продолжить оформление
          </button>
        )}
        {active && (
          <button
            type="button"
            onClick={() => setPayOpen("regular")}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-3 max-sm:flex-1 max-sm:whitespace-nowrap text-[13px] font-bold text-white transition-transform active:scale-[0.98]"
          >
            <Wallet size={15} /> Принять платёж
          </button>
        )}
        {active && p.left > 0 && (
          <button type="button" onClick={() => setPayOpen("close")}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-blue-50 px-3 max-sm:flex-1 max-sm:whitespace-nowrap text-[13px] font-bold text-blue-700 hover:bg-blue-100">
            <Zap size={15} /> Закрыть выкуп
          </button>
        )}
        {deal.debtorCase ? (
          <button
            type="button"
            onClick={() => navigate({ route: "debtors", debtorId: deal.debtorCase!.id })}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-red-200 bg-red-soft/40 px-4 text-[12.5px] font-bold text-red-ink"
          >
            В «Должниках» · дело {deal.debtorCase.caseNumber}
            <ChevronRight size={14} />
          </button>
        ) : (active && p.overdueAmount > 0) || deal.status === "defaulted" ? (
          <button
            type="button"
            data-to-debtors
            onClick={() => setDebtorsOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border px-4 text-[12.5px] font-semibold text-ink-2 hover:border-red-300 hover:text-red-ink"
          >
            Передать в «Должники»
          </button>
        ) : null}
        <div className="flex-1 max-sm:hidden" />
        {deal.status !== "cancelled" && deal.status !== "closed" && (
          <button
            type="button"
            onClick={async () => {
              const ok = await confirmDialog({
                title: active ? "Прервать аренду с выкупом?" : "Отменить сделку?",
                message: active
                  ? "Сделка будет помечена сорванной, техника вернётся в парк. График останется в истории."
                  : "Сделка будет отменена. Технику это не затронет.",
                confirmText: active ? "Прервать аренду с выкупом" : "Отменить сделку",
                danger: true,
              });
              if (!ok) return;
              try {
                await cancel.mutateAsync({
                  id: deal.id,
                  status: active ? "defaulted" : "cancelled",
                });
                toast.success(active ? "Аренда с выкупом прервана" : "Сделка отменена");
                onClose();
              } catch {
                toast.error("Не удалось выполнить");
              }
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold text-muted hover:text-red-ink"
          >
            <Ban size={14} /> {active ? "Прервать сделку" : "Отменить"}
          </button>
        )}
        {isDirector && (
          <button
            type="button"
            onClick={async () => {
              const ok = await confirmDialog({
                title: `Удалить аренду с выкупом #${String(deal.id).padStart(4, "0")}?`,
                message:
                  "Сделка, график и платежи будут удалены навсегда. В журнале останется запись с полными данными.",
                confirmText: "Удалить навсегда",
                danger: true,
              });
              if (!ok) return;
              try {
                await del.mutateAsync(deal.id);
                toast.success("Сделка удалена");
                onClose();
              } catch {
                toast.error("Не удалось удалить");
              }
            }}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted-2 hover:bg-red-soft hover:text-red-ink"
            title="Удалить сделку"
          >
            <Trash2 size={15} />
          </button>
        )}
      </footer>

      {payOpen && (
        <PaymentDialog deal={deal} closeInitially={payOpen === "close"} onClose={() => setPayOpen(null)} />
      )}
      {debtorsOpen && (
        <div className="fixed inset-0 z-[120] flex items-end justify-center bg-ink/45 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-[460px] rounded-t-2xl bg-surface p-5 shadow-card-lg sm:rounded-2xl">
            <div className="text-[16px] font-bold text-ink">Передать в «Должники»</div>
            <div className="mt-1 text-[13px] leading-snug text-muted">
              {deal.status === "defaulted"
                ? `Сделка сорвана — к взысканию весь остаток ${fmt(p.left)} ₽.`
                : `Просрочено ${p.overdueCount} плат. на ${fmt(p.overdueAmount)} ₽ (${p.overdueDays} дн). Платёж в «Должниках» погасит строки графика аренды с выкупом, догнал график — дело закроется само.`}
            </div>
            <textarea
              autoFocus
              rows={3}
              value={debtorsComment}
              onChange={(e) => setDebtorsComment(e.target.value)}
              placeholder="Что случилось и о чём договорились (обязательно)"
              className="mt-3 w-full resize-none rounded-[10px] border border-border bg-white p-3 text-[13px] text-ink outline-none focus:border-ink"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDebtorsOpen(false)}
                className="h-11 rounded-full px-4 text-[13px] font-semibold text-muted hover:text-ink"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={debtorsComment.trim().length < 3 || toDebtors.isPending}
                onClick={async () => {
                  try {
                    const r = await toDebtors.mutateAsync({
                      id: deal.id,
                      comment: debtorsComment.trim(),
                    });
                    toast.success(
                      r.existed ? "Дело уже есть" : "Передано в «Должники»",
                      `Дело ${r.debtor.caseNumber}`,
                    );
                    setDebtorsOpen(false);
                    navigate({ route: "debtors", debtorId: r.debtor.id });
                  } catch (e) {
                    toast.error("Не удалось", (e as Error).message);
                  }
                }}
                className="h-11 rounded-full bg-ink px-5 text-[13px] font-bold text-white disabled:opacity-40"
              >
                Передать
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl bg-surface-soft/40">
      <div className="border-b border-border/60 px-4 py-2 text-[10.5px] font-bold uppercase tracking-wider text-muted-2">
        {title}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-3 px-4 py-2.5">
      <span className="w-[150px] shrink-0 text-[11.5px] text-muted-2">{label}</span>
      <span className="min-w-0 flex-1 text-[13px] font-semibold text-ink">{value}</span>
    </div>
  );
}

function Mini({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className={cn("rounded-xl px-2 py-1.5", accent ? "bg-blue-50" : "bg-surface")}>
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
        {label}
      </div>
      <div
        className={cn(
          "mt-0.5 text-[14px] font-bold tabular-nums",
          accent ? "text-blue-700" : "text-ink",
        )}
      >
        {value}
      </div>
    </div>
  );
}
