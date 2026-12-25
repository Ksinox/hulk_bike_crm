import type { DebtorDetail } from "@/lib/debtors/types";
import { ruDate, STAGE_LABEL } from "@/lib/debtors/types";
import type { ApiDamageReport } from "@/lib/api/damage-reports";
import { day, money, num } from "./account";
import { casePlan } from "./caseSteps";

export const sections = {
  overview: "Обзор дела",
  basis: "Основание",
  payments: "Платежи",
  contacts: "Контакты",
  files: "Материалы",
  history: "История",
};
export type Section = keyof typeof sections;

export function caseBrief(d: DebtorDetail, report?: ApiDamageReport) {
  const rental = d.relatedRentalId ?? d.damageReport?.rentalId;
  const deal = d.buyoutDeal;
  const comment = d.comment?.trim().startsWith("Ущерб по акту о повреждениях · аренда")
    ? ""
    : d.comment?.trim();
  const reason = {
    damage: "Ущерб" + (rental ? " по аренде " + num(rental) : ""),
    rental_overdue: "Долг за аренду" + (rental ? " " + num(rental) : ""),
    buyout_overdue:
      (deal?.status === "defaulted" ? "Остаток по выкупу" : "Просрочка по выкупу") +
      (d.buyoutDealId ? " " + num(d.buyoutDealId) : ""),
    dtp_guilty: "ДТП · взыскание ущерба с виновника",
    dtp_victim: "ДТП · возмещение от страховой",
    theft: "Угон" + (rental ? " · аренда " + num(rental) : ""),
  }[d.type];
  const items = report?.items ?? [];
  const details = [...new Set([report?.note?.trim(), comment].filter(Boolean))].join(" ");
  const breakdown = items
    .slice(0, 3)
    .map((i) => i.name + (i.quantity > 1 ? " × " + i.quantity : ""))
    .join(", ");
  return { reason, details, breakdown: breakdown + (items.length > 3 ? " и ещё " + (items.length - 3) : "") };
}

export function nextStep(d: DebtorDetail, today = day()) {
  const plan = casePlan(d, today);
  const { closed, hasDeadline, promise, actions, next, canSchedule, remaining } = plan;
  const stage = actions.find((a) => a.primary);
  const call = d.calls[0];
  const contact = (message: string) => ({
    title: message,
    detail: "",
    label: "Открыть контакты",
    target: "contacts" as const,
  });
  if (closed)
    return {
      title: STAGE_LABEL[d.stage],
      detail: [d.closedAt && ruDate(d.closedAt), d.closedReason].filter(Boolean).join(" · "),
      label: "История дела",
      target: "history" as const,
    };
  if (hasDeadline && d.paymentDueDate && d.paymentDueDate < today)
    return {
      title: "Проверьте поступление денег",
      detail: plan.detail + ". Если денег нет, уточните новый срок.",
      label: "Проверить оплату",
      target: "payments" as const,
    };
  if (promise && promise < today) return { ...contact("Уточните причину задержки"), detail: plan.detail };
  if (d.stage === "lawyer")
    return {
      title: "Уточните статус у юриста",
      detail: [d.lawyerName, d.lastLawyerUpdateAt && "Последний ответ " + ruDate(d.lastLawyerUpdateAt)]
        .filter(Boolean)
        .join(" · "),
      label: "Записать ответ",
      target: "update" as const,
    };
  if (
    stage &&
    (d.type === "dtp_victim" ||
      d.stage === "court" ||
      d.stage === "police" ||
      d.stage === "criminal_case" ||
      d.type === "dtp_guilty")
  )
    return {
      title:
        (
          {
            created:
              d.type === "dtp_victim" ? "Передайте документы в страховую" : "Обсудите возмещение с клиентом",
            insurance_docs: "Уточните дату оценки",
            insurance_eval: "Уточните сумму оценки",
            insurance_wait: "Проверьте выплату страховой",
            court: "Уточните решение суда",
            police: "Уточните статус заявления",
            criminal_case: "Уточните решение по делу",
          } as Partial<Record<string, string>>
        )[d.stage] ?? "Проверьте ход дела",
      detail: d.insuranceCompany || "",
      label: stage.label,
      target: stage.to,
    };
  if (promise)
    return {
      title: "Проверьте оплату к " + ruDate(promise),
      detail:
        "Клиент обещал внести " +
        (call.promisedAmount ? money(call.promisedAmount) : "платёж") +
        "." +
        (d.overdueAmount > 0 ? " Просрочено " + money(d.overdueAmount) + "." : ""),
      label: "Посмотреть договорённость",
      target: "contacts" as const,
    };
  if (next || hasDeadline)
    return {
      title: plan.attention
        ? "Свяжитесь с клиентом"
        : next
          ? "Проверьте ближайший взнос"
          : "Дождитесь оплаты по акту",
      detail: plan.detail,
      label: plan.attention ? "Открыть контакты" : next ? "Посмотреть график" : "Проверить срок",
      target: plan.attention ? ("contacts" as const) : ("payments" as const),
    };
  if (!remaining || (d.stage !== "created" && !canSchedule))
    return {
      title: "Уточните ход дела",
      detail: STAGE_LABEL[d.stage],
      label: "Выбрать действие",
      target: "actions" as const,
    };
  if (d.type === "theft")
    return {
      title: "Уточните, где скутер",
      detail: "Зафиксируйте результат связи или обращение в полицию.",
      label: "Выбрать действие",
      target: "actions" as const,
    };
  if (call?.outcome === "refused")
    return {
      title: "Разберите отказ от оплаты",
      detail: "Сверьте основание и обсудите с руководителем дальнейшие действия.",
      label: "Проверить основание",
      target: "basis" as const,
    };
  if (d.overdueAmount > 0) return { ...contact("Обсудите просрочку с клиентом"), detail: plan.detail };
  return {
    ...contact(call ? "Свяжитесь повторно" : "Свяжитесь с клиентом"),
    detail: canSchedule
      ? "Согласуйте сумму и дату оплаты. Если клиент платит частями, составьте график."
      : "Запишите результат разговора.",
  };
}
