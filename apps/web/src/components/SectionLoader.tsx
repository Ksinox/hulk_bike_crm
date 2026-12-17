import "./SectionLoader.css";

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 61)`}>
      <circle r="13" fill="currentColor"/>
      <circle r="8" fill="var(--road)"/>
      <g className="hb-spokes" fill="none" stroke="currentColor" strokeWidth="2.4">
        <path d="M-8 0H8M0-8V8"/>
        <circle r="3" fill="currentColor"/>
      </g>
    </g>
  );
}

/** Видимый индикатор появляется только при ожидании. Статус доступен сразу. */
export function SectionLoader({ label, compact = false }: { label: string; compact?: boolean }) {
  return (
    <div role="status" className={compact ? "hb-loading hb-short" : "hb-loading"} aria-label={label}>
      <svg viewBox="0 0 170 92" fill="none" aria-hidden="true" focusable="false">
        <path d="M22 75.5H150" stroke="currentColor" strokeOpacity=".14" strokeWidth="2" strokeLinecap="round"/>
        <path className="hb-road" d="M30 82H138" stroke="var(--paint)" strokeDasharray="17 19" strokeLinecap="round" strokeWidth="3"/>
        <path className="hb-wind" d="M14 37H40M25 46H34M33 28H50" stroke="var(--paint)" strokeLinecap="round" strokeWidth="3"/>
        <Wheel x={57}/><Wheel x={125}/>
        <g className="hb-shell" stroke="currentColor" strokeWidth="3.3" strokeLinejoin="round" strokeLinecap="round">
          <path d="M117 37L125 61M59 60H101" />
          <path d="M109 51Q121 35 140 50L137 53Q124 47 113 55Z" fill="var(--paint)"/>
          <path d="M110 20L100 10H93" />
          <path d="M103 24H95M109 21L115 10H119"/>
          <path d="M100 18Q118 14 120 19L122 27H103Z" fill="var(--paint)"/>
          <path d="M117 18H124L127 26L119 27Z" fill="var(--light)"/>
          <path d="M41 39L73 36Q82 39 83 48Q84 54 90 54H100Q111 46 105 27H116Q126 33 115 46L105 59H77Q69 44 43 54L39 49Z" fill="var(--paint)"/>
          <path d="M43 32Q43 30 48 30L77 31Q82 32 80 37L45 38Z" fill="currentColor"/>
          <path d="M40 39H46V45H39Z" fill="var(--light)"/>
          <path d="M56 43H67" stroke="var(--road)" strokeWidth="2.5"/>
          <path d="M54 60H72" strokeWidth="6"/>
        </g>
      </svg>
    </div>
  );
}
