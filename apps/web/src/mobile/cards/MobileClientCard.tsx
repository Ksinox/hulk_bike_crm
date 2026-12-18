import { ClientOverview, ClientStatement } from "@/pages/clients/ClientOverview";
import { DebtBrief } from "@/pages/clients/DebtBrief";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Bike,
  ChevronLeft,
  Pencil,
  Trash2,
  Inbox,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getClientDetails, type Client } from "@/lib/mock/clients";
import {
  RentalsTab,
  InstalmentsTab,
  IncidentsTab,
  DocsTab,
} from "@/pages/clients/ClientCardTabs";
import { AddClientModal } from "@/pages/clients/AddClientModal";
import { EntityNotes } from "@/components/EntityNotes";
import { ClientTimelineTab, ClientSections } from "@/pages/clients/ClientSections";
import { pendingRentalDraft } from "@/lib/clientRentalHistory";
import { useClientRentalHistory } from "@/lib/api/rentals";
import { useDashboardDrawer } from "@/pages/dashboard/DashboardDrawer";
import {
  useApplicationsByClient,
  useClearRentalDraft,
} from "@/lib/api/clientApplications";
import { NewApplicationModal } from "@/pages/clients/NewApplicationModal";
import { NewRentalModal } from "@/pages/rentals/NewRentalModal";
import { MODEL_LABEL } from "@/lib/mock/rentals";
import { toast, confirmDialog } from "@/lib/toast";
import { ClientDebtorsTab } from "@/pages/clients/ClientDebtorsTab";
import {
  getActiveRentalByClient,
  useRentalsByClient,
} from "@/pages/rentals/rentalsStore";
import { navigate } from "@/app/navigationStore";
import type { CardTab } from "@/pages/clients/ClientCard";
import { TABLET_CARD_COLUMNS, TABLET_PAD_X, TABLET_PAD_X_HEADER } from "../tablet";

function daysWord(n: number): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return "день";
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return "дня";
  return "дней";
}

function fmt(n: number): string {
  return n.toLocaleString("ru-RU");
}

/**
 * Мобильная карточка клиента — отдельный нативный экран (не переиспользование
 * десктопной ClientCard). Те же данные/хуки и под-компоненты табов, но
 * вертикальная мобильная вёрстка: герой с аватаром среднего размера, телефоны
 * с «позвонить/копировать», быстрые действия, KPI 2×N, плашки долгов, заметки,
 * табы лентой. Бизнес-логика денег не дублируется — открывает те же экраны.
 */
export function MobileClientCard({
  client,
  onBack,
}: {
  client: Client;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<CardTab>("rentals");
  const [editOpen, setEditOpen] = useState(false);
  const [appPreviewOpen, setAppPreviewOpen] = useState(false);
  const d = useMemo(() => getClientDetails(client), [client]);
  const applicationsQ = useApplicationsByClient(client.id);
  const sourceApplication = applicationsQ.data?.[0] ?? null;
  const history = useClientRentalHistory(client.id);
  const rentalDraftApp = pendingRentalDraft(sourceApplication, history.ready ? history.rows : undefined);
  // Во время выдачи инвалидация может прийти до onCreated. Держим форму до её закрытия.
  const [openedDraftId, setOpenedDraftId] = useState<number | null>(null);
  const clearDraftMut = useClearRentalDraft();
  const removeRentalDraft = async () => {
    if (!rentalDraftApp) return;
    const ok = await confirmDialog({
      title: "Удалить предзаполненную аренду?",
      message:
        "Сбросим выбранные в заявке модель, срок и экипировку. Клиент и заявка останутся.",
      confirmText: "Удалить",
      danger: true,
    });
    if (!ok) return;
    await clearDraftMut.mutateAsync(rentalDraftApp.id);
    toast.success("Предзаполненная аренда удалена");
  };
  const rentalsForClient = useRentalsByClient(client.id);
  const drawer = useDashboardDrawer();
  const activeRental = useMemo(
    () => getActiveRentalByClient(client.id, rentalsForClient),
    [client.id, rentalsForClient],
  );
  const debtorCases = client.debtorCases ?? [];
  const activeDebtor = debtorCases.find((c) => c.active) ?? null;

  const tabs: { id: CardTab; label: string }[] = [
    { id: "rentals", label: "Аренды" },
    ...(debtorCases.length > 0
      ? [{ id: "debtor" as CardTab, label: "Долговая история" }]
      : []),
    { id: "timeline", label: "Лента событий" },
    { id: "instalments", label: "Аренда с выкупом" },
    { id: "incidents", label: "Инциденты" },
    { id: "docs", label: "Документы" },
  ];

  return (
    <div className="fixed inset-0 z-[55] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-bg animate-slide-in-right">
      {/* Шапка экрана: назад · «Клиент» · редактировать */}
      <header className={cn("flex h-14 shrink-0 items-center gap-1 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)]", TABLET_PAD_X_HEADER)}>
        <button
          type="button"
          onClick={onBack}
          className="flex h-11 w-11 items-center justify-center rounded-full text-muted active:bg-surface-soft"
          aria-label="Назад"
        >
          <ChevronLeft size={24} />
        </button>
        <h1 className="min-w-0 flex-1 truncate font-display text-[17px] font-bold text-ink">
          Клиент
        </h1>
        <ClientStatement id={client.id} compact/>
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          className="flex h-11 w-11 items-center justify-center rounded-full text-muted active:bg-surface-soft"
          aria-label="Редактировать"
        >
          <Pencil size={19} />
        </button>
      </header>

      <main
        className={cn(
          "min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden p-3 pb-8 overscroll-contain",
          TABLET_PAD_X,
          // Планшет лёжа: блоки в два столбца — карточка видна разом, а не
          // тянется колонкой во всю ширину (правка заказчика 21.09).
          TABLET_CARD_COLUMNS,
        )}
      >
        <section className="rounded-2xl bg-surface px-4 pt-4 pb-1 shadow-card-sm landscape:[column-span:all]">
        <ClientOverview client={client} active={activeRental} history={history} rentals={rentalsForClient}
        application={sourceApplication} openApplication={()=>setAppPreviewOpen(true)}/>
        </section>

        {/* ===== Плашки ===== */}
        {/* Предзаполненную заявку прячем, если у клиента есть активная аренда. */}
        {rentalDraftApp && !activeRental && (
          <div className="rounded-2xl bg-blue-50 p-3 text-[13px] text-blue-900 ring-1 ring-inset ring-blue-100">
            <div className="flex items-start gap-2">
              <Inbox size={16} className="mt-0.5 shrink-0 text-blue-600" />
              <div className="min-w-0 flex-1">
                <b>Есть предзаполненная аренда из заявки.</b>
                <div className="mt-0.5 text-[12px] text-blue-900/80">
                  {[
                    rentalDraftApp.requestedModelName ??
                      (rentalDraftApp.requestedModel
                        ? ((MODEL_LABEL as Record<string, string>)[
                            rentalDraftApp.requestedModel
                          ] ?? rentalDraftApp.requestedModel)
                        : null),
                    rentalDraftApp.requestedDays
                      ? `${rentalDraftApp.requestedDays} ${daysWord(rentalDraftApp.requestedDays)}`
                      : null,
                    (rentalDraftApp.requestedEquipmentIds?.length ?? 0) > 0
                      ? `экип.: ${rentalDraftApp.requestedEquipmentIds!.length} поз.`
                      : null,
                    rentalDraftApp.requestedStartDate
                      ? `с ${rentalDraftApp.requestedStartDate.slice(8, 10)}.${rentalDraftApp.requestedStartDate.slice(5, 7)}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "клиент указал пожелания в анкете"}
                </div>
              </div>
            </div>
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                onClick={() => setOpenedDraftId(rentalDraftApp.id)}
                className="flex flex-[2] items-center justify-center gap-1.5 rounded-xl bg-green py-2.5 text-[13px] font-bold text-white active:scale-[0.99]"
              >
                <Bike size={15} /> Оформить аренду
              </button>
              <button
                type="button"
                onClick={removeRentalDraft}
                disabled={clearDraftMut.isPending}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white py-2.5 text-[13px] font-semibold text-red-ink ring-1 ring-inset ring-red-100 active:scale-[0.99] disabled:opacity-50"
              >
                <Trash2 size={15} /> Удалить
              </button>
            </div>
          </div>
        )}
        {client.blacklisted && (
          <Banner tone="red" icon={<Ban size={16} />}>
            <b>Клиент в чёрном списке.</b> Причина: {d.blReason || "—"}
            <span className="ml-1 text-[11px] opacity-70">
              {d.blDate} · {d.blBy}
            </span>
          </Banner>
        )}
        <DebtBrief cases={debtorCases}/>
        {!activeDebtor && (client.unpaidDamageDebt ?? 0) > 0 && (
          // 23.10: ущерб ведётся делом в «Должниках» — тап открывает дело.
          <button
            type="button"
            data-client-damage
            className="w-full text-left"
            onClick={() => {
              const c = (client.debtorCases ?? []).find(
                (x) => x.type === "damage" && x.active,
              );
              navigate(c ? { route: "debtors", debtorId: c.id } : { route: "debtors" });
            }}
          >
            <Banner tone="red" icon={<AlertTriangle size={16} />}>
              <b>Долг по ущербу: {fmt(client.unpaidDamageDebt ?? 0)} ₽</b>
              <div className="text-[12px] opacity-80">
                {(() => {
                  const ds = (client.debtorCases ?? []).filter(
                    (x) => x.type === "damage" && x.active,
                  );
                  return ds.length > 0
                    ? `в «Должниках» · ${ds.map((x) => `дело ${x.caseNumber}`).join(", ")} →`
                    : "по всем актам клиента (включая завершённые аренды)";
                })()}
              </div>
            </Banner>
          </button>
        )}
        {client.debt > 0 && (
          <Banner tone="orange" icon={<AlertTriangle size={16} />}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <b>Долг за аренду: {fmt(client.debt)} ₽</b>
                <div className="text-[12px] opacity-80">
                  {client.comment || "по последней аренде"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const target =
                    activeRental ??
                    rentalsForClient
                      .slice()
                      .sort((a, b) => b.id - a.id)
                      .find((r) => (r.sum ?? 0) > 0);
                  if (!target) return;
                  if (drawer.inDrawer) drawer.openRentalChain(target.id);
                  else
                    navigate({
                      route: "rentals",
                      rentalId: target.id,
                      openTab: "debt",
                    });
                }}
                disabled={!activeRental && rentalsForClient.length === 0}
                className="shrink-0 rounded-full bg-white px-3 py-1.5 text-[12px] font-bold text-orange-ink shadow-card-sm active:scale-95 disabled:opacity-50"
              >
                Записать оплату
              </button>
            </div>
          </Banner>
        )}

        {/* ===== Заметки ===== */}
        <section className="rounded-2xl border border-border bg-surface-soft/40 p-3">
          <EntityNotes entity="client" entityId={client.id} />
        </section>

        <div className="landscape:[column-span:all]">
          <ClientSections tab={tab} tabs={tabs} select={setTab}/>
        </div>
        <section className="landscape:[column-span:all]">
          {tab === "rentals" && <RentalsTab client={client} />}
          {tab === "debtor" && <ClientDebtorsTab cases={debtorCases} />}
          {tab === "timeline" && <ClientTimelineTab clientId={client.id} />}
          {tab === "instalments" && <InstalmentsTab clientId={client.id} />}
          {tab === "incidents" && <IncidentsTab client={client} />}
          {tab === "docs" && <DocsTab key={client.id} client={client} d={d} />}
        </section>

      </main>

      {editOpen && (
        <AddClientModal editing={client} onClose={() => setEditOpen(false)} />
      )}
      {appPreviewOpen && sourceApplication && (
        <NewApplicationModal
          application={sourceApplication}
          readOnly
          onLater={() => setAppPreviewOpen(false)}
          onConvertNow={() => setAppPreviewOpen(false)}
        />
      )}

      {/* Продолжение оформления аренды из предзаявки (NewRentalModal
          адаптивна под телефон). После создания гасим черновик. */}
      {sourceApplication && openedDraftId === sourceApplication.id && (
        <NewRentalModal
          initialClientId={client.id}
          initialModelFilter={sourceApplication.requestedModel ?? undefined}
          initialDays={sourceApplication.requestedDays ?? undefined}
          initialEquipmentIds={sourceApplication.requestedEquipmentIds ?? undefined}
          initialStart={sourceApplication.requestedStartDate ?? undefined}
          onClose={() => setOpenedDraftId(null)}
          onCreated={() => {
            setOpenedDraftId(null);
            toast.success("Аренда создана");
          }}
        />
      )}
    </div>
  );
}

function Banner({
  tone,
  icon,
  children,
}: {
  tone: "red" | "orange";
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-2xl p-3 text-[13px]",
        tone === "red"
          ? "bg-red-soft/70 text-red-ink"
          : "bg-orange-soft/70 text-orange-ink",
      )}
    >
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
