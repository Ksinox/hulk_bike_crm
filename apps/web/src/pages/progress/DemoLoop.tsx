import { SectionLoader } from "@/components/SectionLoader";
import { useEffect, useRef, useState } from "react";
import { duration, locate, type Scenario } from "./demoModel";
import { makeMotion } from "./motionRenderer";
import { ParkingScene } from "./ParkingScene";

import { CrmScene } from "./CrmScene";

// Время одного цикла управляет окном, указателем и подписью.
// При переключении задачи предыдущая сцена вместе с её часами размонтируется.
export function DemoLoop({ scenario, covered, controls, onViewed }: {
  scenario: Scenario; covered: boolean;controls?: React.ReactNode;onViewed?:()=>void;
}) {
  const viewed=useRef(false);
  const completed=useRef(onViewed);
  completed.current=onViewed;
  const { steps } = scenario;
  const hover = useRef<(d: string | null) => void>(() => {});
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const clock = useRef<Animation | null>(null);
  const draw = useRef<() => void>(() => {});
  const caption = steps[index]!.caption.replace(/(\d) (?=\d{3}\b|₽)/g, "$1\u00a0");
  const total = steps.reduce((sum, step) => sum + duration(step), 0);
  useEffect(() => {
    const element = stage.current!;
    const pref = matchMedia("(prefers-reduced-motion: reduce)");
    let stopped = false;
    let render: ReturnType<typeof makeMotion> | undefined;
    let active = -1;
    const resize = () => {
      if (stopped || !element.clientWidth || !element.clientHeight) return;
      render = makeMotion(element, steps, pref.matches, date => hover.current(date));
      draw.current();
    };
    const observer = new ResizeObserver(resize);
    document.fonts.ready.then(() => {
      if (stopped) return;
      // Один таймер для всей последовательности, без последовательных setTimeout и реальных кликов.
      const loop = element.animate([], { duration: total, iterations: Infinity });
      loop.id = "crm-demo";
      loop.pause();
      clock.current = loop;
      draw.current = () => {
        if (!render) return;
        const ms = Number(loop.currentTime || 0) % total;
        const { index: i, fraction } = locate(steps, ms);
        if (active !== i) {
          setIndex(i);
          active = i;
        }
        render(i, fraction);
        if (!viewed.current && i===steps.length-1 && fraction>=.5 && loop.playState==="running" && !document.hidden) {
          viewed.current=true;
          completed.current?.();
        }
        const fade = pref.matches ? 1 : Math.min(1, (total - ms) / 300, ms / 230);
        element.style.opacity = String(fade);
      };
      resize();
      observer.observe(element);
      pref.addEventListener("change", resize);
      setReady(true);
    }).catch(() => { if (!stopped) setFailed(true); });
    return () => {
      stopped = true;
      observer.disconnect();
      pref.removeEventListener("change", resize);
      clock.current?.cancel();
      clock.current = null;
      draw.current = () => {};
    };
  }, [scenario, steps, attempt, total]);
  useEffect(() => {
    const loop = clock.current;
    if (!ready || covered || !loop) return;
    let id = 0, visible = true;
    const tick = () => {
      draw.current();
      id = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(id);
      if (document.hidden || !visible) loop.pause();
      else {
        loop.play();
        id = requestAnimationFrame(tick);
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting === visible) return;
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(stage.current!);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      loop.pause();
      cancelAnimationFrame(id);
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ready, covered]);
  return (
    <div className="demo-film" data-ready={ready || undefined} data-step={index} data-timing={steps.map(s => s.ms).join(",")}>
      <div className="demo-window">
        <div className="demo-viewport" ref={stage} aria-hidden="true">
          {"story" in scenario ? <ParkingScene scenario={scenario} hover={hover}/> : <CrmScene steps={steps}/>}
          <span data-spot />
          <span data-ripple />
          <svg data-pointer viewBox="0 0 32 36" width="30" height="34">
            <path d="M3 3L26 19L16 21L21 31L15 34L10 23L3 30Z" stroke="white" strokeLinejoin="round" strokeWidth="2.4" fill="currentColor"/>
          </svg>
        </div>
        {!ready && <div className="demo-loading">{failed ?
          <button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Не удалось загрузить показ. Повторить</button>
          : <SectionLoader compact label="Загружаем показ"/>}</div>}
      </div>
      <div className="demo-caption" aria-hidden="true"><p key={index}>{caption}</p></div>
      {controls}
      <ol className="sr-only" aria-label="Как это работает">{steps.map((s, i) => <li key={i}>{s.caption}</li>)}</ol>
    </div>
  );
}
