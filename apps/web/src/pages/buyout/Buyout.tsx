import { useTabScroll } from "@/lib/useTabScroll";
import {ViewButton} from "./BuyoutView";
import { CompactChoice } from "@/components/CompactChoice";
import { DealJournalButton } from "@/pages/dashboard/DealJournalButton";
import { SectionLoader } from "@/components/SectionLoader";
import { bucketKey } from "@/pages/sales/salesUtils";
import { useEffect, useMemo, useState } from "react";
import { BottomTabs } from "@/mobile/BottomTabs";
import {
  AlertTriangle,
  BarChart3,
  Bike,
  ChevronRight, ArrowUpDown, ArrowRight, Phone, Plus, CalendarClock,
  HandCoins,
  Search,
  Star,
  Users,
  X,
} from "lucide-react";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import type { ApiScooter } from "@/lib/api/types";
import { availableForBuyout } from "@/lib/buyoutStock";
import { ExNumberTag, ScooterName } from "@/components/ScooterName";
import { Topbar } from "@/pages/dashboard/Topbar";
import { useIsMobile } from "@/lib/useIsMobile";
import {fileUrl} from "@/lib/files";
import { consumePending, onNavigate } from "@/app/navigationStore";
import { useFleetScooters } from "@/pages/fleet/fleetStore";
import { useRentals } from "@/pages/rentals/rentalsStore";
import { ScooterCard } from "@/pages/fleet/ScooterCard";
import type { ScooterDisplayStatus } from "@/lib/mock/fleet";
import {
  useBuyoutDeals,
  useAllBuyoutPayments,
  BUYOUT_STATUS_LABEL,
  type BuyoutDeal,
} from "@/lib/api/buyout";
import {
  PeriodPicker,
} from "@/pages/sales/SalesUI";
import { SalesChart } from "@/pages/sales/SalesChart";
import {
  fmt,
  initials,

  panView,
  rangeFromView,
  seriesOfEvents,
  viewForPreset,
  zoomView,
  bucketForRange,
  type ChartView,
  type PeriodPreset,
} from "@/pages/sales/salesUtils";
import { NewBuyoutWizard } from "./NewBuyoutWizard";
import { BuyoutDealCard } from "./BuyoutDealCard";

import {useSaleAccess,useSaleMasked} from "../sales/SalesAccess";
import {revealSensitive} from "@/lib/sensitive";
import { buyoutCost,buyoutProfit,coverage,paymentScale,localDay,localClock,refNo,clientRating } from "./portfolio";
import {ScaleMark,useCostAccess} from "./Recovery";
import "./buyout.css";

type ListProps = {deals:BuyoutDeal[];onOpen:(id:number)=>void};
const cash=(n:number)=>fmt(n)+" ₽";
const date=(s:string)=>new Date(s+"T12:00:00").toLocaleDateString("ru-RU",{day:"numeric",month:"short"}).replace(".","");
const today=()=>localDay();
const phone=(s:string)=>s.replace(/[^\d+]/g,"");
const shortName=(name:string)=>name.split(" ").slice(0,2).join(" ");
const search=(text:string,q:string)=>text.toLowerCase().includes(q.trim().toLowerCase()) ||
  (!!q.match(/^\+?[\d\s()-]{4,}$/) && phone(text).includes(phone(q)));
type Tab = "overview" | "deals" | "stock" | "overdue" | "clients";

const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: "overview", label: "Обзор", icon: BarChart3 },
  { id: "deals", label: "Договоры", icon: HandCoins },
  /** Заказчик 06.09 (п.13): техника категории «Выкуп», которая ещё не у клиента. */
  { id: "stock", label: "Техника", icon: Bike },
  { id: "overdue", label: "Просрочки", icon: AlertTriangle },
  { id: "clients", label: "Клиенты", icon: Star },
];

export function Buyout() {
  const [tab, setTab] = useState<Tab>("overview");
  const sectionScroll = useTabScroll(tab,setTab);
  const [openDealId, setOpenDealId] = useState<number | null>(null);
  const [openScooterId, setOpenScooterId] = useState<number | null>(null);
  const [wizard, setWizard] = useState<
    | { open: false }
    | {
        open: true;
        dealId?: number | null;
        clientId?: number | null;
        scooterId?: number | null;
      }
  >({ open: false });

  const { data, isPending, isError, refetch } = useBuyoutDeals();
  const paymentsQ = useAllBuyoutPayments(tab === "overview");
  const deals = useMemo(() => data?.items ?? [], [data]);
  const FLEET = useFleetScooters();
  const rentals = useRentals();

  // Переход из «Новой сделки» → сразу мастер (и когда мы уже в разделе).
  useEffect(() => {
    const p = consumePending("rassrochki");
    if (p?.newSale) setWizard({ open: true, clientId: p.clientId ?? null });
    // Переход из напоминания — сразу нужная сделка (01.09).
    if (p?.buyoutDealId != null) {
      setTab("deals");
      setOpenDealId(p.buyoutDealId);
    }
    return onNavigate((req) => {
      if (req.route !== "rassrochki") return;
      if (req.newSale) {
        consumePending("rassrochki");
        setWizard({ open: true, clientId: req.clientId ?? null });
      }
      if (req.buyoutDealId != null) {
        consumePending("rassrochki");
        setTab("deals");
        setOpenDealId(req.buyoutDealId);
      }
    });
  }, []);

  const active = deals.filter((d) => d.status === "active");
  const overdue = active.filter((d) => d.progress.overdueCount > 0);
  const { data: apiScooters = [] } = useApiScooters();
  const stock = useMemo(
    () => availableForBuyout(apiScooters, deals).filter(s=>!rentals.some(r=>r.scooterId===s.id&&["active","overdue","returning"].includes(r.status))),
    [apiScooters, deals, rentals],
  );

  const openDeal = deals.find((d) => d.id === openDealId) ?? null;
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

  const drawer = openDeal ? "deal" : openScooter ? "scooter" : null;
  const isMobile = useIsMobile();

  const [filters,setFilters]=useState({q:"",status:"Выплаты"});
  return (
    <main ref={sectionScroll.ref} data-buyout-layout={isMobile?"mobile":openDeal?"deal":"desktop"} className="flex min-w-0 flex-1 flex-col gap-4">
      {/* На телефоне свой app-shell со своей шапкой — десктопная панель
          поверх него дублировала поиск и ломала строку (фидбэк 01.09). */}
      {!isMobile && <Topbar />}
      {!isMobile && <div className="bx-between">
        <h1 className="font-display text-[32px] font-extrabold leading-tight tracking-tight">Аренда с выкупом</h1>
        <div className="flex items-center gap-3">
          <ViewButton/><DealJournalButton section="buyout"/>
          <button className="bx-primary" onClick={()=>setWizard({open:true})}><Plus size={19}/>Новый договор</button>
        </div>
      </div>}
      <div className="flex min-w-0 items-start gap-4">
        <div className="bx min-w-0 flex-1">
          <BottomTabs>
            <nav className="bx-nav" aria-label="Аренда с выкупом">
              {TABS.map(t=><button key={t.id} type="button" aria-current={tab===t.id?"page":undefined} onClick={()=>{setOpenDealId(null);setOpenScooterId(null);sectionScroll.open(t.id)}}>
                <t.icon size={18}/>{t.label}
                {t.id==="overdue"&&overdue.length>0&&<b>{overdue.length}</b>}
                {t.id==="stock"&&stock.length>0&&<small>{stock.length}</small>}
              </button>)}
            </nav>
          </BottomTabs>
          {isPending?<SectionLoader label="Загружаем договоры…"/>:isError?<button className="bx-panel p-4" onClick={()=>void refetch()}>Не удалось загрузить. Повторить</button>:<>
            {tab==="overview"&&<Overview paymentsQ={paymentsQ} deals={deals} onOpen={setOpenDealId} show={(status)=>{setFilters({q:"",status});setTab(status==="Просрочки"?"overdue":"deals")}}/>}
            {tab==="deals"&&<DealsList selected={openDealId} deals={deals} onOpen={setOpenDealId} filters={filters} setFilters={setFilters}/>}
            {tab==="stock"&&<AvailableStock stock={stock} onOpenScooter={setOpenScooterId} onStart={id=>setWizard({open:true,scooterId:id})}/>}
            {tab==="overdue"&&<OverdueList deals={overdue} onOpen={setOpenDealId}/>}
            {tab==="clients"&&<ClientsRating deals={deals} onOpen={setOpenDealId}/>}
          </>}
        </div>

        {drawer && (
          <div className="fixed inset-0 z-[55] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-surface animate-slide-in-right lg:sticky lg:inset-auto lg:top-4 lg:z-auto lg:h-[calc(100dvh-144px)] lg:min-h-[380px] lg:w-[480px] lg:shrink-0 lg:rounded-2xl lg:shadow-card xl:w-[560px] 2xl:w-[620px]">
            {openDeal ? (
              <BuyoutDealCard key={openDeal.id}
                deal={openDeal}
                onClose={() => setOpenDealId(null)}
                onContinue={(id) => {
                  setOpenDealId(null);
                  setWizard({ open: true, dealId: id });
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
        <NewBuyoutWizard
          onSigned={id=>{setFilters({q:"",status:"Выплаты"});setTab("deals");setOpenDealId(id)}}
          dealId={wizard.dealId ?? null}
          presetClientId={wizard.clientId ?? null}
          presetScooterId={wizard.scooterId ?? null}
          onClose={() => setWizard({ open: false })}
        />
      )}
    </main>
  );
}


function Empty({children}:{children:React.ReactNode}){return <div className="bx-panel py-12 px-4 text-center text-sm text-muted">{children}</div>}
function Query({q,onChange,placeholder}:{q:string;onChange:(q:string)=>void;placeholder:string}){
  return <label className="bx-search"><Search size={18}/><input aria-label={placeholder} placeholder={placeholder} value={q} onChange={e=>onChange(e.target.value)}/>
    {q&&<button aria-label="Очистить" onClick={()=>onChange("")}><X size={16}/></button>}</label>
}

function DealRow({d,onOpen,task=false,showCost=false,showPoint=false,selected=false}:{d:BuyoutDeal;selected?:boolean;showCost?:boolean;showPoint?:boolean;onOpen:(id:number)=>void;task?:boolean}){
  const p=d.progress, active=d.status==="active", late=active&&p.overdueAmount>0;
  const draft=["draft","contract"].includes(d.status);
  const due=p.nextDue?.date;
  const label=late?p.overdueDays+" дн. просрочки":active&&due?due===today()?"Сегодня":"До "+date(due):BUYOUT_STATUS_LABEL[d.status];
  const sum=d.earlySettlement?.finalTotal??d.total;
  const cost=showPoint && active ? buyoutCost(d) : null;
  const scale=paymentScale(p.paid+d.downPayment,sum,cost);
  const threshold=showCost && cost ? "Себестоимость "+cash(cost)+(scale.covered?" покрыта":" не покрыта")
    : scale.point !== null ? "Точка безубыточности"+(scale.covered?" достигнута":"") : undefined;
  const amount=late?p.overdueAmount:active?p.nextDue?.amount??p.left:sum;
  return <div className={"bx-row"+(late?" late":"")}>
    <button className="bx-person" aria-current={selected||undefined} onClick={()=>onOpen(d.id)}>
      <span className="bx-avatar">{initials(d.clientName||"—")}</span>
      <span className="bx-name"><b title={d.clientName??undefined}>{shortName(d.clientName||"Клиент не выбран")}</b>
        <small>{refNo(d.id)}{d.scooterName?" · "+d.scooterName:""}{d.customTariff?" · Свой тариф":""}</small>
      </span>
      <span className="bx-amount"><b>{draft&&!d.scooterId?"—":cash(amount)}</b><small>{label}</small></span>
      {!task&&<ChevronRight className="bx-arrow" size={16}/>}
      {!task && active&&<span className="bx-track" title={threshold}>
        <span className="bx-bar"><i style={{width:scale.fill+"%"}}/><ScaleMark scale={scale}/></span>
        {threshold && <span className="sr-only">{threshold}</span>}
        <small>{p.percent}%</small><small>Остаток {cash(p.left)}</small></span>}
    </button>
    {task&&(d.clientPhone?<a href={"tel:"+phone(d.clientPhone)} aria-label={"Позвонить · "+d.clientName} title={d.clientPhone}><Phone size={17}/></a>:<ChevronRight size={16}/>)}
  </div>
}

type WithPayments = ListProps & { paymentsQ: ReturnType<typeof useAllBuyoutPayments> };
function Overview({deals,onOpen,show,paymentsQ}:WithPayments&{show:(status:string)=>void}){
  const active=deals.filter(d=>d.status==="active").sort((a,b)=>b.progress.overdueDays-a.progress.overdueDays||
    (a.progress.nextDue?.date??"").localeCompare(b.progress.nextDue?.date??""));
  const late=active.filter(d=>d.progress.overdueAmount>0);
  const overdue=late.reduce((s,d)=>s+d.progress.overdueAmount,0);
  const left=active.reduce((s,d)=>s+d.progress.left,0);
  const paid=active.reduce((s,d)=>s+d.downPayment+d.progress.paid,0);
  const percent=left+paid?Math.floor(100*paid/(left+paid)):0;
  const closed=deals.filter(d=>d.status==="closed");
  const failed=deals.filter(d=>d.status==="defaulted").length;
  const markup=[...active,...closed].reduce((n,d)=>n+d.markup,0);
  const discounts=closed.reduce((n,d)=>n+(d.earlySettlement?.reduction??0),0);
  const day=today();
  const dueTotal=active.reduce((s,d)=>s+d.schedule.reduce((sum,r)=>sum+(r.dueDate===day?r.amount-r.paidAmount:0),0),0);
  return <div className="bx-grid">
    <section className="bx-panel bx-summary">
      <button className="bx-total" onClick={()=>show("Выплаты")}>
        <span><span>Осталось получить</span><strong>{cash(left)}</strong>
          <small>Внесено {cash(paid)} · договоров {active.length}</small></span>
        <span className="bx-ring" style={{"--paid":percent+"%"} as React.CSSProperties}><span><b>{percent}%</b>внесено</span></span>
      </button>
      <div className="bx-split">
        <button className={overdue?"bx-danger":""} onClick={()=>show("Просрочки")}><span>Просрочено <ChevronRight size={14}/></span><b>{cash(overdue)}</b></button>
        <button onClick={()=>show("Сегодня")}><span>Срок сегодня <ChevronRight size={14}/></span><b>{cash(dueTotal)}</b></button>
      </div>
    </section>
    <section className="bx-panel bx-tasks">
      <div className="bx-heading"><h2>Ближайшие платежи</h2><button onClick={()=>show("Выплаты")}>Все <ArrowRight size={16}/></button></div>
      {active.length===0?<Empty>Активных договоров пока нет</Empty>:active.slice(0,6).map(d=><DealRow key={d.id} d={d} onOpen={onOpen} task/>)}
      <details className="bx-portfolio">
        <summary className="bx-last"><span>Итоги по договорам</span><ChevronRight size={16}/></summary>
        <div>
          <button onClick={()=>show("Закрыты")}>Закрыты <b>{closed.length} ›</b></button>
          <button onClick={()=>show("Сорваны")}>Сорваны <b>{failed} ›</b></button>
          <div>Наценка за срок <b>{cash(markup)}</b></div>
          <div>Скидки при закрытии <b>−{cash(discounts)}</b></div>
          <div>Наценка после скидок <b>{cash(markup-discounts)}</b></div>
          <small>По действующим и закрытым договорам. В произвольном тарифе наценка отдельно не задаётся.</small>
        </div>
      </details>
    </section>
    <Dynamics paymentsQ={paymentsQ} deals={deals} onOpen={onOpen}/>
    <ProfitByMonth deals={deals} paymentsQ={paymentsQ} onOpen={onOpen}/>
  </div>
}

function ProfitByMonth({deals,paymentsQ,onOpen}:WithPayments){
  const access=useCostAccess();
  const allowed=useSaleAccess("showProfit");
  const masked=useSaleMasked("showProfit");
  const visible=access.visible&&!masked;
  const report=useMemo(()=>visible?buyoutProfit(deals,paymentsQ.data?.items??[]):null,[visible,deals,paymentsQ.data]);
  const [detail,setDetail]=useState("");
  if(!access.allowed||!allowed)return null;
  const max=Math.max(1,...(report?.months??[]).map(m=>Math.abs(m.amount)));
  return <section className="bx-panel col-span-full p-4 sm:p-5" data-buyout-profit>
    <div className="bx-heading"><h2>Прибыль по месяцам</h2>
      {!visible?<button onClick={()=>void revealSensitive()}>Показать</button>:access.control}
    </div>
    <p className="mt-1 text-[13px] text-muted">Первый взнос и платежи покрывают закупку и вложения. Всё сверх этой суммы — прибыль. Новые расходы могут её уменьшить.</p>
    {report && (paymentsQ.isError?<button onClick={()=>void paymentsQ.refetch()}>Загрузить платежи повторно</button>:
      !paymentsQ.data?<p>Загружаем платежи…</p>:<>
      <div className="mt-3 flex flex-wrap items-baseline gap-2"><strong className="text-2xl tabular-nums">{report.known?cash(report.total):"—"}</strong>
        <span className="text-sm text-muted">за всё время · договоров в расчёте {report.known}</span></div>
      {report.missing>0&&<p className="mt-2 text-sm text-orange-ink">Без закупочной цены · {report.missing}. Эти договоры исключены.</p>}
      {!report.months.length && <p className="mt-3 text-sm text-muted">Поступления пока не превысили закупку и вложения.</p>}
      {report.months.map(m=><div key={m.month} className="mt-2 border-t border-border">
        <button type="button" className="flex min-h-12 w-full items-center gap-2 text-sm font-semibold" aria-expanded={detail===m.month} onClick={()=>setDetail(detail===m.month?"":m.month)}>
          <span className="w-28 shrink-0 text-left capitalize">{new Date(m.month+"-01T12:00:00").toLocaleString("ru-RU",{month:"long",year:"numeric"}).replace(" г.","")}</span>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-soft"><span className={"block h-full rounded-full "+(m.amount<0?"bg-red-500":"bg-emerald-500")} style={{width:100*Math.abs(m.amount)/max+"%"}}/></span>
          <b className="tabular-nums">{cash(m.amount)}</b><ChevronRight size={16} className={detail===m.month?"rotate-90":""}/>
        </button>
        {detail===m.month&&[...m.items].map(([id,sum])=><button key={id} className="mb-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-surface-soft px-3 text-left text-sm" onClick={()=>onOpen(id)}>
          <span>{refNo(id)} · {deals.find(d=>d.id===id)?.clientName}</span><b className="whitespace-nowrap">{cash(sum)}</b></button>)}
      </div>)}
      </>)}
  </section>;
}

function Dynamics({deals,onOpen,paymentsQ}:WithPayments){
  const access=useCostAccess();
  const [showHits,setShowHits]=useState(false);
  const [preset,setPreset]=useState<PeriodPreset>("month");
  const [custom,setCustom]=useState({from:"",to:""});
  const [view,setView]=useState<ChartView>(()=>viewForPreset("month",new Date(localClock())));
  const [moved,setMoved]=useState(false);
  const range=useMemo(()=>{
    if(!moved && preset==="custom" && custom.from && custom.to)return {from:new Date(custom.from+"T00:00:00"),to:new Date(custom.to+"T23:59:59"),label:date(custom.from)+" — "+date(custom.to)};
    const now=new Date(localClock());
    return rangeFromView(moved?view:viewForPreset(preset,now),now);
  },[custom,view,preset,moved,paymentsQ.dataUpdatedAt]);
  const {events,hits,markers}=useMemo(()=>{
    const all=paymentsQ.data?.items??[];
    const inWindow=(at:Date)=>at>=range.from&&at<=range.to;
    const events=all.map(p=>({amount:p.amount,at:localClock(p.paidAt)})).filter(e=>inWindow(new Date(e.at)));
    const hits:{id:number;name:string;cost:number;at:Date}[]=[];
    const markers=new Map<string,string>();
    if(access.showPoint){
      const grouped=new Map<number,typeof all>();
      for(const row of all){
        if(!grouped.has(row.dealId))grouped.set(row.dealId,[]);
        grouped.get(row.dealId)!.push(row);
      }
      for(const d of deals){
        if(d.status!=="active" && d.status!=="closed")continue;
        const result=coverage(buyoutCost(d),grouped.get(d.id)??[]);
        if(!result?.hit)continue;
        const at=new Date(localClock(result.hit.paidAt));
        if(!inWindow(at))continue;
        const key=bucketKey(at,view.bucket);
        const title=refNo(d.id)+" · "+(access.visible?cash(result.cost):"Затраты покрыты");
        markers.set(key,[markers.get(key),title].filter(Boolean).join(", "));
        hits.push({id:d.id,name:d.scooterName||d.clientName||"Скутер",cost:result.cost,at});
      }
    }
    return {events,hits,markers};
  },[range,access.visible,access.showPoint,paymentsQ.data,deals,view.bucket]);
  const points=useMemo(()=>seriesOfEvents(events,range,view.bucket),[events,range,view.bucket]);
  const showNow=()=>{setMoved(false);setPreset("month");setView(viewForPreset("month",new Date(localClock())))};
  return <section className="bx-panel bx-chart">
    <div className="bx-heading"><h2>Поступления</h2>
      <PeriodPicker preset={preset} custom={custom} onChange={(pr,c)=>{
        setMoved(false);setPreset(pr);setCustom(c);
        if(pr==="custom"&&c.from&&c.to){
          const from=new Date(c.from+"T00:00:00"),end=new Date(c.to+"T23:59:59");
          const bucket=bucketForRange(from,end);
          setView({bucket,count:Math.max(1,Math.ceil((+end-+from)/({hour:3600000,day:86400000,week:604800000,month:2592000000,year:31536000000}[bucket]))),end});
        }else setView(viewForPreset(pr,new Date(localClock())));
      }}/>
    </div>
    {paymentsQ.isError?<button onClick={()=>void paymentsQ.refetch()}>Платежи не загрузились. Повторить</button>:paymentsQ.isPending?<SectionLoader compact label="Загружаем платежи…"/>:<>
      <div className="bx-chart-value"><b>{cash(events.reduce((s,p)=>s+p.amount,0))}</b><small>{range.label}</small>
        {(preset==="custom"||moved)&&<button onClick={showNow}>К сегодня</button>}</div>
      <SalesChart points={points} milestones={markers} forecast={null} height={138} bucket={view.bucket}
        onZoom={dir=>{setMoved(true);setView(v=>zoomView(v,dir))}}
        onPan={steps=>{setMoved(true);setView(v=>panView(v,steps))}}/>
      {access.allowed&&<div className="bx-marks">
        <header>
          {access.visible && hits.length ? <button type="button" aria-expanded={showHits} onClick={()=>setShowHits(v=>!v)}>
            <i/>Окупились за период · {hits.length}<ChevronRight size={16}/>
          </button> : access.visible ? "За период нет новых окупившихся договоров" : "Окупаемость"}
          {access.control}
        </header>
        {access.visible && showHits && hits.map(h=><button key={h.id} onClick={()=>onOpen(h.id)}>
          <i/><span className="truncate">{refNo(h.id)} · {h.name}</span><small>{h.at.toLocaleDateString("ru-RU")}</small><b>{cash(h.cost)}</b><ChevronRight size={14}/>
        </button>)}
      </div>}
    </>}
  </section>
}

type Filters={q:string;status:string};
function DealsList({deals,onOpen,filters,setFilters,selected}:ListProps&{selected:number|null;filters:Filters;setFilters:(f:Filters)=>void}){
  const isMobile=useIsMobile();
  const {q,status}=filters;
  const statuses = ["Все","Выплаты","Сегодня","Просрочки","Оформление","Закрыты","Сорваны","Отменены"]
    .map(id => ({ id, label: id === "Выплаты" ? "Активные" : id }));
  const access=useCostAccess();
  const list=deals.filter(d=>{
    if(!search([d.clientName,d.clientPhone,d.scooterName,d.modelName,d.engineNo,d.frameNumber,d.vin,refNo(d.id)].join(" "),q))return false;
    switch(status){
      case "Выплаты":return d.status==="active";
      case "Просрочки":return d.status==="active"&&d.progress.overdueAmount>0;
      case "Сегодня":return d.status==="active"&&d.schedule.some(r=>r.dueDate===today()&&r.paidAmount<r.amount);
      case "Оформление":return ["draft","contract"].includes(d.status);
      case "Закрыты":return d.status==="closed";
      case "Сорваны":return d.status==="defaulted";
      case "Отменены":return d.status==="cancelled";
      default:return true;
    }
  });
  return <>
    <div className="bv-search"><Query placeholder="Клиент, телефон, договор, техника" q={q} onChange={q=>setFilters({q,status})}/>{isMobile && !selected && <ViewButton compact/>}</div>
    <div className="flex items-center gap-4 sm:hidden">
      <CompactChoice label="Статус договора" value={status} onChange={next=>setFilters({q,status:next})} options={statuses}/>
      <span className="pr-1 text-sm text-muted">Договоров <b className="ml-1 tabular-nums text-ink">{list.length}</b></span>
    </div>
    <div className="bx-status max-sm:!hidden">{statuses.map(s=>
      <button key={s.id} onClick={()=>setFilters({q,status:s.id})} aria-pressed={status===s.id}>{s.label}</button>)}</div>
    <div className="bx-panel bx-deals">
      {access.allowed && list.some(d=>d.status==="active") && <div className="bx-scale-key">
        {access.showPoint && <span className="bx-point" aria-hidden="true"/>}
        {access.showPoint ? "Точка безубыточности" : "Окупаемость"}{access.control}
      </div>}
      {list.length?list.map(d=><DealRow key={d.id} d={d} selected={selected===d.id} showCost={access.visible} showPoint={access.showPoint} onOpen={onOpen}/>):<Empty>{status==="Сегодня"&&!q?"На сегодня платежей нет":"Договоров не найдено"}</Empty>}
    </div>
  </>
}

function OverdueList({deals,onOpen}:ListProps){
  const [amount,byAmount]=useState(false);
  const sorted=[...deals].sort((a,b)=>amount?b.progress.overdueAmount-a.progress.overdueAmount:b.progress.overdueDays-a.progress.overdueDays);
  return <>
    <section className={"bx-total bx-late"+(deals.length?" red":"")}><span><span>{deals.length?"Просрочено":"Все платят в срок"}</span>
      <strong>{cash(deals.reduce((s,d)=>s+d.progress.overdueAmount,0))}</strong><small>Договоров с просрочкой · {deals.length}</small></span><CalendarClock size={58} strokeWidth={1.3}/></section>
    {!!deals.length&&<div className="bx-panel">
      <div className="bx-heading"><h2>Кому позвонить</h2><button onClick={()=>byAmount(!amount)}>{amount?"Сначала крупные":"Сначала давние"}<ArrowUpDown size={15} aria-hidden className="ml-1 inline-block"/></button></div>
      {sorted.map(d=><DealRow key={d.id} d={d} task onOpen={onOpen}/>)}
    </div>}
  </>
}

function ClientsRating({deals,onOpen}:ListProps){
  const [q,setQ]=useState("");
  const list=useMemo(()=>clientRating(deals).filter(c=>search(c.name+" "+c.phone,q)),[deals,q]);
  return <>
    <Query q={q} onChange={setQ} placeholder="Имя или телефон клиента"/>
    <section className="bx-panel">
      <div className="bx-heading"><h2>Платёжная дисциплина</h2><small>Клиентов · {list.length}</small></div>
      {!list.length&&<Empty>Нет клиентов с договорами</Empty>}
      {list.map(c=><details key={c.id} className="bx-client">
        <summary><span className={"bx-avatar"+(c.score==null?"":c.score<60?" danger":c.score>=85?" good":"")} title="Оценка из 100">{c.score??"—"}</span>
          <span className="bx-name"><b>{shortName(c.name)}</b><small>{c.score==null?"Пока без оценки":"В срок "+c.onTime+" · позже "+c.late}</small></span>
          <span className="bx-amount"><b className={c.overdue?"bx-danger":""}>{cash(c.overdue||c.paid)}</b><small>{c.overdue?"Просрочено":"Внесено"}</small></span>
          <ChevronRight size={16}/>
        </summary>
        <div className="bx-client-list"><small>Внесено {cash(c.paid)} · договоров {c.list.length}{c.late>0?" · средняя просрочка "+Math.round(c.days/c.late)+" дн.":""}</small>
          {c.list.map(d=><button key={d.id} onClick={()=>onOpen(d.id)}>{refNo(d.id)} · {d.scooterName} <span>{BUYOUT_STATUS_LABEL[d.status]}</span><ChevronRight size={16}/></button>)}</div>
      </details>)}
    </section>
  </>
}
function AvailableStock({
  stock,
  onOpenScooter,
  onStart,
}: {
  stock: ApiScooter[];
  onOpenScooter: (id: number) => void;
  onStart: (scooterId: number) => void;
}) {
  const { data: models = [] } = useApiScooterModels();
  const modelName = (id: number | null) =>
    id != null ? (models.find((m) => m.id === id)?.name ?? null) : null;
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const list = stock.filter((s) =>
    needle
      ? [s.name, s.vin, s.engineNo, s.frameNumber, modelName(s.modelId)]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(needle)
      : true,
  );
  const price = (s: ApiScooter) =>
    s.salePrice ?? s.marketValue ?? s.purchasePrice ?? 0;

  return <>
    <Query q={q} onChange={setQ} placeholder="Модель, VIN, рама или двигатель"/>
    <div className="bx-heading"><h2>Готовы к выдаче · {list.length}</h2></div>
    <div className="bx-stock">
    {list.map(s=>{
      const art=fileUrl(models.find(m=>m.id===s.modelId)?.avatarKey,{variant:"thumb"});
      return <section className="bx-panel" key={s.id}>
        <button onClick={()=>onOpenScooter(s.id)}>
          {art?<img src={art} alt=""/>:<Bike size={54}/>}
          <span className="bx-name"><b><ScooterName name={s.name} number={s.rentalSlot}/> <ExNumberTag number={s.exRentalSlot} current={s.rentalSlot}/></b>
            <small>{[modelName(s.modelId),s.mileage!=null?fmt(s.mileage)+" км":"",s.vin&&"VIN "+s.vin].filter(Boolean).join(" · ")}</small></span>
          <ChevronRight size={18}/></button>
        <div className="bx-between"><b>{price(s)?cash(price(s)):"Цена не задана"}</b><button className="bx-primary" onClick={()=>onStart(s.id)}>Оформить <ArrowRight size={16}/></button></div>
      </section>})}
    </div>
    {!list.length&&<Empty>{q?"По запросу ничего нет":"Свободной техники нет. В карточке скутера выберите статус «Аренда с выкупом»."}</Empty>}
  </>;
}
