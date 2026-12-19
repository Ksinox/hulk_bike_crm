import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { segmentLabels, type Segment, type SegmentProps, type segmentCounts } from "./saleSegments";
import "./saleSegments.css";

const short = {all:"Все",urgent:"СВ",fresh:"БП",former:"БА"};
type Counts = ReturnType<typeof segmentCounts>;

export function SegmentPicker({segment,onSegment,sold,stock}:SegmentProps & {sold: Counts;stock?: Counts}) {
  const [inventory,setInventory] = useState(false);
  const items = inventory && stock ? stock : sold;
  const label = stock ? inventory ? "В продаже" : "Продано" : "Сделки";
  return <div className="sg" data-segments="">
    <div className="sg-header">
      {stock ? <label className="sg-mode">
        <span>{label}</span><ChevronDown size={15}/>
        <select aria-label="Что посчитать по категориям" value={inventory?"stock":"sold"}
          onChange={e=>setInventory(e.currentTarget.value==="stock")}>
          <option value="sold">Продано за период</option>
          <option value="stock">В продаже сейчас</option>
        </select>
      </label> : <strong>{label}</strong>}
      <span className="sg-hint" aria-live="polite">{segment==="all" ? (stock ? inventory?"сейчас":"за период" : "по фильтрам") : segmentLabels[segment]}</span>
    </div>
    <div className="sg-options" role="group" aria-label={label+" по категориям"}>
      {(Object.keys(segmentLabels) as Segment[]).map(id=>
        <button type="button" key={id} title={segmentLabels[id]} data-segment={id}
          aria-label={segmentLabels[id]+", "+items[id]} aria-pressed={segment===id}
          onClick={()=>onSegment(id)}>
          <span className="sg-short">{short[id]}</span>
          <span className="sg-long">{id==="fresh"?"Без пробега":segmentLabels[id]}</span>
          <b>{items[id]}</b>
        </button>)}
    </div>
    {!!items.unknown && <small>Без привязки к технике · {items.unknown}</small>}
  </div>;
}
