import { ChevronRight, FileText, Images, Phone, Wallet } from "lucide-react";
import { ruDate, type DebtorDetail } from "@/lib/debtors/types";
import type { ApiDamageReport } from "@/lib/api/damage-reports";
import { money, num } from "./account";
import { caseBrief, type Section } from "./caseBrief";
import { casePlan } from "./caseSteps";

export function CaseBrief({
  d,
  report,
  basis,
  owner,
  open,
  step,
  loading,
}: {
  d: DebtorDetail;
  report?: ApiDamageReport;
  basis: string;
  owner?: string;
  open: (s: Section) => void;
  step: React.ReactNode;
  loading: boolean;
}) {
  const { reason, details, breakdown } = caseBrief(d, report);
  const { closed, remaining } = casePlan(d);
  const media = report?.media ?? [];
  const call = d.calls[0];
  const deal = d.buyoutDeal;
  const act = d.damageReport;
  const positions = report?.items ?? [];
  const exact =
    positions.length > 0 &&
    positions.length <= 4 &&
    positions.reduce((sum, i) => sum + i.finalPrice * i.quantity, 0) ===
      (report?.settlement?.originalTotal ?? act?.total);
  const label =
    report &&
    {
      agreed: "Клиент согласился с актом",
      pending: "Акт на согласовании",
      disputed: "Клиент оспаривает акт",
    }[report.clientAgreement];
  return (
    <article className="dc-brief">
      <div className="dc-byline">
        <span>Дело открыто {ruDate(d.createdAt)}</span>
        <span>
          {owner
            ? "Ведёт " + owner
            : d.assignedUserId
              ? "Сотрудник " + num(d.assignedUserId)
              : "Ответственный не назначен"}
        </span>
      </div>
      <h2>{reason}</h2>
      {details && <p className="dc-story dc-summary-text">{details}</p>}
      {breakdown && <p className={"dc-story" + (exact ? " dc-short-items" : "")}>{breakdown}</p>}
      {loading && <p role="status">Загружаем описание из акта…</p>}
      {!loading && !details && !breakdown && (
        <p>
          {d.damageReportId && !report
            ? "Не удалось открыть акт. Повторите загрузку в разделе «Основание»."
            : "Обстоятельства не записаны."}
        </p>
      )}
      {deal && (
        <p>
          {[
            deal.scooterName,
            !closed && deal.overdueCount > 0 && "Взносов с просрочкой — " + deal.overdueCount,
            !closed && deal.overdueDays > 0 && deal.overdueDays + " дн.",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {d.insuranceCompany && <p>Страховая компания · {d.insuranceCompany}</p>}
      <div className="dc-compact">{step}</div>
      <button className="dc-fact" onClick={() => open("basis")}>
        <FileText size={19} />
        <span>
          <b>
            {d.damageReportId
              ? basis + (report ? " от " + ruDate(report.createdAt) : "")
              : "Посмотреть основание"}
          </b>
          <small>
            {(label || "Условия и подробности дела") + (media.length ? " · Вложений — " + media.length : "")}
          </small>
        </span>
        <ChevronRight size={17} />
      </button>
      <div className="dc-math">
        <h2>{closed ? "Расчёт по делу" : "Как сложился долг"}</h2>
        {act ? (
          <>
            {exact &&
              positions.map((i) => (
                <div key={i.id}>
                  <span>
                    {i.name}
                    {i.quantity > 1 ? " × " + i.quantity : ""}
                  </span>
                  <b>{money(i.quantity * i.finalPrice)}</b>
                </div>
              ))}
            {report?.settlement && (
              <>
                <div>
                  <span>Первоначальная оценка</span>
                  <b>{money(report.settlement.originalTotal)}</b>
                </div>
                <div>
                  <span>Снижение по договорённости</span>
                  <b>−{money(report.settlement.discount)}</b>
                </div>
              </>
            )}
            {(!exact || report?.settlement || !!act.depositCovered) && (
              <div>
                <span>{report?.settlement ? "После снижения" : "Сумма по акту"}</span>
                <b>{money(act.total)}</b>
              </div>
            )}
            {!!act.depositCovered && (
              <div>
                <span>Покрыто залогом</span>
                <b>−{money(act.depositCovered)}</b>
              </div>
            )}
            {!!d.penalty && (
              <div>
                <span>
                  Пеня · {d.penaltyDays} дн. × {money(d.penaltyPerDay)}
                </span>
                <b>+{money(d.penalty)}</b>
              </div>
            )}
          </>
        ) : (
          <div>
            <span>{deal ? "Сумма по делу о выкупе" : "Сумма дела"}</span>
            <b>{money(d.totalAmount)}</b>
          </div>
        )}
        <div>
          <span>Уже оплачено</span>
          <b>
            {d.paid > 0 ? "−" : ""}
            {money(d.paid)}
          </b>
        </div>
        {!closed && (
          <div className="dc-net">
            <span>К взысканию</span>
            <b>{money(remaining)}</b>
          </div>
        )}
      </div>
      <button className="dc-fact dc-more" onClick={() => open("payments")}>
        <Wallet size={19} />
        <span>
          <b>Платежи и график</b>
        </span>
        <ChevronRight size={17} />
      </button>
      <button className="dc-fact dc-more" onClick={() => open("contacts")}>
        <Phone size={18} />
        <span>
          <b>{call ? "Последний звонок · " + ruDate(call.createdAt) : "Контакты"}</b>
          <small>
            {call
              ? {
                  answered: "Ответил",
                  no_answer: "Не дозвонились",
                  promised: "Обещал оплатить",
                  refused: "Отказался платить",
                }[call.outcome] + (call.note ? " · " + call.note : "")
              : "Звонков пока не было"}
          </small>
        </span>
        <ChevronRight size={17} />
      </button>
      <button className="dc-fact dc-more" onClick={() => open("files")}>
        <Images size={19} />
        <span>
          <b>Материалы дела</b>
          {report && (
            <small>{media.length ? "Фото и видео · " + media.length : "Фото и видео не приложены"}</small>
          )}
        </span>
        <ChevronRight size={17} />
      </button>
    </article>
  );
}
