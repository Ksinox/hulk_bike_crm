import { SectionLoader } from "@/components/SectionLoader";
import { useEffect, useRef, useState } from "react";
import { camera, duration, frames, locate, type Cue, type Scenario } from "./demoModel";
import { makeMotion } from "./motionRenderer";
import { ParkingScene } from "./ParkingScene";

type Scene = { element: HTMLDivElement; width: number; height: number };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const unit = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => { const t = unit(v); return t * t * t * (10 + t * (6 * t - 15)); };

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
    const establishing = camera([cx, cy, Math.min(100, Math.max(70, fw * 1.65)), Math.min(100, Math.max(75, fh * 1.65))], scene.width, scene.height, w, h);
    const wide = camera([cx, cy, Math.min(100, fw * 1.24), Math.min(100, fh * 1.24)], scene.width, scene.height, w, h);
    return { ...scene, final, wide, establishing, x: final.left + final.scale * scene.width * x / 100, y: final.top + final.scale * scene.height * y / 100 };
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
    const a = !previous ? current.establishing : newScene ? current.wide : previous.final;
    const b = current.final;
    const k = ease((t - (newScene ? .075 : 0)) / (step.typing ? .225 : .36));
    const pose = { left: mix(a.left, b.left, k), top: mix(a.top, b.top, k), scale: mix(a.scale, b.scale, k) };
    if (newScene && previous) {
      // Новое окно разворачивается от нажатой точки. На том же экране камера просто переезжает.
      const enter = ease(t / .17);
      const before = previous.final;
      const back = .075 * enter;
      previous.element.style.transform = transform({
        left: mix(before.left, w / 2, back), top: mix(before.top, h / 2, back), scale: before.scale * (1 - back),
      });
      previous.element.style.opacity = String(1 - enter);
      const front = .18 * (1 - enter);
      pose.left = mix(pose.left, previous.x, front);
      pose.top = mix(pose.top, previous.y, front);
      pose.scale *= 1 - front;
      current.element.style.opacity = String(enter);
    } else current.element.style.opacity = "1";
    current.element.style.transform = transform(pose);
    const u = ease((t - 0.105) / (step.typing ? 0.21 : 0.38));
    const x = mix(previous?.x ?? w * 0.55, current.x, u);
    const y = mix(previous?.y ?? h * 0.7, current.y, u) - Math.sin(Math.PI * u) * 16;
    const click = step.typing ? 0.32 : 0.875;
    const pulse = unit((t - click) / 0.115);
    const last = index === steps.length - 1;
    const point = `translate3d(${x}px,${y}px,0)`;
    const result = last || step.pointOnly;
    const tap = !still && (!result || step.typing);
    pointer.style.opacity = String((still ? 1 : !previous || steps[index - 1]?.typing || steps[index - 1]?.pointOnly ? ease(t / .19) : 1) * (step.typing ? 1 - ease((t - 0.33) / 0.08) : result ? 1 - ease((t - 0.6) / 0.12) : 1));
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

// Время одного цикла управляет окном, указателем и подписью.
// При переключении задачи предыдущая сцена вместе с её часами размонтируется.
export function DemoLoop({ scenario, covered }: { scenario: Scenario; covered: boolean }) {
  const { steps } = scenario;
  const images = "story" in scenario ? [] : [...new Set(scenario.steps.map(s => s.frame))];
  const hover = useRef<(d: string | null) => void>(() => {});
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const clock = useRef<Animation | null>(null);
  const draw = useRef<() => void>(() => {});
  const total = steps.reduce((sum, step) => sum + duration(step), 0);
  useEffect(() => {
    const element = stage.current!;
    const pref = matchMedia("(prefers-reduced-motion: reduce)");
    let stopped = false;
    let render: ReturnType<typeof makeRenderer> | undefined;
    let active = -1;
    const resize = () => {
      if (stopped || !element.clientWidth || !element.clientHeight) return;
      render = "story" in scenario ? makeMotion(element, scenario.steps, pref.matches, date => hover.current(date))
        : makeRenderer(element, scenario.steps, pref.matches);
      draw.current();
    };
    const observer = new ResizeObserver(resize);
    Promise.all([document.fonts.ready, ...Array.from(element.querySelectorAll("img"), img => img.decode())]).then(() => {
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
    <div className="demo-film" data-ready={ready || undefined} data-step={index}>
      <div className="demo-window">
        <div className="demo-viewport" ref={stage} aria-hidden="true">
          {"story" in scenario && <ParkingScene scenario={scenario} hover={hover}/>}
          {images.map(frame => (
            <div className="demo-image" data-frame={frame} key={frame + attempt}>
              <img src={`${frames[frame]}?v=${__BUILD_VERSION__}&try=${attempt}`} draggable={false} alt="" />
            </div>
          ))}
          <span data-spot />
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
      <div className="demo-caption" aria-hidden="true"><p key={index}>{steps[index]!.caption}</p></div>
      <ol className="sr-only" aria-label="Как это работает">{steps.map((s, i) => <li key={i}>{s.caption}</li>)}</ol>
    </div>
  );
}
