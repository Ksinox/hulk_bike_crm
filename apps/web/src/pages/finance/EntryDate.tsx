import { useState } from "react";
import { parseDate } from "@internationalized/date";
import { I18nProvider } from "react-aria-components";
import { Calendar } from "@/components/ui/calendar-rac";
import { businessToday, displayDate, readEntryDate } from "./entryDateValue";

type Props = {
  at: string;
  bounds: {from:string; to:string};
  label: string;
  onChange: (date:string) => void;
  onNext: () => void;
};

export function EntryDate({at, bounds, label, onChange, onNext}: Props) {
  const today = businessToday();
  const yesterday = parseDate(today).subtract({days:1}).toString();
  const [text, setText] = useState(displayDate(at));
  const [focus, setFocus] = useState(parseDate(at || today));
  const [touched, touch] = useState(false);
  const invalid = !at && touched;
  const choose = (date: string) => {
    setText(displayDate(date));
    setFocus(parseDate(date));
    onChange(date);
    touch(false);
  };
  return <div className="fw-entry-calendar">
    <div className="fw-date-fields">
      <label htmlFor="fw-date-value">{label}</label>
      <input id="fw-date-value" className="fd-input" type="text" inputMode="numeric"
        aria-invalid={invalid} aria-describedby="fw-date-note" placeholder="ДД.ММ.ГГГГ"
        autoComplete="off" value={text}
        onFocus={e=>e.target.select()}
        onChange={e=>{
          const next = e.target.value;
          const date = readEntryDate(next, focus.toString());
          setText(next); touch(false); onChange(date);
          if (date) setFocus(parseDate(date));
        }}
        onBlur={()=>{touch(true);if(at)setText(displayDate(at))}}
        onKeyDown={e=>{
          if(e.key!=="Enter") return;
          e.preventDefault();
          if(at) onNext(); else touch(true);
        }}/>
      <div className="fw-date-quick">
        {[[today,"Сегодня"],[yesterday,"Вчера"]].map(([value,name])=>
          <button type="button" key={value} aria-pressed={at===value} onClick={()=>choose(value!)}>{name}</button>)}
      </div>
      <p id="fw-date-note" aria-live="polite" className={invalid?"fw-error":"fw-hint"}>
        {invalid ? "Проверьте дату. Формат ДД.ММ.ГГГГ" :
          at && (at<bounds.from || at>bounds.to) ? "Операция попадёт в другой период." :
          "Введите дату целиком или число выбранного месяца."}
      </p>
    </div>
    <I18nProvider locale="ru-RU">
      <Calendar className="fw-inline-month" aria-label={label}
        value={at ? parseDate(at) : null} focusedValue={focus}
        onFocusChange={date=>setFocus(parseDate(date.toString()))}
        onChange={date=>choose(date.toString())}/>
    </I18nProvider>
  </div>;
}
