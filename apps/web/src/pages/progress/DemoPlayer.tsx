import { SectionLoader } from "@/components/SectionLoader";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Expand, Minimize2, Pause, Play, RotateCcw } from "lucide-react";
import { camera, duration, frames, locate, type Cue, type Scenario } from "./demoModel";

type Scene = { element: HTMLDivElement; width: number; height: number };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const unit = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => { const t = unit(v); return t * t * (3 - 2 * t); };

function makeRenderer(stage: HTMLElement, steps: Cue[], still: boolean) {
  const scenes = new Map<string, Scene>();
  const pointer = stage.querySelector<HTMLElement>("[data-pointer]")!;
  const ripple = stage.querySelector<HTMLElement>("[data-ripple]")!;
  const mask = stage.querySelector<HTMLElement>("[data-mask]")!;
  const w = stage.clientWidth, h = stage.clientHeight;
  for (const element of stage.querySelectorAll<HTMLDivElement>("[data-frame]")) {
    const img = element.querySelector("img")!;
    scenes.set(element.dataset.frame!, { element, width: img.naturalWidth, height: img.naturalHeight });
  }
  const positions = steps.map(({ frame, focus, x, y }) => {
    const scene = scenes.get(frame)!;
    const final = camera(focus, scene.width, scene.height, w, h);
    const [cx, cy, fw, fh] = focus;
    const wide = camera([cx, cy, Math.min(100, fw * 1.24), Math.min(100, fh * 1.24)], scene.width, scene.height, w, h);
    return { ...scene, final, wide, x: final.left + final.scale * scene.width * x / 100, y: final.top + final.scale * scene.height * y / 100 };
  });
  const transform = (pose: ReturnType<typeof camera>) =>
    `translate3d(${pose.left}px,${pose.top}px,0) scale(${pose.scale})`;
  let active = -1;
  return (index: number, progress: number) => {
    const step = steps[index]!;
    const current = positions[index]!;
    const previous = positions[index - 1];
    const newScene = previous?.element !== current.element;
    if (active !== index) {
      for (const scene of scenes.values()) scene.element.style.visibility = "hidden";
      if (previous && newScene) {
        Object.assign(previous.element.style, { visibility: "visible", zIndex: "0", opacity: "1", transform: transform(previous.final) });
      }
      Object.assign(current.element.style, { visibility: "visible", zIndex: "1" });
      active = index;
    }
    const t = still ? 1 : progress;
    const a = newScene || !previous ? current.wide : previous.final;
    const b = current.final;
    const k = ease(t / 0.26);
    const pose = { left: mix(a.left, b.left, k), top: mix(a.top, b.top, k), scale: mix(a.scale, b.scale, k) };
    current.element.style.transform = transform(pose);
    current.element.style.opacity = String(newScene && previous ? ease(t / 0.085) : 1);
    if (previous && newScene) previous.element.style.opacity = String(1 - ease(t / 0.085));
    const u = ease((t - 0.075) / (step.typing ? 0.22 : 0.32));
    const x = mix(previous?.x ?? w * 0.55, current.x, u);
    const y = mix(previous?.y ?? h * 0.7, current.y, u) - Math.sin(Math.PI * u) * 16;
    const click = step.typing ? 0.32 : 0.88;
    const pulse = unit((t - click) / 0.115);
    const last = index === steps.length - 1;
    const point = `translate3d(${x}px,${y}px,0)`;
    const result = last || step.pointOnly;
    const tap = !still && (!result || step.typing);
    pointer.style.opacity = String((index || still ? 1 : ease(t / 0.08)) * (step.typing ? 1 - ease((t - 0.33) / 0.08) : result ? 1 - ease((t - 0.45) / 0.11) : 1));
    pointer.style.transform = point + ` scale(${tap ? 1 - Math.sin(pulse * Math.PI) * 0.17 : 1})`;
    ripple.style.opacity = String(tap && pulse > 0 ? 1 - pulse : 0);
    ripple.style.transform = point + ` scale(${0.25 + pulse})`;
    mask.hidden = !step.typing || t >= 0.8;
    if (step.typing && !mask.hidden) {
      const [l, top, width, height, count] = step.typing;
      const typed = Math.floor(unit((t - 0.38) / 0.4) * count) / count;
      const px = pose.scale * current.width / 100, py = pose.scale * current.height / 100;
      Object.assign(mask.style, {
        width: width * px * (1 - typed) + "px", height: height * py + "px",
        transform: `translate3d(${pose.left + (l + width * typed) * px}px,${pose.top + top * py}px,0)`,
      });
    }
  };
}

// Время — единый источник позиции камеры, ввода, указателя и шкалы.
// Перемотка не запускает отложенных кликов или запросов к рабочим данным.
export function DemoPlayer({ scenario, expanded, onExpand, covered }: {
  scenario: Scenario; expanded: boolean; onExpand: () => void; covered: boolean;
}) {
  const { steps } = scenario;
  const images = [...new Set(steps.map(s => s.frame))];
  const [still, setStill] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [playing, setPlaying] = useState(!still);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [speed, setSpeed] = useState(1);
  const stage = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const position = useRef(0);
  const draw = useRef<() => void>(() => {});
  const total = steps.reduce((sum, step) => sum + duration(step), 0);
  const jump = (ms: number) => {
    position.current = Math.max(0, Math.min(ms, total));
    setPlaying(false);
    draw.current();
  };
  const go = (to: number) => {
    const next = Math.max(0, Math.min(to, steps.length - 1));
    jump(steps.slice(0, next).reduce((sum, s) => sum + duration(s), 0) + duration(steps[next]!) * 0.81);
  };
  const toggle = () => {
    if (position.current >= total) jump(0);
    setPlaying(!playing);
  };
  useEffect(() => {
    const pref = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => { setStill(pref.matches); if (pref.matches) setPlaying(false); };
    pref.addEventListener("change", change);
    return () => pref.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    const element = stage.current!;
    const bar = slider.current!;
    let stopped = false;
    let render: ReturnType<typeof makeRenderer>;
    const resize = () => {
      if (!element.clientWidth || !element.clientHeight) return;
      render = makeRenderer(element, steps, still);
      draw.current();
    };
    const observer = new ResizeObserver(resize);
    Promise.all(Array.from(element.querySelectorAll("img"), img => img.decode())).then(() => {
      if (stopped) return;
      let active = -1, finished: boolean | undefined;
      draw.current = () => {
        if (!render) return;
        const ms = position.current;
        const { index: i, fraction } = locate(steps, ms);
        if (active !== i) {
          setIndex(i);
          active = i;
          bar.setAttribute("aria-valuetext", `Шаг ${i + 1} из ${steps.length}. ${steps[i]!.caption}`);
        }
        if (finished !== (ms >= total)) {
          finished = ms >= total;
          setDone(finished);
        }
        render(i, fraction);
        bar.value = String(ms);
        bar.style.setProperty("--played", (ms * 100 / total) + "%");
      };
      resize();
      observer.observe(element);
      setReady(true);
    }).catch(() => { if (!stopped) setFailed(true); });
    return () => { stopped = true; observer.disconnect(); draw.current = () => {}; };
  }, [steps, still, attempt, total]);
  useEffect(() => {
    if (!playing || !ready || covered) return;
    let previous = 0, id = 0;
    const loop = (now: number) => {
      if (previous) position.current = Math.min(total, position.current + Math.min(now - previous, 100) * speed);
      previous = now;
      draw.current();
      if (position.current < total) id = requestAnimationFrame(loop);
      else setPlaying(false);
    };
    const visibility = () => {
      cancelAnimationFrame(id);
      previous = 0;
      if (!document.hidden) id = requestAnimationFrame(loop);
    };
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => { cancelAnimationFrame(id); document.removeEventListener("visibilitychange", visibility); };
  }, [playing, ready, speed, total, covered]);
  return (
    <div className="demo-film" data-ready={ready || undefined}>
      <div className="demo-window">
        <div className="demo-viewport" ref={stage} aria-hidden="true">
          {images.map(frame => (
            <div className="demo-image" data-frame={frame} key={frame + attempt}>
              <img src={`${frames[frame]}?v=${__BUILD_VERSION__}&try=${attempt}`} draggable={false} alt="" />
            </div>
          ))}
          <span data-mask hidden />
          <span data-ripple />
          <svg data-pointer viewBox="0 0 32 36" width="30" height="34">
            <path d="M3 3L26 19L16 21L21 31L15 34L10 23L3 30Z" stroke="white" strokeLinejoin="round" strokeWidth="2.4" fill="currentColor"/>
          </svg>
        </div>
        {!ready && <div className="demo-loading">{failed ?
          <button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Не удалось загрузить показ. Повторить</button>
          : <SectionLoader compact label="Загружаем показ"/>}</div>}
      </div>
      <div className="demo-caption" aria-live={playing ? "off" : "polite"}>
        <span className="tabular-nums">{index + 1} / {steps.length}</span>
        <p>{steps[index]!.caption}</p>
      </div>
      <input type="range" min="0" max={total} step="1" defaultValue="0" aria-label="Ход показа"
        className="demo-slider" ref={slider} disabled={!ready} onInput={e => jump(e.currentTarget.valueAsNumber)}
        onKeyDown={e => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault(); go(index + (e.key === "ArrowRight" ? 1 : -1));
          }
        }}/>
      <div className="demo-toolbar">
        <button aria-label={`Скорость показа ${speed}×`} onClick={() => setSpeed(speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1)}>
          {String(speed).replace(".", ",")}×
        </button>
        <div>
          <button disabled={!ready || index === 0} aria-label="Предыдущий шаг" onClick={() => go(index - 1)}><ChevronLeft/></button>
          <button className="demo-play" disabled={!ready} aria-label={done ? "Повторить" : playing ? "Пауза" : "Смотреть"}
            onClick={toggle}>{done ? <RotateCcw size={21}/> : playing ? <Pause size={18} fill="currentColor"/> : <Play size={18} fill="currentColor"/>}</button>
          <button disabled={!ready || index === steps.length - 1} aria-label="Следующий шаг" onClick={() => go(index + 1)}><ChevronRight/></button>
        </div>
        <button aria-label={expanded ? "Свернуть показ" : "На весь экран"} onClick={onExpand}>
          {expanded ? <Minimize2 size={20}/> : <Expand size={20}/>}
        </button>
      </div>
    </div>
  );
}
