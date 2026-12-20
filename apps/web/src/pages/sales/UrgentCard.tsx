import {DisclosureSummary} from "@/components/ui/DisclosureSummary";
import { WalletMethods, useWallet, walletError } from "../rentals/DepositChoice";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronRight, FileText, Paperclip, Plus, Printer, Search, Trash2, Undo2, X } from "lucide-react";
import { useAllClients } from "@/pages/clients/clientStore";
import { type PayMethod } from "@/components/PayMethodPicker";
import { ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import {
  saleContractUrl, useSaleManagers, useCreateSaleDeal, usePatchSaleDeal, useGenerateSaleContract,
  useSignSaleDeal, useReopenUrgentSale, useSaleDeals, useUploadSaleDocument, useDeleteSaleDocument, type SaleDeal,
} from "@/lib/api/sales";
import { nextCommissionPct } from "./salesUtils";
import { useSaleAccess, useSaleMasked } from "./SalesAccess";
import { money, numberOf, signedMoney } from "./urgentModel";

type Props = {
  initial: SaleDeal | null;
  profitVisible: boolean;
  onSaved: (done: boolean, id: number) => void;
  close: () => void;
  view: (id: number) => void;
};
type Step = "purchase" | "sale" | "payment";
const labels = {purchase:"Закупка", sale:"Продажа", payment:"Оплата"};

function Rubles({value,onChange,label,name,limit=100_000_000,required=true}:{
  value: string; onChange:(s:string)=>void; label:string; name:string; limit?:number; required?:boolean;
}) {
  return <label className="ur-field">{label}
    <span className="ur-amount">
      <input name={name} required={required} inputMode="numeric" placeholder="0" autoComplete="off"
        value={value ? Number(value).toLocaleString("ru-RU") : ""} onChange={e=>{
          const el = e.currentTarget;
          const digits = el.value.replace(/[\s₽]/g,"");
          if(!/^\d*$/.test(digits) || Number(digits)>limit) {
            el.setCustomValidity("Введите целое число до "+money(limit));
            el.reportValidity();
            return;
          }
          el.setCustomValidity("");
          onChange(digits ? String(Number(digits)) : "");
        }} onBlur={e=>e.currentTarget.setCustomValidity("")}
        onInvalid={e=>{if(!e.currentTarget.value)e.currentTarget.setCustomValidity("Введите сумму")}}/>
      <span>₽</span>
    </span>
  </label>;
}

function Buyer({buyer, setBuyer}:{buyer:number|null;setBuyer:(id:number|null)=>void}) {
  const clients = useAllClients();
  const [query,setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const phone = q.replace(/\D/g,"");
  const matches = clients.filter(c=>c.name.toLowerCase().includes(q) || String(c.id)===q.replace(/^№/,"") ||
    (phone.length>=3 && c.phone?.replace(/\D/g,"").includes(phone))).slice(0,12);
  return <div className="ur-buyer">
    <h3>Данные покупателя</h3>
    <div className="ur-switch">
      <button type="button" aria-pressed={buyer===null} onClick={()=>setBuyer(null)}>От руки в ДКП</button>
      <button type="button" aria-pressed={buyer!==null} onClick={()=>setBuyer(buyer??0)}>Из базы</button>
    </div>
    {buyer===0 ? <>
      <label className="ur-buyer-find"><Search size={17}/><input autoFocus aria-label="Поиск покупателя" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="ФИО, номер или телефон"/></label>
      <div className="ur-matches">
        {matches.map(c=><button type="button" key={c.id} onClick={()=>setBuyer(c.id)}>{c.name}<small>№{c.id} · {c.phone}</small></button>)}
        {!matches.length && <small>Никого не нашли. Проверьте имя или номер.</small>}
      </div>
    </> : buyer!==null && <button type="button" className="ur-client" onClick={()=>setBuyer(0)}>
      {clients.find(c=>c.id===buyer)?.name ?? "Клиент №"+buyer}<ChevronRight size={17}/></button>}
  </div>;
}

export function Copies({id,docs,busy,setBusy}:{id:number;docs:SaleDeal["documents"];busy:boolean;setBusy:(v:boolean)=>void}) {
  const upload = useUploadSaleDocument(), remove = useDeleteSaleDocument();
  const ref = useRef<HTMLInputElement>(null);
  const [error,setError] = useState("");
  async function change(fn:()=>Promise<unknown>) {
    setBusy(true);setError("");
    try { await fn() } catch {setError("Проверьте файл и попробуйте ещё раз. Максимум 15 МБ.")}
    finally { setBusy(false) }
  }
  return <div>
    <input hidden ref={ref} type="file" accept="image/*,application/pdf" onChange={e=>{
      const file = e.target.files?.[0];e.target.value="";
      if(file) void change(()=>upload.mutateAsync({dealId:id,file}));
    }}/>
    <button className="ur-link" type="button" disabled={busy} onClick={()=>ref.current?.click()}><Paperclip size={17}/>
      {upload.isPending?"Загружаем…":"Приложить копию договора"}</button>
    {docs.map(doc=><div key={doc.id} className="ur-copy"><span>{doc.fileName}</span>
      <button type="button" className="ur-icon" aria-label="Убрать копию" disabled={busy}
        onClick={()=>void change(()=>remove.mutateAsync({dealId:id,docId:doc.id}))}><Trash2 size={17}/></button></div>)}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function UrgentCard({initial,close,view,onSaved,profitVisible}:Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [deal,setDeal] = useState(initial);
  const [step,setStep] = useState<Step>(initial?.status==="contract"?"payment":"purchase");
  const [model,setModel] = useState(initial?.modelName ?? "");
  const [vin,setVin] = useState(initial?.vin ?? "");
  const [logistics,setLogistics] = useState("");
  const [confirmReturn,setConfirmReturn] = useState(false);
  const reopen = useReopenUrgentSale();
  const [cost,setCost] = useState(String(initial?.urgentCost ?? ""));
  const [price,setPrice] = useState(String(initial?.price || ""));
  const [buyer,setBuyer] = useState(initial?.clientId ?? null);
  const [manager,setManager] = useState(String(initial?.managerId ?? ""));
  const [parts,setParts] = useState((initial?.investments??[]).map(v=>({name:v.name,amount:String(v.amount)})));
  const [method,setMethod] = useState<PayMethod>("cash");
  const [cash,setCash] = useState(0);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [discard,setDiscard] = useState(false);
  const managers = useSaleManagers();
  const {data,refetch} = useSaleDeals();
  const create = useCreateSaleDeal(), patch = usePatchSaleDeal(), contract = useGenerateSaleContract(), sign = useSignSaleDeal();
  const active = managers.data?.items.filter(m=>m.active&&!m.archivedAt) ?? [];
  const seller = active.find(m=>m.id===Number(manager));
  const live = data?.items.find(d=>d.id===deal?.id);
  const delivery = !deal ? Number(logistics) : 0;
  const total = parts.reduce((s,v)=>s+Number(v.amount),delivery);
  const hasCopy = !!live?.documents?.length;
  const costPrice = total+Number(cost);
  const profit = Number(price)-costPrice;
  const allowCommission = useSaleAccess("showCommission");
  const maskedCommission = useSaleMasked("showCommission");
  const rate = seller && data && profitVisible && allowCommission && !maskedCommission
    ? nextCommissionPct(seller,data.items) : null;
  const bonus=rate===null?null:Math.round(Math.max(0,profit)*rate/100);
  const purchase = step==="purchase";
  const sale = step==="sale";
  const paying = step==="payment";
  const canCost = useSaleAccess("showCost");
  const maskedCost = useSaleMasked("showCost");
  const wallet=useWallet(deal?.manualBuyer?null:deal?.clientId,deal?.price??0,"urgent");
  const splitError=walletError(wallet,method,cash);
  const dirty = vin!==(deal?.vin??"") || !!delivery || model!==(deal?.modelName??"") || cost!==String(deal?.urgentCost??"") || price!==String(deal?.price||"") ||
    buyer!==(deal?.clientId??null) || manager!==String(deal?.managerId??"") ||
    JSON.stringify(parts)!==JSON.stringify((deal?.investments??[]).map(v=>({name:v.name,amount:String(v.amount)})));
  async function returnToStock() {
    if (!deal || busy || hasCopy) return;
    setBusy(true);
    setError("");
    try {
      await reopen.mutateAsync({id: deal.id, expectedUpdatedAt: deal.updatedAt});
      toast.success(model + " снова в продаже");
      onSaved(false, deal.id);
    } catch {
      void refetch();
      setConfirmReturn(false);
      setError("Не удалось вернуть технику. Откройте сделку заново и проверьте статус и копии договора.");
    } finally {setBusy(false)}
  }
  function leave() {
    if (confirmReturn) {setConfirmReturn(false);return}
    if (busy) return;
    if (dirty && !paying) setDiscard(true); else close();
  }
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    body.current?.scrollTo(0,0);
    if (window.matchMedia("(pointer:fine)").matches) {
      body.current?.querySelector<HTMLInputElement>(purchase?'input[name="model"]':'input[name="price"]')?.focus();
    }
  },[step,purchase]);
  useEffect(()=>{
    // Пока открыт вопрос о возврате, переходы по ссылкам договора тоже недоступны.
    if (body.current) body.current.inert = confirmReturn;
  }, [confirmReturn]);
  function go(next:Step) {
    setConfirmReturn(false);setError("");setStep(next);setDiscard(false);
  }
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(busy||discard||confirmReturn) return;
    const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    setError("");
    if (paying && action!=="sign") return;
    if (purchase && !vin.trim()) {
      setError("Введите VIN или номер рамы скутера.");return;
    }
    if (!model.trim() || !cost || parts.some(p=>!p.name.trim()||!Number(p.amount))) {
      setError("Укажите модель, закуп и заполните каждое вложение.");return;
    }
    if(purchase && action==="sell") {go("sale");return}
    if(!purchase && (!Number(price)||!seller || buyer===0)) {
      setError(!Number(price)?"Укажите цену продажи":!seller?"Выберите действующего менеджера":"Выберите покупателя из базы");return;
    }
    if(paying && splitError) return;
    setBusy(true);
    try {
      if(paying && deal) {
        if(splitError)return;
        await sign.mutateAsync({id:deal.id,expectedUpdatedAt:deal.updatedAt,payMethod:wallet.due?method:"cash",payCash:cash,wallet:wallet.payload});
        toast.success(wallet.due?"Продано. Внесите приход вручную в «Финансах» · "+money(wallet.due):"Продано. Полностью оплачено с депозита.");
        onSaved(true,deal.id);return;
      }
      const investments = parts.map(p=>({name:p.name.trim(),amount:Number(p.amount)}));
      if (delivery) investments.unshift({name:"Логистика",amount:delivery});
      if (investments.length > 50) {setError("Можно сохранить до 50 вложений.");return}
      const input = {urgent:true, vin:vin.trim() || undefined, clientId:buyer||null, manualBuyer:!buyer, modelName:model.trim(), urgentCost:Number(cost),
        price:Number(price),managerId:Number(manager)||null,investments};
      const saved = !deal ? await create.mutateAsync(input) : dirty ?
        await patch.mutateAsync({...input,id:deal.id,expectedUpdatedAt:deal.updatedAt}) : deal;
      setDeal(saved);
      setModel(model.trim());
      setVin(vin.trim());
      setParts(investments.map(p=>({name:p.name,amount:String(p.amount)})));
      setLogistics("");
      if (purchase) {
        toast.success(deal?"Изменения сохранены":"Скутер добавлен в наличие");
        onSaved(false,saved.id);return;
      }
      const ready = saved.status==="contract" ? saved : await contract.mutateAsync({id:saved.id,expectedUpdatedAt:saved.updatedAt});
      setDeal(ready);
      go("payment");
    } catch(err) {
      if (err instanceof ApiError && err.status===428) {
        setError("Изменения не сохранены. Нужно подтверждение директора.");
      } else if(err instanceof ApiError && err.status===409) {
        void refetch();
        setError(err.message==="inactive_manager"?"Выберите другого менеджера.":"Сделка изменилась. Закройте окно и откройте её заново.");
      } else setError(paying?"Проверьте статус сделки перед повторной оплатой.":"Не удалось сохранить данные. Проверьте поля и связь.");
    } finally {setBusy(false)}
  }

  const reopenButton = <button type="button" disabled={busy||hasCopy} className="ur-link" onClick={()=>{setError("");setConfirmReturn(true)}}>
    <Undo2 size={17}/>Вернуть в продажу
  </button>;

  return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(discard)setDiscard(false);else leave()}}
    aria-labelledby="ur-title" className="ur ur-dialog" data-checkout={paying||undefined}>
    <form onSubmit={submit} onKeyDown={e=>{
      if(e.key==="Enter" && (e.target as HTMLElement).tagName==="INPUT") {
        if(paying || (e.target as HTMLInputElement).type==="search") e.preventDefault();
      }
    }}>
      <header>
        {!purchase && <button className="ur-icon" aria-label="Назад" disabled={busy} type="button" onClick={()=>go(sale?"purchase":"sale")}><ArrowLeft size={20}/></button>}
        <h2 id="ur-title">{deal?"Срочный выкуп "+numberOf(deal.id):"Новый выкуп"}</h2>
        <button className="ur-icon" type="button" aria-label="Закрыть" disabled={busy} onClick={leave}><X size={21}/></button>
      </header>
      <ol className="ur-steps">{(["purchase","sale","payment"] as Step[]).map((s,i)=>{
        const done = s==="purchase"?!purchase:s==="sale"&&paying;
        return <li key={s} aria-current={s===step?"step":undefined} className={done?"ur-done":""}>
          <span>{done?<Check size={14}/>:i+1}</span>{labels[s]}</li>;
      })}</ol>
      <div className="ur-body" ref={body}>
        <fieldset disabled={busy||confirmReturn}>
          {purchase ? <>
            <label className="ur-field">Модель скутера
              <input name="model" autoComplete="off" required maxLength={120} value={model}
                onChange={e=>setModel(e.target.value)} placeholder="Марка и модель"/>
            </label>
            <label className="ur-field">Идентификатор
              <input name="vin" autoComplete="off" autoCapitalize="characters" spellCheck={false} required maxLength={80}
                value={vin} onChange={e=>setVin(e.target.value)} placeholder="VIN или номер рамы" aria-describedby="ur-vin-hint"/>
              <small id="ur-vin-hint">В качестве идентификатора используйте VIN мототранспорта.</small>
            </label>
            <Rubles name="cost" label="Цена закупки" value={cost} onChange={setCost}/>
            <div className="ur-parts">
              <div><h3>Вложения{total>0 && " · "+money(total)}</h3>
                <button type="button" className="ur-link" disabled={parts.length+(delivery?1:0)>=50} onClick={()=>{
                  setParts([...parts,{name:"",amount:""}]);
                  requestAnimationFrame(()=>body.current?.querySelector<HTMLInputElement>('[name="item-'+parts.length+'"]')?.focus());
                }}><Plus size={17}/>Добавить</button>
              </div>
              {!deal && <Rubles name="logistics" label="Логистика" value={logistics} onChange={setLogistics} required={false} limit={10_000_000}/>}
              {deal && !parts.length && <small>Запчасти и работы можно добавить позже.</small>}
              {parts.map((v,i)=><div className="ur-line" key={i}>
                <label className="ur-field">Работа или деталь
                  <input required name={"item-"+i} maxLength={100} value={v.name}
                    onChange={e=>setParts(parts.map((p,j)=>j===i?{...p,name:e.target.value}:p))}/>
                </label>
                <Rubles name={"sum-"+i} label="Сумма" value={v.amount} limit={10_000_000}
                  onChange={amount=>setParts(parts.map((p,j)=>j===i?{...p,amount}:p))}/>
                <button type="button" className="ur-icon" title={deal?"Для удаления сохранённого вложения нужен ключ директора":"Убрать вложение"} aria-label={"Убрать вложение "+(i+1)}
                  onClick={()=>setParts(parts.filter((_,j)=>i!==j))}><Trash2 size={17}/></button>
              </div>)}
              {deal && parts.length < (deal.investments?.length ?? 0) && <small role="status">Изменения вступят в силу при сохранении.</small>}
            </div>
            {deal && !dirty && <button className="ur-link" type="button" onClick={()=>{close();view(deal.id)}}>Карточка сделки <ChevronRight size={16}/></button>}
          </> : sale ? <>
            <label className="ur-field">Менеджер
              <select name="manager" required value={manager} onChange={e=>setManager(e.target.value)}>
                <option value="">Кто продаёт скутер</option>
                {active.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <Rubles label="Цена продажи" value={price} onChange={setPrice} name="price"/>
            <Buyer buyer={buyer} setBuyer={setBuyer}/>
          </> : deal && <>
            <section className="ur-paper" aria-label="Документы">
              <div className="ur-print">
                <div><h3>Договор купли-продажи</h3><small>{buyer?(live?.clientName ?? "Клиент №"+buyer):"Покупатель заполнит от руки"}</small></div>
                <a href={saleContractUrl(deal.id)} target="_blank" rel="noopener"><Printer size={18}/>Печать</a>
                <a href={saleContractUrl(deal.id,"docx")}><FileText size={17}/>Word</a>
              </div>
              <Copies id={deal.id} busy={busy} setBusy={setBusy} docs={live?.documents??[]}/>
              {hasCopy && <small>Для возврата в продажу сначала уберите копию договора.</small>}
              <div className="ur-owner"><small>Менеджер</small><b>{seller?.name??"Проверьте менеджера"}</b></div>
              {(canCost&&!maskedCost || profitVisible) && <details className="ur-costs">
                <DisclosureSummary>Расчёт сделки</DisclosureSummary>
                <dl>
                  {canCost&&!maskedCost && <><dt>Себестоимость</dt><dd>{money(costPrice)}</dd></>}
                  {profitVisible && <><dt>Прибыль до премии</dt><dd className={profit<0?"ur-loss":"ur-gain"}>{signedMoney(profit)}</dd></>}
                  {bonus!==null && <><dt>Премия · {rate}% от прибыли</dt><dd>{money(bonus)}</dd>
                    <dt>После премии</dt><dd>{money(profit-bonus)}</dd></>}
                </dl>
              </details>}
            </section>
            <section className="ur-method" aria-label="Оплата">
              <div className="ur-ticket">
                <div><h3>{model}</h3>{vin && <small>{vin}</small>}</div>
                {wallet.enabled&&<div className="text-right"><small>Цена продажи</small><b>{money(deal.price)}</b></div>}
              </div>
              <WalletMethods showSummary={false} wallet={wallet} method={method} cash={cash} onMethod={setMethod} onCash={setCash} busy={busy}/>
              {splitError&&!wallet.invalid && <p role="alert">Укажите обе части доплаты или выберите один способ.</p>}
              <div className="ur-final"><small>{wallet.enabled?"К доплате":"К оплате"}</small><strong>{money(wallet.due)}</strong></div>
            </section>
          </>}
          {!paying && deal?.status==="contract" && <div className="ur-reopen">
            {reopenButton}
            {hasCopy && <small>Проверьте прикреплённую копию договора на шаге оплаты. Для возврата её нужно убрать.</small>}
          </div>}
        </fieldset>
        {!paying && <aside className="ur-check" aria-live="polite">
          <h3>{purchase?"Себестоимость":model}</h3>
          <strong>{money(purchase?costPrice:Number(price))}</strong>
          <dl>
            {purchase?<><dt>Закуп</dt><dd>{money(Number(cost))}</dd><dt>Вложения</dt><dd>{money(total)}</dd></>:<>
              <dt>Себестоимость</dt><dd>{money(costPrice)}</dd>
              {profitVisible && !!Number(price) && <><dt>Прибыль до премии</dt><dd className={profit<0?"ur-loss":"ur-gain"}>{signedMoney(profit)}</dd></>}
              {bonus!==null && !!Number(price) && <><dt>Премия · {rate}% от прибыли</dt><dd>{money(bonus)}</dd>
                <dt>После премии</dt><dd>{money(profit-bonus)}</dd></>}
            </>}
          </dl>
          {purchase && <small>Закупку и вложения вносите в расходы вручную в разделе «Финансы».</small>}
        </aside>}
      </div>
      <footer>
        {confirmReturn?<div className="ur-return" role="group" aria-labelledby="ur-question">
          <div><h3 id="ur-question">Вернуть скутер в продажу?</h3>
            <small>Договор, покупатель и цена продажи будут сброшены. Закупка и вложения сохранятся.</small>
          </div>
          <div className="ur-cta">
            <button disabled={busy} type="button" className="ur-link" autoFocus onClick={()=>setConfirmReturn(false)}>Назад</button>
            <button disabled={busy||hasCopy} type="button" className="ur-action" onClick={()=>void returnToStock()}>Вернуть в продажу</button>
          </div>
        </div>:discard?<div className="ur-discard">
          <b>Закрыть без сохранения?</b>
          <button type="button" className="ur-link ur-loss" onClick={close}>Закрыть</button>
          <button type="button" className="ur-action" onClick={()=>setDiscard(false)}>Остаться</button>
        </div>:<>
          {error && <p role="alert">{error}</p>}
          <div className="ur-cta">
            {paying && <>{reopenButton}<small>{wallet.enabled ? wallet.invalid?"Проверьте сумму списания":money(wallet.due+wallet.amount)+" − "+money(wallet.amount)+" с депозита":"Подтвердите после подписания и получения денег"}</small></>}
            {purchase && <button disabled={busy} className="ur-action" value="save" type="submit">{busy?"Сохраняем…":"Сохранить"}</button>}
            <button key={step} type="submit" disabled={busy||(paying && splitError)} value={paying?"sign":sale?"contract":"sell"}
              className={"ur-action "+(purchase?"ur-alt":paying?"ur-pay":"")}>
              {paying?<><Check size={19}/>{busy?"Сохраняем…":wallet.due?"Принять "+money(wallet.due):"Списать с депозита "+money(wallet.amount)}</>
                :<>{purchase?"Продать":busy?"Готовим договор…":"Сформировать договор"}<ArrowRight size={17}/></>}
            </button>
          </div>
        </>}
      </footer>
    </form>
    <dialog data-director-layer="" aria-label="Согласование изменения вложений"/>
  </dialog>;
}
