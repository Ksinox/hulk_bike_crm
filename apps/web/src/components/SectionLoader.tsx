import logoUrl from "@/assets/hulk-logo.png";
import "./SectionLoader.css";

// Обе стороны медальона читаются прямо. Ребро остаётся видно при повороте.
function Medallion() {
  return (
    <span className="hb-coin">
      {[-4, -3, -2, -1, 0, 1, 2, 3, 4].map(z => (
        <span key={z} className="hb-edge" style={{ transform: `translateZ(${z}px)` }} />
      ))}
      {["front", "back"].map(side => (
        <span key={side} className={`hb-face hb-${side}`}>
          <span className="hb-enamel">
            <img src={logoUrl} alt="" draggable={false} width="256" height="256" />
          </span>
        </span>
      ))}
    </span>
  );
}

/** Для списков без первого ответа. Фоновое обновление не перекрывает уже загруженные строки. */
export function ListWait({ request, label }: {
  request: { isError: boolean; refetch: () => Promise<unknown> };
  label: string;
}) {
  if (request.isError) {
    return <button className="min-h-11 text-blue-600" onClick={() => void request.refetch()}>
      Не удалось загрузить список. Повторить
    </button>;
  }
  return <SectionLoader label={label}/>;
}

/** Статус доступен сразу. Короткие переходы проходят без вспышки индикатора. */
export function SectionLoader({ label, compact = false }: { label: string; compact?: boolean }) {
  return (
    <div role="status" className={compact ? "hb-loading hb-short" : "hb-loading"} aria-label={label}>
      <span className="hb-orbit" aria-hidden="true">
        <svg viewBox="0 0 160 160" fill="none" focusable="false">
          <circle className="hb-track" cx="80" cy="80" r="77" strokeWidth="2" />
          <circle className="hb-arc" cx="80" cy="80" r="77" strokeWidth="3.5"
            pathLength="100" strokeDasharray="32 68" strokeLinecap="round" />
        </svg>
        <Medallion />
      </span>
    </div>
  );
}
