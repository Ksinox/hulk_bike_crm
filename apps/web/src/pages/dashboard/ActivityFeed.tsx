import { SectionLoader } from "@/components/SectionLoader";
import { Fragment, useMemo, useState } from "react";
import { Activity, Maximize2 } from "lucide-react";
import { Card } from "./KpiCard";
import { useActivityLog, type ApiActivityItem } from "@/lib/api/activity";
import {
  ActivityEventRow,
  type ActivityContextParts,
} from "@/components/ActivityEventRow";
import { useDashboardDrawer } from "./DashboardDrawer";
import { useRentals, useArchivedRentals } from "@/pages/rentals/rentalsStore";
import { useApiClients } from "@/lib/api/clients";
import { useDebtorsList } from "@/lib/api/debtors";
import { Journal } from "./Journal";
import { useJournalAccess, visibleAction } from "./journalPrivacy";

const FEED_LIMIT = 5;

/**
 * #20: резолвер контекста события — структурированный «Клиент · Скутер · #аренды»
 * (каждая часть кликабельна в feed-режиме). Берёт уже закэшированные аренды
 * (активные+архивные) и клиентов — доп. запросов не делает. Большинство событий
 * имеют entity='rental' + entityId=id аренды; у акта ущерба номер аренды парсим
 * из summary.
 */
function useActivityContext() {
  const active = useRentals();
  const archived = useArchivedRentals();
  const { data: clients = [] } = useApiClients();
  // Должники (открытые + закрытые) — чтобы события дел резолвили клиента «с кем».
  const { data: debtorsOpen } = useDebtorsList();
  const { data: debtorsClosed } = useDebtorsList({ closed: true });
  return useMemo(() => {
    const rentalById = new Map(
      [...active, ...archived].map((r) => [r.id, r] as const),
    );
    const clientById = new Map(clients.map((c) => [c.id, c] as const));
    const debtorById = new Map(
      [...(debtorsOpen?.items ?? []), ...(debtorsClosed?.items ?? [])].map(
        (d) => [d.id, d] as const,
      ),
    );
    const pad = (n: number) => `#${String(n).padStart(4, "0")}`;
    const forClient = (clientId: number): ActivityContextParts | undefined => {
      const c = clientById.get(clientId);
      return c ? { client: { id: c.id, name: c.name } } : undefined;
    };
    const forRental = (rentalId: number): ActivityContextParts | undefined => {
      const r = rentalById.get(rentalId);
      if (!r) return undefined;
      const c = clientById.get(r.clientId);
      const parts: ActivityContextParts = {
        rental: { id: rentalId, label: pad(rentalId) },
      };
      if (c) parts.client = { id: c.id, name: c.name };
      if (r.scooter) parts.scooter = { id: r.scooterId ?? 0, label: r.scooter };
      return parts;
    };
    return (item: ApiActivityItem): ActivityContextParts | undefined => {
      if (item.links?.rentalId) {
        const parts = forRental(item.links.rentalId);
        if (parts) return parts;
      }
      if (item.links?.clientId) return forClient(item.links.clientId);
      if (item.entity === "client" && item.action.startsWith("application_"))
        return undefined;
      if (item.entity === "rental" && item.entityId != null)
        return forRental(item.entityId);
      // Акт ущерба: номер аренды берём из summary «Аренда #NNNN: …».
      // (\S*, а НЕ \w*: \w в JS-регексе НЕ матчит кириллицу, из-за чего
      //  «Аренда» не парсилась и контекст «с кем/по какой аренде» был пуст.)
      if (item.entity === "damage_report") {
        const m = /аренд\S*\s*#?\s*0*(\d+)/i.exec(item.summary || "");
        if (m) return forRental(Number(m[1]));
      }
      // Дело-должник → клиент (имя «с кем»). entityId = id дела.
      if (item.entity === "debtor" && item.entityId != null) {
        const d = debtorById.get(item.entityId);
        if (d?.clientId != null) return forClient(d.clientId);
      }
      if (item.entity === "client" && item.entityId != null)
        return forClient(item.entityId);
      return undefined;
    };
  }, [active, archived, clients, debtorsOpen, debtorsClosed]);
}

/** #20: плоская строка контекста для compact-ленты (мобила/классика). */
function partsToString(p?: ActivityContextParts): string | undefined {
  if (!p) return undefined;
  const s = [p.client?.name, p.scooter?.label, p.rental?.label]
    .filter(Boolean)
    .join(" · ");
  return s || undefined;
}

/** #20: метка дня для разделителя ленты — «Сегодня» / «Вчера» / «12 июня». */
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOf = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays <= 0) return "Сегодня";
  if (diffDays === 1) return "Вчера";
  return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "long" });
}

function DayDivider({ label, date }: { label: string; date: string }) {
  const showDate = label === "Сегодня" || label === "Вчера";
  const dateStr = new Date(date).toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "long",
  });
  return (
    <div className="flex items-baseline gap-2 px-2.5 pb-1 pt-3 first:pt-1">
      <span className="text-[11px] font-bold uppercase tracking-wide text-blue-700">
        {label}
      </span>
      {showDate && <span className="text-[11px] text-muted-2">{dateStr}</span>}
    </div>
  );
}

/** #20: лента с разделителями по дням. compact=true — мобила/классика. */
function FeedList({
  items,
  resolveContext,
  compact,
  maxExtras,
}: {
  items: ApiActivityItem[];
  resolveContext: (item: ApiActivityItem) => ActivityContextParts | undefined;
  compact?: boolean;
  maxExtras?: number;
}) {
  let lastDay = "";
  return (
    <div className="flex flex-col">
      {items.map((it) => {
        const dl = dayLabel(it.createdAt);
        const showDivider = dl !== lastDay;
        lastDay = dl;
        return (
          <Fragment key={it.id}>
            {showDivider && <DayDivider label={dl} date={it.createdAt} />}
            <FeedRow
              it={it}
              parts={resolveContext(it)}
              compact={compact}
              maxExtras={maxExtras}
            />
          </Fragment>
        );
      })}
    </div>
  );
}

export function ActivityFeed({
  className,
  compact = false,
  onJournal,
}: {
  onJournal?: () => void;
  className?: string;
  compact?: boolean;
}) {
  // Всегда тянем ровно столько, сколько показываем на дашборде (5).
  // Полный журнал — через модалку с пагинацией.
  const { data: feed = [], isLoading } = useActivityLog(FEED_LIMIT);
  const revealed = useJournalAccess();
  const items = feed.map((row) => visibleAction(row, revealed));
  const [openFull, setOpenFull] = useState(false);
  const resolveContext = useActivityContext();

  return (
    <Card className={className}>
      <div className="mb-2.5 flex items-center justify-between">
        <h3
          className={
            compact
              ? "m-0 text-base font-bold"
              : "m-0 text-base font-bold tracking-[-0.005em]"
          }
        >
          Последние действия
        </h3>
        <div className="flex items-center gap-2">
          {items.length > 0 && (
            <span className="hidden rounded-full bg-surface-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-2 sm:inline">
              обновляется каждые 30 с
            </span>
          )}
          <button
            type="button"
            onClick={onJournal ?? (() => setOpenFull(true))}
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-surface-soft px-3 py-1.5 text-xs font-semibold text-ink-2 transition-colors hover:bg-blue-50 hover:text-blue-700"
          >
            <Maximize2 size={12} /> Весь журнал
          </button>
        </div>
      </div>

      {isLoading && items.length === 0 ? (
        <SectionLoader compact label="Загружаем данные…"/>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2.5 py-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-soft text-muted-2">
            <Activity size={22} />
          </div>
          <div className="text-[13px] text-muted max-w-[260px]">
            Пока никаких действий не зафиксировано. Они появятся здесь, как
            только кто-то начнёт работать в системе.
          </div>
        </div>
      ) : (
        <FeedList
          items={items}
          resolveContext={resolveContext}
          compact={compact}
          maxExtras={3}
        />
      )}

      {openFull && (
        <FullJournalModal
          compact={compact}
          onClose={() => setOpenFull(false)}
        />
      )}
    </Card>
  );
}

/**
 * #20: строка ленты. compact (мобила/классика) — плотный <ActivityEventRow compact>,
 * клик по всей строке открывает связанную сущность. Иначе (десктоп «Последние
 * действия») — просторный feed-режим (вариант B): кликабельные клиент/скутер/аренда
 * по отдельности + сумма/время справа.
 */
function FeedRow({
  it,
  parts,
  compact,
  maxExtras,
}: {
  it: ApiActivityItem;
  parts?: ActivityContextParts;
  compact?: boolean;
  maxExtras?: number;
}) {
  const drawer = useDashboardDrawer();
  if (compact) {
    // Акт ущерба / долг: entityId — id акта/дела, поэтому ведём в связанную
    // аренду (резолвится в parts.rental) — там сам акт в карточке.
    const rentalCtxId = parts?.rental?.id ?? null;
    const clickable =
      (it.entityId != null &&
        (it.entity === "rental" ||
          it.entity === "scooter" ||
          (it.entity === "client" && !!parts?.client))) ||
      rentalCtxId != null;
    const handleClick = () => {
      if (it.entity === "rental" && it.entityId != null)
        drawer.openRental(it.entityId);
      else if (it.entity === "scooter" && it.entityId != null)
        drawer.openScooter(it.entityId);
      else if (it.entity === "client" && parts?.client)
        drawer.openClient(parts.client.id);
      else if (rentalCtxId != null) drawer.openRental(rentalCtxId);
    };
    return (
      <ActivityEventRow
        item={it}
        compact
        clickable={clickable}
        onOpen={handleClick}
        context={partsToString(parts)}
      />
    );
  }
  return (
    <ActivityEventRow
      item={it}
      feed
      contextParts={parts}
      maxExtras={maxExtras}
      onOpenClient={drawer.openClient}
      onOpenScooter={drawer.openScooter}
      onOpenRental={drawer.openRental}
    />
  );
}

export function FullJournalModal({
  onClose,
}: {
  compact?: boolean;
  onClose: () => void;
}) {
  const resolveContext = useActivityContext();
  return <Journal onClose={onClose} resolveContext={resolveContext} />;
}
