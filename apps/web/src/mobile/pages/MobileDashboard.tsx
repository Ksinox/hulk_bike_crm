import { SalesInPeriod } from "@/pages/dashboard/SalesInPeriod";
import { isAwaitingPayment, ruDate } from "@/lib/debtors/types";
import { useState } from "react";
import {
  AlarmClock,
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  Clock,
  Maximize2,
  Phone,
  Wallet,
  Zap,
} from "lucide-react";
import { useRentals } from "@/pages/rentals/rentalsStore";
import { useScooterNaming } from "@/lib/scooterNaming";
import { RentalCard } from "@/pages/rentals/RentalCard";
import { ErrorBoundary } from "@/app/ErrorBoundary";
import { navigate } from "@/app/navigationStore";
import { useReminders } from "@/lib/api/reminders";
import type { RouteId } from "@/app/route";
import { useMe } from "@/lib/api/auth";
import { useApiScooters } from "@/lib/api/scooters";
import type { ApiScooter } from "@/lib/api/types";
import { ActivityFeed, FullJournalModal } from "@/pages/dashboard/ActivityFeed";
import { ParkLoadGauge } from "@/pages/dashboard/ParkLoadGauge";
import { useBillingPeriodRevenue } from "@/lib/useRevenue";
import { MobileRevenueScreen } from "./MobileRevenueScreen";
import { RowCallButton, useCallClient } from "../call";
import { usePageFab } from "../fab";
import { MobileBottomSheet } from "../BottomSheet";
import {
  DEAL_TYPES,
  READY_TYPES,
  openDeal,
} from "@/pages/clients/CreateDealMenu";
import { NewRentalModal } from "@/pages/rentals/NewRentalModal";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { NUMBER_ROWS, compareByRentalNumber, numberRow } from "@/lib/scooterOrder";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { ElectricMark, NoNumberMark, PetrolMark } from "@/components/PowerTypeBadge";
import { useTabletLayout } from "@/lib/useIsMobile";
import { TABLET_MASONRY_2 } from "../tablet";
import {
  formatRub,
  greetingByHour,
  useDashboardMetrics,
  type DashboardMetrics,
  type DebtorNoRentalItem,
  type OverdueItem,
  type ReturnItem,
} from "@/pages/dashboard/useDashboardMetrics";
import { TABLET_PAD_X, TABLET_PAD_X_HEADER } from "../tablet";
import { TabletHome } from "./TabletHome";

/**
 * Мобильный дашборд. Переиспользует тот же data-хук, что и десктоп
 * (useDashboardMetrics) — источник данных один, расходиться цифры не могут.
 * Раскладка одноколоночная под телефон: KPI-сетка 2×2, статус парка,
 * возвраты сегодня и просрочки.
 */
export function MobileDashboard({
  onSelect,
}: {
  onSelect: (id: RouteId) => void;
}) {
  const { data: me } = useMe();
  /** Планшет: верхние плашки — одним рядом, а не колонкой во всю ширину. */
  const tabletLayout = useTabletLayout();
  const m = useDashboardMetrics({ withActivity: true });
  // Есть ли электротранспорт — от этого зависит раскладка верхних плиток.
  const hasElectro = m.rentableElectro > 0 || m.activeElectroCount > 0;
  const rev = useBillingPeriodRevenue("all");
  const [revenueOpen, setRevenueOpen] = useState(false);
  // #172: открытие карточки аренды из строк просрочки/возврата + звонок.
  const rentals = useRentals();
  const [journalOpen, setJournalOpen] = useState(false);
  const [openRentalId, setOpenRentalId] = useState<number | null>(null);
  // Полноэкранный список ВСЕХ просрочек (с дашборда «Все →»): звонок + карточка.
  const [overdueListOpen, setOverdueListOpen] = useState(false);
  const { callClient, callSheet } = useCallClient();
  // Напоминания — тот же источник, что на десктопе (01.09).
  const { data: remindersData } = useReminders();
  const reminders = remindersData?.items ?? [];

  // Пункт 5: «Новая сделка» с главного экрана — лист типов сделки
  // (та же механика, что «Создать сделку» у клиента; живая пока «Аренда»).
  const [dealSheetOpen, setDealSheetOpen] = useState(false);
  const [newRentalOpen, setNewRentalOpen] = useState(false);
  usePageFab(
    "Сделка",
    () => setDealSheetOpen(true),
    journalOpen || openRentalId != null || overdueListOpen || revenueOpen || newRentalOpen || dealSheetOpen,
  );

  if (m.isLoading) {
    return <DashboardSkeleton />;
  }

  const openRental =
    openRentalId != null
      ? rentals.find((r) => r.id === openRentalId) ?? null
      : null;
  return (
    <div className="flex flex-col gap-4">
      {/* 22.10: у планшета своя главная — TabletHome (крупно, одна очередь
          звонков, парк с номерами). Ниже — телефонная. Окна (карточка
          аренды, все просрочки, выручка, сделка) общие. */}
      {tabletLayout ? (
        <TabletHome
          m={m}
          meName={me?.name}
          revenue={{ start:rev.period.start,end:rev.period.end,total: rev.total, count: rev.count, label: rev.period.label }}
          reminders={reminders}
          onRevenue={() => setRevenueOpen(true)}
          onJournal={() => setJournalOpen(true)}
          onOpenRental={setOpenRentalId}
          onCall={(name, phones) => callClient(name, phones)}
          onSelect={onSelect}
        />
      ) : (
      <>
      {/* Приветствие */}
      <div>
        <div className="text-[13px] font-medium text-muted">
          {greetingByHour()}
          {me?.name ? `, ${me.name.split(" ")[0]}` : ""}
        </div>
        <div className="font-display text-[22px] font-bold tracking-tight text-ink">
          Сводка на сегодня
        </div>
      </div>

      {/* Планшет лёжа: выручка, оба гейджа и «Поступит сегодня» — одним
          рядом. По отдельности каждая плашка растягивалась на 1180px и
          наполовину пустовала (правка заказчика 21.09). */}
      <div
        className={cn(
          "flex flex-col gap-4",
          // Планшет: кругам нужно место — в них видно и заливку, и подписи
          // рядом (как на компьютере), поэтому они шире остальных плашек.
          // Стоя: сверху выручка и «поступит», под ними два круга во всю
          // половину — иначе круг сжимается и подписи уезжают вниз.
          tabletLayout &&
            "grid items-stretch gap-3 landscape:grid-cols-[minmax(0,1.15fr)_minmax(0,1.35fr)_minmax(0,1.35fr)_minmax(0,0.8fr)] portrait:grid-cols-2",
        )}
      >
      {/* Выручка — тап открывает банковскую сводку (графики/показатели). */}
      <button
        type="button"
        onClick={() => setRevenueOpen(true)}
        className={cn(
          "relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-600 to-blue-700 p-4 text-left text-white shadow-card active:scale-[0.99]",
          // Планшет стоя: выручка во всю ширину ряда, под ней три плашки.
          tabletLayout && "portrait:order-1",
        )}
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-white/70">
            Выручка · {rev.period.label}
          </span>
          <Maximize2 size={15} className="text-white/70" />
        </div>
        <div className="mt-1 font-display text-[32px] font-extrabold leading-none tabular-nums">
          {rev.total.toLocaleString("ru-RU")} ₽
        </div>
        <div className="mt-1 text-[12px] text-white/70">
          {rev.count} {plural(rev.count, ["платёж", "платежа", "платежей"])} ·
          нажмите для разбивки
        </div>
        <SalesInPeriod compact start={rev.period.start} end={rev.period.end} method="all"/>
      </button>

      {/* Загрузка парка — круг-гейдж (живая жидкость, объединяет загрузку парка
          и активные аренды) РЯДОМ с плашкой «Поступит сегодня». Плашки
          «Просрочено» / «Активных аренд» / «Загрузка парка» убраны: просрочки
          видны списком ниже, активные аренды и % загрузки — внутри круга. */}
      {/* Правка 27.08: два чипса парка стоят РЯДОМ (бензин + электро) — их
          логично сравнивать друг с другом, а не через «Поступит сегодня».
          Деньги переехали под них во всю ширину. Если электротранспорта нет,
          пара как раньше: парк + деньги. */}
      <div
        // 22.10: у карточек кругов на планшете высота «авто» (h-auto) — старый
        // Safari (iPad Pro 2017) считал их h-full не от ряда сетки, а от всего
        // контейнера (баги WebKit 260499 / 137730): круги вырастали до 600px
        // и наезжали на блоки ниже. Растягивает их по ряду сама сетка.
        className={cn(
          "grid grid-cols-2 items-stretch gap-3",
          tabletLayout && "contents",
        )}
      >
        <ParkLoadGauge
          title="Бензиновые"
          percent={m.loadPercent}
          active={m.activePetrolCount}
          rentable={m.rentableFleet}
          onClick={() => onSelect("fleet")}
          size={tabletLayout ? 118 : 92}
          layout={tabletLayout ? "row" : "stack"}
          className={cn("rounded-2xl p-3.5", tabletLayout && "portrait:order-3 h-auto p-4")}
        />
        {hasElectro ? (
          <ParkLoadGauge
            title="Электро"
            tone="electro"
            percent={m.loadPercentElectro}
            active={m.activeElectroCount}
            rentable={m.rentableElectro}
            onClick={() => onSelect("partners")}
            size={tabletLayout ? 118 : 92}
            layout={tabletLayout ? "row" : "stack"}
            className={cn("rounded-2xl p-3.5", tabletLayout && "portrait:order-4 h-auto p-4")}
          />
        ) : (
          <KpiTile
            icon={<Wallet size={16} />}
            tone="green"
            label="Поступит сегодня"
            value={m.todayIncoming > 0 ? formatRub(m.todayIncoming) : "0"}
            unit="₽"
            foot={
              m.todayIncomingCount > 0
                ? `${m.todayIncomingCount} ${plural(m.todayIncomingCount, ["возврат", "возврата", "возвратов"])}`
                : "нет возвратов"
            }
          />
        )}
      </div>

      {hasElectro && (
        <KpiTile
          wide={!tabletLayout}
          className={tabletLayout ? "portrait:order-2" : undefined}
          icon={<Wallet size={18} />}
          tone="green"
          label="Поступит сегодня"
          value={m.todayIncoming > 0 ? formatRub(m.todayIncoming) : "0"}
          unit="₽"
          foot={
            m.todayIncomingCount > 0
              ? `${m.todayIncomingCount} ${plural(m.todayIncomingCount, ["возврат", "возврата", "возвратов"])}`
              : "нет возвратов"
          }
        />
      )}
      </div>

      {/* Планшет: блоки сводки — в две колонки КЛАДКОЙ, без пустот: если
          «Напоминания» короче «Просрочек», следующий блок («Парк») сам
          встаёт под них, а не ждёт конца ряда (правило заказчика 21.09). */}
      <div className={cn("flex flex-col gap-3", TABLET_MASONRY_2)}>
      {/* Напоминания: кому звонить про платёж по выкупу и когда выплата
          инвестору. Паритет с десктопом (01.09). */}
      {reminders.length > 0 && (
        <Section
          title="Напоминания"
          count={reminders.length}
          icon={<AlarmClock size={15} />}
          tone={remindersData?.counts.overdue ? "red" : undefined}
        >
          {reminders.slice(0, 6).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() =>
                r.link?.section === "rassrochki"
                  ? navigate({ route: "rassrochki", buyoutDealId: r.link.entityId })
                  : navigate({ route: "partners" })
              }
              className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left active:bg-surface-soft"
            >
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  r.urgency === "overdue"
                    ? "bg-red"
                    : r.urgency === "today"
                      ? "bg-orange"
                      : "bg-blue",
                )}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold text-ink">
                  {r.title}
                </span>
                <span className="block truncate text-[12px] text-muted">
                  {r.subtitle}
                </span>
              </span>
              {r.amount != null && (
                <span className="shrink-0 text-[13.5px] font-bold tabular-nums text-ink-2">
                  {r.amount.toLocaleString("ru-RU")} ₽
                </span>
              )}
              {r.phone && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    callClient(r.title, [r.phone]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.stopPropagation();
                      callClient(r.title, [r.phone]);
                    }
                  }}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-soft text-green-ink"
                >
                  <Phone size={15} />
                </span>
              )}
            </button>
          ))}
        </Section>
      )}

      {/* #дашборд: долги (просрочки + висящие) подняты НАД парком — заказчик:
          горящие деньги первыми, парк ниже (на мобиле тоже). */}
      {/* Просрочки */}
      <Section
        title="Просрочки"
        count={m.overdueCount}
        icon={<AlertTriangle size={15} />}
        tone="red"
        onMore={m.overdueCount > 0 ? () => setOverdueListOpen(true) : undefined}
      >
        {m.overdue.length === 0 ? (
          <EmptyRow text="Просрочек нет — все аренды в графике" />
        ) : (
          m.overdue
            .slice(0, 6)
            .map((o) => (
              <OverdueRow
                key={o.rentalId}
                item={o}
                onOpen={() => setOpenRentalId(o.rentalId)}
                onCall={() =>
                  callClient(o.clientName, [o.clientPhone, o.clientPhone2])
                }
              />
            ))
        )}
      </Section>

      {/* F4 + #25 → 23.10: долги в «Должниках» — дела по ущербу и по
          закрытым арендам (одна точка правды с разделом «Должники»).
          Тап → само дело. Пусто → секцию не рендерим. */}
      {m.debtorsNoRental.length > 0 && (
        <Section
          title="В «Должниках»"
          count={m.debtorsNoRental.length}
          icon={<Wallet size={15} />}
          tone="red"
        >
          {m.debtorsNoRental.map((d) => (
            <DebtorNoRentalRow
              key={d.debtorId}
              item={d}
              onOpen={() => navigate({ route: "debtors", debtorId: d.debtorId })}
              onCall={() => callClient(d.clientName, [d.clientPhone])}
            />
          ))}
        </Section>
      )}

      {/* Статус парка — теперь ПОД долгами. */}
      <MobileParkGrid metrics={m} />

      {/* Возвраты сегодня */}
      <Section
        title="Возвраты сегодня"
        count={m.returnsToday.length}
        icon={<Clock size={15} />}
      >
        {m.returnsToday.length === 0 ? (
          <EmptyRow text="Сегодня никто не возвращает" />
        ) : (
          m.returnsToday
            .slice(0, 6)
            .map((r) => (
              <ReturnRow
                key={r.rentalId}
                item={r}
                onOpen={() => setOpenRentalId(r.rentalId)}
                onCall={() =>
                  callClient(r.clientName, [r.clientPhone, r.clientPhone2])
                }
              />
            ))
        )}
      </Section>

      {/* Последние действия — лента журнала (как в десктоп-CRM). */}
      <ActivityFeed compact onJournal={() => setJournalOpen(true)} />

      </div>
      </>
      )}

      {/* Сохраняем ленту, фильтры и открытые детали при повороте телефона. */}
      {journalOpen && <FullJournalModal compact onClose={() => setJournalOpen(false)} />}

      {revenueOpen && (
        <MobileRevenueScreen scope="all" onClose={() => setRevenueOpen(false)} />
      )}

      {/* Полный список просрочек («Все →»): ВСЕ должники, у каждого — звонок
          (кнопка справа) и тап по строке → карточка аренды. Модуль «Должники»
          не задействуем: это быстрый операционный список просрочек. */}
      {overdueListOpen && (
        <div className="fixed inset-0 z-[50] flex h-[100dvh] min-h-0 flex-col bg-bg animate-slide-in-right">
          <header className={cn("flex items-center gap-2 border-b border-border bg-surface px-2 py-2.5", TABLET_PAD_X_HEADER)}>
            <button
              type="button"
              onClick={() => setOverdueListOpen(false)}
              aria-label="Назад"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted active:bg-surface-soft"
            >
              <ChevronLeft size={22} />
            </button>
            <div className="min-w-0">
              <div className="font-display text-[18px] font-extrabold leading-tight text-ink">
                Все просрочки
              </div>
              <div className="text-[12px] text-muted">
                {m.overdueCount}{" "}
                {plural(m.overdueCount, ["должник", "должника", "должников"])} ·
                долг {formatRub(m.overdueSum)} ₽
              </div>
            </div>
          </header>
          <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain p-3", TABLET_PAD_X)}>
            {m.overdue.length === 0 ? (
              <EmptyRow text="Просрочек нет — все аренды в графике" />
            ) : (
              <div className="flex flex-col divide-y divide-border rounded-2xl bg-surface px-3 shadow-card">
                {m.overdue.map((o) => (
                  <OverdueRow
                    key={o.rentalId}
                    item={o}
                    onOpen={() => setOpenRentalId(o.rentalId)}
                    onCall={() =>
                      callClient(o.clientName, [o.clientPhone, o.clientPhone2])
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* #172: тап по строке просрочки/возврата → полноэкранная карточка
          аренды (те же блоки и заметки, что на десктопе). Кнопка «Позвонить» —
          это плавающий FAB внутри самой карточки (drawerChrome), отдельную
          здесь НЕ дублируем (баг: на дашборде было две кнопки звонка). */}
      {openRental && (
        <div className="fixed inset-0 z-[55] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-surface animate-slide-in-right">
          <ErrorBoundary key={openRental.id}>
            <RentalCard
              rental={openRental}
              drawerChrome
              onClose={() => setOpenRentalId(null)}
              onSwapped={(id) => setOpenRentalId(id)}
            />
          </ErrorBoundary>
        </div>
      )}

      {/* Выбор номера для звонка (если у клиента два телефона) — общий
          нижний лист из mobile/call. */}
      {callSheet}

      {/* Нижний лист «Новая сделка» — крупные пункты под палец. 07.09:
          типы те же, что на компьютере (READY_TYPES), включая «Ремонт»;
          раньше на мобиле жила только «Аренда». */}
      {dealSheetOpen && (
        <MobileBottomSheet onClose={() => setDealSheetOpen(false)}>
          {({ close }) => (
            <div className="px-4 pt-1">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-2">
                Новая сделка
              </div>
              <div className="mb-3 text-[17px] font-bold text-ink">
                Что оформляем?
              </div>
              <div className="flex flex-col gap-2">
                {DEAL_TYPES.map((dt) => {
                  const Icon = dt.icon;
                  const enabled = READY_TYPES.includes(dt.id);
                  return (
                    <button
                      key={dt.id}
                      type="button"
                      disabled={!enabled}
                      onClick={
                        enabled
                          ? () => {
                              close();
                              window.setTimeout(() => {
                                if (dt.id === "rental") setNewRentalOpen(true);
                                else openDeal(dt.id);
                              }, 290);
                            }
                          : undefined
                      }
                      className={cn(
                        "flex min-h-[64px] w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors",
                        enabled
                          ? "border-blue-200 bg-blue-50/60 active:bg-blue-100"
                          : "border-border bg-surface-soft opacity-60",
                      )}
                    >
                      <div
                        className={cn(
                          "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
                          enabled ? "bg-blue-600 text-white" : "bg-surface text-muted-2",
                        )}
                      >
                        <Icon size={20} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
                          {dt.label}
                          {!enabled && (
                            <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-2">
                              скоро
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[12px] text-muted">{dt.hint}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </MobileBottomSheet>
      )}

      {/* Создание аренды из листа сделки (модалка уже адаптивна). */}
      {newRentalOpen && (
        <NewRentalModal
          onClose={() => setNewRentalOpen(false)}
          onCreated={(r) => {
            setNewRentalOpen(false);
            toast.success("Аренда создана");
            navigate({ route: "rentals", rentalId: r.id });
          }}
        />
      )}
    </div>
  );
}

/* ───────────────────────── KPI-плитка ───────────────────────── */

type Tone = "green" | "red" | "blue" | "neutral";

const toneStyles: Record<Tone, { icon: string; value: string }> = {
  green: { icon: "bg-green-soft text-green-ink", value: "text-ink" },
  red: { icon: "bg-red-soft text-red-ink", value: "text-red" },
  blue: { icon: "bg-blue-50 text-blue-600", value: "text-ink" },
  neutral: { icon: "bg-surface-soft text-muted", value: "text-ink" },
};

function KpiTile({
  icon,
  tone,
  label,
  value,
  unit,
  foot,
  onClick,
  wide,
  className,
}: {
  icon: React.ReactNode;
  tone: Tone;
  label: string;
  value: string;
  unit?: string;
  foot: string;
  onClick?: () => void;
  /** Плитка во всю ширину: раскладка в строку, иначе справа пустует место. */
  wide?: boolean;
  className?: string;
}) {
  const s = toneStyles[tone];
  if (wide) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={!onClick}
        className={cn(
          "flex items-center gap-3 rounded-2xl bg-surface p-3.5 text-left shadow-card",
          onClick && "active:scale-[0.98]",
          className,
        )}
      >
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
            s.icon,
          )}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-medium leading-tight text-muted">
            {label}
          </div>
          <div className="mt-0.5 text-[11px] leading-tight text-muted-2">
            {foot}
          </div>
        </div>
        <div className="flex shrink-0 items-baseline gap-1">
          <span
            className={cn(
              "font-display text-[26px] font-bold leading-none tabular-nums",
              s.value,
            )}
          >
            {value}
          </span>
          {unit && (
            <span className="text-[13px] font-semibold text-muted">{unit}</span>
          )}
        </div>
        {onClick && <ArrowRight size={14} className="shrink-0 text-muted-2" />}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        "flex flex-col gap-2 rounded-2xl bg-surface p-3.5 text-left shadow-card",
        onClick && "active:scale-[0.98]",
        className,
      )}
    >
      <div className="flex items-center justify-between">
        <span
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-lg",
            s.icon,
          )}
        >
          {icon}
        </span>
        {onClick && <ArrowRight size={14} className="text-muted-2" />}
      </div>
      <div className="text-[11px] font-medium leading-tight text-muted">
        {label}
      </div>
      <div className="flex items-baseline gap-1">
        <span
          className={cn(
            "font-display text-[26px] font-bold leading-none tabular-nums",
            s.value,
          )}
        >
          {value}
        </span>
        {unit && (
          <span className="text-[13px] font-semibold text-muted">{unit}</span>
        )}
      </div>
      <div className="text-[11px] leading-tight text-muted-2">{foot}</div>
    </button>
  );
}

/* ───────────────────────── статус парка (цветные квадраты) ─────────────── */

// Производный статус плитки — зеркало логики десктопного ParkPanel
// (computeTileStatus). Цвета совпадают с десктопом.
type ParkTile =
  | "rented"
  | "overdue"
  | "late_today"
  | "pool"
  | "ready"
  | "repair"
  | "for_sale"
  | "sold"
  | "disassembly";

const PARK_TILE_CLS: Record<ParkTile, string> = {
  rented: "bg-blue",
  overdue: "bg-red",
  late_today: "bg-blue ring-2 ring-red/50",
  pool: "bg-green",
  ready: "bg-surface-soft border border-border-strong",
  repair: "bg-orange",
  for_sale: "bg-purple",
  sold: "bg-border",
  disassembly: "bg-ink",
};

const PARK_LEGEND: { id: ParkTile; label: string }[] = [
  { id: "rented", label: "в аренде" },
  { id: "overdue", label: "просрочка / ущерб" },
  { id: "late_today", label: "опаздывает" },
  { id: "pool", label: "готов" },
  { id: "ready", label: "не распределён" },
  { id: "repair", label: "ремонт" },
  { id: "for_sale", label: "продажа" },
];

function parkTileOf(s: ApiScooter, m: DashboardMetrics): ParkTile {
  if (s.baseStatus === "sold") return "sold";
  if (s.baseStatus === "disassembly") return "disassembly";
  if (s.baseStatus === "for_sale" || s.baseStatus === "buyout") return "for_sale";
  if (s.baseStatus === "repair") return "repair";
  if (m.overdueScooterIds.has(s.id) || m.damageDebtScooterIds.has(s.id))
    return "overdue";
  if (m.pastDueTodayScooterIds.has(s.id)) return "late_today";
  if (m.anyActiveRentalByScooter.has(s.id)) return "rented";
  if (s.baseStatus === "rental_pool") return "pool";
  return "ready";
}

function MobileParkGrid({ metrics }: { metrics: DashboardMetrics }) {
  const { data: scooters = [] } = useApiScooters();
  const { data: modelsCatalog = [] } = useApiScooterModels();
  const electricModels = new Set(modelsCatalog.filter((m) => m.isElectric).map((m) => m.id));
  const live = scooters.filter((s) => !s.archivedAt && !s.deletedAt);
  // 15.10: ряды как на компьютере — бензин, электро (молния на квадрате),
  // без номера; у бензина и электро своя нумерация.
  const tiles = [...live]
    .sort((a, b) => compareByRentalNumber(a, b))
    .map((s) => ({
      id: s.id,
      name: s.name,
      status: parkTileOf(s, metrics),
      row: numberRow(s),
      electric:
        s.rentalSlot != null
          ? s.slotPool === "electric"
          : s.modelId != null && electricModels.has(s.modelId),
    }));
  const rows = NUMBER_ROWS.map((r) => ({ ...r, list: tiles.filter((t) => t.row === r.key) })).filter(
    (r) => r.list.length > 0,
  );
  const withHeads = rows.length > 1;

  const counts = tiles.reduce<Record<string, number>>((acc, t) => {
    acc[t.status] = (acc[t.status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="rounded-2xl bg-surface p-3.5 shadow-card">
      <div className="mb-2.5 text-[12px] font-semibold text-muted">
        Парк · {live.length} скутеров
      </div>
      {/* Сетка цветных квадратов — по одному на скутер, цвет = состояние. */}
      <div className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <div key={r.key}>
            {withHeads && (
              <div className="mb-1.5 flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-ink">
                {r.key === "electric" ? (
                  <ElectricMark size="sm" />
                ) : r.key === "petrol" ? (
                  <PetrolMark size="sm" />
                ) : (
                  <NoNumberMark />
                )}
                <span>{r.label}</span>
                <span className="tabular-nums text-muted-2">· {r.list.length}</span>
                {r.hint && (
                  <span className="truncate font-normal text-muted-2">— {r.hint}</span>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {r.list.map((t) => (
                <span
                  key={t.id}
                  title={t.name}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-[7px]",
                    PARK_TILE_CLS[t.status],
                    t.status === "ready" || t.status === "sold" ? "text-muted-2" : "text-white",
                  )}
                >
                  {t.electric && <Zap size={12} strokeWidth={2.6} className="fill-current" />}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      {/* Легенда со счётчиками — только присутствующие статусы. */}
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-border pt-3 text-[11px] text-muted">
        {PARK_LEGEND.filter((l) => (counts[l.id] ?? 0) > 0).map((l) => (
          <span key={l.id} className="inline-flex items-center gap-1.5">
            <span className={cn("h-2.5 w-2.5 rounded-[3px]", PARK_TILE_CLS[l.id])} />
            {l.label} · {counts[l.id]}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ───────────────────────── секции-списки ───────────────────────── */

function Section({
  title,
  count,
  icon,
  tone,
  onMore,
  children,
}: {
  title: string;
  count: number;
  icon: React.ReactNode;
  tone?: "red";
  onMore?: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl bg-surface p-3.5 shadow-card">
      <div className="mb-2 flex items-center gap-2">
        <span className={cn("text-muted", tone === "red" && "text-red")}>
          {icon}
        </span>
        <h3 className="text-[14px] font-bold text-ink">{title}</h3>
        {count > 0 && (
          <span
            className={cn(
              "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold",
              tone === "red" ? "bg-red-soft text-red-ink" : "bg-surface-soft text-muted",
            )}
          >
            {count}
          </span>
        )}
        {onMore && (
          <button
            type="button"
            onClick={onMore}
            className="ml-auto flex items-center gap-0.5 text-[12px] font-semibold text-blue-600"
          >
            Все <ArrowRight size={13} />
          </button>
        )}
      </div>
      <div className="flex flex-col divide-y divide-border">{children}</div>
    </section>
  );
}

function ReturnRow({
  item,
  onOpen,
  onCall,
}: {
  item: ReturnItem;
  onOpen: () => void;
  onCall: () => void;
}) {
  const hasPhone = !!(item.clientPhone || item.clientPhone2);
  const naming = useScooterNaming();
  return (
    <div className="flex items-center gap-2 py-1">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-1.5 text-left active:bg-surface-soft"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-ink">
            {item.clientName}
          </div>
          <div className="truncate text-[11px] text-muted">
            {naming.render(item.scooterName, { size: "sm" })}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[13px] font-bold tabular-nums text-ink">
            {formatRub(item.sum)} ₽
          </div>
          <div className="text-[11px] text-muted-2">
            {timeOf(item.endPlannedAt)}
          </div>
        </div>
      </button>
      {hasPhone && <RowCallButton onCall={onCall} />}
    </div>
  );
}

function OverdueRow({
  item,
  onOpen,
  onCall,
}: {
  item: OverdueItem;
  onOpen: () => void;
  onCall: () => void;
}) {
  const hasPhone = !!(item.clientPhone || item.clientPhone2);
  const naming = useScooterNaming();
  return (
    <div className="flex items-center gap-2 py-1">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-1.5 text-left active:bg-surface-soft"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-ink">
            {item.clientName}
          </div>
          <div className="truncate text-[11px] text-muted">
            {naming.render(item.scooterName, { size: "sm" })}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[13px] font-bold tabular-nums text-red">
            {formatRub(item.debt)} ₽
          </div>
          <div className="text-[11px] text-muted-2">
            {item.daysOverdue}{" "}
            {plural(item.daysOverdue, ["день", "дня", "дней"])}
          </div>
        </div>
      </button>
      {hasPhone && <RowCallButton onCall={onCall} />}
    </div>
  );
}

function caseReason(d: { type: string; paymentDueDate: string | null; caseNumber: string }): string {
  const what =
    d.type === "damage" ? "Ущерб" : d.type === "rental_overdue" ? "Долг аренды" : "Долг";
  return isAwaitingPayment(d)
    ? `${what} · ждём оплату до ${ruDate(d.paymentDueDate)}`
    : `${what} · дело ${d.caseNumber}`;
}

function DebtorNoRentalRow({
  item,
  onOpen,
  onCall,
}: {
  item: DebtorNoRentalItem;
  onOpen: () => void;
  onCall: () => void;
}) {
  const hasPhone = !!item.clientPhone;
  return (
    <div className="flex items-center gap-2 py-1">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-1.5 text-left active:bg-surface-soft"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-ink">
            {item.clientName}
          </div>
          <div className="truncate text-[11px] text-muted">
            {caseReason(item)}
          </div>
        </div>
        <div className="shrink-0 text-[13px] font-bold tabular-nums text-red">
          {formatRub(item.amount)} ₽
        </div>
      </button>
      {hasPhone && <RowCallButton onCall={onCall} />}
    </div>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <div className="py-3 text-[12px] text-muted-2">{text}</div>;
}

/* ───────────────────────── скелет загрузки ───────────────────────── */

function DashboardSkeleton() {
  return (
    <div className="flex animate-pulse flex-col gap-4">
      <div className="h-12 w-2/3 rounded-xl bg-surface" />
      <div className="grid grid-cols-2 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 rounded-2xl bg-surface" />
        ))}
      </div>
      <div className="h-24 rounded-2xl bg-surface" />
      <div className="h-40 rounded-2xl bg-surface" />
    </div>
  );
}

/* ───────────────────────── utils ───────────────────────── */

function timeOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

function plural(n: number, forms: [string, string, string]): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}
