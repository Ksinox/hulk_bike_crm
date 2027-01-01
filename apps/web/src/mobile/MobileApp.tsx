import { Messages, useMessageCount } from "@/pages/Messages";
import { FittingPage } from "@/fitting/FittingPage";
import { NotificationsBell } from "@/pages/clients/NotificationsBell";
import { DealJournalButton } from "@/pages/dashboard/DealJournalButton";
import { EquipmentCatalog } from "@/pages/fleet/EquipmentCatalog";
import { useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { Calculator, Plus, ReceiptText } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTabletLayout } from "@/lib/useIsMobile";
import type { RouteId } from "@/app/route";
import { useMe, useLogout } from "@/lib/api/auth";
import { usePerms } from "@/lib/permissions";
import { openCalculator } from "@/lib/calc/calcStore";
import { FabProvider, usePageFab, type PageFab } from "./fab";
import { BottomTabsSlotProvider } from "./BottomTabs";
import { openDeal } from "@/pages/clients/CreateDealMenu";
import { useSheetDrag, SheetHandle } from "./ui";
import {
  buildMoreItems,
  logoutIcon as LogoutIcon,
  moreIcon as MoreIcon,
  routeTitle,
  tabItems,
  type MobileNavItem,
} from "./nav";
import { MobileDashboard } from "./pages/MobileDashboard";
import { MobileRentals } from "./pages/MobileRentals";
import { MobileClients } from "./pages/MobileClients";
import { MobileScooters } from "./pages/MobileScooters";
import { MobileApplications } from "./pages/MobileApplications";
import { Debtors } from "@/pages/debtors/Debtors";
import { MobileService } from "./pages/MobileService";
import { MobileStaff } from "./pages/MobileStaff";
import { MobileProgress } from "./pages/MobileProgress";
import { MobileSettings } from "./pages/MobileSettings";
import { Documents } from "@/pages/documents/Documents";
import { MobilePlaceholder } from "./pages/MobilePlaceholder";
import { Partners } from "@/pages/partners/Partners";
import { Sales } from "@/pages/sales/Sales";
import { Finance } from "@/pages/finance/Finance";
import { Analytics } from "@/pages/analytics/Analytics";
import { Buyout } from "@/pages/buyout/Buyout";
import { ApprovalsBell } from "@/components/ApprovalsInbox";
import { DirectorCodeButton } from "@/components/DirectorCode";
import { DayReportDialog } from "@/components/DayReport";
import { TABLET_COLUMN } from "./tablet";
import { useNewSections } from "@/release/ReleaseTour";

/**
 * Корень мобильного слоя. Полностью отдельная оболочка: верхняя панель,
 * прокручиваемый контент и нижний таб-бар (iOS-подобный). Десктоп-код
 * (App → AppShell → Sidebar) не задействован.
 *
 * Источник навигации общий с десктопом — RouteId + onSelect из App,
 * поэтому выбранный раздел синхронизирован между режимами (localStorage).
 */
export function MobileApp({
  route,
  onSelect,
}: {
  route: RouteId;
  onSelect: (id: RouteId) => void;
}) {
  const { data: me } = useMe();
  const canManageStaff = me?.role === "creator" || me?.role === "director";
  const perms = usePerms();
  const unread = useMessageCount();
  const moreItems = buildMoreItems(canManageStaff, perms["data.finance"]).map(item=>item.id==="messages"&&unread?{...item,label:item.label+" · "+unread}:item);
  const [moreOpen, setMoreOpen] = useState(false);
  const [fab, setFab] = useState<PageFab | null>(null);
  /** Полоса над нижней панелью, куда раздел кладёт свой ряд разделов. */
  const [tabsSlot, setTabsSlot] = useState<HTMLElement | null>(null);
  /** Планшет: действие экрана переезжает в шапку (парящая кнопка накрывала список). */
  const tabletLayout = useTabletLayout();
  // 16.09 (заказчик): кнопка «Сделка» оставалась поверх открытого окна.
  // Пока на странице открыто любое окно или лист — кнопку не показываем.
  const mainRef = useRef<HTMLElement>(null);
  const [overlayOpen, setOverlayOpen] = useState(false);
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    let raf = 0;
    const check = () => {
      raf = 0;
      const open = [...el.querySelectorAll<HTMLElement>(".fixed.inset-0, [aria-modal='true']")].some(
        (x) => x.getClientRects().length > 0 && getComputedStyle(x).visibility !== "hidden",
      );
      setOverlayOpen(open);
    };
    const mo = new MutationObserver(() => {
      if (!raf) raf = requestAnimationFrame(check);
    });
    mo.observe(el, { childList: true, subtree: true });
    check();
    return () => {
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Пока смонтирован мобильный слой — лочим прокрутку самой страницы, чтобы
  // высота dvh-корня совпадала с видимой областью и нижний таб-бар не уезжал
  // под браузерный тулбар iOS. min-height body из index.css перекрываем на 0.
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prev = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      bodyMinH: body.style.minHeight,
    };
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.minHeight = "0";
    return () => {
      html.style.overflow = prev.htmlOverflow;
      body.style.overflow = prev.bodyOverflow;
      body.style.minHeight = prev.bodyMinH;
    };
  }, []);

  const go = (id: RouteId) => {
    onSelect(id);
    setMoreOpen(false);
  };

  return (
    // App-shell, устойчивый к iOS Safari и адаптивный к ЛЮБОМУ размеру
    // экрана (телефон/планшет, любая ширина/высота):
    //  • корень h-[100dvh] — динамическая высота вьюпорта (учитывает
    //    браузерный тулбар iOS, в отличие от 100vh/inset-0), страница
    //    залочена (см. useEffect выше) → ничего не «уезжает»;
    //  • шапка и нижний таб-бар — В ПОТОКЕ (shrink-0), не position:fixed
    //    (fixed у нижней кромки на iOS уходит под тулбар);
    //  • скроллится только <main>;
    //  • FAB — absolute внутри relative-корня (не fixed) по той же причине.
    <FabProvider set={setFab}>
      <BottomTabsSlotProvider slot={tabsSlot}>
      <div className="relative flex h-[100dvh] flex-col overflow-hidden bg-bg">
        {route!=="messages" && <MobileTopBar route={route} title={routeTitle(route)} finance={route === "finance"} />}

        <main
          ref={mainRef}
          className={route === "messages" || route === "fitting"
            ? "flex min-h-0 flex-1 overflow-hidden"
            : "min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-6 pt-3 overscroll-contain"}
        >
          {/* key={route} + fade — плавный переход между вкладками вместо резкой
              подмены контента. На планшете контент — колонкой по центру:
              строка списка во всю ширину 1180–1366px не читается (имя у
              левого края, сумма у правого). */}
          {route === "messages" ? <Messages/> : route === "fitting" ? <FittingPage /> : (
            <div key={route} className={cn("mx-auto w-full animate-page-in", TABLET_COLUMN)}>
              <MobilePage route={route} onSelect={go} />
            </div>
          )}
        </main>

        {/* Полоса для ряда разделов планшета: сюда «телепортируется»
            переключатель разделов страницы (см. mobile/BottomTabs). Пока
            раздел ничего не положил — полоса пустая и места не занимает. */}
        <div
          ref={setTabsSlot}
          className="shrink-0 empty:hidden [&:not(:empty)]:border-t [&:not(:empty)]:border-border [&:not(:empty)]:bg-bg [&:not(:empty)]:px-4 [&:not(:empty)]:py-2"
        />

        {(route==="rassrochki" || route==="rentals") && fab && !tabletLayout && !overlayOpen && !moreOpen && (
          <div className="shrink-0 border-t border-border bg-surface px-4 py-2">
            <button type="button" className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-[15px] font-bold text-white" data-tour="fab" onClick={fab.onClick}>
              <Plus size={19}/>{route === "rentals" ? "Новая аренда" : "Новый договор"}
            </button>
          </div>
        )}
        <MobileTabBar
          route={route}
          onSelect={go}
          onMore={() => setMoreOpen(true)}
          moreActive={moreOpen || isMoreRoute(route)}
          action={tabletLayout && !overlayOpen && !moreOpen ? fab : null}
        />

        {route!=="rassrochki" && route!=="rentals" && fab && !tabletLayout && !overlayOpen && !moreOpen && (
          <button
            type="button"
            data-tour="fab"
            onClick={fab.onClick}
            // Правый край кнопки — по краю колонки контента (960px, см.
            // mobile/tablet.ts), а не экрана.
            className="absolute bottom-[calc(72px+env(safe-area-inset-bottom))] right-[max(1rem,calc((100%_-_960px)/2_+_1rem))] z-30 flex h-14 items-center gap-2 rounded-full bg-blue-600 px-5 text-[15px] font-bold text-white shadow-card-lg active:scale-95"
          >
            <Plus size={20} strokeWidth={2.5} />
            {fab.label}
          </button>
        )}

        {moreOpen && (
          <MoreSheet
            items={moreItems}
            activeRoute={route}
            onSelect={go}
            onClose={() => setMoreOpen(false)}
          />
        )}
      </div>
      </BottomTabsSlotProvider>
    </FabProvider>
  );
}

/* ───────────────────────── контент ───────────────────────── */

function MobilePage({
  route,
  onSelect,
}: {
  route: RouteId;
  onSelect: (id: RouteId) => void;
}) {
  switch (route) {
    case "dashboard":
      return <MobileDashboard onSelect={onSelect} />;
    case "rentals":
      return <MobileRentals />;
    case "clients":
      return <MobileClients />;
    case "warehouse":
      return <EquipmentCatalog embedded />;
    case "fleet":
      return <MobileScooters />;
    case "applications":
      return <MobileApplications />;
    case "debtors":
      // Паритет (20.09): раздел целиком, как на компьютере — очередь,
      // дело должника с заметками и звонками, платежи, новый должник.
      return (
        <div className="px-1 pb-4">
          <Debtors embedded />
        </div>
      );
    case "service":
      return <MobileService />;
    case "analytics":
      // Доска показателей: на телефоне те же плитки в одну-две колонки.
      return (
        <div className="px-1 pb-4">
          <Analytics />
        </div>
      );
    case "staff":
      return <MobileStaff />;
    case "whats-new":
    case "progress":
      return <MobileProgress />;
    case "sales":
      return <Sales onMobileSale={()=>openDeal("sale")}/>;
    case "rassrochki":
      // Раздел свёрстан адаптивно: списки — карточками, мастер выкупа
      // полноэкранный (паритет с десктопом).
      return (
        <WithFab label="Договор" onClick={() => openDeal("buyout")}>
          <Buyout />
        </WithFab>
      );
    case "partners":
      // Пункт 11: страница адаптивна (таблица со своим скроллом) —
      // переиспользуем десктопную в мобильной обёртке.
      return (
        <div className="px-1 pb-4">
          <Partners />
        </div>
      );
    case "settings":
    case "storage":
      return <MobileSettings />;
    case "finance":
      // Блок «Финансы» (20.09) свёрстан адаптивно: на телефоне те же данные
      // карточками, вкладки прокручиваются вбок.
      return (
        <div className="px-1 pb-4">
          <Finance embedded />
        </div>
      );
    case "docs":
      // Паритет (20.09): шаблоны и прейскурант правятся и с телефона.
      return (
        <div className="px-1 pb-4">
          <Documents embedded />
        </div>
      );
    default:
      return <MobilePlaceholder route={route} />;
  }
}

/* ───────────────────────── верхняя панель ───────────────────────── */

function MobileTopBar({ title, finance, route }: { title: string; finance: boolean; route: RouteId }) {
  // Пункт 7: сводка дня (Z-отчёт) — доступна в любой момент с телефона.
  const [dayReportOpen, setDayReportOpen] = useState(false);
  // 22.10: на планшете шапка крупнее — экран держат на расстоянии руки.
  const tablet = useTabletLayout();
  return (
    <header className={cn("shrink-0 border-b border-border bg-surface px-4 pt-[env(safe-area-inset-top)]", tablet && "px-6")}>
      <div className={cn("mx-auto flex h-14 w-full items-center gap-3", tablet && "h-16 gap-4", finance && "gap-1.5", TABLET_COLUMN)}>
      <BrandLogo className={cn("h-9 w-9 rounded-[10px]", tablet && "h-11 w-11 rounded-xl")} />
      {finance ? <div id="finance-header" className="flex min-w-0 flex-1" /> : <h1 className={cn("min-w-0 truncate font-display text-[18px] font-bold tracking-tight text-ink", tablet && "text-[23px]")}>
        {route === "rassrochki" && !tablet ? "Выкуп" : title}
      </h1>}
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {(route === "sales" || route === "rassrochki") && <DealJournalButton compact key={route} section={route === "sales" ? "sales" : "buyout"}/>}
        <button
          type="button"
          aria-label="Сводка дня"
          onClick={() => setDayReportOpen(true)}
          className={cn(
            "flex h-10 w-10 items-center justify-center rounded-full text-muted transition-colors active:bg-surface-soft",
            tablet && "h-12 w-12",
          )}
        >
          <ReceiptText size={tablet ? 23 : 19} />
        </button>
        {/* Пункт 1: подтверждения ключа директора — сценарий «директор с
            телефона видит висящий запрос и подтверждает». */}
        {["dashboard","clients","rentals","debtors"].includes(route) && <NotificationsBell mobile />}
        <ApprovalsBell />
        <DirectorCodeButton compact />
      </div>
      </div>
      {dayReportOpen && (
        <DayReportDialog onClose={() => setDayReportOpen(false)} />
      )}
    </header>
  );
}

/* ───────────────────────── нижний таб-бар ───────────────────────── */

function MobileTabBar({
  route,
  onSelect,
  onMore,
  moreActive,
  action,
}: {
  route: RouteId;
  onSelect: (id: RouteId) => void;
  onMore: () => void;
  moreActive: boolean;
  /**
   * Планшет: действие экрана («+ Сделка», «+ Аренда») живёт в нижней панели
   * справа — своим местом, не парящей кнопкой поверх списка. Планшет держат
   * в руках, и большой палец достаёт до низа, а не до шапки (правка
   * заказчика 21.09).
   */
  action?: PageFab | null;
}) {
  const isNewSection = useNewSections();
  const moreHasNew = buildMoreItems(true).some((i) => isNewSection(i.id));
  // 22.10: на планшете вкладки как в iPadOS — значок и подпись в строку,
  // подпись читаемая (15px), а не телефонные 10px.
  const tablet = useTabletLayout();
  return (
    <nav className="shrink-0 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]">
      <div
        className={cn(
          "mx-auto flex h-[60px] max-w-md items-stretch justify-around px-1",
          action && "max-w-[1180px] justify-between gap-6 px-6",
          tablet && "h-[76px] max-w-none",
        )}
      >
        <div
          className={cn(
            action ? "flex flex-1 items-stretch justify-around gap-2" : "contents",
          )}
        >
        {tabItems.map((item) => (
          <TabButton
            key={item.id}
            item={item}
            active={!moreActive && route === item.id}
            onClick={() => onSelect(item.id)}
            tablet={tablet}
          />
        ))}
        <button
          type="button"
          data-tour="tab-more"
          onClick={onMore}
          className={cn(
            "relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl",
            tablet && "my-2 flex-row gap-2.5 rounded-2xl",
            tablet && moreActive && "bg-blue-50",
            moreActive ? "text-blue-600" : "text-muted",
          )}
        >
          {moreHasNew && (
            <span className="absolute right-[calc(50%-18px)] top-2 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-surface" />
          )}
          <MoreIcon size={tablet ? 24 : 22} strokeWidth={moreActive ? 2.4 : 2} />
          <span className={cn("text-[10px] font-semibold", tablet && "text-[16px]")}>Ещё</span>
        </button>
        </div>
        {action && (
          <button
            type="button"
            data-tour="fab"
            onClick={action.onClick}
            className={cn(
              "my-2 flex shrink-0 items-center gap-2 rounded-2xl bg-blue-600 px-7 text-[15px] font-bold text-white transition-transform active:scale-95",
              tablet && "px-8 text-[17px]",
            )}
          >
            <Plus size={tablet ? 22 : 20} strokeWidth={2.5} />
            {action.label}
          </button>
        )}
      </div>
    </nav>
  );
}

function TabButton({
  item,
  active,
  onClick,
  tablet = false,
}: {
  item: MobileNavItem;
  active: boolean;
  onClick: () => void;
  tablet?: boolean;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl transition-colors",
        tablet && "my-2 flex-row gap-2.5 rounded-2xl",
        tablet && active && "bg-blue-50",
        active ? "text-blue-600" : "text-muted",
      )}
    >
      <Icon size={tablet ? 24 : 22} strokeWidth={active ? 2.4 : 2} />
      <span className={cn("text-[10px] font-semibold", tablet && "text-[16px]")}>{item.label}</span>
    </button>
  );
}

/* ───────────────────────── шторка «Ещё» ───────────────────────── */

function MoreSheet({
  items,
  activeRoute,
  onSelect,
  onClose,
}: {
  items: MobileNavItem[];
  activeRoute: RouteId;
  onSelect: (id: RouteId) => void;
  onClose: () => void;
}) {
  const logoutMut = useLogout();
  const { handleProps, sheetStyle } = useSheetDrag(onClose);
  /** Планшет: меню разделов — окно по центру в шесть колонок. */
  const tabletLayout = useTabletLayout();
  const isNewSection = useNewSections();
  const handleLogout = async () => {
    try {
      await logoutMut.mutateAsync();
    } finally {
      window.location.reload();
    }
  };

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex flex-col justify-end bg-black/40 backdrop-blur-[2px]",
        // Планшет: меню разделов — окно по центру, а не шторка снизу,
        // которая на 820px не помещалась целиком (правка 21.09).
        tabletLayout && "items-center justify-center p-6",
      )}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={tabletLayout ? undefined : sheetStyle}
        className={cn(
          "mx-auto w-full max-w-[640px] rounded-t-3xl bg-surface px-4 pb-[calc(20px+env(safe-area-inset-bottom))] pt-3 shadow-card-lg animate-sheet-up",
          tabletLayout && "max-w-[820px] rounded-3xl px-6 pb-6 pt-6",
        )}
      >
        {!tabletLayout && <SheetHandle handleProps={handleProps} />}
        <div className={cn("grid grid-cols-4 gap-2", tabletLayout && "grid-cols-6 gap-3")}>
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeRoute;
            return (
              <button
                key={item.id}
                type="button"
                data-tour={`nav-${item.id}`}
                onClick={() => onSelect(item.id)}
                className={cn(
                  "relative flex flex-col items-center gap-1.5 rounded-2xl px-1 py-3 text-center transition-colors",
                  active ? "bg-blue-50 text-blue-600" : "text-ink hover:bg-surface-soft",
                )}
              >
                <Icon size={24} strokeWidth={2} />
                <span className="text-[11px] font-semibold leading-tight">
                  {item.label}
                </span>
                {isNewSection(item.id) && (
                  <span className="rt-new-dot absolute right-1 top-1">новое</span>
                )}
              </button>
            );
          })}
          {/* Калькулятор аренды — плавающее окно (не раздел). */}
          <button
            type="button"
            onClick={() => {
              openCalculator();
              onClose();
            }}
            className="flex flex-col items-center gap-1.5 rounded-2xl px-1 py-3 text-center text-ink transition-colors hover:bg-surface-soft"
          >
            <Calculator size={24} strokeWidth={2} />
            <span className="text-[11px] font-semibold leading-tight">
              Калькулятор
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-surface-soft py-3 text-[14px] font-semibold text-red"
        >
          <LogoutIcon size={18} /> Выйти
        </button>
      </div>
    </div>
  );
}

/* ───────────────────────── utils ───────────────────────── */

function isMoreRoute(route: RouteId): boolean {
  return !tabItems.some((t) => t.id === route);
}

/**
 * Десктопная страница в мобильной обёртке + своя плавающая кнопка.
 * Нужна там, где страница общая с компьютером и сама про мобильный FAB
 * ничего не знает (Продажи, Выкуп).
 */
function WithFab({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  usePageFab(label, onClick);
  return <div className="px-1 pb-4">{children}</div>;
}
