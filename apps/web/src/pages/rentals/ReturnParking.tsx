import { useState } from "react";
import { useCanRollbackRental, requireRentalRollback } from "./rentalRollbackAccess";
import { CheckCircle2, SquareParking } from "lucide-react";
import { ApiError } from "@/lib/api";
import { useEndParking, useDeleteParking, type ParkingSession } from "@/lib/api/parking";
import type { Rental } from "@/lib/mock/rentals";
import { cn } from "@/lib/utils";
import { Change, Outcome, ParkingPanel, ParkingSubmit, ReturnDate, secondary } from "./rental-card/ParkingPanel";
import { dayCount, dayLabel, dayOfWeek, distance, lastParkingDay, money, planDate, plus, rangeLabel, resumeQuote, ru, todayMsk } from "./rental-card/parkingDates";

type Props = { rental: Rental; session: ParkingSession; date: string };

export function ReturnParking({ rental, sessions, date }: Omit<Props, "session"> & { sessions: ParkingSession[] }) {
  const [notice, setNotice] = useState("");
  return <>
    {sessions.filter(s => s.status === "active").map(s =>
      <ParkingAtReturn key={s.id + date} rental={rental} session={s} date={date} onSaved={setNotice} />)}
    {notice && <p role="status" className="flex items-center gap-2 text-[13px] font-semibold text-green-ink">
      <CheckCircle2 className="shrink-0" size={17}/>{notice}
    </p>}
  </>;
}

function ParkingAtReturn({ rental, session: s, date, onSaved }: Props & { onSaved: (text: string) => void }) {
  const [action, setAction] = useState<"finish" | "cancel" | null>(null);
  const last = date && lastParkingDay(s, date);
  const [finalDay, setFinalDay] = useState(last || s.startDate);
  const [error, setError] = useState("");
  const end = useEndParking();
  const cancel = useDeleteParking();
  const canCancel = useCanRollbackRental();
  const busy = end.isPending || cancel.isPending;
  const finish = action === "finish";
  const plan = planDate(rental.endPlanned);
  const close = () => { setAction(null); setError(""); };

  async function submit() {
    if (busy || !date || !action || (finish && (!last || finalDay > last))) return;
    setError("");
    try {
      if (!finish) requireRentalRollback();
      const args = { rentalId: rental.id, sessionId: s.id };
      const result = finish ? await end.mutateAsync({ ...args, lastParkingDate: finalDay, returnDate: date })
        : await cancel.mutateAsync(args);
      const message = finish ? "Паркинг завершён по " + dayLabel(finalDay) + " включительно" : "Паркинг отменён";
      onSaved(message + (result.refund ? " · на депозит +" + money(result.refund) : ""));
      close();
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) return;
      setError(e instanceof Error ? e.message : "Не удалось изменить паркинг");
    }
  }

  return <ParkingReturnForm {...{ rental, session: s, date, action, setAction, finalDay, setFinalDay, error,
    busy, close, submit, plan, canCancel }} today={todayMsk()} />;
}

export function ParkingReturnForm({
  rental, session: s, date, action, setAction, finalDay, setFinalDay, error, busy, close, submit, plan, today, inline, canCancel = false,
}: {
  rental: Pick<Rental, "id" | "scooter">; session: ParkingSession; date: string; action: "finish" | "cancel" | null;
  setAction: (v: "finish" | "cancel") => void; finalDay: string; setFinalDay: (v: string) => void;
  error: string; busy: boolean; close: () => void; submit: () => void; plan: string; today: string; inline?: boolean; canCancel?: boolean;
}) {
  const last = date && lastParkingDay(s, date);
  const finish = action === "finish";
  const { days, amount } = finish ? resumeQuote(s, plus(finalDay, 1)) : { days: 0, amount: 0 };
  const refund = Math.max(0, s.paidAmount - amount);
  const newPlan = plus(plan, days - s.days);
  const title = finish ? "Завершить паркинг" : "Отменить паркинг";
  return (
    <section className="rounded-xl border border-yellow-300 bg-yellow-50 px-4 py-3" aria-label="Паркинг при возврате">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-yellow-950">
        <h3 className="flex items-center gap-2 font-bold">
          <SquareParking size={18}/>{s.startDate > today ? "Паркинг запланирован" : "Скутер на паркинге"}
        </h3>
        <span className="font-semibold">{s.prepaid ? rangeLabel(s.startDate, s.endDate) : "С " + dayLabel(s.startDate) + " до снятия"}</span>
      </div>
      <p className="mt-1 text-[13px] text-yellow-900">
        {!date ? "Проверьте дату сдачи скутера." : !last
          ? canCancel ? "Сдача раньше начала паркинга. Отмените период или измените дату возврата."
            : "Сдача раньше начала паркинга. Проверьте дату возврата. Отменить период может директор."
          : canCancel ? "Выберите последний день стоянки. Если скутер не стоял, отмените весь период."
            : "Выберите последний день стоянки. Если скутер не стоял, попросите директора отменить период."}
      </p>
      {date && (last || canCancel) && <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {last && <button type="button" className={cn(secondary, "bg-blue-600 text-white hover:bg-blue-700 max-sm:w-full")}
          onClick={() => setAction("finish")}>Завершить паркинг</button>}
        {canCancel && <button type="button" className={cn(secondary, "max-sm:w-full", last ? "text-yellow-950 hover:bg-yellow-100" : "border border-yellow-300 bg-surface text-ink hover:bg-yellow-100")}
          onClick={() => setAction("cancel")}>Отменить паркинг</button>}
      </div>}
      {action && (finish || canCancel) && <ParkingPanel inline={inline} rental={rental} title={title} busy={busy} onClose={close} error={error}
        footer={<ParkingSubmit label={finish ? "Завершить по " + dayLabel(finalDay) + " включительно" : "Отменить весь паркинг"}
          busy={busy} onClick={submit} />}>
        {finish && last ? <fieldset>
          <legend className="font-semibold">Последний день паркинга</legend>
          <div className="mt-3 flex gap-1">
            {Array.from({ length: distance(s.startDate, last) + 1 }, (_, i) => {
              const iso = plus(s.startDate, i);
              return <label key={iso} className="min-w-0 flex-1 cursor-pointer text-center">
                <span className="mb-1 block text-xs capitalize text-muted">{dayOfWeek(iso)}</span>
                <input type="radio" name="last-parking-day" className="peer sr-only" aria-label={ru(iso)} value={iso}
                  checked={finalDay === iso} onChange={() => setFinalDay(iso)} />
                <span className={cn("grid min-h-11 place-items-center rounded-lg font-bold peer-focus-visible:ring-2 peer-focus-visible:ring-blue-600 peer-focus-visible:ring-offset-2",
                  iso === finalDay ? "bg-blue-600 text-white" : iso < finalDay ? "bg-yellow-100 text-yellow-950" : "bg-surface-soft")}>{Number(iso.slice(-2))}</span>
              </label>;
            })}
          </div>
          <p className="mt-2 text-[13px]">Стоянка {rangeLabel(s.startDate, finalDay)} включительно</p>
        </fieldset> : <p>Период <b>{rangeLabel(s.startDate, s.endDate)}</b> и все начисления за него будут отменены.</p>}
        <div aria-live="polite" className="space-y-3 rounded-xl bg-surface-soft p-3.5 text-[13px]">
          <div className="flex flex-wrap justify-between gap-2"><span>Паркинг</span><Change before={dayCount(s.days)} after={dayCount(days)} /></div>
          <ReturnDate from={plan} to={newPlan} />
          <div className="flex justify-between gap-2"><span>Стоимость паркинга</span><Change before={money(s.amount)} after={money(amount)} /></div>
          <div className="flex justify-between gap-2"><span>Внесено</span><b>{money(s.paidAmount)}</b></div>
          <hr className="border-border-strong" />
          {refund ? <Outcome label="На депозит клиента" detail="Доплата не нужна" credit value={"+" + money(refund)} />
            : <Outcome label="К оплате за паркинг" credit={amount <= s.paidAmount} value={money(amount - s.paidAmount)} />}
        </div>
        <p className="text-[13px] text-ink-2">После подтверждения директора паркинг изменится сразу. Аренда останется открытой до завершения расчёта.</p>
      </ParkingPanel>}
    </section>
  );
}
