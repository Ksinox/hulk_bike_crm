type Entry = {
  entity: string;
  entityId: number | null;
  action: string;
  summary: string;
  meta: unknown;
};
type PublicMeta = {
  price?: number;
  depositSpent?: number;
  cash?: number;
  transfer?: number;
  method?: string;
  diff?: unknown;
};
const words: Record<string, string> = {
  created: "Создано",
  updated: "Изменено",
  sale_rolled_back: "Снова в продаже · договор отменён до оплаты",
  cancelled: "Отменено",
  signed: "Продано",
  deleted: "Удалено",
  archived: "В архиве",
  contract_generated: "Договор сформирован",
  document_downloaded: "Документ скачан",
  document_attached: "Документ прикреплён",
  plan_set: "Обновлён план продаж",
};

// В старом журнале суммы расчёта были записаны рядом с закупом и комиссией.
// Не подставляем текущее состояние сделки в историю прежнего платежа.
function signedPayment(summary: string, m: PublicMeta) {
  const price = m.price;
  const mixed =
    /расчёт смешанный: ([\d\s]+) ₽ наличными и ([\d\s]+) ₽ переводом$/u.exec(
      summary,
    );
  const parse = (v: string) => Number(v.replace(/\s/g, ""));
  const cash = m.cash ?? (mixed ? parse(mixed[1]!) : undefined);
  const transfer = m.transfer ?? (mixed ? parse(mixed[2]!) : undefined);
  if (
    typeof cash === "number" &&
    typeof transfer === "number" &&
    cash >= 0 &&
    transfer >= 0 &&
    (m.depositSpent ?? 0) >= 0 && cash + transfer + (m.depositSpent ?? 0) === price
  )
    return {
      cash,
      transfer,
      ...(m.depositSpent ? {depositSpent:m.depositSpent}:{}),
      method: m.depositSpent && !cash && !transfer ? "deposit" : cash && transfer ? "mixed" : cash ? "cash" : "transfer",
    };
  if (m.method === "cash" || m.method === "transfer")
    return { method: m.method };
  if (summary.endsWith("расчёт наличными")) return { method: "cash" };
  if (summary.endsWith("расчёт переводом")) return { method: "transfer" };
  return {};
}
export function saleInJournal(item: Entry, allowDetails: boolean) {
  const m = (item.meta ?? {}) as PublicMeta;
  const meta: PublicMeta = {};
  if (typeof m.price === "number") meta.price = m.price;
  if (item.action === "signed")
    Object.assign(meta, signedPayment(item.summary, m));
  const priceDiff = (m.diff as Record<string, unknown> | null)?.price;
  if (priceDiff) meta.diff = { price: priceDiff };
  const what = words[item.action] ?? "Изменение";
  const label =
    item.entity === "sale_manager" ? "Настройки продавца" : "Продажа техники";
  const target = label + (item.entityId ? " №" + item.entityId : "");
  let summary = target + " · " + what;
  if (item.entity === "sale_deal") {
    if (item.action === "signed") {
      const deal = item.summary.match(/^ПРОДАНО: (.+?) · (?:в приходе|цена продажи) /u)?.[1];
      summary = deal ?? target;
      if (meta.depositSpent) {
        const rub = (n:number)=>n.toLocaleString("ru-RU")+" ₽";
        summary += " · с депозита "+rub(meta.depositSpent)
          +(meta.cash?" · наличными "+rub(meta.cash):"")+(meta.transfer?" · переводом "+rub(meta.transfer):"");
      }
      if (item.summary.includes(" · договор от руки"))
        summary += " · договор от руки";
    } else if (
      [
        "cancelled",
        "contract_generated",
        "deleted",
        "document_downloaded",
        "document_attached",
      ].includes(item.action)
    ) {
      summary = item.summary;
    } else if (item.action === "created") {
      summary = item.summary.split(" · закуп ")[0] ?? target;
    } else if (item.action === "updated") {
      summary = priceDiff
        ? target + " · изменена цена"
        : target + " · изменены условия";
    }
  }
  return {
    summary,
    meta,
    ...(allowDetails
      ? {
          saleDetails: {
            summary: item.summary,
            meta: { ...meta, diff: m.diff },
          },
        }
      : {}),
  };
}
