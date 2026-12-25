import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";

type Key = string | number;
type Options = {
  /** Область со вкладками, собственная прокрутка, закреплённые вкладки или раздел CRM. */
  mode?: "card" | "sticky-card" | "pane" | "sticky" | "page";
  scope?: Key;
  container?: RefObject<HTMLElement | null>;
};

function scrollParent(anchor: HTMLElement) {
  for (let el = anchor.parentElement; el; el = el.parentElement) {
    if (/^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY)) return el;
  }
  return (document.scrollingElement ?? document.documentElement) as HTMLElement;
}

/** Привязываем прокрутку к конкретной карточке, а не к окну браузера.
 * ref ставится на секцию целиком, для sticky — на панель сразу под вкладками.
 * Для собственного скролла передаём container. Ссылки на содержимое открывают его начало.
 */
export function useTabScroll<T extends Key>(
  value: T, select: (next: T) => void, {mode="page",scope,container}: Options={}
) {
  const anchor = useRef<HTMLElement | null>(null);
  const ref = useCallback((el: HTMLElement | null) => { anchor.current = el }, []);
  const positions = useRef(new Map<T, number>());
  const pending = useRef<{box: HTMLElement; top: number; next: T} | null>(null);

  useLayoutEffect(() => {
    positions.current.clear();
    pending.current = null;
    if ((mode === "card" || mode === "sticky-card" || mode === "page") && anchor.current) anchor.current.style.minHeight = "";
  }, [scope, mode]);

  useLayoutEffect(() => {
    const move = pending.current;
    pending.current = null;
    if (move?.next === value && move.box.isConnected) {
      move.box.scrollTo({top:move.top,behavior:"instant"});
    }
  }, [value]);

  function open(next: T, fromLink=false) {
    if (next === value && !fromLink) return;
    const node = anchor.current;
    const box = container?.current ?? (node && scrollParent(node));
    if (!box) { select(next); return }
    const top = box.scrollTop;
    const viewport = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top;
    const y = node ? node.getBoundingClientRect().top - viewport : 0;
    let target = top;
    if (mode === "sticky-card" && node) {
      // ref на всей карточке с закреплёнными сверху вкладками. Храним
      // смещение внутри раздела, чтобы изменения шапки не сдвигали взнос.
      const pin = top + y;
      positions.current.set(value, Math.max(0, -y));
      if (fromLink || y <= 1) target = pin + (fromLink ? 0 : positions.current.get(next) ?? 0);
      // Даже пустой раздел должен позволить оставить вкладки на прежней высоте.
      node.style.minHeight = top > 0 || fromLink
        ? Math.ceil(Math.max(0, box.clientHeight - (pin - Math.min(target, pin)))) + "px"
        : "";
    } else if (mode === "sticky" && node) {
      const pin = top + y - (node.previousElementSibling?.clientHeight ?? 0);
      positions.current.set(value, Math.max(0, top - pin));
      if (fromLink || top >= pin - 1) target = pin + (fromLink ? 0 : positions.current.get(next) ?? 0);
    } else if (mode === "pane") {
      positions.current.set(value, top);
      target = fromLink ? 0 : positions.current.get(next) ?? 0;
    } else if (node) {
      // У панели внизу планшета своя позиция для каждого раздела.
      // У видимой кнопки сохраняем координаты, даже если новая вкладка короче.
      const current = document.activeElement;
      const outside = current && current !== document.body && !node.contains(current);
      positions.current.set(value, top);
      if (fromLink) target = Math.max(0,top+y);
      else if (mode === "page" && outside) target = positions.current.get(next) ?? 0;
      else if (y < -box.clientHeight) target = Math.max(0,top+y);
      const visible = box.clientHeight - (y + top - target);
      node.style.minHeight = target > 0 && visible > 0 && visible <= box.clientHeight * 2
        ? Math.ceil(visible)+"px" : "";
    }
    if (next === value) box.scrollTo({top:target,behavior:"instant"});
    else {
      pending.current = {box,top:target,next};
      select(next);
    }
  }
  return {ref,open};
}
