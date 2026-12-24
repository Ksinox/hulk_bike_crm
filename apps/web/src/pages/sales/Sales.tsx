import { useTabScroll } from "@/lib/useTabScroll";
import { stockList, type Segment } from "./saleSegments";
import { DealJournalButton } from "@/pages/dashboard/DealJournalButton";
import { MobileSalesNav } from "./MobileSales";
import { Zap } from "lucide-react";
import { UrgentSales, UrgentSummary } from "./UrgentSales";
import { useRefreshSalesAccess } from "./SalesAccess";
import { useEffect, useMemo, useState } from "react";
import { BottomTabs } from "@/mobile/BottomTabs";
import { BarChart3, Handshake, Package, Users } from "lucide-react";
import { Topbar } from "@/pages/dashboard/Topbar";
import { useIsMobile } from "@/lib/useIsMobile";
import { consumePending, onNavigate } from "@/app/navigationStore";
import { ApplicationsButton } from "@/pages/applications/ApplicationsPanel";
import { cn } from "@/lib/utils";
import { useFleetScooters } from "@/pages/fleet/fleetStore";
import { useRentals } from "@/pages/rentals/rentalsStore";
import { ScooterCard } from "@/pages/fleet/ScooterCard";
import type { ScooterDisplayStatus } from "@/lib/mock/fleet";
import { useApiScooters } from "@/lib/api/scooters";
import { useSaleDeals } from "@/lib/api/sales";
import { SalesOverview } from "./SalesOverview";
import { SalesDeals } from "./SalesDeals";
import { SalesStock } from "./SalesStock";
import { SalesManagers } from "./SalesManagers";
import { NewSaleWizard } from "./NewSaleWizard";
import { SaleDealDrawer } from "./SaleDealDrawer";
import { plural } from "./salesUtils";
import { SensitiveToggle } from "@/components/Sensitive";

/**
 * Раздел «Продажи» (задание заказчика 31.08).
 *
 * Самостоятельное рабочее место, как «Партнёрка»: обзор с показателями и
 * планом, детализация сделок с поиском по VIN, витрина техники в продаже и
 * менеджеры. Всё открывается ВНУТРИ раздела — карточка техники выезжает
 * дровером справа, наружу в «Скутеры» не выкидывает.
 */

type Tab = "urgent" | "overview" | "deals" | "stock" | "managers";

const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: "overview", label: "Обзор", icon: BarChart3 },
  { id: "deals", label: "Сделки", icon: Handshake },
  { id: "urgent", label: "Срочный выкуп", icon: Zap },
  { id: "stock", label: "В продаже", icon: Package },
  { id: "managers", label: "Менеджеры", icon: Users },
];

export function Sales(_props:{onMobileSale?:()=>void}={}) {
  useRefreshSalesAccess();
  const [urgentId,setUrgentId]=useState<number|null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const sectionScroll = useTabScroll(tab,setTab);
  const [openScooterId, setOpenScooterId] = useState<number | null>(null);
  const [openDealId, setOpenDealId] = useState<number | null>(null);
  const [wizard, setWizard] = useState<
    | { open: false }
    | {
        open: true;
        dealId?: number | null;
        scooterId?: number | null;
        clientId?: number | null;
      }
  >({ open: false });

  /**
   * Переход из «Новой сделки» → сразу открываем мастер продажи.
   *
   * Читаем и pending при монтировании, и события навигации: если мы УЖЕ
   * в «Продажах», раздел не перемонтируется, и одного эффекта на монтаж
   * не хватало — по кнопке ничего не происходило (баг 31.08).
   */
  useEffect(() => {
    const p = consumePending("sales");
    if (p?.saleDealId) setOpenDealId(p.saleDealId);
    if (p?.newSale) setWizard({ open: true, clientId: p.clientId ?? null });
    return onNavigate((req) => {
      if (req.route === "sales" && req.saleDealId) {
        consumePending("sales");
        setOpenDealId(req.saleDealId);
      }
      if (req.route === "sales" && req.newSale) {
        consumePending("sales");
        setWizard({ open: true, clientId: req.clientId ?? null });
      }
    });
  }, []);

  const FLEET = useFleetScooters();
  const rentals = useRentals();
  const { data: apiScooters = [] } = useApiScooters();
  const { data: dealsData } = useSaleDeals();

  const [segment, onSegment] = useState<Segment>("all");
  const inventory = useMemo(() => stockList(apiScooters,dealsData?.items ?? []),[apiScooters,dealsData]);
  const stockCount = inventory.length;
  const urgentCount = inventory.filter(x=>x.segment==="urgent").length;
  const inWork = useMemo(
    () =>
      (dealsData?.items ?? []).filter(
        (d) => d.status === "draft" || d.status === "contract",
      ).length,
    [dealsData],
  );

  /** Статус техники для карточки — та же логика, что в «Скутерах». */
  const openScooter = useMemo(() => {
    if (openScooterId == null) return null;
    const s = FLEET.find((x) => x.id === openScooterId);
    if (!s) return null;
    const hasRental = rentals.some(
      (r) =>
        r.scooter === s.name &&
        (r.status === "active" || r.status === "overdue" || r.status === "returning"),
    );
    const status: ScooterDisplayStatus =
      hasRental && s.baseStatus === "rental_pool" ? "rented" : s.baseStatus;
    return { scooter: s, status };
  }, [openScooterId, FLEET, rentals]);

  const openDeal = useMemo(
    () => (dealsData?.items ?? []).find((d) => d.id === openDealId) ?? null,
    [dealsData, openDealId],
  );

  const drawer = openDeal ? "deal" : openScooter ? "scooter" : null;
  useEffect(() => {
    if (!openDeal && !openScooter) return;
    function closeCard(e: KeyboardEvent) {
      if(e.key!=="Escape" || e.defaultPrevented || document.querySelector("dialog[open],[role=alertdialog],[aria-modal=true]")) return;
      setOpenDealId(null);setOpenScooterId(null);
    }
    window.addEventListener("keydown",closeCard);
    return ()=>window.removeEventListener("keydown",closeCard);
  },[openDeal?.id,openScooter]);
  const isMobile = useIsMobile();
  function resumeSale(d: NonNullable<typeof openDeal>){
    if(d.urgent){setTab("urgent");setUrgentId(d.id)}
    else setWizard({open:true,dealId:d.id});
  }

  return (
    <main ref={sectionScroll.ref} className="flex min-w-0 flex-1 flex-col gap-4">
      {/* На телефоне свой app-shell со своей шапкой — десктопная панель
          поверх него дублировала поиск и ломала строку (фидбэк 01.09). */}
      {!isMobile && <Topbar />}
      {isMobile?<MobileSalesNav tab={tab} stock={stockCount} hidden={!!drawer||wizard.open}
        change={id=>{sectionScroll.open(id);setOpenDealId(null);setOpenScooterId(null)}}
        sell={()=>setWizard({open:true})}/>:<header className="flex flex-wrap items-center gap-3">
        {!isMobile && <h1 className="font-display text-[34px] font-extrabold leading-none text-ink">
          Продажи
        </h1>}
        {tab!=="urgent" && tab!=="stock" && <span className="rounded-full bg-emerald-100 px-3 py-1 text-[11.5px] font-bold text-emerald-700">
          {stockCount} в продаже
        </span>}
        <SensitiveToggle />
        {tab!=="urgent" && !(tab==="stock" && isMobile) && inWork > 0 && (
          <button
            type="button"
            onClick={() => {onSegment("all");setTab("deals")}}
            className="rounded-full bg-orange-soft px-3 py-1 text-[11.5px] font-bold text-orange-ink"
          >
            {inWork} {plural(inWork, ["сделка", "сделки", "сделок"])} в работе
          </button>
        )}
        <div className="flex-1" />
        {/* Заявки на покупку (правка 31.08). Отдельной кнопки «Новая
            продажа» здесь нет: сделка заводится из «Новой сделки» в шапке,
            где выбирается её тип — иначе две кнопки об одном и том же. */}
        <DealJournalButton section="sales" />
        <ApplicationsButton purpose="sale" />
      </header>}

      <div className="flex min-w-0 items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {!isMobile && <BottomTabs>
            <div className="ur-navigation grid w-full max-w-full grid-cols-12 gap-1 rounded-2xl bg-surface p-1 sm:flex sm:w-fit sm:flex-wrap sm:rounded-full shadow-card-sm">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-label={t.label} aria-pressed={tab===t.id} onClick={e => {
                    sectionScroll.open(t.id);
                    setOpenDealId(null);
                    setOpenScooterId(null);
                    // Показываем выбранную кнопку, не двигая страницу по вертикали.
                    const button = e.currentTarget;
                    const bar = button.parentElement;
                    if (bar) {
                      const r = button.getBoundingClientRect();
                      const b = bar.getBoundingClientRect();
                      bar.scrollLeft += Math.min(0,r.left-b.left) + Math.max(0,r.right-b.right);
                    }
                  }}
                  className={cn(
                    "inline-flex min-h-11 flex-auto items-center justify-center gap-1.5 rounded-full px-2 py-2 text-[13px] sm:px-4 font-semibold transition-colors",
                    t.id==="urgent"?"col-span-6":t.id==="stock"||t.id==="managers"?"col-span-6":"col-span-3",
                  tab === t.id ? "bg-ink text-white" : "text-muted hover:text-ink",
                  )}
                >
                  <t.icon className="hidden sm:block" size={14} />
                  {t.label}
                </button>
              ))}
            </div>
          </BottomTabs>}

          {tab==="urgent" && <UrgentSales deals={dealsData?.items??[]} start={urgentId} onReset={()=>setUrgentId(null)}
              onView={id=>{setOpenScooterId(null);setOpenDealId(id)}}/>}
            {tab === "overview" && (
            <SalesOverview segment={segment} onSegment={onSegment}
              resume={resumeSale} more={()=>setTab("deals")}
              onOpenStock={() => setTab(segment==="urgent"?"urgent":"stock")}
              onOpenDeal={(id) => {
                setOpenScooterId(null);
                setOpenDealId(id);
              }}
            />
          )}
          {tab==="overview" && !isMobile && segment==="all" && <UrgentSummary deals={dealsData?.items??[]} onOpen={()=>setTab("urgent")}/>}
            {tab === "deals" && (
            <SalesDeals segment={segment} onSegment={onSegment}
              onOpenDeal={(id) => {
                setOpenScooterId(null);
                setOpenDealId(id);
              }}
              onNewDeal={() => setWizard({ open: true })}
            />
          )}
          {tab === "stock" && (
            <>
            {urgentCount>0 && <button type="button" className="self-start px-3 min-h-11 text-[14px] font-semibold text-blue-600" onClick={()=>setTab("urgent")}>Срочный выкуп · {urgentCount} в продаже →</button>}
            <SalesStock initialRented={segment==="former"?"yes":segment==="fresh"?"no":""}
              onOpenScooter={(id) => {
                setOpenDealId(null);
                setOpenScooterId(id);
              }}
              onSell={(scooterId) => setWizard({ open: true, scooterId })}
            />
            </>
          )}
          {tab === "managers" && (
            <SalesManagers
              onOpenDeal={(id) => {
                setOpenScooterId(null);
                setOpenDealId(id);
              }}
            />
          )}
        </div>

        {/* Дровер: карточка сделки или карточка техники — как в «Партнёрке»,
            список сужается, панель выезжает справа, всё внутри раздела. */}
        {drawer && (
          <div className={cn("drawer-slide-in sticky top-4 hidden w-[480px] shrink-0 flex-col overflow-hidden rounded-2xl bg-surface shadow-card lg:flex xl:w-[560px] 2xl:w-[620px]",
            openDeal?.urgent ? "h-[calc(100dvh-172px)] min-h-[420px]" : "h-[calc(100dvh-32px)]")}>
            {openDeal ? (
              <SaleDealDrawer
                deal={openDeal}
                onClose={() => setOpenDealId(null)}
                onContinue={(id) => {
                  setOpenDealId(null);
                  if(openDeal?.urgent){setTab("urgent");setUrgentId(id)}else setWizard({ open: true, dealId: id });
                }}
                onOpenScooter={(id) => {
                  setOpenDealId(null);
                  setOpenScooterId(id);
                }}
              />
            ) : openScooter ? (
              <ScooterCard
                drawerChrome
                scooter={openScooter.scooter}
                status={openScooter.status}
                onBack={() => setOpenScooterId(null)}
              />
            ) : null}
          </div>
        )}
        {drawer && (
          <div className="fixed inset-0 z-[55] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-surface animate-slide-in-right lg:hidden">
            {openDeal ? (
              <SaleDealDrawer
                deal={openDeal}
                onClose={() => setOpenDealId(null)}
                onContinue={(id) => {
                  setOpenDealId(null);
                  if(openDeal?.urgent){setTab("urgent");setUrgentId(id)}else setWizard({ open: true, dealId: id });
                }}
                onOpenScooter={(id) => {
                  setOpenDealId(null);
                  setOpenScooterId(id);
                }}
              />
            ) : openScooter ? (
              <ScooterCard
                drawerChrome
                scooter={openScooter.scooter}
                status={openScooter.status}
                onBack={() => setOpenScooterId(null)}
              />
            ) : null}
          </div>
        )}
      </div>

      {wizard.open && (
        <NewSaleWizard
          dealId={wizard.dealId ?? null}
          presetScooterId={wizard.scooterId ?? null}
          presetClientId={wizard.clientId ?? null}
          onClose={() => setWizard({ open: false })}
        />
      )}
    </main>
  );
}
