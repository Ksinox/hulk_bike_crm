import { useState } from "react";
import { useMe } from "@/lib/api/auth";
import { Check, ChevronDown, Eye, EyeOff, Flag } from "lucide-react";
import { useSaleAccess, useSaleMasked, useAdminFlags } from "@/pages/sales/SalesAccess";
import { hideSensitive, revealSensitive } from "@/lib/sensitive";
import { buyoutCost, coverage, localDay, paymentScale, signed } from "./portfolio";
import type {BuyoutDeal, BuyoutPaymentRecord} from "@/lib/api/buyout";
import {fmt} from "@/pages/sales/salesUtils";

export function useCostAccess(){
  const allowed=useSaleAccess("showCost");
  const masked=useSaleMasked("showCost");
  const flags=useAdminFlags();
  const {data:me}=useMe();
  const visible=allowed&&!masked;
  // Положение отметки для директора не зависит от показа денежных сумм.
  const showPoint=me?.role==="director" || visible;
  return {allowed, visible, showPoint, control:allowed&&!flags?.showCost?
    <button className="bx-eye" type="button" onClick={()=>masked?void revealSensitive():hideSensitive()} aria-label={masked?"Показать себестоимость":"Скрыть себестоимость"}>
      {masked?<><Eye size={16}/>{showPoint?"Суммы":"Показать"}</>:<EyeOff size={17}/>}
    </button>:null};
}

const cash = (v:number) => fmt(v)+" ₽";

export function ScaleMark({scale}:{scale:ReturnType<typeof paymentScale>}) {
  if (scale.point === null) return null;
  return <span aria-hidden="true" className="bx-point" data-covered={scale.covered}
    style={{left:scale.point+"%"}}>{scale.covered && <Check size={12} strokeWidth={3.5}/>}</span>;
}

export function DealProgress({deal,payments}:{deal:BuyoutDeal;payments?:BuyoutPaymentRecord[]}) {
  const access = useCostAccess();
  return <ProgressView deal={deal} payments={payments} access={access}/>;
}

type ProgressData = Pick<BuyoutDeal, "status" | "signedAt" | "purchasePrice" | "investments" | "total" | "downPayment"> & {
  progress: Pick<BuyoutDeal["progress"], "paid" | "percent" | "left">;
  earlySettlement?: Pick<NonNullable<BuyoutDeal["earlySettlement"]>, "finalTotal" | "reduction"> | null;
};

export function ProgressView({deal,payments,access}:{
  deal:ProgressData; payments?:Pick<BuyoutPaymentRecord, "id" | "paidAt" | "kind" | "amount">[];
  access:ReturnType<typeof useCostAccess>;
}) {
  const [expanded, setExpanded] = useState(false);
  const p = deal.progress;
  const paid = p.paid + deal.downPayment;
  const price = deal.earlySettlement?.finalTotal ?? deal.total;
  const canReveal = signed(deal) && access.allowed;
  const visible = canReveal && access.visible;
  const basis = canReveal && access.showPoint ? buyoutCost(deal) : null;
  const cost = visible ? basis : null;
  const scale = paymentScale(paid, price, basis);
  const receipts = cost && payments ? coverage(cost,payments) : null;
  // Не смешиваем старую историю с обновившейся после оплаты сводкой.
  const hit = receipts?.received === paid ? receipts.hit : null;
  const when = hit && localDay(hit.paidAt).split("-").reverse().join(".");
  const status = !cost ? "" : scale.covered
    ? paid>cost ? "Сверх себестоимости "+cash(paid-cost) : "Затраты покрыты"+(when ? " · "+when : "")
    : (cost > price ? "Не покрыто " : "До окупаемости ")+cash(cost-paid);
  const pointLabel = scale.covered ? "Точка безубыточности достигнута" : "Точка безубыточности";
  const threshold = cost ? "Себестоимость "+cash(cost)+". "+status : scale.point !== null ? pointLabel : "";
  const toggle = () => setExpanded(open=>!open);

  return <div className="bo-progress">
    <div className="bo-total"><span>{deal.status==="closed" ? "Выплачено полностью" : "Внесено "+cash(paid)}</span>
      <strong>{p.percent}%</strong></div>
    <div className="bo-track">
      <span className="bo-fill" style={{width:scale.fill+"%"}} role="progressbar"
        aria-label="Выплачено" aria-valuenow={p.percent}
        aria-valuetext={[cash(paid)+" из "+cash(price),threshold].filter(Boolean).join(". ")}/>
      {scale.point !== null && <button className="bo-pin" type="button" onClick={visible ? toggle : ()=>void revealSensitive()}
        title={threshold} aria-label={threshold} aria-expanded={visible && expanded} tabIndex={-1}>
        <ScaleMark scale={scale}/>
      </button>}
    </div>
    <div className="bo-total bo-balance"><span>Остаток {cash(p.left)}</span>
      <span>{deal.earlySettlement ? "Снижение "+cash(deal.earlySettlement.reduction) : "из "+cash(price)}</span></div>
    {canReveal && <div className="bo-cost">
      {cost ? <button className="bo-threshold" type="button" onClick={toggle} aria-expanded={expanded}
        title={threshold} aria-label={"Точка безубыточности. "+threshold}>
        <Flag size={15} fill="currentColor"/><span>{status}</span><ChevronDown size={16}/>
      </button> : <span>{visible ? "Цена закупки не указана" : scale.point !== null ? "Точка безубыточности" : "Себестоимость"}</span>}
      {access.control}
    </div>}
    {cost && expanded && <div className="bo-explanation">
      <div><span>Себестоимость</span><b>{cash(cost)}</b></div>
      {hit && <div><span>{hit.kind==="down_payment"?"Первый взнос":"Платёж"} {when}</span><b>{cash(hit.amount)}</b></div>}
      {cost>price && <span>Себестоимость выше суммы договора на {cash(cost-price)}.</span>}
    </div>}
  </div>;
}
