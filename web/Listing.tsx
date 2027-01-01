import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  MapPin,
  X,
} from "lucide-react";
import { type Host, type Thread, Notice, prefix, root } from "./data";
export function Listing({
  host: h,
  t,
  active,
  close,
}: {
  host: Host;
  t: Thread;
  active: boolean;
  close: () => void;
}) {
  const [index, set] = useState(0);
  const gallery = useRef<HTMLDivElement>(null);
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: [...prefix(h), "listing", t.id],
    enabled: active,
    staleTime: 60000,
    retry: false,
    queryFn: () =>
      h.get<{ photos: string[]; description: string; location?: string }>(
        root + "threads/" + t.id + "/listing",
      ),
  });
  const photos = data?.photos ?? (t.item.photo ? [t.item.photo] : []);
  const jump = (n: number) => {
    const el = gallery.current;
    if (el)
      el.scrollTo({
        left: el.clientWidth * n,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  };
  return (
    <aside className="im-listing" aria-label="Объявление">
      <header>
        <h2>Объявление</h2>
        <button aria-label="Закрыть объявление" onClick={close}>
          <X />
        </button>
      </header>
      <div className="im-scroll">
        {photos.length > 0 && (
          <div className="im-gallery">
            <div
              ref={gallery}
              tabIndex={0}
              role="group"
              aria-label="Фото объявления"
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  jump(index + (e.key === "ArrowRight" ? 1 : -1));
                }
              }}
              onScroll={(e) => {
                const el = e.currentTarget;
                set(Math.round(el.scrollLeft / el.clientWidth));
              }}
            >
              {photos.map((src, i) => (
                <img
                  key={src}
                  src={src}
                  alt={"Фото " + (i + 1)}
                  referrerPolicy="no-referrer"
                  loading={i ? "lazy" : "eager"}
                />
              ))}
            </div>
            {photos.length > 1 && (
              <>
                <span aria-live="polite">
                  {index + 1} / {photos.length}
                </span>
                <button
                  aria-label="Предыдущее фото"
                  disabled={!index}
                  onClick={() => jump(index - 1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  aria-label="Следующее фото"
                  disabled={index >= photos.length - 1}
                  onClick={() => jump(index + 1)}
                >
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
        )}
        <div className="im-description">
          <h3>{t.item.title || "Объявление недоступно"}</h3>
          <b>{t.item.price}</b>
          {data?.location && (
            <p>
              <MapPin />
              {data.location}
            </p>
          )}
          {isFetching && !data && <p>Загружаем объявление…</p>}
          {error && <Notice error={error} retry={() => void refetch()} />}
          {data && (
            <article>{data.description || "Описание не указано"}</article>
          )}
          {t.item.url && (
            <a href={t.item.url} target="_blank" rel="noreferrer">
              Открыть на Авито <ArrowUpRight />
            </a>
          )}
        </div>
      </div>
    </aside>
  );
}
