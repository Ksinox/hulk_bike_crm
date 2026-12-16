import { Eye, EyeOff, Flag } from "lucide-react";
import { useSaleAccess, useSaleMasked, useAdminFlags } from "@/pages/sales/SalesAccess";
import { hideSensitive, revealSensitive } from "@/lib/sensitive";
import { coverage,localDay } from "./portfolio";
import type {BuyoutPaymentRecord} from "@/lib/api/buyout";
import {fmt} from "@/pages/sales/salesUtils";

export function useCostAccess(){
  const allowed=useSaleAccess("showCost");
  const masked=useSaleMasked("showCost");
  const flags=useAdminFlags();
  return {allowed, visible:allowed&&!masked, control:allowed&&!flags?.showCost?
    <button className="bx-eye" type="button" onClick={()=>masked?void revealSensitive():hideSensitive()} aria-label={masked?"Показать закупку":"Скрыть закупку"}>
      {masked?<><Eye size={16}/>Показать</>:<EyeOff size={17}/>}
    </button>:null};
}

export function Recovery({cost,payments}:{cost?:number|null;payments?:BuyoutPaymentRecord[]}){
  const access=useCostAccess();
  if(!access.allowed || !payments)return null;
  const data=access.visible ? coverage(cost,payments) : null;
  return <section className="bx-recovery">
    <header><Flag size={16}/>Точка безубыточности{access.control}</header>
    {access.visible && (data?<><div className="bx-between"><span>{data.hit?"Закупка покрыта":"До окупаемости"}</span>
      <b className={data.hit?"bx-good":""}>{data.hit?localDay(data.hit.paidAt).split("-").reverse().join("."):fmt(data.left)+" ₽"}</b></div>
      <div className="bx-bar"><i style={{width:Math.min(data.received/data.cost*100,100)+"%"}}/></div>
      <div className="bx-between"><small>Получено {fmt(data.received)} ₽</small><small>Закупка {fmt(data.cost)} ₽</small></div>
      {data.hit && <small>Порог пройден платежом {fmt(data.hit.amount)} ₽ · сверх закупки {fmt(data.excess)} ₽</small>}
    </>:<small>В карточке техники нет цены закупки</small>)}
  </section>;
}
