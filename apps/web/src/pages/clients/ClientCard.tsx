import {MessageLinks} from "@/pages/Messages";
import { ClientStickerBoard } from "@/pages/clients/ClientStickerBoard";
import { useClientRentalClock } from "./clientRentalView";
import { clientStore } from "./clientStore";
import { ClientOverview } from "@/pages/clients/ClientOverview";
import { useMemo, useState } from "react";
import {
  Ban,
  Bike,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  getClientDetails,
  type Client,
} from "@/lib/mock/clients";
import { MODEL_LABEL } from "@/lib/mock/rentals";
import { NewRentalModal } from "@/pages/rentals/NewRentalModal";
import { toast, confirmDialog } from "@/lib/toast";
import { AddClientModal } from "./AddClientModal";
import { SequentialNamingModal } from "./SequentialNamingModal";
import type { UploadedFile } from "./DocUpload";
import { ClientSections } from "@/pages/clients/ClientSections";
import { pendingRentalDraft } from "@/lib/clientRentalHistory";
import { useClientRentalHistory } from "@/lib/api/rentals";
import {
  useApplicationsByClient,
  useClearRentalDraft,
} from "@/lib/api/clientApplications";
import { NewApplicationModal } from "./NewApplicationModal";
import { Inbox } from "lucide-react";
import {
  getActiveRentalByClient,
  useRentalsByClient,
} from "@/pages/rentals/rentalsStore";

export type CardTab =
  | "rentals"
  | "debtor"
  | "timeline"
  | "notes"
  | "turnover"
  | "instalments"
  | "incidents"
  | "docs";

function daysWord(n: number): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return "день";
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return "дня";
  return "дней";
}

export function ClientCard({ client, panelActions }: { client: Client; panelActions?: React.ReactNode }) {
  const [tab, setTab] = useState<CardTab>("timeline");
  const [editOpen, setEditOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<UploadedFile[] | null>(null);
  const d = useMemo(() => getClientDetails(client), [client]);
  const applicationsQ = useApplicationsByClient(client.id);
  const sourceApplication = applicationsQ.data?.[0] ?? null;
  const [appPreviewOpen, setAppPreviewOpen] = useState(false);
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
        "Сбросим выбранные в заявке модель, срок и экипировку. Сам клиент и заявка останутся. Действие нельзя отменить.",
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

  const handleDroppedFiles = (list: FileList) => {
    const uploaded: UploadedFile[] = [];
    for (const f of Array.from(list)) {
      const uf: UploadedFile = { name: f.name, size: f.size };
      if (f.type.startsWith("image/") || f.type === "application/pdf") {
        uf.thumbUrl = URL.createObjectURL(f);
      }
      uploaded.push(uf);
    }
    if (uploaded.length === 0) return;
    setPendingFiles(uploaded);
  };


  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-col gap-3"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) {
          handleDroppedFiles(e.dataTransfer.files);
        }
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-40 flex animate-backdrop-in flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-blue-600 bg-blue-50/90 backdrop-blur-sm">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-blue-600 shadow-card">
            <UploadCloud size={28} />
          </div>
          <div className="font-display text-[20px] font-extrabold text-blue-700">
            Отпустите — добавим в карточку {client.name.split(" ")[0]}
          </div>
          <div className="text-[12px] text-blue-700/80">
            После загрузки дадим название каждому файлу
          </div>
        </div>
      )}

      <ClientStickerBoard key={client.id} clientId={client.id}>
      <ClientOverview panelActions={panelActions} openDebts={()=>setTab("debtor")} now={rentalNow} client={client} active={activeRental} history={history} rentals={rentalsForClient}
        application={sourceApplication} openApplication={()=>setAppPreviewOpen(true)} edit={()=>setEditOpen(true)}>

        {/* Banners */}
        {/* Предзаполненную заявку показываем только если у клиента НЕТ активной
            аренды — иначе она не нужна (клиент уже катается). */}
        {rentalDraftApp && !activeRental && (
          <RentalDraftNotice rentalDraftApp={rentalDraftApp} resume={() => setOpenedDraftId(rentalDraftApp.id)}
            removeRentalDraft={removeRentalDraft} pending={clearDraftMut.isPending}/>
        )}
        {client.blacklisted && (
          <div className="flex items-start gap-2 rounded-[14px] bg-red-soft/70 p-3 text-[13px] text-red-ink">
            <Ban size={16} className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <b>Клиент в чёрном списке.</b>{" "}
              <span className="break-words">{client.blacklistReason || "Причина не указана"}</span>
            </div>
          </div>
        )}
        <MessageLinks relation={"client="+client.id}/>
        <ClientSections tab={tab} select={setTab} client={client} rentals={history.rows} details={d} now={rentalNow} />
      </ClientOverview>
      </ClientStickerBoard>

      {editOpen && (
        <AddClientModal editing={client} onClose={() => setEditOpen(false)} />
      )}

      {pendingFiles && pendingFiles.length > 0 && (
        <SequentialNamingModal
          files={pendingFiles}
          onComplete={(named) => {
            clientStore.addExtraDocs(client.id, named);
            setPendingFiles(null);
            setTab("docs");
          }}
          onCancel={() => setPendingFiles(null)}
        />
      )}

      {appPreviewOpen && sourceApplication && (
        <NewApplicationModal
          application={sourceApplication}
          readOnly
          onLater={() => setAppPreviewOpen(false)}
          onConvertNow={() => setAppPreviewOpen(false)}
        />
      )}

      {/* Продолжение оформления аренды из предзаявки клиента. Префилл —
          модель/срок/экипировка/дата из заявки. После создания гасим
          черновик (clear-rental-draft), чтобы баннер не висел. Договор
          откроется сам (единый flow NewRentalModal). */}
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

export function RentalDraftNotice({ rentalDraftApp, resume, removeRentalDraft, pending }: {
  rentalDraftApp: Pick<NonNullable<ReturnType<typeof pendingRentalDraft>>, "requestedModelName" | "requestedModel" | "requestedDays" | "requestedEquipmentIds" | "requestedStartDate">;
  resume: () => void;
  removeRentalDraft: () => void;
  pending?: boolean;
}) {
  return (
    <div className="flex items-start gap-2.5 rounded-[14px] bg-blue-50 p-3 text-[13px] text-blue-900 ring-1 ring-inset ring-blue-100">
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
              ? `экипировка: ${rentalDraftApp.requestedEquipmentIds!.length} поз.`
              : null,
            rentalDraftApp.requestedStartDate
              ? `с ${rentalDraftApp.requestedStartDate.slice(8, 10)}.${rentalDraftApp.requestedStartDate.slice(5, 7)}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ") || "клиент указал пожелания в анкете"}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={resume}
            className="inline-flex items-center gap-1.5 rounded-full bg-green px-3 py-1.5 text-[12px] font-bold text-white shadow-card-sm transition-colors hover:bg-green-ink"
          >
            <Bike size={13} /> Продолжить оформление аренды
          </button>
          <button
            type="button"
            onClick={removeRentalDraft}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12px] font-semibold text-red-ink ring-1 ring-inset ring-red-100 transition-colors hover:bg-red-soft/50 disabled:opacity-50"
          >
            <Trash2 size={13} /> Удалить
          </button>
        </div>
      </div>
    </div>
  );
}
