import type { MotionCue } from "./demoModel";
import { plus, distance } from "../rentals/rental-card/parkingDates";

// Между состояниями одной формы камера движется непрерывно.
const sameWindow = new Set([
  "fill:quantity", "item:amount", "limit:adjusted", "below:point", "point:above",
  "rates:commission", "stock:rented", "byNumber:matched", "total:after",
]);

const unit = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const glide = (v: number) => { const t = unit(v); return t * t * t * (10 + t * (6 * t - 15)); };
const lerp = (a: Pose, b: Pose, k: number): Pose =>
  ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k) });
type Pose = { x: number; y: number; z: number };
type Box = { x: number; y: number; w: number; h: number };
const show = (el: HTMLElement, p: Pose, opacity: number, depth: number) => {
  el.style.visibility = opacity ? "visible" : "hidden";
  el.style.zIndex = String(depth);
  el.style.opacity = String(opacity);
  el.style.transform = "translate3d(" + p.x + "px," + p.y + "px,0) scale(" + p.z + ")";
};
const zoom = (p: Pose, k: number, x: number, y: number): Pose =>
  ({ x: mix(x, p.x, k), y: mix(y, p.y, k), z: p.z * k });
const point = (p: Pose, b: Box) => ({ x: p.x + p.z * b.x, y: p.y + p.z * b.y });

function bounds(panel: HTMLElement, selector: string, shift: number): Box {
  const elements = [...panel.querySelectorAll<HTMLElement>(selector)];
  if (!elements.length) throw Error("Нет цели показа " + panel.dataset.scene + " " + selector);
  const parent = panel.getBoundingClientRect();
  const rects = elements.map(el => {
    const rect = el.getBoundingClientRect();
    const dy = el.closest("[data-shift]") ? shift : 0;
    return { left: rect.left, top: rect.top + dy, right: rect.right, bottom: rect.bottom + dy };
  });
  const l = Math.min(...rects.map(r => r.left)), r = Math.max(...rects.map(r => r.right));
  const t = Math.min(...rects.map(r => r.top)), b = Math.max(...rects.map(r => r.bottom));
  return { x: (l + r) / 2 - parent.left, y: (t + b) / 2 - parent.top, w: r - l, h: b - t };
}

// Все координаты считаем из вёрстки один раз при открытии или изменении размеров.
// Указатель, движение окон, увеличение и нажатие зависят от одной шкалы времени.
export function makeMotion(stage: HTMLElement, steps: MotionCue[], still: boolean, hover: (d: string | null) => void) {
  const w = stage.clientWidth, h = stage.clientHeight;
  const root = stage.querySelector<HTMLElement>(".motion-studio")!;
  const crm = root.hasAttribute("data-crm");
  const pointer = stage.querySelector<HTMLElement>("[data-pointer]")!;
  const ripple = stage.querySelector<HTMLElement>("[data-ripple]")!;
  const spot = stage.querySelector<HTMLElement>("[data-spot]")!;
  const all = [...root.querySelectorAll<HTMLElement>("[data-scene]")];
  const home = root.querySelector<HTMLElement>(".motion-home");
  const part = (key: string) => home?.querySelector<HTMLElement>("[data-" + key + "]")!;
  const menu = part("menu"), picker = part("picker"), title = part("pick-title"), row = part("actions"), month = part("shift");
  for (const el of [...all, menu, picker, title, row, month]) if (el) el.style.transform = "";
  if (month) month.style.marginBottom = "";
  for (const el of all) el.style.visibility = "hidden";
  const frame = (region: Box, margin: number, max: number): Pose => {
    const z = Math.min(w / (region.w + margin), h / (region.h + margin), max);
    return { x: w / 2 - region.x * z, y: h / 2 - region.y * z, z };
  };
  const views = steps.map(({ panel, area, target }, i) => {
    const el = all.find(e => e.dataset.scene === panel) ?? home!;
    const shift = panel === "menu" ? menu.offsetHeight + 12 : panel === "dates" || panel === "range" ? picker.offsetHeight + 12 : 0;
    const full = { x: el.offsetWidth / 2, y: (el.offsetHeight + shift) / 2, w: el.offsetWidth, h: el.offsetHeight + shift };
    const field = bounds(el, area, shift);
    const anchor = target ? el.querySelector<HTMLElement>(target)! : null;
    const input = steps[i].typeIn && anchor ? (anchor instanceof HTMLInputElement ? anchor : anchor.querySelector("input")) : null;
    if (steps[i].typeIn && !input) throw Error("Нет поля ввода " + panel + " " + target);
    const value = input?.defaultValue ?? "";
    const button = target ? bounds(el, target, shift) : undefined;
    const wide = frame(full, crm ? 84 : 42, crm ? 1.2 : 1.4);
    // В начале видна карточка, на результате — сумма, срок и контекст аренды.
    const result = i === steps.length - 1;
    const calendar = panel === "dates" || panel === "range";
    const crop = panel === "home" || panel === "menu" ? { ...field, w: full.w - 24, h: 202 } :
      calendar ? bounds(el, "[data-shift]", shift) : { ...field, h: Math.max(field.h, 142) };
    // В остальных разделах весь контекст формы помещается в одну карточку.
    // Держим заголовок и итог в пределах окна и при приближении.
    const final = crm ? frame(full, result ? 32 : 20, result ? 1.55 : 1.82) :
      result || panel === "director" ? frame(full, 28, 1.55) :
      frame(crop, panel === "range" ? 28 : panel === "dates" ? 62 : 40, 1.82);
    // В портретном окне держим края карточки в кадре, пока целевой элемент виден полностью.
    const inset = (pos: number, space: number, size: number) => size <= space - 24
      ? (space - size) / 2 : Math.max(space - size - 12, Math.min(12, pos));
    final.x = inset(final.x, w, full.w * final.z);
    final.y = inset(final.y, h, full.h * final.z);
    if ((panel === "home" || panel === "menu") && full.h * final.z > h - 24) {
      final.y = Math.min(12, h - 18 - (field.y + field.h / 2) * final.z);
    }
    if (calendar && w < 490) {
      // На телефоне оставляем в кадре весь ряд выбора конца и предварительную сумму.
      final.y = Math.min(12 - (crop.y - crop.h / 2 - shift) * final.z,
        Math.max(final.y, h - 14 - (crop.y + crop.h / 2) * final.z));
      if (button && final.y + (button.y + button.h / 2) * final.z > h - 14) {
        final.y = h - 14 - (button.y + button.h / 2) * final.z;
      }
    }
    const aim = button ? {
      ...button, x: button.x + Math.min(button.w * .22, 38), y: button.y + Math.min(button.h * .21, 12),
    } : field;
    return { el, wide, final, shift, button, aim, field, panel, result, input, value, anchor };
  });
  let active = -1;
  let previousDate: string | null | undefined;
  return (index: number, progress: number) => {
    const current = views[index], prev = views[index - 1];
    const { el, panel, final, wide, button, result, input, value } = current;
    const t = still ? .76 : progress;
    const same = prev?.el === el;
    const morph = !!prev && !same && (
      sameWindow.has(prev.panel + ":" + panel) ||
      (["now", "free"].includes(panel) && prev.panel === "order") ||
      (panel === "full" && prev.panel === "balance") || panel === "shorter" || panel === "entries");
    if (active !== index) {
      for (const item of all) { item.style.visibility = "hidden"; item.style.clipPath = ""; }
      root.dataset.step = panel;
      root.querySelector("[data-aim]")?.removeAttribute("data-aim");
      current.anchor?.setAttribute("data-aim", "");
      // После повтора или изменения размера незаполненные поля снова пусты.
      views.forEach((v, j) => {
        if (v.input) v.input.value = j < index ? v.value : "";
        if (v.input) v.el.toggleAttribute("data-pending", j >= index);
      });
      if (row) row.querySelector<HTMLElement>("[aria-expanded]")!.setAttribute("aria-expanded", String(panel === "menu"));
      active = index;
    }
    const entering = glide(t / .21);
    const widen = !same && !!prev && !morph;
    const flight = input ? glide((t - .11) / .29)
      : glide((t - (prev ? widen ? .18 : .025 : .14)) / (prev ? widen ? .32 : .39 : .41));
    const start = same || morph ? prev.final : wide;
    const to = result && !crm ? zoom(final, 1.13, w / 2, h / 2) : final;
    let pose = lerp(start, to, flight);
    if (result && !crm) pose = lerp(to, final, glide((t - .05) / .56));
    if (home && el === home) {
      const reveal = glide(t / .21);
      const shift = mix(prev?.shift ?? 0, current.shift, reveal);
      const isMenu = panel === "menu";
      const menuOpen = isMenu ? reveal : panel === "dates" ? 1 - reveal : 0;
      const pickerOpen = panel === "dates" ? reveal : panel === "range" ? 1 : 0;
      month.style.marginBottom = shift + "px";
      month.style.transform = "translate3d(0," + shift + "px,0)";
      row.style.opacity = String(1 - pickerOpen);
      title.style.opacity = String(pickerOpen);
      menu.style.opacity = String(menuOpen);
      menu.style.transform = "translateY(" + (menuOpen - 1) * 16 + "px)";
      picker.style.opacity = String(pickerOpen);
      picker.style.transform = "translateY(" + (pickerOpen - 1) * 16 + "px)";

      let date: string | null = null;
      if (panel === "range") {
        const a = root.dataset.start!, b = root.dataset.end!;
        date = plus(a, Math.round(distance(a, b) * glide((t - .23) / .38)));
      }
      if (date !== previousDate) { hover(date); previousDate = date; }
    }
    const origin = prev ? point(prev.final, prev.aim) : { x: w * .5, y: h * .72 };
    if (widen) {
      show(prev.el, zoom(prev.final, 1 - entering * .075, w / 2, h / 2), 1 - glide((t - .05) / .16), 0);
      // Окно раскрывается непрозрачным слоем, так тексты двух форм не накладываются друг на друга.
      pose = zoom(pose, .56 + .44 * entering, origin.x, origin.y);
      const mask = 1 - glide(t / .16);
      el.style.clipPath = mask ? "inset(" + (50 * mask) + "% " + (38 * mask) + "% round 18px)" : "";
    }
    show(el, pose, 1, 1);

    const aim = button ?? current.field;
    const center = point(pose, aim);
    const end = point(pose, current.aim);
    const u = input ? glide((t - .08) / .32) : glide((t - (!index ? .17 : panel === "range" ? .23 : .12)) / (panel === "range" ? .38 : .47));
    const from = panel === "range" && prev ? point(pose, prev.aim) : origin;
    const x = mix(from.x, end.x, u);
    const y = mix(from.y, end.y, u) - Math.sin(Math.PI * u) * (panel === "range" ? 7 : 20);
    const pulse = still || !button ? 0 : unit((t - (input ? .45 : .87)) / .13);
    if (input) {
      const typed = still ? 1 : unit((t - .51) / .31);
      const text = value.slice(0, Math.ceil(typed * value.length));
      if (text !== input.value) input.value = text;
      el.toggleAttribute("data-pending", typed < 1);
    }
    const at = "translate3d(" + x + "px," + y + "px,0)";
    const arrived = glide((t - .42) / .16);
    const pointerVisible = button ? (!index || !prev?.button ? glide(t / .22) : 1) :
      prev?.button ? 1 - glide(t / .19) : 0;
    pointer.style.opacity = String(pointerVisible * (input ? 1 - glide((t - .48) / .1) : 1));
    pointer.style.transform = at + " scale(" + (1 - Math.sin(Math.PI * pulse) * .23) + ")";
    ripple.style.opacity = String(pulse > 0 ? 1 - pulse : 0);
    ripple.style.transform = at + " scale(" + (.18 + 1.32 * pulse) + ")";
    const halo = button || (crm && !result && aim.h * pose.z < h - 24) || (!result && panel === "order");
    spot.style.opacity = String(halo ? arrived * (1 - glide((t - .87) / .13)) : 0);
    if (halo && arrived) {
      const bw = aim.w * pose.z + 10, bh = aim.h * pose.z + 10;
      spot.style.width = bw + "px";
      spot.style.height = bh + "px";
      spot.style.transform = "translate3d(" + (center.x - bw / 2) + "px," + (center.y - bh / 2) + "px,0)";
    }
  };
}
