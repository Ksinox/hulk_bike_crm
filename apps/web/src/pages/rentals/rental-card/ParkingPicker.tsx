import type { Ref } from "react";
import { CalendarRange, ChevronDown, Clock3, RotateCcw, SquareParking } from "lucide-react";
import { PARKING_MAX_DAYS, parkingAmount } from "@/lib/api/parking";
import { cn } from "@/lib/utils";
import { dayCount, dayLabel, distance, money, rangeLabel } from "./parkingDates";
import { focusRing } from "./ParkingPanel";

/** YYYY-MM-DD → DD.MM */
export function isoToShort(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}` : iso;
}

export function ParkingTrigger({ trigger, open, onClick }: {
  trigger?: Ref<HTMLButtonElement>; open: boolean; onClick: () => void;
}) {
  return (
    <button type="button" ref={trigger} onClick={onClick}
      aria-expanded={open}
      className={cn(focusRing, "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-yellow-300 bg-yellow-100 px-2.5 text-xs font-semibold text-yellow-950 hover:bg-yellow-200 [@media(pointer:coarse)]:min-h-11")}>
      <SquareParking size={15} /> Поставить на паркинг
      <ChevronDown size={14} className={cn(open && "rotate-180")} />
    </button>
  );
}

export function ParkingMenu({ afterReturn, disabled, onPeriod, onOpenEnded }: {
  afterReturn: boolean; disabled: boolean; onPeriod: () => void; onOpenEnded: () => void;
}) {
  return (
    <div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="Срок паркинга">
      <button type="button" onClick={onPeriod} className={cn(focusRing, "flex flex-col gap-1 rounded-xl border border-yellow-300 bg-yellow-50 px-3 py-2.5 text-left text-yellow-950 hover:bg-yellow-100")}>
        <span className="flex items-center gap-2 text-sm font-bold"><CalendarRange size={17}/>На период</span>
        <span className="text-xs">Выбрать даты в календаре</span>
      </button>
      <button type="button" disabled={afterReturn || disabled} onClick={onOpenEnded} className={cn(focusRing, "flex flex-col gap-1 rounded-xl border border-border-strong px-3 py-2.5 text-left enabled:hover:bg-surface-soft disabled:bg-surface-soft disabled:text-muted")}>
        <span className="flex items-center gap-2 text-sm font-bold"><Clock3 size={17}/>До снятия</span>
        <span className="text-xs text-muted">{afterReturn ? "Срок прошёл. Сначала продлите аренду" : "С сегодняшнего дня, до 7 дней"}</span>
      </button>
    </div>
  );
}

export function ParkingDates({ startIso, endIso, draftStart, draftEnd, ends, liveEnd, onReset, handleParkingPick, setParkingHoverEnd }: {
  startIso: string; endIso: string; draftStart: string | null; draftEnd: string | null;
  ends: string[]; liveEnd: string | null; onReset: () => void; handleParkingPick: (date: string) => void;
  setParkingHoverEnd: (date: string | null) => void;
}) {
  const liveDays = draftStart && liveEnd ? distance(draftStart, liveEnd) + 1 : 0;
  return (
    <div className="mb-3 flex min-h-[120px] flex-col justify-center rounded-xl bg-yellow-100 px-2 py-1.5 text-yellow-950">
      {!draftStart ? (
        <div className="px-1.5">
          <div className="text-sm font-bold">Выберите первый день</div>
          <p className="mt-1 text-[13px]">С {dayLabel(startIso)} по {dayLabel(endIso)} включительно</p>
          <p className="mt-1 text-xs text-yellow-900">Паркинг сдвинет возврат на срок до {PARKING_MAX_DAYS} дней</p>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-1 pl-1">
            <strong className="text-[13px]" aria-live="polite">
              {draftEnd ? rangeLabel(draftStart, draftEnd) : "Начало " + isoToShort(draftStart) + " · Выберите конец"}
            </strong>
            <button type="button" className={cn(focusRing, "grid size-11 shrink-0 place-items-center rounded-lg hover:bg-yellow-200")}
              onClick={onReset}
              title="Выбрать заново" aria-label="Выбрать заново"><RotateCcw size={17}/></button>
          </div>
          {draftEnd ? <div className="pl-1 text-sm">{dayCount(liveDays)} · Даты выбраны</div> :
            !ends.length ? <p role="alert">Дата занята. Выберите начало заново.</p> : (
            <>
              <div className="flex gap-1" role="group" aria-label="Последний день паркинга">
                {ends.map((date, index) => (
                  <button key={date} type="button" data-parking-end={date}
                    aria-label={dayLabel(date) + " включительно, " + dayCount(index + 1)}
                    onClick={() => handleParkingPick(date)}
                    onPointerEnter={e => { if (e.pointerType === "mouse") setParkingHoverEnd(date); }}
                    onPointerLeave={() => setParkingHoverEnd(null)}
                    onFocus={() => setParkingHoverEnd(date)}
                    onBlur={() => setParkingHoverEnd(null)}
                    className={cn(focusRing, "flex min-h-11 min-w-0 flex-1 touch-manipulation items-center gap-x-1 justify-center rounded-lg text-sm font-bold",
                      ends.length > 3 && "flex-col leading-4",
                      liveEnd === date ? "bg-yellow-400" : "bg-surface hover:bg-yellow-200")}>
                    {ends.length === 1 ? "Один день · " + isoToShort(date) :
                      <>{Number(date.slice(-2))}<span className="text-[11px] font-medium">{dayLabel(date).split(" ")[1].slice(0, 3)}</span></>}
                  </button>
                ))}
              </div>
              <div className="mt-1 flex min-h-4 items-center justify-between gap-1 px-1 text-xs text-yellow-900" aria-live="polite">
                {liveDays ? <><span>{rangeLabel(draftStart, liveEnd!)} · {dayCount(liveDays)}</span>
                  <b className="shrink-0 tabular-nums">{money(parkingAmount(liveDays))}</b></> :
                  ends.length < PARKING_MAX_DAYS ? "Дальше уже есть паркинг" : "До " + isoToShort(ends.at(-1)!) + " включительно · до " + PARKING_MAX_DAYS + " дней"}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
