import {MessageLinks} from "@/pages/Messages";
import { ClientStickerBoard, ClientStickerLauncher } from "@/pages/clients/ClientStickerBoard";
import { useClientRentalClock } from "@/pages/clients/clientRentalView";
import { CreateDealMenu } from "@/pages/clients/CreateDealMenu";
import { ClientOverview, ClientStatement, ClientContactStatus } from "@/pages/clients/ClientOverview";
import { useMemo, useState } from "react";
import {
  Ban,
  Bike,
  ChevronLeft,
  Trash2,
  Inbox,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getClientDetails, type Client } from "@/lib/mock/clients";
import { AddClientModal } from "@/pages/clients/AddClientModal";
import { ClientSections } from "@/pages/clients/ClientSections";
import { pendingRentalDraft } from "@/lib/clientRentalHistory";
import { useClientRentalHistory } from "@/lib/api/rentals";
import {
  useApplicationsByClient,
  useClearRentalDraft,
} from "@/lib/api/clientApplications";
import { NewApplicationModal } from "@/pages/clients/NewApplicationModal";
import { NewRentalModal } from "@/pages/rentals/NewRentalModal";
import { MODEL_LABEL } from "@/lib/mock/rentals";
import { toast, confirmDialog } from "@/lib/toast";
import {
  getActiveRentalByClient,
  useRentalsByClient,
} from "@/pages/rentals/rentalsStore";
import type { CardTab } from "@/pages/clients/ClientCard";
import { TABLET_PAD_X, TABLET_PAD_X_HEADER } from "../tablet";

function daysWord(n: number): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return "день";
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return "дня";
  return "дней";
}

export function MobileClientCard({
  client,
  onBack,
}: {
  client: Client;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<CardTab>("timeline");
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
  const activeRental = useMemo(
    () => getActiveRentalByClient(client.id, rentalsForClient),
    [client.id, rentalsForClient],
  );
  const rentalNow = useClientRentalClock(!!activeRental);

  return (
    <div className="fixed inset-0 z-[55] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-bg animate-slide-in-right">
      <ClientStickerBoard key={client.id} clientId={client.id}>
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
        <ClientStickerLauncher/>
      </header>

      <main
        className={cn(
          "min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden cp-mobile p-3 pb-8 overscroll-contain",
          TABLET_PAD_X,
        )}
      >
        <ClientOverview openDebts={()=>setTab("debtor")} mobile edit={()=>setEditOpen(true)} now={rentalNow} client={client} active={activeRental} history={history} rentals={rentalsForClient}
        application={sourceApplication} openApplication={()=>setAppPreviewOpen(true)}>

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
            <b>Клиент в чёрном списке.</b> Причина: {client.blacklistReason || "—"}
            <span className="ml-1 text-[11px] opacity-70">
              {d.blDate} · {d.blBy}
            </span>
          </Banner>
        )}
        <MessageLinks relation={"client="+client.id}/>
        <ClientSections tab={tab} select={setTab} client={client} rentals={history.rows} details={d} now={rentalNow} />
        </ClientOverview>
      </main>
      </ClientStickerBoard>
      <footer className="cp-dock">
        <CreateDealMenu client={client}/>
        <ClientContactStatus id={client.id}/>
        <ClientStatement id={client.id} compact/>
      </footer>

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
