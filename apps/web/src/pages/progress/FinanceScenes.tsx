import { Megaphone, Pencil, Plus, Trash2, Wrench } from "lucide-react";
import { BonusInbox, Deals } from "../finance/FinanceBonus";
import { Bill, FlowTotals, BudgetMeter, Chart, Journal } from "../finance/FinanceWidgets";
import { operations, total, type Operation } from "../finance/financeReport";
import { Amount as FinanceAmount } from "../finance/FinanceForm";
import type { FinanceCategory, FinanceEntry } from "@/lib/api/finance";
import { money as rub } from "../sales/urgentModel";
import { ManagerAvatar } from "../sales/SalesUI";
import { Action, Amount, ignore, Input, Line, Sheet } from "./SceneUI";
import "../finance/financeDesk.css";
import "../finance/financeTools.css";

const at = "2026-12-15";
const groups:FinanceCategory[] = ["Реклама на Авито","Обслуживание","Аренда","Продажа техники","Аренда с выкупом"].map((name,id)=>({
  id,name,kind:id<3?"expense":"income",fixed:id===2,sortOrder:id,archivedAt:null,
  monthlyBudget:id===0?10000:null,systemKey:id===3?"sale":id===4?"buyout":null,
}));
function entry(id:number,categoryId:number,name:string,amount:number,source:FinanceEntry["source"]="manual"):FinanceEntry {
  return {id,categoryId,name,amount,source,kind:groups[categoryId].kind,at,periodKey:at,recurringId:null,note:null,createdAt:at};
}
const ads = [entry(1,0,"Размещение",8900),entry(2,0,"Продвижение",3100)];
const adRows = operations(ads,groups,{}), spent=total(adRows);
const engine = entry(3,1,"Масло",4600);
const costs = operations([...ads,engine,entry(4,2,"Аренда помещения",59000,"recurring")],groups,{[at]:{salary:150000,bonus:0}});
const gear = {...entry(33,3,"Yamaha Gear · №0033",85000,"sale"),sale:{id:33,urgent:false,cash:35000,transfer:50000}};
const contracts = operations([entry(5,4,"Выкуп №0019",13000,"buyout"),entry(6,4,"Выкуп №0017",31600,"buyout")],groups,{});
const receipts = [...operations([gear],groups,{}),...contracts];
const expense=total(costs), income=total(receipts);
const sales=[{name:"Suzuki · №0019",value:62000},{name:"Honda Dio · №0016",value:60000}];
const bonus = sales.reduce((sum,s)=>sum+s.value,0)*.05;
const month="2026-11-15";
const salaries=operations([],groups,{[month]:{salary:195000,bonus}});
const deals=sales.map(({name,value},i)=>({id:i?16:19,at:"2026-12-1"+i,name:name.split(" · ")[0],price:value,
  base:"revenue" as const,basis:value,pct:5,amount:value*.05}));
const staff=<div className="flex items-center gap-2"><ManagerAvatar name="Артём" color="blue"/>Артём</div>;
const journal = (rows:Operation[]) => <div data-cue="sum" className="fd"><Journal rows={rows} onOpen={ignore}/></div>;
const ad = <div data-cue="ad"><h3 className="mb-2">Реклама на Авито</h3><BudgetMeter spent={spent} limit={10000}/></div>;
const period="15 декабря — 14 января";
const overview = <Sheet className="fd" title="Обзор" sub={period}>
  <div data-cue="sum" className="fd-card fd-summary">
    <Bill value={income-expense} caption="Итог периода" line="До вычета зарплат +54 000 ₽" onClick={ignore}/>
    <FlowTotals income={income} expense={expense} sales={gear.amount} salaries={150000} onSelect={ignore}/>
  </div>
  {ad}
  <Action cue="spend"><Plus size={17}/>Расход</Action>
</Sheet>;
function expenseForm(stage:"item"|"amount"|"edit") {
  const edit=stage==="edit";
  return <Sheet title={edit?"Изменить расход":"Новый расход"} sub="Обслуживание" className="fd">
    <Input label="Название" value={edit?"Масло для редуктора":"Замена колодок"} cue="name"/>
    <div className="fd-dialog" data-cue="amount"><FinanceAmount label="Сумма" value={edit?"4600":stage==="amount"?"2500":""} onChange={ignore}/></div>
    <Action cue="append">{edit?"Сохранить":"Добавить в список"}</Action>
  </Sheet>;
}
const limit = (updated:boolean) => <Sheet className="fd" title="Бюджет на месяц" sub="Реклама на Авито">
  <div data-cue="limit" className="fd-dialog"><FinanceAmount label="Лимит" value="14000" onChange={ignore}/></div>
  <div data-cue="sum" data-depends={updated?undefined:""}><BudgetMeter spent={spent} limit={14000}/></div>
  <Action>Сохранить</Action>
</Sheet>;

export const money = {
  payroll:<Sheet title="Зарплаты" sub="15 ноября — 14 декабря" className="fd">
    <Line value="45 000 ₽" sub="Оклад">{staff}</Line>
    <BonusInbox periods={[{key:month,sellers:[{id:1,name:"Артём",deals,rowId:1,archived:false}],reviews:[],missing:[]}]}
      rows={[{id:1,saleManagerId:1,personName:"Артём",personId:1,confirmed:false,periodKey:month,salary:45000,
        salesBase:122000,salesPct:5,salesBonus:0,note:null}]} open={ignore}/></Sheet>,
  bonus:<Sheet title="Премия с продаж" sub="Артём · 5% от выручки" className="fd">
    <Deals deals={deals}/>
    <Amount label="122 000 ₽ × 5%">{rub(bonus)}</Amount>
    <Action cue="approve">Подтвердить премию</Action></Sheet>,
  accepted:<Sheet title={staff} sub="Премия подтверждена"><Line value="45 000 ₽">Оклад</Line>
    <Line value={rub(bonus)}>Премия</Line><Amount cue="sum" label="К выплате" tone="good">{rub(45000+bonus)}</Amount></Sheet>,
  wages:<Sheet title="Зарплаты" sub="15 ноября — 14 декабря" className="fd">
    <Bill value={total(salaries)} caption="К выплате" line="Оклады и премии" onClick={ignore} salary/>
    <Line cue="open" go>Расходы за период</Line></Sheet>,
  expenses:<Sheet title="Расходы" sub="15 ноября — 14 декабря">{journal(salaries)}</Sheet>,
  cats:<Sheet title="Категории" sub={period} className="fd"><div className="flex gap-2">
    <Action cue="income" muted>Приход</Action><Action>Расход</Action></div>
    <div data-cue="sum"><h3 className="mb-3">{rub(expense)}</h3><Chart rows={costs} onFilter={ignore}/></div></Sheet>,
  details:<Sheet title="Реклама на Авито" sub={period}><Amount label="Расход">{rub(spent)}</Amount>{journal(adRows)}</Sheet>,
  income:<Sheet title="Приход" sub={period} className="fd"><Amount label="Аренда с выкупом" tone="good">{rub(total(contracts))}</Amount>
    {journal(contracts)}</Sheet>,
  overview,
  budget:<Sheet title="Бюджеты" className="fd" sub={period}><div data-cue="sum">{ad}</div>
    <Line icon={Pencil} value="10 000 ₽" cue="edit" go>Лимит на месяц</Line></Sheet>,
  limit:limit(false), adjusted:limit(true),
  add:<Sheet title="Новый расход" sub="Выберите категорию"><div><Line icon={Megaphone} go>Реклама на Авито</Line>
    <Line icon={Wrench} cue="service" go>Обслуживание</Line></div></Sheet>,
  item:expenseForm("item"),amount:expenseForm("amount"),
  basket:<Sheet title="Новый расход" sub="15 декабря"><Line icon={Wrench} sub="Обслуживание" value="2 500 ₽">Замена колодок</Line>
    <Amount cue="sum" label="Итого · 1 позиция">2 500 ₽</Amount><Action>Записать расход</Action></Sheet>,
  exp:<Sheet title="Расходы" sub={period}>{journal(operations([...ads,engine],groups,{}))}</Sheet>,
  oil:<Sheet title="Масло" sub="Обслуживание · 15 декабря"><Amount tone="late" label="Расход">−4 600 ₽</Amount>
    <Line cue="edit" icon={Pencil} go>Изменить</Line>
    <Line cue="remove" icon={Trash2}><span className="text-red-ink">Удалить</span></Line></Sheet>,
  edit:expenseForm("edit"),
  edited:<Sheet title="Расходы" sub={period}>{journal(operations([{...engine,name:"Масло для редуктора"},...ads],groups,{}))}</Sheet>,
  breakdown:<Sheet title="Структура расходов" className="fd">
    <Chart rows={costs} onFilter={ignore}/><Action muted cue="expense">Все расходы</Action></Sheet>,
  profit:<Sheet title="Продажа техники" sub={period}><div data-cue="sale">{journal(receipts.slice(0,1))}</div>
    <Amount label="Учтено в приходе" tone="good">+85 000 ₽</Amount></Sheet>,
};
