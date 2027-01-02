import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";
import { createPortal } from "react-dom";
import "./stockDesk.css";

type PanelProps = {
  title: string;
  children: ReactNode;
  back?: () => void;
  close: () => void;
  busy?: boolean;
  large?: boolean;
  origin?: DOMRect;
};

export function StockPanel({ title, children, back, close, busy, large, origin }: PanelProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const focused = document.activeElement;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    // Cards grow from their row. Forms and filters retain the sheet motion.
    if (origin && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const target = dialog.getBoundingClientRect();
      const dx = origin.x + origin.width / 2 - target.x - target.width / 2;
      const dy = origin.y + origin.height / 2 - target.y - target.height / 2;
      dialog.animate([
        { opacity: 0, transform: `translate(${dx}px,${dy}px) scale(.38)` },
        { opacity: 1, offset: .6 },
        { opacity: 1, transform: "none" },
      ], {duration: 300, easing:"cubic-bezier(.22,1,.36,1)"});
    }
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus({preventScroll:true});
    };
  }, []);
  return createPortal(<dialog
    ref={ref} aria-labelledby={titleId} data-morph={!!origin}
    className={"hb-panel hb-stock"+(large?" hb-panel-large":"")}
    onCancel={e=>{ e.stopPropagation(); e.preventDefault(); if (!busy) (back??close)(); }}
    onClick={e=>{ if (!busy && e.target===ref.current) close(); }}
  >
    <section>
      <header className="hb-panel-head">
        {back&&<button type="button" className="hb-icon" aria-label="Назад" disabled={busy} onClick={back}><ArrowLeft size={20}/></button>}
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="hb-icon" aria-label="Закрыть" disabled={busy} onClick={close}><X size={20}/></button>
      </header>
      <div className="hb-panel-body" key={title}>{children}</div>
    </section>
  </dialog>,document.body);
}
