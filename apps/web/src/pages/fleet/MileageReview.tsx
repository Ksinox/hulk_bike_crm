import { useState } from "react";
import { usePatchScooter } from "@/lib/api/scooters";

export function MileageReview({ scooter }: {
  scooter: { id: number; mileage: number; mileageNeedsCheck?: boolean; uid?: string | null };
}) {
  const update = usePatchScooter();
  const [value, setValue] = useState("");
  if (!scooter.mileageNeedsCheck) return null;
  const valid = /^\d+$/.test(value) && Number(value) <= 1_000_000;
  return (
    <form className="mb-3 rounded-xl bg-orange-soft/50 p-3 text-[13px] text-ink"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !update.isPending) {
          update.mutate({ id: scooter.id, patch: { mileage: Number(value) } });
        }
      }}>
      <MileageFields scooter={scooter} value={value} setValue={setValue} valid={valid} pending={update.isPending}/>
      {update.isError && <p role="alert">Не удалось сохранить пробег. Обновите карточку и повторите.</p>}
    </form>
  );
}

export function MileageFields({scooter,value,setValue,valid,pending}:{
  scooter:{id:number; mileage:number; uid?:string|null}; value:string;
  setValue:(s:string)=>void; valid:boolean; pending:boolean;
}) {
  return <>
      <label className="block font-bold" htmlFor={`km-${scooter.id}`}>
        {scooter.mileage ? "Сверьте пробег с одометром" : "Пробег не указан"}
      </label>
      <p className="mt-1 text-[12px]">Укажите фактический пробег в км{scooter.uid ? ` для ID ${scooter.uid}` : ""}.
        {scooter.mileage > 0 && ` В базе ${scooter.mileage.toLocaleString("ru-RU")} км.`}
      </p>
      <div className="mt-2 flex gap-2">
        <input id={`km-${scooter.id}`} inputMode="numeric" placeholder="Пробег, км" value={value}
          onChange={e => setValue(e.target.value.replace(/\s/g, ""))}
          aria-invalid={!!value && !valid}
          className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 tabular-nums focus:border-blue-600" />
        <button type="submit" disabled={!valid || pending}
          className="rounded-xl bg-blue-600 px-4 font-bold text-white disabled:opacity-50">Сохранить</button>
      </div>
      {value && !valid && <p role="alert">Введите целое число от 0 до 1 000 000 км.</p>}
  </>;
}
