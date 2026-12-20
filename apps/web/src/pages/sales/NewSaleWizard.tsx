import {DisclosureSummary} from "@/components/ui/DisclosureSummary";
import { WalletMethods, useWallet, walletError } from "../rentals/DepositChoice";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bike, Check, ChevronRight, Download, Printer, X } from "lucide-react";
import { type PayMethod } from "@/components/PayMethodPicker";
import { ApiError } from "@/lib/api";
import { useConvertApplication, type ApiApplication } from "@/lib/api/clientApplications";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { fileUrl } from "@/lib/files";
import { toast } from "@/lib/toast";
import { useAllClients } from "@/pages/clients/clientStore";
import { AddClientModal } from "@/pages/clients/AddClientModal";
import {
  saleContractUrl, useSaleManagers, useSaleDeals, useCreateSaleDeal, usePatchSaleDeal,
  useGenerateSaleContract, useSignSaleDeal, type SaleDeal,
} from "@/lib/api/sales";
import { SalesStock } from "./SalesStock";
import { SaleBuyer, buyerFields, type Buyer } from "./SaleBuyer";
import { Copies } from "./UrgentCard";
import { useSaleAccess, useSaleMasked } from "./SalesAccess";
import { fmt, nextCommissionPct } from "./salesUtils";

type Props={application?:ApiApplication;dealId?:number|null;presetScooterId?:number|null;presetClientId?:number|null;onClose:()=>void};
const steps=["Техника","Покупатель","Условия","Оплата"];
const rub=(price:number)=>fmt(price)+" ₽";

export function NewSaleWizard(props:Props){
  const deals=useSaleDeals();
  const deal=deals.data?.items.find(i=>i.id===props.dealId);
  if(props.dealId && !deal) return <div className="fixed inset-0 z-[80] grid place-items-center bg-ink/40">
    <button className="rounded-2xl bg-white p-5" onClick={props.onClose}>{deals.isLoading?"Загрузка…":"Сделка недоступна · Закрыть"}</button></div>;
  return <Wizard {...props} initial={deal}/>;
}
function Wizard({initial,application,presetScooterId,presetClientId,onClose}:Props & {initial?:SaleDeal}) {
  const {data:deals,refetch}=useSaleDeals();
  const {data:scooters=[]}=useApiScooters();
  const {data:models=[]}=useApiScooterModels();
  const {data:managers}=useSaleManagers();
  const create=useCreateSaleDeal(), patch=usePatchSaleDeal(), convert=useConvertApplication();
  const contract=useGenerateSaleContract(),sign=useSignSaleDeal();
  const clients=useAllClients();
  const [deal,setDeal]=useState(initial);
  const [scooterId,setScooter]=useState(initial?.scooterId??presetScooterId);
  const [buyer,choose]=useState<Buyer>(initial?.manualBuyer?{mode:"paper"}:initial?.clientId||presetClientId?
    {mode:"client",id:initial?.clientId??presetClientId!}:{mode:"application",form:application});
  const [manager,setManager]=useState(initial?.managerId?.toString()??(initial?.contractAt?"none":""));
  const [customPrice,setPrice]=useState(initial?.price?String(initial.price):null);
  const [comment,setComment]=useState(initial?.comment??"");
  const [method,setMethod]=useState<PayMethod>("cash");
  const [cash,setCash]=useState(0);
  const [step,setStep]=useState(!scooterId?0:initial?.status==="contract"?3:initial?.manualBuyer||initial?.clientId?2:1);
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const [add,setAdd]=useState(false);
  const [discard,setDiscard]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null), body=useRef<HTMLDivElement>(null);
  const scooter=scooters.find(s=>s.id===scooterId);
  const model=models.find(m=>m.id===scooter?.modelId);
  const photo=fileUrl(model?.avatarKey,{variant:"thumb"});
  const price=Number(customPrice??scooter?.salePrice??0);
  const clientId=buyer.mode==="client"?buyer.id:null;
  const customer=clients.find(c=>c.id===clientId);
  const active=managers?.items.filter(m=>m.active&&!m.archivedAt)??[];
  const seller=active.find(m=>m.id===Number(manager));
  const pct=seller ? nextCommissionPct(seller,deals?.items??[]) : 0;
  const revenue=seller?.motivation?.base==="revenue";
  const canReward=useSaleAccess("showCommission"), hideReward=useSaleMasked("showCommission");
  const base=revenue?price:scooter?.purchasePrice!=null?Math.max(0,price-scooter.purchasePrice):null;
  const latest=deals?.items.find(d=>d.id===deal?.id);
  const wallet=useWallet(deal?.manualBuyer?null:deal?.clientId,deal?.price??0,"sale");
  const splitError=walletError(wallet,method,cash);
  const unavailable=!!scooterId && !!scooter && (scooter.baseStatus!=="for_sale" || !!scooter.archivedAt);
  const validBuyer=buyer.mode==="paper" || (buyer.mode==="application"?!!buyer.form:!!clientId);
  const canContinue=step===1?validBuyer:step===2?price>0 && (!!seller||manager==="none"):!splitError;
  const dirty=step===2 && (price!==(deal?.price??scooter?.salePrice??0)||comment!==(deal?.comment??"")||
    Number(seller?.id??0)!==(deal?.managerId??0));
  const name=buyer.mode==="paper"?"От руки":buyer.mode==="application"?buyer.form?.name:customer?.name??(clientId?"Клиент №"+clientId:"");
  function go(to:number){setError("");setStep(to);setDiscard(false)}
  function leave(){
    if (busy) return;
    const share = dialog.current?.querySelector<HTMLButtonElement>('.fixed [aria-label="Закрыть"]');
    if(share&&!add){share.click();return}
    if (add) setAdd(false);else if (discard) setDiscard(false);else if(dirty)setDiscard(true);else onClose();
  }
  useEffect(()=>{
    const d=dialog.current!;
    d.showModal();
    return ()=>d.close();
  },[]);
  useEffect(()=>{
    body.current?.scrollTo(0,0);
    if(step===2 && matchMedia("(pointer:fine)").matches) body.current?.querySelector<HTMLInputElement>("[name=price]")?.select();
    else body.current?.focus({preventScroll:true});
  },[step]);
  function pick(id:number){
    if (id!==scooterId){setScooter(id);setPrice(null);setCash(0)}
    go(1);
  }
  async function advance(saveOnly=false){
    if(busy||!scooter||unavailable||(!canContinue&&!saveOnly))return;
    setError("");setBusy(true);
    try{
      if(step===3 && deal){
        if(splitError)return;
        await sign.mutateAsync({id:deal.id,expectedUpdatedAt:deal.updatedAt,payMethod:wallet.due?method:"cash",payCash:cash,wallet:wallet.payload});
        toast.success(wallet.due?"Продано. Внесите приход вручную в «Финансах» · "+rub(wallet.due):"Продано. Полностью оплачено с депозита.");
        onClose();return;
      }
      let id=clientId??null;
      if (buyer.mode==="application" && buyer.form){
        const a=buyer.form;
        const existing=a.passportNumber && a.passportSeries && clients.find(c=>c.passportNumber===a.passportNumber && c.passportSeries===a.passportSeries);
        if(existing){
          choose({mode:"client",id:existing.id});
          setError("Такой паспорт уже есть в базе. Сверьте покупателя перед продолжением.");
          return;
        }
        const created=await convert.mutateAsync({id:buyer.form.id,input:buyerFields(buyer.form)});
        id=created.id;choose({mode:"client",id});
      }
      const fields={scooterId:scooter.id,clientId:id,manualBuyer:buyer.mode==="paper",price,
        ...(step===2?{managerId:seller?.id??null,comment:comment.trim()||null}:{})};
      const saved=deal?await patch.mutateAsync({id:deal.id,expectedUpdatedAt:deal.updatedAt,...fields}):await create.mutateAsync(fields);
      setDeal(saved);
      if(saveOnly){toast.success("Черновик сохранён");onClose();return}
      if(step===1){go(2);return}
      const ready=saved.status==="contract"?saved:await contract.mutateAsync({id:saved.id,expectedUpdatedAt:saved.updatedAt});
      setDeal(ready);setCash(0);go(3);
    }catch(err){
      void refetch();
      if(err instanceof ApiError && err.status===409){
        setError(err.message==="inactive_manager"?"Выберите действующего менеджера.":err.message==="wrong_status"?
          "Анкета уже обработана. Найдите покупателя в базе.":"Данные изменились. Проверьте доступность техники и откройте сделку заново.");
      }else setError(step===3?"Проверьте статус сделки перед повторной оплатой.":"Не удалось сохранить данные. Проверьте поля и связь.");
    }finally{setBusy(false)}
  }
  return <dialog className="rs-dialog" ref={dialog} onCancel={e=>{e.preventDefault();leave()}} aria-label="Продажа техники">
    <header>
      <strong>{step===0&&application?"Анкета №"+application.id+" · Выберите технику":<>Продажа {deal?"№"+String(deal.id).padStart(4,"0"):"техники"}</>}</strong>
      <button className="rs-icon" aria-label="Закрыть" disabled={busy} onClick={leave}><X size={21}/></button>
    </header>
    <ol className="rs-steps">{steps.map((s,i)=><li key={s} aria-current={i===step?"step":undefined} data-done={step>i}>
      <span>{step>i?<Check size={14}/>:i+1}</span>{s}</li>)}</ol>
    <div className="rs-scroll" data-checkout={step===3||undefined} tabIndex={-1} ref={body}>
      {!step?<SalesStock picker onOpenScooter={pick} onSell={pick}/>:<>
        <aside>
          <button className="rs-unit" disabled={busy} onClick={()=>go(0)}>
            <span className="rs-photo">{photo?<img src={photo} alt=""/>:<Bike size={30}/>}</span>
            <span><b>{model?.name??scooter?.name??deal?.scooterName}</b>
              <small>{scooter?.vin?"VIN "+scooter.vin:scooter?.name}</small>
              {step===1 && !!price && <strong className="rs-compact-price">{rub(price)}</strong>}
            </span><ChevronRight size={17}/>
          </button>
          <dl>
            <div><dt>Пробег</dt><dd>{scooter?.mileageNeedsCheck||scooter?.mileage==null?"Сверить":fmt(scooter.mileage)+" км"}</dd></div>
            {scooter?.exRentalSlot!=null&&<div><dt>Был в аренде</dt><dd>№{scooter.exRentalSlot}</dd></div>}
            {step>1&&<div><dt>Покупатель</dt><dd>{name}</dd></div>}
            {step===3&&<div><dt>Менеджер</dt><dd>{seller?.name??"Без менеджера"}</dd></div>}
            {step!==3&&<div><dt>Цена продажи</dt><dd>{price?rub(price):"Не указана"}</dd></div>}
          </dl>
          {step===3&&deal&&<div className="rs-docs">
            <h3>Договор купли-продажи</h3>
            <p className="rs-mobile rs-note">{name} · {seller?.name??"Без менеджера"}</p>
            <div className="rs-inline">
              <a className="rs-doc" target="_blank" rel="noopener" href={saleContractUrl(deal.id)}><Printer size={18}/>Печать договора</a>
              <a className="rs-link" href={saleContractUrl(deal.id,"docx")}><Download size={17}/>Word</a>
            </div>
            {deal.manualBuyer && <small>Покупатель вписывает данные от руки до подписания.</small>}
            <div className="ur"><Copies id={deal.id} docs={latest?.documents??[]} busy={busy} setBusy={setBusy}/></div>
          </div>}
        </aside>
        <section key={step}>
          {step===1 && <><h2>Покупатель</h2><SaleBuyer value={buyer} choose={choose} add={()=>setAdd(true)}/></>}
          {step===2 && <>
            <h2>Условия продажи</h2>
            <button className="rs-mobile rs-link" onClick={()=>go(1)}>{name}<ChevronRight size={16}/></button>
            <label className="rs-field">Цена продажи
              <span className="rs-amount"><input autoComplete="off" name="price" inputMode="numeric"
                value={price?fmt(price):""} placeholder="0" onChange={e=>{
                  const raw=e.target.value.replace(/[\s₽]/g,"");
                  if(/^\d*$/.test(raw)&&Number(raw)<=100000000){setPrice(raw);setError("")}
                  else setError("Введите целую сумму до 100 000 000 ₽");
                }}/><span>₽</span></span>
            </label>
            {!!scooter?.salePrice && price!==scooter.salePrice && <button className="rs-link" onClick={()=>setPrice(null)}>Вернуть цену {rub(scooter.salePrice)}</button>}
            <label className="rs-field">Кто продал
              <select className="rs-input" name="manager" value={manager} onChange={e=>setManager(e.target.value)}>
                <option value="" disabled>Выберите менеджера</option>
                {active.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
                <option value="none">Без менеджера</option>
              </select>
            </label>
            {seller && canReward && !hideReward && base!=null && <p className="rs-note">Премия · {pct}% от {revenue?"выручки":"прибыли"} · {rub(Math.round(base*pct/100))}</p>}
            <details open={!!initial?.comment}><DisclosureSummary>Комментарий к сделке</DisclosureSummary>
              <textarea aria-label="Комментарий" className="rs-input" rows={2} maxLength={1000} value={comment} onChange={e=>setComment(e.target.value)}/>
            </details>
          </>}
          {step===3 && deal && <>
            <div className="flex flex-wrap items-baseline justify-between gap-1"><h3>Способ оплаты</h3>{wallet.enabled&&<b>Цена {rub(deal.price)}</b>}</div>
            <WalletMethods showSummary={false} wallet={wallet} method={method} cash={cash} onMethod={setMethod} onCash={setCash} busy={busy}/>
              {splitError&&!wallet.invalid && <p role="alert">Укажите обе части доплаты или выберите один способ.</p>}
            <div className="rs-total"><small>{wallet.enabled?"К доплате":"К оплате"}</small><h2>{rub(wallet.due)}</h2></div>
          </>}
        </section>
      </>}
    </div>
    {(error||unavailable) && <p role="alert">{unavailable?"Техника недоступна. Выберите другой скутер.":error}</p>}
    {discard?<footer><strong>Сохранить изменения?</strong>
      <button className="rs-link" onClick={onClose}>Выйти без сохранения</button>
      <button className="rs-action" onClick={()=>void advance(true)} disabled={busy}>Сохранить</button>
    </footer>:!!step && <footer>
      <button className="rs-icon" aria-label="Назад" disabled={busy} onClick={()=>go(step-1)}><ArrowLeft size={20}/></button>
      {step===2 && <button className="rs-draft" onClick={()=>void advance(true)} disabled={busy}>В черновики</button>}
      <button className="rs-action" data-pay={step===3} disabled={!canContinue||busy||unavailable||!scooter||!!error?.startsWith("Введите")}
        onClick={()=>void advance()}>
        {busy?"Сохраняем…":step===3?wallet.due?"Принять "+rub(wallet.due):"С депозита "+rub(wallet.amount):step===2?"Создать договор":"Далее"}
        {step===3?<Check size={18}/>:<ArrowRight size={18}/>}
      </button>
    </footer>}
    {add && <AddClientModal onClose={()=>setAdd(false)} onCreated={c=>{choose({mode:"client",id:c.id});setAdd(false)}}/>}
  </dialog>
}
