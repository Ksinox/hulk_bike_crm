import { memo, useState, useLayoutEffect, type MutableRefObject } from "react";
import { CalendarCog, Check, Gift, KeyRound, Play, ShieldCheck, SquareParking, X } from "lucide-react";
import { ParkingFacts } from "@/components/ParkingFacts";
import { parkingAmount, PARKING_RATE_PER_DAY, type ParkingSession } from "@/lib/api/parking";
import type { BriefFact } from "@/lib/directorGate";
import { cn } from "@/lib/utils";
import { ParkingReturnForm } from "../rentals/ReturnParking";
import { DragExtendCalendar } from "../rentals/rental-card/DragExtendCalendar";
import { ParkingDates, ParkingMenu, ParkingTrigger } from "../rentals/rental-card/ParkingPicker";
import { ParkingForm } from "../rentals/rental-card/ParkingDialog";
import { ParkingChangeForm, ParkingSessionLine, parkingChangeQuote } from "../rentals/rental-card/ParkingActions";
import { Change, primary, secondary } from "../rentals/rental-card/ParkingPanel";
import { dayCount, money, parkingEnds, plus, rangeLabel, resumeQuote, ru } from "../rentals/rental-card/parkingDates";
import type { MotionScenario, ParkingStory } from "./demoModel";
import { december as dec, order } from "./parkingStories";
import "./motion.css";

// У сцены нет экземпляра рабочей аренды, запросов и обработчиков сохранения.
// Даже при перемотке меняется только локальная подсветка календаря.
const ignore = () => {};
type Hover = MutableRefObject<(date: string | null) => void>;
const formProps = { inline: true, busy: false, error: "", onClose: ignore, submit: ignore };
function session(id: number, startDate: string, days: number, paidAmount: number, free = false): ParkingSession {
  return { id: 0, rentalId: id, startDate, days, endDate: plus(startDate, days - 1), paidAmount, status: "active",
    ratePerDay: free ? 0 : PARKING_RATE_PER_DAY, freeFirstDay: true, prepaid: true, waiver: null,
    amount: free ? 0 : parkingAmount(days), createdAt: startDate, createdByName: null, endedAt: null };
}

function example(story: ParkingStory) {
  const b = order(story);
  const resume = story === "resume", partial = story === "partial", finish = story === "finish";
  const waiver = partial || story === "paid";
  const booking = !resume && !waiver && !finish;
  const id = booking ? b.retro ? 71 : 68 : resume ? 62 : partial ? 63 : 64;
  const rental = { id, scooter: "Yamaha Jog" };
  const s = booking ? session(id, b.start, b.days, b.paid, b.free)
    : resume ? session(id, dec(10), 7, 1500) : partial ? session(id, dec(12), 3, 200) : session(id, dec(12), 5, 1000);
  const plan = booking ? b.planned : resume ? "2027-01-16" : partial ? dec(22) : dec(23);
  const quote = parkingChangeQuote(s, resume ? "resume" : "forgive", dec(13), "full", plan);
  const { amount, days } = booking ? s : finish ? resumeQuote(s, dec(14)) : quote;
  const next = booking ? b.next : plus(plan, days - s.days);
  const refund = Math.max(0, s.paidAmount - amount);
  const after: ParkingSession = { ...s, amount, days, endDate: plus(s.startDate, days - 1),
    status: finish || resume ? "ended" : "active", paidAmount: s.paidAmount - refund, waiver: waiver ? "full" : null };
  const title = booking ? "Паркинг на период" : finish ? "Завершить паркинг" : quote.title;
  const facts: BriefFact[] = [
    { label: "Аренда", value: "#" + String(id).padStart(4, "0") },
    { label: "Паркинг", value: rangeLabel(after.startDate, after.endDate) + " · " + dayCount(days) },
    { label: "Начислено", from: money(booking ? 0 : s.amount), to: money(amount) },
    { label: "Оплачено", value: money(after.paidAmount) },
    { label: "Долг", value: money(amount - after.paidAmount) },
    { label: "Возврат скутера", from: ru(plan), to: ru(next) },
  ];
  if (refund) facts.push({ label: "На депозит клиента", value: "+" + money(refund) });
  return { ...b, rental, s, after, plan, next, title, facts, resume, finish, waiver, refund, story };
}
type Example = ReturnType<typeof example>;
function CardTitle({ data: { rental } }: { data: Example }) {
  return <div className="flex items-center gap-3 border-b border-border pb-3.5">
    <strong className="font-display text-lg">Аренда №{String(rental.id).padStart(4, "0")}</strong>
    <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">Активна</span>
    <span className="ml-auto text-sm text-muted">{rental.scooter}</span>
  </div>;
}

function CalendarScene({ data, hover }: { data: Example; hover: Hover }) {
  const { start, planned, today, retro } = data;
  const [selection, select] = useState<string | null>(null);
  useLayoutEffect(() => { hover.current = select; return () => { hover.current = ignore; }; }, [hover]);
  const issued = retro ? "2026-11-10" : dec(12);
  const ends = parkingEnds(start, [], planned);
  const selecting = selection !== null;
  const range = selecting ? [{ startIso: start, endIso: selection }] : [];
  return <div className="motion-plate motion-home" data-scene="home">
    <CardTitle data={data}/>
    <div className="mt-4 rounded-2xl border border-border p-4">
      <div className="relative mb-3 flex h-10 items-center justify-between">
        <div data-actions className="flex w-full items-center justify-between gap-2">
          <span className="text-[13px] font-semibold uppercase tracking-wide text-muted-2">Дата возврата</span>
          <div className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold">
            <CalendarCog size={14}/>Изменить период
          </div>
          <ParkingTrigger open={false} onClick={ignore}/>
        </div>
        <div data-pick-title className="absolute inset-0 flex items-center justify-between">
          <h3 className="inline-flex items-center gap-2 font-display text-base"><SquareParking size={19} className="text-yellow-700"/>Паркинг на период</h3>
          <span className="flex items-center gap-1 text-[13px] font-semibold text-muted"><X size={15}/>Отмена</span>
        </div>
      </div>
      <div className="relative">
        <div data-menu className="absolute inset-x-0 top-0">
          <ParkingMenu afterReturn={retro} disabled={false} onPeriod={ignore} onOpenEnded={ignore}/>
        </div>
        <div data-picker className="absolute inset-x-0 top-0">
          <ParkingDates startIso={issued} endIso={planned} draftStart={selecting ? start : null}
            draftEnd={null} ends={ends} liveEnd={selection} onReset={ignore} handleParkingPick={ignore} setParkingHoverEnd={ignore}/>
        </div>
        <div data-shift className="flex items-start gap-5">
          <div data-month className="min-w-0 flex-1">
            <DragExtendCalendar startIso={issued} plannedEndIso={planned} isOverdue={retro} todayIso={today}
              cellSize={11} hideLegend parkingMode={selecting} parkingRanges={range}
              parkingSelectableFromIso={selecting ? start : issued} parkingSelectableToIso={selecting ? ends.at(-1) : planned} />
          </div>
          <div className="w-28 space-y-4 pt-2 text-sm">
            <div><p className="text-xs text-muted">Выдано</p><b>{ru(issued)}</b></div>
            <div><p className="text-xs text-muted">Возврат</p><b>{ru(planned)}</b>
              {retro && <p className="mt-1 text-xs text-red-ink">Просрочена на 2 дня</p>}
            </div>
            <div className="space-y-2 border-t border-border pt-3 text-xs text-muted">
              <p><i className="mr-1.5 inline-block size-2 rounded-full bg-blue-300"/>Оплачено</p>
              <p><i className="mr-1.5 inline-block size-2 rounded-full bg-yellow-400"/>Паркинг</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>;
}

function Bill({ data, panel }: { data: Example; panel: string }) {
  const { rental, days, start, end, planned } = data;
  const free = panel === "free";
  return <div className="motion-plate" data-scene={panel}>
    <ParkingForm {...formProps} rental={rental} startIso={start} endIso={end} safeDays={days} planned={planned}
      amount={free ? 0 : parkingAmount(days)} free={free} payNow={panel === "now"} method="cash" freeFirstDay
      depositBalance={0} cashPart={0} setFree={ignore} setFreeFirstDay={ignore} setPayNow={ignore} setCashPart={ignore}
      setMethod={ignore} setError={ignore} onEditDates={ignore} autoScroll={false}/>
  </div>;
}

function ChangeScene({ data, panel }: { data: Example; panel: string }) {
  const { rental, s, plan, resume } = data;
  return <div className="motion-plate" data-scene={panel}>
    <ParkingChangeForm {...formProps} rental={rental} session={s} action={resume ? "resume" : "forgive"} plan={plan}
      today={dec(14)} resume={panel === "resume" ? dec(14) : dec(13)} setResume={ignore}
      reason="" setReason={ignore} mode={panel === "balance" ? "balance" : "full"} setMode={ignore}/>
  </div>;
}

function ReturnScene({ data, panel }: { data: Example; panel: string }) {
  const { rental, s, plan } = data;
  return <div className="motion-plate" data-scene={panel}>
    {panel === "return" && <div className="mb-5">
      <div className="font-display text-lg">Завершение аренды · #0064</div>
      <div className="mt-1 text-sm text-muted">Дата возврата · 13.12.2026</div>
    </div>}
    <ParkingReturnForm {...formProps} rental={rental} session={s} date={dec(13)} action={panel === "return" ? null : "finish"}
      setAction={ignore} finalDay={dec(13)} setFinalDay={ignore} today={dec(14)} close={ignore} plan={plan}/>
  </div>;
}

function Director({ data }: { data: Example }) {
  return <div className="motion-plate" data-scene="director">
    <header className="mb-2 flex items-center gap-3 border-b border-border pb-4">
      <span className="grid size-10 place-items-center rounded-xl bg-yellow-100 text-yellow-900"><KeyRound size={20}/></span>
      <div><h2 className="font-display text-lg">{data.title}</h2><p className="text-xs text-muted">Подтверждение директора</p></div>
      <X size={18} className="ml-auto text-muted"/>
    </header>
    <ParkingFacts facts={data.facts}/>
    <button data-approve className={cn(primary, "mt-3")}><ShieldCheck size={18}/>Подтвердить</button>
  </div>;
}

function Rental({ data, result }: { data: Example; result: boolean }) {
  const { after, s, plan, next, resume, refund, finish, today } = data;
  return <div className="motion-plate" data-scene={result ? "result" : "session"}>
    <CardTitle data={data}/>
    <div data-result>
      <div className="flex items-center justify-between gap-2 py-4 text-sm">
        <span className="text-muted">Возврат скутера</span>
        <Change before={ru(plan)} after={ru(result ? next : plan)}/>
      </div>
      <div className={cn("rounded-xl border px-4", (result ? after : s).status === "active"
        ? "border-yellow-300 bg-yellow-50" : "border-border bg-surface-soft")}>
        <ParkingSessionLine today={result ? today : dec(14)} session={result ? after : s} actions={!result &&
          <button data-change className={cn(secondary, "bg-surface text-ink shadow-card-sm")}>
            {resume ? <><Play size={14}/>Возобновить аренду</> : <><Gift size={15}/>Сделать паркинг бесплатным</>}
          </button>}/>
      </div>
      {result && <div className="mt-4 flex items-center gap-2 text-sm font-semibold text-green-ink">
        <Check size={17} strokeWidth={3}/>{refund ? "На депозит клиента +" + money(refund) : "Подтверждено директором"}
      </div>}
      {result && finish && <p className="mt-3 border-t border-border pt-3 text-sm">Дальше · Пробег и осмотр скутера</p>}
    </div>
  </div>;
}

function Journal({ approval, panel }: { approval: boolean; panel: string }) {
  const open = panel === "info", filtered = panel !== "journal";
  const item = approval ? "Согласовано" : "Паркинг завершён по 13.12.2026 включительно";
  const rows = !filtered ? ["Бесплатный паркинг", "Платёж отменён", "Оплата паркинга"] :
    approval ? [item, "Запрос директору"] : ["Бесплатный паркинг", item, "Оплата паркинга"];
  const active = approval ? "Согласования" : "Паркинг";
  return <div className="motion-plate" data-scene={panel}>
    <h3 className="mb-3 font-display text-lg">Журнал действий</h3>
    <div className="mb-3 flex items-center justify-between rounded-lg bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700">
      Аренда №0064 · Тест Возврат 84<X size={14}/>
    </div>
    {!open ? <>
      <div data-tabs className="mb-2 flex gap-4 border-b border-border">
        {["Все", "Платежи", "Паркинг", "Согласования"].map(tab =>
          <button key={tab} data-logtab={active === tab || undefined} className={cn("py-2 text-sm font-semibold text-muted",
            tab === (filtered ? active : "Все") && "border-b-2 border-blue-600 text-blue-600")}>{tab}</button>)}
      </div>
      <div data-rows className="divide-y divide-border">
        {rows.map((entry,i) => <button key={entry} data-event={entry === item || undefined} className="flex min-h-16 w-full items-center gap-3 text-left">
          {entry === "Согласовано" ? <ShieldCheck className="text-green-ink" size={19}/> : <SquareParking className="shrink-0 text-yellow-700" size={19}/>}
          <span className="text-sm font-bold">{entry}<span className="mt-1 block text-xs font-medium text-muted">
            {approval && !i ? "Директор" : "Тест Менеджер возврата"}</span></span>
          <span className="ml-auto text-xs text-muted">{approval || i ? "22:08" : "22:14"}</span>
        </button>)}
      </div>
    </> : <div data-trail className="rounded-xl bg-surface-soft p-4">
      <h4 className="mb-2 text-sm font-bold">Паркинг завершён по 13.12.2026 включительно</h4>
      {approval ? <ParkingFacts facts={[
        {label:"Запрос директору",value:"Тест Менеджер возврата · 22:08"},
        {label:"Согласовано",value:"Директор · 22:08"},
      ]}/> : <ParkingFacts facts={[
        {label:"Паркинг", from:"5 дней", to:"2 дня"}, {label:"Начислено", from:money(1000), to:money(250)},
        {label:"Возврат скутера", from:"23.12.2026",to:"20.12.2026"}, {label:"На депозит клиента",value:"+" + money(750)},
      ]}/>}
    </div>}
  </div>;
}

export const ParkingScene = memo(function ParkingScene({ scenario, hover }: { scenario: MotionScenario; hover: Hover }) {
  const data = example(scenario.story);
  const panels = new Set(scenario.steps.map(s => s.panel));
  return <div ref={el => { if (el) el.inert = true; }} className="motion-studio" data-start={data.start} data-end={data.end}>
    {[...panels].map(panel => {
      switch (panel) {
        case "home": return <CalendarScene key={panel} data={data} hover={hover}/>;
        case "menu": case "dates": case "range": return null;
        case "order": case "now": case "free": return <Bill key={panel} panel={panel} data={data}/>;
        case "full": case "balance": case "resume": case "shorter": return <ChangeScene key={panel} panel={panel} data={data}/>;
        case "finish": case "return": return <ReturnScene key={panel} panel={panel} data={data}/>;
        case "director": return <Director key={panel} data={data}/>;
        case "journal": case "entries": case "info": return <Journal key={panel} panel={panel} approval={scenario.story === "approval"}/>;
        case "result": case "session": return <Rental key={panel} data={data} result={panel === "result"}/>;
      }
    })}
  </div>;
});
