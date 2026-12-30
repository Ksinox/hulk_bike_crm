import { useLayoutEffect, useRef, useState } from "react";
import { X, ZoomIn, ZoomOut } from "lucide-react";
import type { StoryImage } from "@/data/progress";
import "./progressImage.css";

/**
 * Кадры пересъёмок живут под теми же именами файлов, из-за чего браузер
 * показывал старые версии из кэша (заказчик ловил «противоречие»: текст
 * новый — картинка старая). ?v=<билд> заставляет браузер перечитать
 * картинки после каждого деплоя; между деплоями кэш работает как обычно.
 */
export function shotSrc(src: string): string {
  return `${src}?v=${__BUILD_VERSION__}`;
}

export function Lightbox({ img, onClose }: { img: StoryImage; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [width, setWidth] = useState<number>();
  const zoom = width !== undefined;
  const toggleZoom = () => {
    const el = image.current;
    if (el?.naturalWidth) setWidth(zoom ? undefined : Math.max(el.naturalWidth, el.clientWidth * 2));
  };
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useLayoutEffect(() => {
    const el = dialog.current!;
    const trigger = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={dialog} className="progress-image" aria-label="Просмотр снимка"
    onCancel={e => { e.preventDefault(); e.stopPropagation(); onClose(); }}
    onKeyDown={e => e.stopPropagation()}>
    <header>
      <span>{img.label ?? "Снимок экрана"}</span>
      {!failed && <button type="button" aria-label={zoom ? "Вписать в экран" : "Увеличить"}
        onClick={toggleZoom}>{zoom ? <ZoomOut/> : <ZoomIn/>}</button>}
      <button type="button" aria-label="Закрыть снимок" onClick={onClose}><X/></button>
    </header>
    <div className="progress-image-body" tabIndex={0} data-zoom={zoom}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      {failed ? <button type="button" onClick={() => { setFailed(false); retry(n => n + 1); }}>
        Снимок не загрузился. Повторить
      </button> : <img ref={image} style={{width}} alt={img.label ?? "Снимок экрана"} src={shotSrc(img.src) + (attempt ? "&retry=" + attempt : "")}
        onError={() => setFailed(true)} onClick={toggleZoom}/>}
    </div>
  </dialog>;
}
