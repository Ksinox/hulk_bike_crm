import { rentalTrace } from "@/components/RentalAudit";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bike,
  CircleCheck,
  CircleX,
  KeyRound,
  FileText,
  Handshake,
  ClipboardCheck,
  Undo2,
  ArrowRightLeft,
  Wallet,
  History,
  NotebookPen,
} from "lucide-react";
import {
  formatActivitySummary,
  eventVisual,
} from "@/components/ActivityEventRow";
import type { ApiActivityItem } from "@/lib/api/activity";
import { dealPayment } from "./dealJournalModel";
import { journalNumber as numberOf } from "./journalSearch";
export const money = (v: number) => v.toLocaleString("ru-RU") + " ₽";
export const roleOptions = [
  ["", "Все роли"],
  ["admin", "Администратор"],
  ["director", "Директор"],
  ["creator", "Создатель"],
  ["accountant", "Бухгалтер"],
  ["mechanic", "Механик"],
  ["system", "Система"],
] as const;
export const categories = [
  ["", "Все действия"],
  ["payment", "Платежи"],
  ["parking", "Паркинг"],
  ["approved", "Согласования"],
  ["rollback", "Отмены и откаты"],
  ["changes", "Изменения"],
  ["damage", "Ущерб и долги"],
  ["documents", "Документы"],
  ["extend", "Продления"],
  ["swap", "Замена скутера"],
  ["complete", "Завершение"],
  ["created", "Создание"],
  ["equipment", "Экипировка"],
  ["scooter", "Техника"],
  ["deposit", "Депозит"],
  ["sales", "Продажи"],
  ["buyout", "Выкуп"],
  ["finance", "Финансы"],
  ["notes", "Заметки"],
  ["service", "Сервис"],
] as const;
export const roleName = (role: string | null) =>
  roleOptions.find((r) => r[0] === (role || "system"))?.[1] ?? role;
export const actorName = (
  item: Pick<ApiActivityItem, "userName" | "userRole">,
) => item.userName || roleName(item.userRole) || "Система";
export const approvalLabel = (action: string) =>
  action === "approval_approved"
    ? "Согласовано"
    : action === "approval_rejected"
      ? "Отказано"
      : "Запрос директору";
export const allocation = (item: ApiActivityItem) => {
  const m = item.meta as { debtorId?: number; parkingTitle?: string } | null;
  return (
    item.entity === "rental" &&
    ["debt_payment", "damage_payment", "parking_paid"].includes(item.action) &&
    (!!m?.debtorId || m?.parkingTitle === "Оплата паркинга в «Должниках»")
  );
};
type Receipt = {
  amount?: number;
  cash?: number;
  transfer?: number;
  remaining?: number;
  receiptId?: string;
};
// Первые платежи в должниках сохраняли состав оплаты только в тексте.
// Не достраиваем метод или разбивку, если цифры не сходятся.
export function receiptDetails(item: ApiActivityItem): Receipt {
  if (item.entity !== "debtor" || item.action !== "payment_received") return {};
  const m = (item.meta ?? {}) as Receipt;
  if (m.amount != null) return m;
  const match = /плат[её]ж(?: \d+ получен)? · ([\d\s]+) ₽ \((.+)\)$/iu.exec(
    item.summary,
  );
  if (!match) return {};
  const num = (v: string) => Number(v.replace(/\s/g, ""));
  const amount = num(match[1]);
  const mix =
    /^смешанно: наличными ([\d\s]+) ₽ \+ переводом ([\d\s]+) ₽$/u.exec(
      match[2],
    );
  if (mix && num(mix[1]) + num(mix[2]) === amount)
    return { amount, cash: num(mix[1]), transfer: num(mix[2]) };
  if (["наличными", "cash"].includes(match[2])) return { amount, cash: amount };
  if (["переводом", "transfer"].includes(match[2]))
    return { amount, transfer: amount };
  return { amount };
}
export function journalLine(item: ApiActivityItem) {
  const view = formatActivitySummary(item);
  const meta = (item.meta ?? {}) as {
    price?: number;
    amount?: number;
    parking?: { amount?: number };
    parkingTitle?: string;
    method?: string;
    settlement?: { reduction?: number };
    buyoutId?: number;
  };
  const id = item.entityId ? numberOf(item.entityId) : "";
  const visual = eventVisual(item.action, item.entity);
  const line: {
    title: string;
    subtitle: string;
    icon: typeof visual.icon;
    tone: typeof visual.tone;
    amount: typeof view.headline;
  } = {
    title: view.title,
    subtitle: "",
    icon: visual.icon,
    tone: visual.tone,
    amount: view.headline,
  };
  if (item.action === "document_downloaded" && item.entity === "rental") {
    const name = item.summary.match(/«([^»]+)»/)?.[1];
    if (name) {
      line.title =
        name === "Акт приёма-передачи и замены скутера"
          ? "Акт замены скутера"
          : name === "Договор + Акт приёма-передачи"
            ? "Договор и акт выдачи"
            : name === "Акт приёма-передачи (выдача)"
              ? "Акт выдачи"
              : name;
      line.subtitle = item.summary.includes("(Word)")
        ? "Скачан файл Word"
        : "Файл скачан";
    }
  } else if (item.entity === "approval") {
    const ok = item.action === "approval_approved";
    const no = item.action === "approval_rejected";
    const subject = item.summary.replace(/^[^:]+:\s*/, "");
    const deal = /^(?:Досрочный )?Выкуп(?: по договорённости)? №(\d+)/i.exec(
      subject,
    );
    line.title = ok
      ? "Согласовано"
      : no
        ? "Отказано"
        : item.action === "approval_created"
          ? "Запрос директору"
          : view.title;
    line.subtitle = deal
      ? "Выкуп " + numberOf(Number(deal[1]))
      : subject.split(" · ")[0];
    line.icon = ok ? CircleCheck : no ? CircleX : KeyRound;
    line.tone = ok ? "green" : no ? "red" : "blue";
  } else if (item.entity === "buyout") {
    const closed = item.action === "closed";
    if (closed || item.action === "payment") {
      line.title = closed ? "Выкуп закрыт" : "Платёж за выкуп";
      line.subtitle =
        id +
        (meta.settlement?.reduction
          ? " · скидка " + money(meta.settlement.reduction)
          : "");
      if (meta.amount)
        line.amount = { text: "+" + money(meta.amount), tone: "green" };
    } else if (item.action === "created" || item.action === "signed") {
      line.title =
        item.action === "signed" ? "Договор подписан" : "Оформлен выкуп";
      line.subtitle = "Выкуп " + id;
    }
  } else if (item.entity === "scooter" && item.action === "status_changed") {
    line.title =
      meta.buyoutId && item.summary.includes("«Продан»")
        ? "Скутер продан"
        : "Статус скутера изменён";
    line.subtitle = item.summary.match(/^Статус (.+?): /)?.[1] ?? id;
    line.icon = Bike;
  } else if (
    item.entity === "finance" &&
    ["created", "updated", "deleted"].includes(item.action) &&
    /расход|приход/i.test(item.summary)
  ) {
    const expense = /расход/i.test(item.summary);
    const kind = expense ? "Расход" : "Приход";
    line.title =
      kind +
      (item.action === "deleted"
        ? " удалён"
        : item.action === "created"
          ? " добавлен"
          : " изменён");
    line.subtitle = item.summary.match(/«([^»]+)»/)?.[1] ?? "Финансы";
    line.icon = expense ? ArrowDownLeft : ArrowUpRight;
    line.tone = item.action !== "created" ? "ink" : expense ? "red" : "green";
    const sum = item.summary.match(/([\d\s]+₽)$/)?.[1]?.trim();
    if (sum && item.action === "created")
      line.amount = {
        text: (expense ? "−" : "+") + sum,
        tone: expense ? "red" : "green",
      };
  }
  const a = item.action;
  if (item.entity === "debtor") {
    const labels: Record<string, string> = {
      payment_received: "Платёж по делу",
      payment_due_changed: "Перенос платежа",
      payment_check: "Сверка оплаты",
      stage_changed: "Смена стадии дела",
      call_logged: "Итог звонка",
      closed: "Дело закрыто",
      created: "Открыто дело",
      assigned: "Назначен ответственный",
      schedule_created: "Составлен график",
    };
    line.title = labels[a] ?? line.title;
    line.subtitle = item.links?.caseNumber ?? "Дело " + id;
    const paid = receiptDetails(item).amount;
    line.amount = paid ? { text: "+" + money(paid), tone: "green" } : undefined;
    if (paid) {
      if (item.links?.receipt?.length) {
        line.title = "Зачтено по делу " + item.links.caseNumber;
        line.subtitle =
          "Из платежа " +
          money(item.links.receipt.reduce((sum, row) => sum + row.amount, 0));
      }
      line.icon = Wallet;
      line.tone = "green";
    }
    if (a !== "payment_received") {
      line.tone = "blue";
      line.icon = NotebookPen;
    }
  }
  if (item.entity === "client" && a === "created_from_application") {
    line.title = item.summary.includes("Покупатель")
      ? "Покупатель из анкеты"
      : "Клиент из заявки";
    line.icon = ClipboardCheck;
  }
  if (item.entity === "sale_deal") {
    const labels: Record<string, string> = {
      signed: "Техника продана",
      created: "Оформление продажи",
      cancelled: "Продажа отменена",
      updated: "Изменение сделки",
      sale_rolled_back: "Скутер возвращён в продажу",
      contract_generated: "Договор продажи",
      document_downloaded: "Скачан договор",
      deleted: "Сделка удалена",
    };
    line.title = labels[a] ?? line.title;
    line.subtitle = "Продажа " + id;
    line.icon = Handshake;
    line.amount =
      a === "signed" && meta.price
        ? { text: "+" + money(meta.price), tone: "green" }
        : undefined;
    line.tone = a === "signed" ? "green" : a === "cancelled" ? "red" : "blue";
  }
  if (item.entity === "client" && a.startsWith("application_")) {
    line.title =
      a === "application_deleted" ? "Заявка удалена" : "Заявка получена";
    line.subtitle = "Заявка " + id;
    line.icon = ClipboardCheck;
  }
  if (item.entity === "rental" && a === "created") {
    line.title = "Аренда оформлена";
    line.icon = Bike;
  }
  if (a === "contract_generated" || a.startsWith("document_"))
    line.icon = FileText;
  if (a === "payment_method_changed") {
    line.title = "Изменён способ оплаты";
    line.amount = undefined;
    line.tone = "blue";
    line.icon = ArrowRightLeft;
  }
  if (
    a.includes("rolled_back") ||
    a === "revert_completion" ||
    a === "parking_deleted"
  ) {
    line.icon = Undo2;
    line.tone = "red";
    if (a === "payment_rolled_back") line.title = "Платёж отменён";
    if (a === "revert_completion") line.title = "Закрытие отменено";
    if (a === "parking_deleted") line.title = "Паркинг отменён";
    line.amount = undefined;
  }
  if (meta.parkingTitle && a.startsWith("parking_"))
    line.title = meta.parkingTitle;
  if (allocation(item)) {
    line.title =
      a === "parking_paid"
        ? "Зачтено за паркинг"
        : a === "damage_payment"
          ? "Зачтено за ущерб"
          : "Зачтено в аренде";
    line.icon = ArrowRightLeft;
    line.tone = "ink";
    const part = meta.amount ?? meta.parking?.amount;
    line.amount = part ? { text: money(part), tone: "ink" } : undefined;
    line.subtitle = "Из платежа по делу";
  } else if (a === "parking_paid" && meta.parking?.amount) {
    line.title = "Оплата паркинга";
    line.amount = { text: "+" + money(meta.parking.amount), tone: "green" };
    line.icon = Wallet;
  }
  if (item.entity === "buyout" || item.entity === "sale_deal") {
    const labels: Record<string,string> = {
      defaulted: "Выкуп сорван", to_debtors: "Передано в должники",
      document_downloaded: "Договор скачан", document_attached: "Копия договора добавлена",
      document_removed: "Копия договора удалена", plan_set: "Изменён план продаж",
    };
    if (item.entity === "buyout") Object.assign(labels, {
      cancelled:"Выкуп отменён", deleted:"Выкуп удалён", updated:"Изменены условия выкупа",
      contract_generated:"Договор выкупа сформирован",
    });
    if (labels[a]) line.title = labels[a];
    if (["deleted","cancelled","defaulted","to_debtors"].includes(a)) line.tone="red";
    const payment = dealPayment(item);
    if (payment) {
      if (payment.initial) line.title = "Первоначальный взнос";
      line.amount={text:"+" + money(payment.amount),tone:"green"};
      line.tone="green";
      line.icon=Wallet;
    }
  }
  if (item.entity === "user" && a.includes("release")) {
    line.icon = History;
    line.tone = "ink";
  }
  if(item.entity==="client" && ["deposit_charged","deposit_spent","deposit_adjusted"].includes(a)){
    const spend=a==="deposit_spent";
    line.icon=Wallet;
    line.title=spend?"Списание с депозита":a==="deposit_charged"?"Пополнение депозита":"Корректировка депозита";
    const old=/^Депозит\s*[+−-]\s*([\d\s]+)\s*₽/i.exec(item.summary);
    const amount=meta.amount??(old?Number(old[1]!.replace(/\s/g,"")):undefined);
    if(amount && a!=="deposit_adjusted"){
      line.tone=spend?"red":"green";
      line.amount={text:(spend?"−":"+")+money(Math.abs(amount)),tone:spend?"red":"green"};
    }
  }
  const trace=rentalTrace(item);
  if(trace){
    line.title=trace.title;
    line.subtitle=[id,trace.payment&&"платёж №"+trace.payment].filter(Boolean).join(" · ");
    if(trace.amount!=null)line.amount={text:(trace.undo?"−":"+")+money(trace.amount),tone:trace.undo?"red":"green"};
  } else if (item.entity==="rental" && (item.meta as {source?:string}|null)?.source==="quick_undo") {
    line.title="Быстрая отмена · "+line.title;
    if(meta.amount)line.amount={text:money(meta.amount),tone:"ink"};
  }
  return line;
}
