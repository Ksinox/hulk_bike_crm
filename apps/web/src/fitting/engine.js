import { palette } from "./art.js";
import { createViewer } from "./viewer.js";
import { titles, wraps, design, preview, complete } from "./wrap.js";
import { catalog, ids, slots, sticker } from "./stickers.js";
import { defaults, coded } from "./rental.js";
import { panel, makePrint } from "./print.js";

export { palette, titles, wraps, slots, ids, createViewer, makePrint, coded };
export const label = (id, n) => design(n, id).name;
const hex = /^#[0-9a-f]{6}$/i;
// В макеты CRM попадают только ключи штатных рисунков и параметры размещения.
export function clean(raw) {
  const cfg = raw?.config ?? raw;
  if (
    !cfg ||
    !cfg.art ||
    typeof cfg.art !== "object" ||
    !hex.test(cfg.paint) ||
    !/^\d{1,4}$/.test(cfg.number)
  )
    throw Error("Нужен проект Jog с номером от одной до четырёх цифр");
  if ((cfg.phone && cfg.phone !== defaults.phone) || cfg.url)
    throw Error(
      "В CRM доступны только штатные контакты аренды. Верните их в студии перед переносом.",
    );
  const read = (data) => {
    const result = {};
    for (const [id, v] of Object.entries(data ?? {})) {
      if (v?.empty) continue;
      if (!ids.includes(id) || v?.img || v?.data || v?.palette || !v)
        throw Error(
          "Проект содержит сторонние изображения. Для CRM выберите готовые варианты.",
        );
      const layer =
        Number.isInteger(v.wrap) && wraps.includes(v.wrap)
          ? { wrap: v.wrap }
          : Object.hasOwn(catalog, v.key)
            ? { key: v.key }
            : null;
      if (!layer) throw Error("Неизвестный вариант оклейки");
      for (const [k, min, max] of [
        ["size", 5, 300],
        ["x", -100, 100],
        ["y", -100, 100],
        ["angle", -180, 180],
      ]) {
        const value = v[k] ?? (k === "size" ? 100 : 0);
        if (!Number.isFinite(value) || value < min || value > max)
          throw Error("Проверьте положение рисунка");
        layer[k] = value;
      }
      result[id] = layer;
    }
    return result;
  };
  return {
    paint: cfg.paint,
    accent: hex.test(cfg.accent) ? cfg.accent : "#a1ec06",
    number: String(cfg.number),
    art: read(cfg.art),
    under: read(cfg.under),
  };
}
export const preset = (n, paint = "#f7f8fa") =>
  clean({ paint, number: "47", art: complete(n) });
export function hydrate(config) {
  const layers = (map) =>
    Object.fromEntries(
      Object.entries(map).map(([id, v]) => [
        id,
        { ...(v.key ? sticker(v.key) : design(v.wrap, id)), ...v },
      ]),
    );
  return {
    ...defaults,
    ...config,
    style: 9,
    under: layers(config.under),
    art: layers(config.art),
  };
}
const samples = new Map();
export function swatch(id, n, paint) {
  const key = id + ":" + n + ":" + paint;
  if (!samples.has(key)) {
    const c = document.createElement("canvas");
    c.width = id.startsWith("Stripe") ? 125 : 320;
    c.height = id.startsWith("Stripe") ? 230 : 168;
    preview(c.getContext("2d"), id, design(n, id), paint);
    if (samples.size > 250) samples.clear();
    samples.set(key, c.toDataURL());
  }
  return samples.get(key);
}
export function sheets(v, config) {
  const surfaces = v.surfaces(hydrate(config), false);
  const active = new Set(
    Object.keys({ ...config.under, ...config.art }).map((k) => slots[k].part),
  );
  return [...active].map((id) => {
    const { w, h, image } = panel(id, surfaces[id], 780);
    return {
      id,
      title: id === "Nose" ? "Передний щиток" : slots[id].name,
      w: Math.round(w),
      h: Math.round(h),
      src: image.toDataURL("image/png"),
    };
  });
}
