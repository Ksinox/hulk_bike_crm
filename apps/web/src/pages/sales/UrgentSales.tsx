import { UrgentColumns } from "./UrgentColumns";
import { addedOn, filterUrgent, type Rules } from "./urgentFilters";
import { SectionLoader } from "@/components/SectionLoader";
import { useState } from "react";
import { ArrowRight, ChevronRight, CircleCheck, FileCheck2, Plus, Search, X } from "lucide-react";
import { useSaleDeals, type SaleDeal } from "@/lib/api/sales";
import { useSaleAccess, useSaleMasked } from "./SalesAccess";
import { ruDateShort } from "./salesUtils";
import { costOf, investment, matchesDeal, money, numberOf, signedMoney, urgentGroups } from "./urgentModel";
import { UrgentCard } from "./UrgentCard";
import "./urgent.css";

const filters = {stock:"В продаже", sold:"Продано", cancelled:"Отмены"};
type Filter = keyof typeof filters;

export function useUrgentProfit() {
  const access = useSaleAccess("showProfit");
  const masked = useSaleMasked("showProfit");
  return access && !masked;
}

export function UrgentSummary({deals,onOpen}:{deals:SaleDeal[];onOpen:()=>void}) {
  const g = urgentGroups(deals);
  const profit = useUrgentProfit();
  return <section className="ur ur-overview">
    <div><h2>Срочный выкуп</h2><small>За всё время</small></div>
    <div><small>В наличии · {g.stock.length} шт.</small><b>{money(g.purchase + g.repairs)}</b></div>
    <div><small>Продано · {g.sold.length} шт.</small><b>{money(g.revenue)}</b></div>
    {profit && <div><small>Прибыль до премий</small><b className={g.profit < 0 ? "ur-loss" : "ur-gain"}>{signedMoney(g.profit)}</b></div>}
    <button className="ur-action" onClick={onOpen}>К технике <ArrowRight size={17}/></button>
  </section>;
}

export function CostBar({purchase,repairs}:{purchase:number;repairs:number}) {
  if (!purchase && !repairs) return null;
  return <div className="ur-bar" aria-hidden="true">
    {purchase > 0 && <span style={{flex:purchase}}/>}
    {repairs > 0 && <span className="ur-repairs" style={{flex:repairs}}/>}
  </div>;
}

function Summary({g,sold,profit}:{g:ReturnType<typeof urgentGroups>;sold:boolean;profit:boolean}) {
  return <aside className="ur-stats">
    <div className="ur-capital">
      <div>{sold ? "Выручка за всё время" : "Себестоимость в наличии"}</div>
      <strong>{money(sold ? g.revenue : g.purchase + g.repairs)}</strong>
      {!sold && <CostBar purchase={g.purchase} repairs={g.repairs}/>}
      <div className="ur-legend">
        {sold ? <>
          <span>Себестоимость <b>{money(g.soldCost)}</b></span>
          {profit && <span>Прибыль до премий <b>{signedMoney(g.profit)}</b></span>}
        </> : <>
          <span>Закуп <b>{money(g.purchase)}</b></span>
          <span>Вложения <b>{money(g.repairs)}</b></span>
        </>}
      </div>
    </div>
    <dl className="ur-report">
      <dt>{sold ? "В наличии" : "Продано за всё время"}</dt><dd>{sold ? g.stock.length : g.sold.length} шт.</dd>
      <dt>{sold ? "Себестоимость остатка" : "Выручка"}</dt><dd>{money(sold ? g.purchase + g.repairs : g.revenue)}</dd>
      {!sold && profit && <><dt>Прибыль до премий</dt><dd className={g.profit<0?"ur-loss":"ur-gain"}>{signedMoney(g.profit)}</dd></>}
    </dl>
  </aside>;
}

type Props = {deals:SaleDeal[];start?:number|null;onReset:()=>void;onView:(id:number)=>void};
export function UrgentSales({deals,start,onReset,onView}:Props) {
  const [filter,setFilter] = useState<Filter>("stock");
  const [query,setQuery] = useState("");
  const [edit,setEdit] = useState<SaleDeal|null|undefined>();
  const [search,setSearch] = useState(false);
  const {isPending,isError,refetch} = useSaleDeals();
  const g = urgentGroups(deals);
  const profit = useUrgentProfit();
  const selected = deals.find(d=>d.urgent && d.id===start) ?? edit;
  const close = () => {setEdit(undefined);onReset()};
  const [rules,setRules] = useState<Rules>({});
  const sold = filter === "sold";
  const visible=filterUrgent(g[filter].filter(d=>matchesDeal(d,query)),rules,sold,profit);
  const reset = () => {setQuery(""); setSearch(false)};
  if (isPending) return <SectionLoader label="Загружаем выкупы…"/>;
  if (isError) return <div className="ur ur-overview" role="alert">Не удалось загрузить сделки
    <button className="ur-action" onClick={()=>void refetch()}>Повторить</button></div>;
  return <div className="ur ur-workspace">
    <div className="ur-heading">
      <h2>Срочный выкуп</h2>
      <button className="ur-action" onClick={()=>setEdit(null)}><Plus size={19}/>Новый выкуп</button>
    </div>
    <div className="ur-layout">
      <Summary g={g} sold={sold} profit={profit}/>
      <section className="ur-list">
        <div className="ur-filters">
          {(Object.keys(filters) as Filter[]).map(k=><button key={k} aria-pressed={filter===k}
            onClick={()=>{if(k!==filter){setFilter(k);setRules({})}}}>{filters[k]} <span>{g[k].length}</span></button>)}
          <button className="ur-icon" aria-label="Поиск по сделкам" aria-expanded={search}
            onClick={()=>search?reset():setSearch(true)}>{search?<X size={19}/>:<Search size={19}/>}</button>
        </div>
        {search && <input className="ur-find" aria-label="Поиск по сделкам" type="search" autoFocus
          placeholder="Модель, VIN, номер или имя" value={query} onKeyDown={e=>{if(e.key==="Escape")reset()}}
          onChange={e=>setQuery(e.target.value)}/>}
        <UrgentColumns key={filter+profit} rules={rules} change={setRules} sold={sold} profit={profit} stock={filter==="stock"} count={visible.length}/>
        {!visible.length ? <div className="ur-empty">
          {query || Object.keys(rules).length ? <>Ничего не найдено <button className="ur-link" onClick={()=>{reset();setRules({})}}>Сбросить всё</button></>
            : sold ? "Здесь появятся оплаченные сделки." : filter==="cancelled" ? "Отменённых сделок нет."
            : "Чтобы принять скутер, укажите модель и стоимость закупки."}
        </div> : <>
          {visible.map(d=>{
            const result = d.price - costOf(d);
            const contract = d.status==="contract";
            return <button key={d.id} type="button" className="ur-row"
              onClick={()=>filter==="stock"?setEdit(d):onView(d.id)}>
              <span className="ur-model"><b>{d.modelName}</b>
                {d.vin && <small className="ur-vin">{d.vin}</small>}
                <small>{numberOf(d.id)}{sold&&d.soldAt?" · Продано "+ruDateShort(d.soldAt):""}{d.managerName?" · "+d.managerName:""}</small>
              </span>
              <span className="ur-added"><small>Добавлено</small>{addedOn(d).split("-").reverse().join(".")}</span>
              <span><small>Закуп</small>{money(d.urgentCost??0)}</span>
              <span><small>Вложения</small>{investment(d) ? money(investment(d)) : "—"}</span>
              <span className="ur-value"><small>{sold?"Продажа":"Всего"}</small>{money(sold?d.price:costOf(d))}</span>
              {sold && profit ? <span className={result<0?"ur-loss":"ur-gain"}>{signedMoney(result)}</span> :
                <span className="ur-state">{contract?<><FileCheck2 size={15}/>К оплате</>:sold?<><CircleCheck size={15}/>Продано</>:d.status==="cancelled"?"Отменено":"В продаже"}</span>}
              <ChevronRight className="ur-arrow" size={18}/>
            </button>;
          })}
        </>}
      </section>
    </div>
    {selected!==undefined && <UrgentCard initial={selected} close={close} view={onView} profitVisible={profit}
      onSaved={(done,id)=>{reset();setRules({});setFilter(done?"sold":"stock");close();if(done)onView(id)}}/>}
  </div>;
}
