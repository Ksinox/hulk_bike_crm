import { ClientTurnoverDetails } from "@/pages/clients/ClientTurnoverDetails";
import { DebtBrief } from "@/pages/clients/DebtBrief";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Bike,
  Check,
  ChevronLeft,
  Copy,
  FileText,
  MessageCircle,
  Pencil,
  Phone,
  PhoneOff,
  Scale,
  Send,
  Trash2,
  Inbox,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { whatsappLink, telegramLink } from "@/lib/messengers";
import { openMaxChat, MaxIcon } from "@/components/MessengerButtons";
import { getClientDetails, SOURCE_LABEL, type Client } from "@/lib/mock/clients";
import {
  RentalsTab,
  InstalmentsTab,
  IncidentsTab,
  DocsTab,
} from "@/pages/clients/ClientCardTabs";
import { AddClientModal } from "@/pages/clients/AddClientModal";
import {
  clientStore,
  useClientExtraPhone,
  useClientUnreachable,
} from "@/pages/clients/clientStore";
import { ClientPhoto } from "@/pages/clients/ClientPhoto";
import { EntityNotes } from "@/components/EntityNotes";
import { CreateDealMenu } from "@/pages/clients/CreateDealMenu";
import { useActivityTimeline } from "@/lib/api/activity";
import { pendingRentalDraft } from "@/lib/clientRentalHistory";
import { useClientRentalHistory } from "@/lib/api/rentals";
import { useClientStats } from "@/lib/useClientStats";
import { ActivityTimelineSection } from "@/pages/rentals/ActivityTimelineSection";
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
import { scooterModelName } from "@/components/ScooterName";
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

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}`;
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fallthrough */
    }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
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
  const phone2 = useClientExtraPhone(client.id);
  const unreachable = useClientUnreachable(client.id);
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
  const stats = useClientStats(client.id);
  const { totalPaid: totalTurnover, totalDays: totalRentedDays } = stats;
  const deposit = client.depositBalance ?? 0;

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
          className="flex h-10 w-10 items-center justify-center rounded-full text-muted active:bg-surface-soft"
          aria-label="Назад"
        >
          <ChevronLeft size={24} />
        </button>
        <h1 className="min-w-0 flex-1 truncate font-display text-[17px] font-bold text-ink">
          Клиент
        </h1>
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          className="flex h-10 w-10 items-center justify-center rounded-full text-muted active:bg-surface-soft"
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
        {/* ===== Герой: аватар + имя + бейджи + телефоны ===== */}
        <section className="rounded-2xl bg-surface p-4 shadow-card-sm">
          <div className="flex items-start gap-3.5">
            <ClientPhoto client={client} size="lg" />
            <div className="min-w-0 flex-1">
              <h2
                className={cn(
                  "font-display text-[20px] font-extrabold leading-tight text-ink",
                  client.blacklisted && "line-through decoration-red/60",
                )}
              >
                {client.name}
              </h2>
              <div className="mt-1 text-[11px] text-muted-2">
                id #{String(client.id).padStart(4, "0")} · {client.added} ·{" "}
                {SOURCE_LABEL[client.source]}
              </div>
              {/* Бейджи статусов */}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {client.blacklisted && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-soft px-2 py-0.5 text-[11px] font-bold text-red-ink">
                    <Ban size={12} /> Чёрный список
                  </span>
                )}
                {unreachable && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-orange-soft px-2 py-0.5 text-[11px] font-bold text-orange-ink">
                    <PhoneOff size={12} /> Не на связи
                  </span>
                )}
                {activeRental && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate({ route: "rentals", rentalId: activeRental.id })
                    }
                    className="inline-flex items-center rounded-full bg-green-soft px-2 py-0.5 text-[11px] font-bold text-green-ink active:bg-green/20"
                  >
                    аренда {scooterModelName(activeRental.scooter)}
                  </button>
                )}
                {activeDebtor && (
                  <button
                    type="button"
                    onClick={() => navigate({route:"debtors",debtorId:activeDebtor.id})}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
                      activeDebtor.problem
                        ? "bg-red-soft text-red-ink"
                        : "bg-orange-soft text-orange-ink",
                    )}
                  >
                    {activeDebtor.problem ? (
                      <>
                        <AlertTriangle size={12} /> Проблемный
                      </>
                    ) : (
                      <>
                        <Scale size={12} /> Должник
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          {sourceApplication && (
            <button
              type="button"
              onClick={() => setAppPreviewOpen(true)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 active:bg-blue-100"
            >
              <Inbox size={12} />
              Через заявку #{sourceApplication.id}
              {sourceApplication.submittedAt && (
                <span className="text-blue-700/70">
                  · {formatShortDate(sourceApplication.submittedAt)}
                </span>
              )}
            </button>
          )}

          {/* Телефоны — крупно, тач-таргеты «позвонить» / «копировать» */}
          <div className="mt-3 space-y-1.5">
            <PhoneRow phone={client.phone} primary />
            {phone2 && <PhoneRow phone={phone2} />}
          </div>

          {/* KPI упакованы в герой (заполняют пустое место под телефоном). */}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3">
            <Kpi
              label="Оборот"
              value={stats.ready ? `${fmt(totalTurnover)} ₽` : stats.pendingLabel}
              tone={totalTurnover > 0 ? "green" : "gray"}
            />
            <Kpi
              label="Оплата / день"
              value={activeRental ? `${fmt(activeRental.rate)} ₽` : "—"}
              tone={activeRental ? "blue" : "gray"}
            />
            <Kpi
              label="Дней в аренде"
              value={
                !stats.ready ? stats.pendingLabel : totalRentedDays > 0
                  ? `${totalRentedDays} ${daysWord(totalRentedDays)}`
                  : "—"
              }
              tone={totalRentedDays > 0 ? "blue" : "gray"}
            />
            <Kpi
              label="Депозит"
              value={deposit > 0 ? `${fmt(deposit)} ₽` : "0 ₽"}
              tone={deposit > 0 ? "green" : "gray"}
            />
          </div>
          <ClientTurnoverDetails stats={stats}/>
        </section>

        {/* ===== Главные действия ===== Позвонить + Создать сделку (главные),
            Написать в WhatsApp/Telegram, и слим-тумблер «не на связи». */}
        <section className="space-y-2">
          {/* Главные: позвонить по основному номеру + создать сделку */}
          <div className="grid grid-cols-2 gap-2">
            <a
              href={`tel:${client.phone.replace(/\s/g, "")}`}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-600 text-[14px] font-bold text-white active:scale-[0.98]"
            >
              <Phone size={17} />
              Позвонить
            </a>
            <CreateDealMenu client={client} block />
          </div>
          {/* Пункт 3: Написать — WhatsApp / Telegram / MAX (по основному номеру) */}
          <div className="grid grid-cols-3 gap-2">
            <a
              href={whatsappLink(client.phone)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-green/10 text-[13.5px] font-bold text-green ring-1 ring-inset ring-green/20 active:scale-[0.98]"
            >
              <MessageCircle size={17} />
              WhatsApp
            </a>
            <a
              href={telegramLink(client.phone)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-sky-100 text-[13.5px] font-bold text-sky-600 ring-1 ring-inset ring-sky-200 active:scale-[0.98]"
            >
              <Send size={16} />
              Telegram
            </a>
            <button
              type="button"
              onClick={() => openMaxChat(client.phone)}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-indigo-50 text-[13.5px] font-bold text-indigo-600 ring-1 ring-inset ring-indigo-200 active:scale-[0.98]"
            >
              <MaxIcon size={16} />
              MAX
            </button>
          </div>
          {/* «Не на связи» — вторичный слим-тумблер статуса */}
          <button
            type="button"
            onClick={() => clientStore.setUnreachable(client.id, !unreachable)}
            className={cn(
              "flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl text-[12.5px] font-semibold active:scale-[0.99]",
              unreachable
                ? "bg-orange-soft text-orange-ink"
                : "bg-surface-soft text-muted-2",
            )}
          >
            <PhoneOff size={14} />
            {unreachable ? "На связи" : "Отметить «не на связи»"}
          </button>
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

        {/* ===== Табы пилюлями (Apple-style segmented, прокручиваемые) ===== */}
        {/* Планшет лёжа: пилюли во всю ширину карточки и с переносом —
            в колонке хвост вкладок обрезался. */}
        <div className="no-scrollbar -mx-3 overflow-x-auto px-3 landscape:[column-span:all]">
          <div className="flex w-max gap-1.5 landscape:w-full landscape:flex-wrap">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
                  tab === t.id
                    ? "bg-ink text-white"
                    : "bg-surface-soft text-muted",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <section className="landscape:[column-span:all]">
          {tab === "rentals" && <RentalsTab client={client} />}
          {tab === "debtor" && <ClientDebtorsTab cases={debtorCases} />}
          {tab === "timeline" && <ClientTimelineTab clientId={client.id} />}
          {tab === "instalments" && <InstalmentsTab clientId={client.id} />}
          {tab === "incidents" && <IncidentsTab d={d} />}
          {tab === "docs" && <DocsTab key={client.id} client={client} d={d} />}
        </section>

        {/* ===== Выписка — второстепенное действие, в самом низу ===== */}
        <button
          type="button"
          onClick={() => {
            const base =
              import.meta.env.VITE_API_URL?.replace(/\/$/, "") ??
              "http://localhost:4000";
            window.open(
              `${base}/api/clients/${client.id}/statement?format=html`,
              "_blank",
              "noopener",
            );
          }}
          className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-border text-[13px] font-semibold text-muted active:bg-surface-soft"
        >
          <FileText size={15} /> Финансовая выписка
        </button>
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

function PhoneRow({ phone, primary }: { phone: string; primary?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <a
        href={`tel:${phone.replace(/\s/g, "")}`}
        className={cn(
          "flex min-h-[44px] flex-1 items-center gap-2 rounded-xl bg-surface-soft px-3 tabular-nums active:bg-border",
          primary
            ? "text-[16px] font-bold text-ink"
            : "text-[14px] font-semibold text-ink-2",
        )}
      >
        <Phone size={16} className="text-blue-600" />
        {phone}
        {!primary && (
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-2">
            доп
          </span>
        )}
      </a>
      {/* Прямой чат по номеру. У основного номера связь — в главных кнопках
          (Позвонить/WhatsApp/Telegram), поэтому иконки тут только у доп-номера,
          чтобы не дублировать. */}
      {!primary && (
        <>
          <a
            href={whatsappLink(phone)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Написать в WhatsApp"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-green/10 text-green active:scale-90"
          >
            <MessageCircle size={18} />
          </a>
          <button
            type="button"
            onClick={() => openMaxChat(phone)}
            aria-label="MAX: скопировать номер и открыть поиск"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 active:scale-90"
          >
            <MaxIcon size={17} />
          </button>
          <a
            href={telegramLink(phone)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Написать в Telegram"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-600 active:scale-90"
          >
            <Send size={17} />
          </a>
        </>
      )}
      <button
        type="button"
        onClick={async () => {
          await copyText(phone);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        }}
        aria-label="Скопировать номер"
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors",
          copied ? "bg-green-soft text-green-ink" : "bg-surface-soft text-muted-2 active:bg-border",
        )}
      >
        {copied ? <Check size={18} /> : <Copy size={16} />}
      </button>
    </div>
  );
}

// Компактная KPI-плитка — маленькая (по ТЗ: «не такие здоровые»).
function Kpi({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "blue" | "green" | "gray" | "red";
}) {
  return (
    <div
      className={cn(
        "flex flex-col rounded-xl px-2.5 py-2",
        tone === "green"
          ? "bg-green-soft/60"
          : tone === "red"
            ? "bg-red-soft/60"
            : tone === "blue"
              ? "bg-blue-50"
              : "bg-surface-soft",
      )}
    >
      <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-2">
        {label}
      </div>
      <div className="mt-0.5 font-display text-[15px] font-extrabold leading-none text-ink">
        {value}
      </div>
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

function ClientTimelineTab({ clientId }: { clientId: number }) {
  const q = useActivityTimeline("client", clientId);
  return (
    <ActivityTimelineSection
      items={q.data?.items ?? []}
      loading={q.isLoading}
    />
  );
}
