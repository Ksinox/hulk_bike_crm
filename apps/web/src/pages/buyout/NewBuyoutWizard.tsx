import { WalletMethods, useWallet, walletError } from "../rentals/DepositChoice";
import type {PayMethod} from "@/components/PayMethodPicker";
import { installmentPlan, periodDate } from "../../../../api/src/services/buyoutPlan";
import {localDay} from "./portfolio";
import "./buyoutWizard.css";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Printer,
  Radar,
  Search,
  ShieldCheck,
  UserPlus,
  X, Plus, KeyRound, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTabletLayout } from "@/lib/useIsMobile";
import { TABLET_DIALOG_OVERLAY, TABLET_DIALOG_PANEL } from "@/mobile/tablet";
import { toast } from "@/lib/toast";
import { useAllClients } from "@/pages/clients/clientStore";
import { AddClientModal } from "@/pages/clients/AddClientModal";
import { SendApplicationButton } from "@/pages/applications/SendApplicationButton";
import { useApiScooters } from "@/lib/api/scooters";
import { availableForBuyout } from "@/lib/buyoutStock";
import { BuyoutContractPreview } from "./BuyoutContractPreview";
import { useRentals } from "@/pages/rentals/rentalsStore";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import {
  buyoutContractUrl,
  useBuyoutContract,
  useBuyoutDeals,
  useBuyoutMarkups,
  useCreateBuyoutDeal,
  usePatchBuyoutDeal,
  useSignBuyoutDeal,
  type BuyoutDeal,
  type CustomScheduleRow,
} from "@/lib/api/buyout";
import { saleFormUrl } from "@/pages/sales/saleForm";
import { fmt } from "@/pages/sales/salesUtils";
import { DatePicker } from "@/components/ui/date-picker";

/**
 * Мастер сделки «аренда с выкупом» (01.09) — шаги из задания:
 *   1) клиент (анкета с паспортом, как в продаже);
 *   2) проверка по чёрным спискам — осознанная отметка менеджера;
 *   3) техника;
 *   4) условия: срок, наценка, первоначальный взнос, периодичность —
 *      всё считает встроенный калькулятор;
 *   5) AirTag — напоминание, без него сделку не подписать;
 *   6) договор и подписание.
 *
 * Черновик сохраняется на каждом шаге: прерванная сделка не теряется.
 */

const STEPS = ["Клиент", "Проверка", "Техника", "Условия", "Метка", "Договор"] as const;

const tomorrow = () => localDay(new Date(Date.now()+86400000).toISOString());
const ruDate = (iso:string)=>iso.split("-").reverse().join(".");
const TERMS = [1, 2, 3, 4, 5, 6];

export function NewBuyoutWizard({
  dealId: initialDealId,
  presetClientId,
  presetScooterId,
  onClose,
  onSigned,
}: {
  dealId?: number | null;
  presetClientId?: number | null;
  /** Из «Выкуп → Доступные»: техника уже выбрана, мастер начинается с клиента. */
  presetScooterId?: number | null;
  onClose: () => void;
  onSigned?: (id:number)=>void;
}) {
  const { data: dealsData } = useBuyoutDeals();
  const { data: markupsData } = useBuyoutMarkups();
  const clients = useAllClients();
  const { data: scooters = [] } = useApiScooters();
  const rentals = useRentals();
  /** Техника с живой арендой — в выкуп нельзя (правило 04.09). */
  const busyScooterIds = useMemo(
    () =>
      new Set(
        rentals
          .filter(
            (r) =>
              r.status === "active" ||
              r.status === "overdue" ||
              r.status === "returning",
          )
          .map((r) => r.scooterId)
          .filter((id): id is number => id != null),
      ),
    [rentals],
  );
  const { data: models = [] } = useApiScooterModels();

  const createDeal = useCreateBuyoutDeal();
  const patchDeal = usePatchBuyoutDeal();
  const genContract = useBuyoutContract();
  const signDeal = useSignBuyoutDeal();

  const [dealId, setDealId] = useState<number | null>(initialDealId ?? null);
  const deal: BuyoutDeal | null =
    (dealId != null && dealsData?.items.find((d) => d.id === dealId)) || null;

  /** Планшет: мастер во весь экран, справа — расчёт выкупа. */
  const tabletLayout = useTabletLayout();
  const [step, setStep] = useState(0);
  const [clientId, setClientId] = useState<number | null>(
    deal?.clientId ?? presetClientId ?? null,
  );
  const [blacklistChecked, setBlacklistChecked] = useState(
    deal?.blacklistChecked ?? false,
  );
  const [scooterId, setScooterId] = useState<number | null>(
    deal?.scooterId ?? presetScooterId ?? null,
  );
  const [customTariff, setCustomTariff] = useState(!!deal?.customTariff);
  const [termMonths, setTermMonths] = useState(deal?.termMonths ?? 3);
  const [period, setPeriod] = useState<"month" | "week">(deal?.period ?? "month");
  const [down, setDown] = useState(String(deal?.downPayment ?? ""));
  const [price, setPrice] = useState(String(deal?.scooterPrice ?? ""));
  const [invalidDates,setInvalidDates]=useState<string[]>([]);
  function calendarField(name:string) {
    return { typeOnly:true,clearable:false,onInputValidityChange:(ok:boolean)=>
      setInvalidDates(old=>ok?old.filter(field=>field!==name):old.includes(name)?old:[...old,name]) };
  }
  const [startDate, setStartDate] = useState(deal?.startDate ?? tomorrow());
  /** 06.09 (п.15): свой график — даты/суммы вручную, «уже оплачено». */
  const [customOn, setCustomOn] = useState(!!deal?.customSchedule?.length);
  const [customRows, setCustomRows] = useState<CustomScheduleRow[]>(
    deal?.customSchedule ?? [],
  );
  /** Договор выкупа в окне CRM (06.09, п.12). */
  const [contractOpen, setContractOpen] = useState(false);
  const [airtag, setAirtag] = useState(deal?.airtagConfirmed ?? false);
  const [clientQ, setClientQ] = useState("");
  const [scooterQ, setScooterQ] = useState("");
  const [addClient, setAddClient] = useState(false);
  const [busy, setBusy] = useState(false);
  const hydrated = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Продолжение начатой сделки.
  useEffect(() => {
    if (initialDealId == null) {
      hydrated.current = true;
      return;
    }
    if (!deal || hydrated.current) return;
    hydrated.current = true;
    setClientId(deal.clientId);
    setBlacklistChecked(deal.blacklistChecked);
    setScooterId(deal.scooterId);
    setTermMonths(deal.termMonths);
    setCustomTariff(!!deal.customTariff);
    setPeriod(deal.period);
    setDown(String(deal.downPayment || ""));
    setPrice(String(deal.scooterPrice || ""));
    setStartDate(deal.startDate ?? tomorrow());
    setCustomOn(!!deal.customSchedule?.length);
    setCustomRows(deal.customSchedule ?? []);
    setAirtag(deal.airtagConfirmed);
    if(deal.clientId&&!deal.blacklistChecked)setStep(1);
    else if (deal.status === "contract") setStep(5);
    else if (deal.scooterId) setStep(3);
    else if (deal.clientId) setStep(2);
  }, [deal, initialDealId]);

  // Автофокус поля шага + Enter «дальше» — как в мастере продажи.
  useEffect(() => {
    bodyRef.current?.scrollTo(0,0);
    if(step===3||window.matchMedia("(pointer:coarse), (max-width:640px)").matches)return;
    const t = window.setTimeout(() => {
      const el = bodyRef.current?.querySelector<HTMLElement>(
        "input:not([type=file]):not([type=checkbox]):not([disabled])",
      );
      el?.focus({preventScroll:true});

    }, 60);
    return () => window.clearTimeout(t);
  }, [step]);

  const modelById = useMemo(
    () => new Map(models.map((m) => [m.id, m] as const)),
    [models],
  );
  /**
   * Заказчик 06.09 (п.14): мастер предлагает технику из категории «Выкуп»
   * в Скутерах, которая сейчас не у клиента по другой сделке. Раньше здесь
   * был парк аренды и витрина — директор переводил скутер в «Выкуп», а в
   * мастере его не находил.
   */
  const stock = useMemo(
    () =>
      availableForBuyout(scooters, (dealsData?.items ?? []).filter(d=>d.id!==dealId)).filter(
        // Пока техника у клиента в аренде — в выкуп нельзя (правило 04.09).
        (s) => !busyScooterIds.has(s.id),
      ),
    [scooters, dealsData, dealId, busyScooterIds],
  );

  /** 06.09 (п.15): сумма и оплаченная часть своего графика. */
  const customSum = customRows.reduce((s, r) => s + (r.amount || 0), 0);
  const customPaid = customRows.reduce((s, r) => s + (r.paidAt ? r.amount || 0 : 0), 0);
  const updateRow = (i: number, p: Partial<CustomScheduleRow>) =>
    setCustomRows((rows) => rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const client = clients.find((c) => c.id === clientId) ?? null;
  const scooter = scooters.find((s) => s.id === scooterId) ?? null;
  const markups = markupsData?.markups ?? {};

  // Калькулятор — считаем на месте, чтобы цифры менялись под рукой.
  const calc = useMemo(() => {
    const base=Number(price)||0;
    const markup=customTariff?0:Number(markups[String(termMonths)]??0);
    const total=base+markup;
    const downNum=Number(down)||0;
    const financed=total-downNum;
    const plan=installmentPlan(financed,termMonths,period,startDate);
    return { base,markup,total,downNum,financed,plan };
  },[price,customTariff,markups,termMonths,period,startDate,down]);
  const rows=customOn?customRows:calc.plan;
  const first=rows[0]?.dueDate??"";
  const last=rows.at(-1)?.dueDate??"";
  const dateError=invalidDates.some(name=>customOn?name!=="first":name==="first");
  const err = dateError?"Проверьте даты платежей":!calc.base || calc.total>1000000000 ? "Укажите стоимость до 1 млрд ₽"
    : !customTariff && !markupsData ? "Загружаем тарифы…"
    : termMonths<1 || termMonths>(customTariff?24:6) ? "Срок от 1 до "+(customTariff?24:6)+" месяцев"
    : calc.financed<=0 ? "Взнос должен быть меньше стоимости договора"
    : !customOn && calc.financed < termMonths*(period==="week"?4:1) ? "Сократите срок или задайте свой график"
    : !rows.length || rows.some((r,i)=>!r.dueDate||r.amount<=0||(i>0&&r.dueDate<rows[i-1]!.dueDate)) ? "Проверьте суммы и порядок дат"
    : customOn && customRows.some(r=>r.paidAt && r.paidAt>localDay()) ? "Оплата не может быть в будущем"
    : customOn && customSum!==calc.financed ? (customSum<calc.financed?"Распределите ещё ":"Уменьшите график на ")+fmt(Math.abs(customSum-calc.financed))+" ₽" : "";
  const summary= <div className="bw-summary" aria-live="polite">
    <div><span>{customOn?"По графику":period==="week"?"Первый платёж за неделю":"Первый платёж за месяц"}</span>
      <strong>{err?"—":fmt(customOn?customSum:rows[0]!.amount)+" ₽"}</strong>
      <small>{err || ("Платежей · "+rows.length+"   /   до "+ruDate(last))}</small></div>
    <dl><div><dt>По договору</dt><dd>{fmt(calc.total)} ₽</dd></div><div><dt>Взнос</dt><dd>{fmt(calc.downNum)} ₽</dd></div>
      {customOn&&customPaid>0&&<div><dt>Оплачено ранее</dt><dd>{fmt(customPaid)} ₽</dd></div>}
      <div><dt>Останется</dt><dd>{fmt(Math.max(0,calc.financed-(customOn?customPaid:0)))} ₽</dd></div>
    </dl>
  </div>;

  const hasPassport = !!(
    client &&
    (client.passportRaw || (client.passportSeries && client.passportNumber))
  );
  const splitEvenly=()=>calc.plan.map(({dueDate,amount})=>({dueDate,amount}));
  const persist = async (patch: Record<string, unknown>) => {
    if (dealId == null) {
      const created = await createDeal.mutateAsync(patch);
      setDealId(created.id);
      return created;
    }
    return patchDeal.mutateAsync({ id: dealId, ...patch });
  };

  const next = async () => {
    setBusy(true);
    try {
      if (step === 0) {
        if (!clientId) return toast.error("Выберите клиента");
        if(deal?.clientId!==clientId)await persist({ clientId });
      } else if (step === 1) {
        if (!blacklistChecked) {
          return toast.error("Отметьте, что проверили клиента по чёрным спискам");
        }
        await persist({ blacklistChecked: true });
      } else if (step === 2) {
        if (!scooterId) return toast.error("Выберите технику");
        const created = deal?.scooterId===scooterId?deal:await persist({ scooterId, ...(deal?.scooterId?{customTariff:false,termMonths:3,customSchedule:null,downPayment:0,startDate:null}:{}) });
        if (!price && created?.scooterPrice) setPrice(String(created.scooterPrice));
      } else if (step === 3) {
        if(err)return toast.error(err);
        if (!termMonths || termMonths > 24) return toast.error("Срок от 1 до 24 месяцев");
        if (customTariff && !Number(price)) return toast.error("Укажите сумму договора");
        if (calc.total <= 0) return toast.error("Укажите стоимость техники");
        if (calc.financed <= 0) {
          return toast.error("Взнос покрывает всю сумму. Для разовой оплаты оформите продажу.");
        }
        if (customOn && customSum !== calc.financed) {
          return toast.error(
            "График не сходится",
            `Сумма строк ${fmt(customSum)} ₽, а остаток по договору ${fmt(calc.financed)} ₽.`,
          );
        }
        await persist({
          customTariff,
          scooterPrice: calc.base,
          termMonths,
          downPayment: calc.downNum,
          period,
          startDate:first,
          customSchedule: customOn ? customRows : null,
        });
      } else if (step === 4) {
        if (!airtag) return toast.error("Подтвердите установку метки на технику");
        await persist({ airtagConfirmed: true });
        if (dealId != null) await genContract.mutateAsync(dealId);
      }
      setStep((s) => Math.min(STEPS.length - 1, s + 1));
    } catch(e) {
      toast.error("Шаг не сохранён",e instanceof Error && /[а-я]/i.test(e.message)?e.message:"Проверьте условия и согласование");
    } finally {
      setBusy(false);
    }
  };

  const [downMethod,setDownMethod]=useState<PayMethod>("cash");
  const [downCash,setDownCash]=useState(0);
  const wallet=useWallet(clientId,calc.downNum,"buyout");
  const finish = async () => {
    if(walletError(wallet,downMethod,downCash))return toast.error("Проверьте сумму первоначального взноса");
    if (dealId == null) return;
    setBusy(true);
    try {
      const signedDeal=await signDeal.mutateAsync({id:dealId,wallet:wallet.payload,method:wallet.due?downMethod:"cash",cashAmount:downCash});
      toast.success(signedDeal.status==="closed"?"Договор оплачен полностью":"Договор подписан");
      onSigned?.(dealId);
      onClose();
    } catch {
      toast.error("Не удалось подписать сделку");
    } finally {
      setBusy(false);
    }
  };

  const canNext =
    (step === 0 && !!clientId) ||
    (step === 1 && blacklistChecked) ||
    (step === 2 && stock.some(s=>s.id===scooterId)) ||
    (step === 3 && !err) ||
    (step === 4 && airtag) ||
    step === 5;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    const el = e.target as HTMLElement;
    if (el.tagName !== "INPUT" || el.closest(".bw-date-right") || step===5 || (step===3&&customOn)) return;
    e.preventDefault();
    if (step < STEPS.length - 1) {
      if (canNext && !busy) void next();
    }
  };

  return (
    <div
      role="dialog" aria-modal="true" aria-label="Оформление договора"
      onKeyDown={e=>{
        if(e.defaultPrevented || busy || contractOpen || addClient || !e.currentTarget.contains(e.target as Node))return;
        if(e.key==="Escape"){e.stopPropagation();onClose()}
        if(e.key==="Tab"){
          const nodes=[...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled):not([tabindex='-1']),input:not(:disabled),select,summary")].filter(el=>!!el.offsetWidth);
          if(e.shiftKey&&e.target===nodes[0]){e.preventDefault();nodes.at(-1)?.focus()}
          if(!e.shiftKey&&e.target===nodes.at(-1)){e.preventDefault();nodes[0]?.focus()}
        }
      }}
      className={cn(
        "bx-wiz fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 animate-backdrop-in sm:items-center sm:p-4",
        tabletLayout && TABLET_DIALOG_OVERLAY,
      )}
    >
      <div
        className={cn(
          step===3?"bw-wide":"", "bw-window flex h-[100dvh] w-full max-w-[720px] flex-col overflow-hidden bg-surface shadow-card-lg animate-modal-in sm:h-auto sm:max-h-[92vh] sm:rounded-2xl",
          tabletLayout && TABLET_DIALOG_PANEL,
        )}
      >
        <header className="shrink-0 border-b border-border px-4 py-3 sm:px-5">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[16px] font-bold text-ink">
                {deal ? `Аренда с выкупом #${String(deal.id).padStart(4, "0")}` : "Аренда с выкупом"}
              </div>
              <div className="truncate text-[12px] text-muted">
                Шаг {step + 1} из {STEPS.length} · {STEPS[step]}{step<STEPS.length-1?" → "+STEPS[step+1]:""}
              </div>
            </div>
            <button
              type="button"
              disabled={busy} aria-label="Закрыть мастер" onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full text-muted-2 hover:bg-surface-soft hover:text-ink"
            >
              <X size={18} />
            </button>
          </div>
          <div className="mt-3 flex gap-1">
            {STEPS.map((s, i) => (
              <button
                key={s}
                type="button"
                disabled={busy||i > step} aria-current={i===step?"step":undefined}
                onClick={() => i < step && setStep(i)}
                className="bw-stage flex min-w-0 flex-1 flex-col gap-1"
              >
                <span
                  className={cn(
                    "h-1.5 rounded-full transition-colors",
                    i < step ? "bg-blue-600" : i === step ? "bg-ink" : "bg-surface-soft",
                  )}
                />
                <span
                  className={cn(
                    "truncate text-[10px] font-semibold",
                    i === step ? "text-ink" : "text-muted-2",
                  )}
                >
                  {s}
                </span>
              </button>
            ))}
          </div>
        </header>

        <div ref={bodyRef} onKeyDown={onKeyDown} className="bw-body">
          {step === 0 && (
            <div className="flex flex-col gap-3">
              <h2>Выберите клиента</h2>
              <div className="bw-lookup">
                <div className="relative min-w-0">
                  <Search
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-2"
                  />
                  <input
                    value={clientQ}
                    onChange={(e) => setClientQ(e.target.value)}
                    placeholder="Имя или телефон"
                    className="h-11 w-full rounded-[14px] border border-border bg-surface pl-9 pr-3 text-[14px] outline-none focus:border-blue-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setAddClient(true)}
                  className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[14px] bg-ink px-4 text-[13px] font-bold text-white"
                >
                  <UserPlus size={15} /> Новый
                </button>
                <SendApplicationButton
                  label="Анкета"
                  text="Здравствуйте! Для оформления аренды с выкупом в Халк Байк заполните, пожалуйста, короткую анкету с паспортными данными: "
                  formUrl={saleFormUrl()}
                  className="h-11 shrink-0 rounded-[14px]"
                />
              </div>
              {client && !hasPassport && (
                <Warn text="У клиента не заполнен паспорт — в договоре эти поля останутся пустыми." />
              )}
              <div className="bw-people flex flex-col overflow-hidden rounded-2xl border border-border">
                {clients
                  .filter((c) =>
                    clientQ.trim()
                      ? `${c.name} ${c.phone}`
                          .toLowerCase()
                          .includes(clientQ.trim().toLowerCase())
                      : true,
                  )
                  .slice(0, 40)
                  .map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {if(c.id!==clientId)setBlacklistChecked(false);setClientId(c.id)}}
                      className={cn(
                        "flex items-center gap-3 border-b border-border/60 px-3 py-3 text-left transition-colors last:border-b-0",
                        clientId === c.id ? "bg-blue-50" : "hover:bg-surface-soft/60",
                      )}
                    >
                      <span className="bw-initials" aria-hidden="true">{c.name.trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0)).join("").toUpperCase()}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold text-ink">
                          {c.name}
                          {c.blacklisted && (
                            <span className="ml-2 rounded-full bg-red-soft px-1.5 py-0.5 text-[10px] font-bold text-red-ink">
                              чёрный список
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-[12px] text-muted">
                          {c.phone}
                        </span>
                      </span>
                      {clientId === c.id && (
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-white">
                          <Check size={14} />
                        </span>
                      )}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-3">
              <h2>Проверьте клиента</h2>
              <dl className="bw-check">
                <div><dt>Клиент</dt><dd>{client?.name}</dd></div>
                <div><dt>Телефон</dt><dd>{client?.phone}</dd></div>
                <div><dt>Паспорт</dt><dd>{hasPassport?"Заполнен":"Нет данных"}</dd></div>
                <div><dt>Чёрный список CRM</dt><dd>{client?.blacklisted?"Есть запись":"Нет записи"}</dd></div>
              </dl>
              {!hasPassport&&<Warn text="В договоре останутся пустые паспортные данные."/>}
              {client?.blacklisted && (
                <Warn text="Клиент в чёрном списке. Проверьте причину перед оформлением." />
              )}
              <button
                type="button"
                onClick={() => setBlacklistChecked((v) => !v)}
                className={cn(
                  "flex items-start gap-3 rounded-2xl border-2 p-4 text-left transition-colors",
                  blacklistChecked
                    ? "border-emerald-500 bg-emerald-50"
                    : "border-border hover:bg-surface-soft/60",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2",
                    blacklistChecked
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-border-strong",
                  )}
                >
                  {blacklistChecked && <Check size={14} />}
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-ink">
                    Клиент проверен по чёрным спискам
                  </span>
                  <span className="mt-0.5 block text-[12.5px] leading-relaxed text-muted">
                    Подтверждаю проверку перед выдачей
                  </span>
                </span>
                <ShieldCheck
                  size={20}
                  className={cn(
                    "ml-auto shrink-0",
                    blacklistChecked ? "text-emerald-600" : "text-muted-2",
                  )}
                />
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-3">
              <h2>Выберите скутер</h2>
              <div className="relative">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-2"
                />
                <input
                  value={scooterQ}
                  onChange={(e) => setScooterQ(e.target.value)}
                  placeholder="Модель, VIN, рама, номер двигателя"
                  className="h-11 w-full rounded-[14px] border border-border bg-surface pl-9 pr-3 text-[14px] outline-none focus:border-blue-600"
                />
              </div>
              {stock.length === 0 && (
                <div className="rounded-2xl border border-dashed border-border px-4 py-6 text-center">
                  <div className="text-[13.5px] font-bold text-ink">
                    Нет техники, доступной для аренды с выкупом
                  </div>
                  <div className="mt-1 text-[12.5px] text-muted">
                    Переведите скутер в категорию «Аренда с выкупом» в разделе Скутеры (карточка
                    техники → статус) — он появится здесь.
                  </div>
                </div>
              )}
              <div
                className={cn(
                  "flex flex-col overflow-hidden rounded-2xl border border-border",
                  stock.length === 0 && "hidden",
                )}
              >
                {stock
                  .filter((s) => {
                    const q = scooterQ.trim().toLowerCase();
                    if (!q) return true;
                    const m = s.modelId != null ? modelById.get(s.modelId)?.name : "";
                    return [s.name, s.vin, s.engineNo, s.frameNumber, m]
                      .filter(Boolean)
                      .join(" ")
                      .toLowerCase()
                      .includes(q);
                  })
                  .map((s) => {
                    const m = s.modelId != null ? modelById.get(s.modelId) : null;
                    const base =
                      s.salePrice ?? s.marketValue ?? s.purchasePrice ?? 0;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          if(scooterId===s.id)return;
                          if(scooterId){setInvalidDates([]);setCustomTariff(false);setCustomRows([]);setCustomOn(false);setTermMonths(3);setDown("");setStartDate(tomorrow())}
                          setAirtag(false);setScooterId(s.id);
                          setPrice(String(base || ""));
                        }}
                        className={cn(
                          "flex items-center gap-3 border-b border-border/60 px-3 py-3 text-left transition-colors last:border-b-0",
                          scooterId === s.id ? "bg-blue-50" : "hover:bg-surface-soft/60",
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-semibold text-ink">
                            {s.name}
                            {s.rentalSlot != null && ` №${s.rentalSlot}`}
                          </span>
                          <span className="block truncate text-[12px] text-muted">
                            {m?.name&&m.name!==s.name?m.name+" · ":""}{s.mileage!=null?fmt(s.mileage)+" км":"Пробег не указан"}{s.vin&&" · VIN "+s.vin}
                          </span>
                        </span>
                        <span className="shrink-0 text-right text-[13px] font-bold tabular-nums text-ink">
                          {base ? `${fmt(base)} ₽` : "цена не задана"}
                        </span>
                        {scooterId === s.id && (
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white">
                            <Check size={14} />
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {step === 3 && <div className="bw-terms">
            <section>
              <TariffSwitch customTariff={customTariff} pick={i=>{
                if(customTariff===!!i)return;
                setCustomTariff(!!i);
                if(!i){setTermMonths(t=>t>6||!t?3:t);setPrice(String(scooter?.salePrice??scooter?.marketValue??""))}
                else setPrice("");
              }}/>
              <div className="bw-pair">
                <label className="bw-input">{customTariff?"Сумма договора":"Стоимость техники"}
                  <span><input aria-label={customTariff?"Сумма договора":"Стоимость техники"} inputMode="numeric" placeholder="0"
                    value={price} onChange={e=>setPrice(e.target.value.replace(/\D/g,"").slice(0,10))}/>₽</span></label>
                {customTariff?<label className="bw-input">Срок
                  <span><input aria-label="Срок в месяцах" inputMode="numeric" placeholder="1–24"
                    value={termMonths||""} onChange={e=>setTermMonths(Number(e.target.value.replace(/\D/g,"").slice(0,2)))}/>мес.</span></label>
                :<label className="bw-input">Срок<select value={termMonths} onChange={e=>setTermMonths(+e.target.value)}>
                 {TERMS.map(t=><option key={t} value={t}>{t} мес.</option>)}</select></label>}
              </div>
              <small>{customTariff?"Включите взнос и наценку в сумму договора":"Наценка за срок +"+fmt(calc.markup)+" ₽"}</small>
              <div className="bw-pair">
                <label className="bw-input">Первый взнос<span><input aria-label="Первый взнос" inputMode="numeric" placeholder="0" value={down}
                  onChange={e=>setDown(e.target.value.replace(/\D/g,"").slice(0,10))}/>₽</span></label>
                <div className="bw-input"><label htmlFor="buyout-first">Первый платёж</label>
                  <DatePicker {...calendarField("first")} className="bw-date-right" id="buyout-first" disabled={customOn} value={(customOn?first:startDate)||null} onChange={v=>setStartDate(v??"")}/></div>
              </div>
              <div className="bw-toggle">
                {(["month","week","custom"] as const).map((value,i)=><button key={value} aria-pressed={customOn?i===2:value===period}
                  onClick={()=>{
                    if(value==="custom"){if(!customRows.length)setCustomRows(splitEvenly());setCustomOn(true)}
                    else {setCustomOn(false);setPeriod(value)}
                  }}>{["Ежемесячно","Еженедельно","Свой график"][i]}</button>)}
              </div>
              {customOn?<div className="bw-manual">
                {customRows.map((r,i)=><div key={i}>
                  <div className="bw-edit">
                    <DatePicker {...calendarField("due-"+i)} id={"due-"+i} value={r.dueDate||null} onChange={v=>updateRow(i,{dueDate:v??""})}/>
                    <label className="bw-input"><span><input aria-label={"Платёж "+(i+1)} inputMode="numeric" value={r.amount||""} placeholder="0"
                      onChange={e=>updateRow(i,{amount:Number(e.target.value.replace(/\D/g,"").slice(0,10))})}/>₽</span></label>
                    <button aria-label={"Удалить платёж "+(i+1)} onClick={()=>{
                      setInvalidDates(values=>values.flatMap(k=>{
                        const [kind,n]=k.split("-");return !n || +n<i?[k]:+n===i?[]:[kind+"-"+(+n-1)]
                      }));setCustomRows(all=>all.filter((_,idx)=>idx!==i))
                    }}><Trash2 size={17}/></button>
                  </div>
                  <div className="bw-prior">
                    <label><input type="checkbox" checked={!!r.paidAt} onChange={e=>{setInvalidDates(values=>values.filter(k=>k!=="paid-"+i));updateRow(i,{paidAt:e.target.checked?(r.dueDate&&r.dueDate<localDay()?r.dueDate:localDay()):null})}}/>Уже внесён</label>
                    {r.paidAt&&<DatePicker {...calendarField("paid-"+i)} className="bw-date-right" value={r.paidAt} maxDate={localDay()} onChange={paidAt=>updateRow(i,{paidAt})}/>}
                  </div>
                </div>)}
                <div className="bx-between"><button disabled={customRows.length>=120} onClick={()=>setCustomRows(all=>[...all,{dueDate:all.length?periodDate(all.at(-1)?.dueDate||startDate,period,1):startDate,amount:Math.max(calc.financed-customSum,0)}])}><Plus size={16}/>Платёж</button>
                <button onClick={()=>{setInvalidDates(keys=>keys.filter(v=>v==="first"));setCustomRows(splitEvenly())}}>Разбить поровну</button></div>
              </div>:<details className="bw-schedule"><summary>График платежей <b>{rows.length}</b><ChevronRight size={17}/></summary>
                {rows.map((r,i)=><div className="bx-between" key={i}><span>{ruDate(r.dueDate)}</span><b>{fmt(r.amount)} ₽</b></div>)}
              </details>}
            </section>
            <aside>{summary}
              {customTariff&&<div className="bw-key"><KeyRound size={18}/><span>Произвольный тариф · до 24 месяцев</span></div>}
              {!customOn&&!err&&rows.length>1&&<div className="bw-tail"><span>Последний платёж</span><b>{fmt(rows.at(-1)!.amount)} ₽</b></div>}
            </aside>
          </div>}
          {step === 4 && (
            <div className="flex flex-col gap-3">
              <h2>Проверьте метку · {scooter?.name}</h2>
              <button
                type="button"
                onClick={() => setAirtag((v) => !v)}
                className={cn(
                  "flex items-start gap-3 rounded-2xl border-2 p-4 text-left transition-colors",
                  airtag
                    ? "border-emerald-500 bg-emerald-50"
                    : "border-orange-300 bg-orange-soft/40 hover:bg-orange-soft/60",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2",
                    airtag
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-orange-400",
                  )}
                >
                  {airtag && <Check size={14} />}
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-ink">
                    Метка установлена и проверена
                  </span>
                  <span className="mt-0.5 block text-[12.5px] leading-relaxed text-muted">
                    AirTag отображается в приложении.
                  </span>
                </span>
                <Radar
                  size={20}
                  className={cn(
                    "ml-auto shrink-0",
                    airtag ? "text-emerald-600" : "text-orange-ink",
                  )}
                />
              </button>
            </div>
          )}

          {step === 5 && (
            <div className="flex flex-col gap-3">
              <h2>Проверьте договор</h2>
              <div className="flex flex-col gap-2 rounded-2xl bg-surface-soft p-3">
                <Row label="Клиент" value={client?.name ?? "—"} warn={!hasPassport} />
                <Row
                  label="Техника"
                  value={
                    scooter
                      ? `${(scooter.modelId != null ? modelById.get(scooter.modelId)?.name : null) ?? scooter.name}`
                      : "—"
                  }
                />
                <Row label="Тариф" value={(customTariff?"Произвольный":"Обычный")+" · "+termMonths+" мес."}/>
                <Row label="График" value={customOn?"Свой график":period==="week"?"Еженедельно":"Ежемесячно"}/>
                <Row label="Первый платёж" value={ruDate(first)+" · "+fmt(rows[0]?.amount??0)+" ₽"}/>
                <Row label="Последний" value={ruDate(last)+" · "+fmt(rows.at(-1)?.amount??0)+" ₽"}/>
              </div>
              {summary}
              <details className="bw-schedule"><summary>Все даты и суммы <b>{rows.length}</b><ChevronRight size={17}/></summary>
                {rows.map((r,i)=><div className="bx-between" key={i}><span>{ruDate(r.dueDate)}</span><b>{fmt(r.amount)} ₽</b></div>)}
              </details>
              <div className="text-sm text-muted">
                {calc.downNum>0?<><h3 className="mb-2 font-semibold text-ink">Первый взнос · {fmt(calc.downNum)} ₽</h3>
                <WalletMethods wallet={wallet} method={downMethod} cash={downCash} onMethod={setDownMethod} onCash={setDownCash} busy={busy}/></>:"Без первоначального взноса"}
              {customOn&&customPaid>0&&<p>Ранее оплачено по графику наличными {fmt(customPaid)} ₽</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={dealId == null}
                  onClick={() => setContractOpen(true)}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[13.5px] font-bold text-white disabled:opacity-50"
                >
                  <Printer size={16} /> Сформировать договор
                </button>
                <button
                  type="button"
                  disabled={dealId == null}
                  onClick={() => window.open(buyoutContractUrl(dealId!, "docx"), "_blank")}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-surface-soft px-5 text-[13.5px] font-semibold text-ink disabled:opacity-50"
                >
                  <FileText size={16} /> Скачать Word
                </button>
              </div>
            </div>
          )}
        </div>

        <footer
          className={cn(
            "flex shrink-0 items-center gap-2 border-t border-border px-4 py-3 sm:px-5",
            tabletLayout && "px-7 py-4",
          )}
        >
          {step > 0 && (
            <button
              type="button"
              disabled={busy} onClick={() => setStep((s) => s - 1)}
              className={cn(
                "inline-flex h-11 items-center gap-1 rounded-full px-4 text-[13px] font-semibold text-muted hover:text-ink",
                tabletLayout && "h-14 min-w-[150px] justify-center text-[15px]",
              )}
            >
              <ChevronLeft size={16} /> Назад
            </button>
          )}
          <div className="flex-1" />
          {step===3&&err&&<span className="bw-error">{err}</span>}
          {step < STEPS.length - 1 ? (
            <button
              type="button"
              onClick={next}
              disabled={!canNext || busy}
              className={cn(
                "inline-flex h-11 items-center gap-1.5 rounded-full bg-blue-600 px-6 text-[14px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-50",
                tabletLayout && "h-14 min-w-[260px] justify-center text-[16px]",
              )}
            >
              {busy?"Сохраняем…":["К проверке","К технике","К условиям","К метке","К договору"][step]} <ChevronRight size={16} />
            </button>
          ) : (
            <button
              type="button"
              onClick={finish}
              disabled={busy}
              className={cn(
                "inline-flex h-11 items-center gap-1.5 rounded-full bg-blue-600 px-6 text-[14px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-50",
                tabletLayout && "h-14 min-w-[280px] justify-center text-[16px]",
              )}
            >
              <Check size={16} /> Подписать договор
            </button>
          )}
        </footer>
      </div>

      {contractOpen && dealId != null && (
        <BuyoutContractPreview dealId={dealId} onClose={() => setContractOpen(false)} />
      )}
      {addClient && (
        <AddClientModal
          onClose={() => setAddClient(false)}
          onCreated={(c) => {
            setBlacklistChecked(false);setClientId(c.id);
            setAddClient(false);
          }}
        />
      )}
    </div>
  );
}

function Warn({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-orange-soft px-3 py-2.5 text-[12.5px] text-orange-ink">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
      <span>{text}</span>
    </div>
  );
}

function Row({
  label,
  value,
  warn,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="flex items-baseline gap-3">
      <span className="w-[36%] shrink-0 text-[13px] text-muted">{label}</span>
      <span
        className={cn(
          "min-w-0 flex-1 text-right text-[13.5px] font-semibold",
          warn ? "text-orange-ink" : "text-ink",
        )}
      >
        {value}
      </span>
    </div>
  );
}

export function TariffSwitch({customTariff,pick}:{customTariff:boolean;pick:(i:number)=>void}) {
  return (
    <div className="bw-toggle">
      {["По тарифу","Произвольный"].map((label,i)=><button type="button" key={label} aria-pressed={customTariff===!!i}
        onClick={()=>pick(i)}>{!!i&&<KeyRound size={15}/>}{label}</button>)}
    </div>
  );
}
