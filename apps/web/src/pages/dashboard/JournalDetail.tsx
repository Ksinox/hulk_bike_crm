import {
  ArrowRight,
  ChevronRight,
  Clock3,
  Check,
  UserRound,
  FileText,
  KeyRound,
  ExternalLink,
} from "lucide-react";
import { navigate } from "@/app/navigationStore";
import { type ApiActivityItem } from "@/lib/api/activity";
import {
  formatActivitySummary,
  type ActivityContextParts,
  EVENT_TONE_CLASS,
} from "@/components/ActivityEventRow";
import { ParkingFacts } from "@/components/ParkingFacts";
import { journalDay, displayDate } from "./journalModel";
import { journalNumber as num, type JournalSubject } from "./journalSearch";
import {
  receiptDetails,
  actorName,
  allocation,
  approvalLabel,
  journalLine,
  money,
  roleName,
} from "./journalLine";

type Props = {
  item: ApiActivityItem;
  parts?: ActivityContextParts;
  scope?: JournalSubject;
  subject: (s: JournalSubject) => void;
  actor: (id: number, name: string) => void;
  exit: () => void;
};
const stamp = (at: string) =>
  displayDate(journalDay(at), true) +
  " · " +
  new Date(at).toLocaleTimeString("ru-RU", {
    timeZone: "Europe/Moscow",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
type Meta = {
  cash?: number;
  transfer?: number;
  amount?: number;
  remaining?: number;
  left?: number;
  price?: number;
  cashPart?: number;
  transferPart?: number;
  method?: string;
  directorApproved?: boolean;
  applied?: { rentalId: number; amount: number }[];
  scheduleAllocations?: unknown;
  diff?: Record<
    string,
    { from?: unknown; to?: unknown; label?: string; kind?: string }
  >;
};
function breakdown(meta: Meta) {
  const cash = meta.cash ?? meta.cashPart,
    transfer = meta.transfer ?? meta.transferPart;
  if (cash != null || transfer != null)
    return [
      cash ? "Наличные · " + money(cash) : "",
      transfer ? "Перевод · " + money(transfer) : "",
    ]
      .filter(Boolean)
      .join("   /   ");
  return (
    {
      cash: "Наличными",
      transfer: "Переводом",
      deposit: "Из депозита",
      card: "Картой",
      mixed: "Смешанная оплата",
    } as Record<string, string>
  )[meta.method ?? ""];
}
function changes(m: Meta) {
  const rows = [];
  for (const [key, c] of Object.entries(m.diff ?? {})) {
    if (
      !c ||
      !c.label ||
      !["string", "number", "boolean"].includes(typeof c.from) ||
      !["string", "number", "boolean"].includes(typeof c.to) ||
      c.from === c.to ||
      key === "payment"
    )
      continue;
    const val = (v: unknown) =>
      typeof v === "boolean"
        ? v
          ? "Да"
          : "Нет"
        : c.kind === "money" && typeof v === "number"
          ? money(v)
          : c.kind === "date" &&
              typeof v === "string" &&
              /^\d{4}-\d{2}-\d{2}/.test(v)
            ? displayDate(v.slice(0, 10))
            : String(v);
    rows.push({ label: c.label, from: val(c.from), to: val(c.to) });
  }
  return rows;
}
function target(t: ApiActivityItem, parts?: ActivityContextParts) {
  const l = t.links;
  const rental = l?.rentalId ?? parts?.rental?.id;
  if (l?.dealId)
    return [
      "Открыть продажу " + num(l.dealId),
      { route: "sales", saleDealId: l.dealId },
    ] as const;
  if (t.entity === "debtor" && l?.debtorId)
    return [
      "Открыть дело " + (l.caseNumber ?? ""),
      { route: "debtors", debtorId: l.debtorId },
    ] as const;
  if (l?.buyoutId)
    return [
      "Открыть выкуп " + num(l.buyoutId),
      { route: "rassrochki", buyoutDealId: l.buyoutId },
    ] as const;
  if (rental)
    return [
      "Открыть аренду " + num(rental),
      { route: "rentals", rentalId: rental },
    ] as const;
  if (t.entity === "scooter" && t.entityId)
    return [
      "Открыть скутер",
      { route: "fleet", scooterId: t.entityId },
    ] as const;
  if (l?.clientId)
    return [
      "Открыть клиента",
      { route: "clients", clientId: l.clientId },
    ] as const;
}
export function EventDetails({
  item,
  parts,
  subject,
  scope,
  actor,
  exit,
}: Props) {
  const line = journalLine(item),
    Icon = line.icon;
  const view = formatActivitySummary(item);
  const meta = { ...((item.meta ?? {}) as Meta), ...receiptDetails(item) };
  const go = target(item, parts),
    approval = item.entity === "approval",
    l = item.links;
  const events = l?.approval ?? [item];
  const linkedRent = l?.rentalId ?? parts?.rental?.id;
  const client = parts?.client;
  const op = breakdown(meta);
  const split =
    meta.cash &&
    meta.transfer &&
    meta.cash + meta.transfer === (meta.amount ?? meta.price);
  const receipt = l?.receipt;
  const total = receipt?.reduce((sum, r) => sum + r.amount, 0);
  const remaining = meta.remaining ?? meta.left;
  const allocated = allocation(item);
  const diff = changes(meta);
  const title = line.title.length < 76 ? line.title : "Подробности действия";
  const req = approval ? item.summary.replace(/^[^:]+:\s*/, "") : "";
  const text =
    !(item.action === "payment_received" && op) &&
    !approval &&
    !view.parkingFacts &&
    item.summary !== title;
  const amounts =
    line.amount &&
    (!view.parkingFacts ||
      view.buyoutDiscount ||
      allocated ||
      item.action === "parking_paid");
  const method = op && !!amounts;
  return (
    <div className="jr-detail" data-event-detail={item.id}>
      <div className="jr-content">
        <div className="jr-meta">
          <span>
            <Clock3 size={15} />
            {stamp(item.createdAt)}
          </span>
          <span title="Номер записи">№{item.id}</span>
        </div>
        <div className="jr-title">
          <span className={"jr-icon " + EVENT_TONE_CLASS[line.tone]}>
            <Icon size={23} />
          </span>
          <h2>{title}</h2>
        </div>
        {amounts && (
          <div className="jr-value" data-tone={line.amount?.tone}>
            {line.amount?.text}
          </div>
        )}
        {method &&
          (split ? (
            <div className="jr-split">
              <div className="jr-bar" aria-hidden="true">
                <div style={{ flex: meta.cash }} />
                <div style={{ flex: meta.transfer }} />
              </div>
              <div className="jr-key">
                <span>
                  Наличные<b>{money(meta.cash!)}</b>
                </span>
                <span>
                  Перевод<b>{money(meta.transfer!)}</b>
                </span>
              </div>
            </div>
          ) : (
            <div className="jr-method">{op}</div>
          ))}
        {receipt && total != null && (
          <div className="jr-receipt">
            <div>
              <b>Весь платёж</b>
              <b>{money(total)}</b>
            </div>
            {receipt.map((entry) => (
              <div key={entry.id} data-current={entry.id === item.id}>
                <span>{entry.caseNumber}</span>
                <span>{money(entry.amount)}</span>
              </div>
            ))}
          </div>
        )}
        {allocated && (
          <p className="jr-info">
            Часть уже принятого платежа из раздела «Должники».
          </p>
        )}
        {typeof remaining === "number" && (
          <div className="jr-remains">
            Остаток после операции <b>{money(remaining)}</b>
          </div>
        )}
        {approval ? (
          <>
            <p className="jr-desc">{req}</p>
            <ol className="jr-trail">
              {events.map((row) => (
                <li key={row.id} data-type={row.action}>
                  <span>
                    {row.action === "approval_created" ? (
                      <KeyRound size={17} />
                    ) : row.action === "approval_approved" ? (
                      <Check size={18} />
                    ) : (
                      <FileText size={17} />
                    )}
                  </span>
                  <div>
                    <b>{approvalLabel(row.action)}</b>
                    <div>
                      <span>{actorName(row)}</span>
                      <time dateTime={row.createdAt}>
                        {stamp(row.createdAt)}
                      </time>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <>
            {view.parkingFacts && (
              <div className="jr-facts">
                <ParkingFacts
                  facts={
                    view.buyoutDiscount
                      ? view.parkingFacts.filter((f) => f.label !== "Принято")
                      : view.parkingFacts
                  }
                />
              </div>
            )}
            {!view.parkingFacts && diff.length > 0 && (
              <div className="jr-diff">
                {diff.map((d, i) => (
                  <div key={i}>
                    <small>{d.label}</small>
                    <div>
                      <span>{d.from}</span>
                      <ArrowRight size={16} />
                      <b>{d.to}</b>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {Array.isArray(meta.applied) &&
              meta.applied.map((a, i) => (
                <div className="jr-remains" key={i}>
                  По аренде {num(Number(a.rentalId))}
                  <b>{money(Number(a.amount))}</b>
                </div>
              ))}
            {text && <p className="jr-desc">{item.summary}</p>}
            {meta.directorApproved &&
              !view.parkingFacts?.some((f) => f.label === "Подтверждение") && (
                <div className="jr-ok">
                  <KeyRound size={15} />
                  Подтверждено директором
                </div>
              )}
          </>
        )}
        <div className="jr-rel">
          {!approval && (
            <button
              disabled={!item.userId}
              onClick={() => item.userId && actor(item.userId, actorName(item))}
              title="Действия этого сотрудника"
            >
              <UserRound size={18} />
              <span>
                <small>Исполнитель · {roleName(item.userRole)}</small>
                <b>{actorName(item)}</b>
              </span>
              {item.userId && <ChevronRight size={17} />}
            </button>
          )}
          {client && (
            <button
              disabled={scope?.kind === "client" && scope.id === client.id}
              onClick={() =>
                subject({
                  kind: "client",
                  id: client.id,
                  label: client.name + " · " + num(client.id),
                })
              }
            >
              <UserRound size={18} />
              <span>
                <small>История клиента · {num(client.id)}</small>
                <b>{client.name}</b>
              </span>
              <ChevronRight size={17} />
            </button>
          )}
          {linkedRent && (
            <button
              disabled={scope?.kind === "rental" && scope.id === linkedRent}
              onClick={() =>
                subject({
                  kind: "rental",
                  id: linkedRent,
                  label:
                    "Аренда " +
                    num(linkedRent) +
                    (client ? " · " + client.name : ""),
                })
              }
            >
              <FileText size={18} />
              <span>
                <small>История аренды {num(linkedRent)}</small>
                <b>
                  {[
                    parts?.scooter?.label,
                    l?.reportId && "Акт " + num(l.reportId),
                    l?.caseNumber,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Все действия"}
                </b>
              </span>
              <ChevronRight size={17} />
            </button>
          )}
        </div>
        {(!text || approval) && item.summary !== title && (
          <details className="jr-raw">
            <summary>Исходная запись</summary>
            <p>{item.summary}</p>
          </details>
        )}
      </div>
      {go && (
        <footer>
          <button
            className="jr-primary"
            onClick={() => {
              exit();
              navigate(go[1]);
            }}
          >
            {go[0]}
            <ExternalLink size={16} />
          </button>
        </footer>
      )}
    </div>
  );
}
