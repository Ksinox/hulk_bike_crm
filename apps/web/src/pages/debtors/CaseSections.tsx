import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { navigate } from "@/app/navigationStore";
import { ArrowUpRight, FileText, ChevronRight, CalendarDays, FolderOpen } from "lucide-react";
import { SectionLoader } from "@/components/SectionLoader";
import { STAGE_LABEL, TYPE_LABEL, ruDate, type DebtorDetail } from "@/lib/debtors/types";
import { casePlan } from "./caseSteps";
import { caseBrief, nextStep } from "./caseBrief";
import { AdjustmentButton } from "./DebtAdjustment";
import { DamageDebtorActSection } from "./DamageDebtorActSection";
import { RentalDebtDocuments } from "./RentalDebtDocuments";
import { DebtorPaymentCheck } from "./DebtorPaymentCheck";
import { DamageGallery } from "@/pages/rentals/rental-card/DamageActBlock";
import { useDamageReports } from "@/lib/api/damage-reports";
import { money, source, type Account, type RecordCase } from "./account";
import type { CaseAction } from "./CaseDialog";
import "./debtorCase.css";
import "./caseSections.css";

export function CaseIntro({
  a,
  detail,
  open,
  onStep,
}: {
  a: Account;
  detail?: DebtorDetail;
  open: (id: number) => void;
  onStep: (action: CaseAction | "payments" | "contacts" | "basis" | "history") => void;
}) {
  const d = a.head;
  const single = a.all.length === 1;
  const { data } = useDamageReports(
    single && d.damageReportId ? (d.relatedRentalId ?? detail?.damageReport?.rentalId ?? null) : null,
  );
  const report = data?.find((r) => r.id === d.damageReportId);
  const facts = detail && caseBrief(detail, report);
  const step = detail && nextStep(detail);
  const rows = single ? [] : a.active.length ? a.active : a.all;
  return (
    <div className="db-brief">
      {single && detail?.damageReportId != null && (
        <div className="db-case-footer">
          <span>Открыто {ruDate(d.createdAt)}</span>
          {d.relatedRentalId && (
            <button
              className="dc-link"
              onClick={() =>
                navigate({
                  route: "rentals",
                  rentalId: d.relatedRentalId!,
                  openTab: "debt",
                  from: { route: "debtors" },
                })
              }
            >
              Аренда №{d.relatedRentalId}
              <ArrowUpRight size={15} />
            </button>
          )}
        </div>
      )}
      {single && detail?.damageReportId && facts?.details && facts.details !== report?.note && (
        <p>{facts.details.replace(report?.note || "", "").trim()}</p>
      )}
      {rows.map((r) => {
        const note = r.report?.note || r.comment;
        return (
          <button key={r.id} className="db-evidence" onClick={() => open(r.id)}>
            <FileText size={18} />
            <span>
              <b>{source(r)}</b>{" "}
              <small>
                {r.caseNumber} · {ruDate(r.createdAt)} · {STAGE_LABEL[r.stage]}
              </small>
              {note && !note.startsWith("Ущерб по акту о повреждениях · аренда") && <span>{note}</span>}
            </span>
            {!single && <b>{money(r.remaining)}</b>}
            <ChevronRight size={17} />
          </button>
        );
      })}
      {step && step.target !== "basis" && !a.promise && !a.callback && a.total > 0 && (
        <button className="db-next-step" onClick={() => onStep(step.target)}>
          <CalendarDays size={17} />
          <span>
            <b>{step.title}</b>
            {step.detail && <small>{step.detail}</small>}
          </span>
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  );
}
export function Materials({ record, open }: { record: RecordCase; open: (id: number) => void }) {
  const { data, isLoading, isError, refetch } = useDamageReports(
    record.damageReportId ? record.relatedRentalId : null,
  );
  const report = data?.find((r) => r.id === record.damageReportId);
  return (
    <section className="db-files">
      <button className="db-evidence" onClick={() => open(record.id)}>
        <FolderOpen size={19} />
        <span>
          <b>{source(record)}</b>
          <small>
            {record.damageReportId
              ? "Открыть акт и историю правок"
              : record.type === "rental_overdue"
                ? "Основание и документы по аренде"
                : "Посмотреть условия"}
          </small>
        </span>
        <ChevronRight size={16} />
      </button>
      {record.damageReportId ? (
        isLoading ? (
          <p role="status">Загружаем файлы…</p>
        ) : isError || !report ? (
          <button className="db-btn" onClick={() => refetch()}>
            Повторить загрузку акта
          </button>
        ) : (
          <DamageGallery reports={[report]} />
        )
      ) : (
        <small>Фото и видео к делу не привязаны.</small>
      )}
    </section>
  );
}

export function CaseBasis({ d }: { d: DebtorDetail }) {
  const { closed, remaining } = casePlan(d);
  const rentalId = d.relatedRentalId,
    bd = d.buyoutDeal;
  const rental = useQuery({
    queryKey: ["rentals", "debt-docs", rentalId],
    queryFn: () => api.get<{ status: string }>("/api/rentals/" + rentalId),
    enabled: !!rentalId && d.type === "rental_overdue" && !closed,
  });
  return (
    <div className="dc-basis">
      {d.damageReportId != null && (
        <DamageDebtorActSection
          closed={closed}
          rentalId={rentalId ?? d.damageReport?.rentalId ?? null}
          reportId={d.damageReportId}
        />
      )}
      {d.penalty > 0 && (
        <dl>
          <dt>
            Пеня · {d.penaltyDays} дн. × {money(d.penaltyPerDay)}
          </dt>
          <dd>{money(d.penalty)}</dd>
        </dl>
      )}
      {d.damageReport && <DebtorPaymentCheck d={d} part="penalty" />}
      {d.type === "rental_overdue" && rentalId && !closed && (
        <>
          {rental.isPending ? (
            <SectionLoader label="Проверяем аренду…" />
          ) : rental.isError ? (
            <button onClick={() => rental.refetch()}>Повторить загрузку аренды</button>
          ) : rental.data.status === "completed" ? (
            <RentalDebtDocuments caseId={d.id} rentalId={rentalId} remaining={remaining} />
          ) : rental.data.status === "active" ? (
            <AdjustmentButton rentalId={rentalId} />
          ) : null}
        </>
      )}
      {bd && (
        <>
          <h2>
            Выкуп №{bd.id} · {bd.scooterName}
          </h2>
          <p>
            {closed
              ? "Дело закрыто. Ниже — текущее состояние договора."
              : bd.status === "defaulted"
                ? "К взысканию весь остаток сделки."
                : "Дело закроется после погашения просроченных взносов."}
          </p>
          <dl>
            <dt>Просрочено · {bd.overdueDays} дн.</dt>
            <dd>{money(bd.overdueAmount)}</dd>
            <dt>Внесено взносов</dt>
            <dd>
              {bd.paidCount} из {bd.count}
            </dd>
            <dt>Осталось по договору</dt>
            <dd>
              {money(bd.left)} из {money(bd.total)}
            </dd>
            <dt>Следующий взнос</dt>
            <dd>{ruDate(bd.nextDue)}</dd>
          </dl>
          <button className="dc-link" onClick={() => navigate({ route: "rassrochki", buyoutDealId: bd.id })}>
            Открыть выкуп
            <ArrowUpRight size={16} />
          </button>
        </>
      )}
      {!bd && !d.damageReportId && (
        <dl>
          <dt>Причина</dt>
          <dd>{TYPE_LABEL[d.type]}</dd>
          <dt>Дело открыто</dt>
          <dd>{ruDate(d.createdAt)}</dd>
          {d.lawyerName && (
            <>
              <dt>Юрист</dt>
              <dd>{d.lawyerName}</dd>
            </>
          )}
          {d.insuranceCompany && (
            <>
              <dt>Страховая</dt>
              <dd>{d.insuranceCompany}</dd>
            </>
          )}
        </dl>
      )}
      {d.forecast && (
        <>
          <h2>Финансовый прогноз</h2>
          <dl>
            {(
              [
                ["Оценка страховой", d.forecast.estimate],
                ["Выплата", d.forecast.payout],
                ["Ремонт", d.forecast.repairCost],
                ["Результат", d.forecast.profit],
              ] as const
            ).map(([key, v]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{v == null ? "—" : money(v)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}
