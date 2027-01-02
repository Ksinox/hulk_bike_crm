import { useLayoutEffect, useRef } from "react";
import { ChevronRight, Search } from "lucide-react";
import { PART_MODELS, fitsModel } from "../service/partModels";
import { matchWords, suggestKey } from "@/components/SuggestInput";
import { priceZones, splitPriceGroup, type ApiPriceGroup, type ApiPriceItem } from "@/lib/api/price-list";

export type RateKind = "work" | "part";
export type Rate = Pick<ApiPriceItem, "id" | "name" | "priceA">;
export type RateFilter = { query: string; zone: string | null; model?: string | null };

type Props = {
  service: boolean;
  kind: RateKind;
  groups: ApiPriceGroup[];
  filter: RateFilter;
  filterBy: (filter: RateFilter) => void;
  switchTo: (kind: RateKind) => void;
  onPick: (item: Rate, button: HTMLButtonElement) => void;
  loading: boolean;
  error: boolean;
  retry: () => void;
  returning: boolean;
};

export function StockPriceList({ service, kind, groups, filter, filterBy, switchTo, onPick, loading, error, retry, returning }: Props) {
  const part = kind === "part";
  const models = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const query = suggestKey(filter.query);
  const zones = priceZones(groups);
  const sections = groups.map(group => {
    const { zone, sub } = splitPriceGroup(group.name);
    const items = !query && filter.zone && zone !== filter.zone ? [] :
      group.items.filter(item => item.priceA != null && (!part || fitsModel(item.name, filter.model ?? null)) && (!query ||
        matchWords([item.name, item.code, group.name].filter(Boolean).join(" "), query)));
    return { id: group.id, zone, sub, items };
  }).filter(section => section.items.length);
  const unique = sections.length === 1 && sections[0].items.length === 1;
  function resetTop() {
    const body = input.current?.closest(".hb-panel-body");
    if (body) body.scrollTop = 0;
  }
  useLayoutEffect(() => {
    if (!returning && matchMedia("(pointer:fine)").matches) input.current?.focus({ preventScroll: true });
  }, [kind]);

  useLayoutEffect(() => {
    const bar = models.current;
    const active = bar?.querySelector<HTMLButtonElement>('[aria-pressed=true]');
    if (active && bar) bar.scrollLeft = active.offsetLeft + (active.offsetWidth - bar.clientWidth) / 2;
  }, [kind, filter.model]);

  return <>
    <div className="hb-price-head">
      {service && <div className="hb-tabs" data-parts={part} role="group" aria-label="Вид позиции">
        {(["work", "part"] as const).map(type => <button key={type} type="button" aria-pressed={kind === type}
          onClick={() => { resetTop(); switchTo(type); }}>{type === "work" ? "Работы" : "Запчасти"}</button>)}
      </div>}
      <label className="hb-search">
        <Search size={18}/>
        <input ref={input} type="search" aria-label={part ? "Поиск запчасти" : "Поиск работы"} enterKeyHint="search"
          placeholder={part ? "Запчасть, код или раздел" : "Работа или раздел прайса"}
          value={filter.query} onChange={e => { resetTop(); filterBy({ ...filter, query: e.target.value }); }}
          onKeyDown={e => {
            if (e.key !== "ArrowDown" && e.key !== "Enter" || e.nativeEvent.isComposing || loading || error) return;
            e.preventDefault();
            const row = input.current?.closest(".hb-panel-body")?.querySelector<HTMLButtonElement>(".hb-price-list button");
            if (e.key === "Enter" && unique && !e.repeat) row?.click();
            else row?.focus();
          }}/>
      </label>
      {part && <div ref={models} className="hb-price-sections hb-models" role="group" aria-label="Модель техники">
        {[{ id: null, label: "Все модели" }, ...PART_MODELS].map(model =>
          <button type="button" key={model.id ?? ""} aria-pressed={model.id === filter.model}
            onClick={() => { resetTop(); filterBy({ ...filter, model: model.id }); }}>{model.label}</button>)}
      </div>}
      {zones.length > 1 && !query && <div className="hb-price-sections" role="group" aria-label="Раздел прайса">
        {[null, ...zones].map(zone => <button key={zone ?? ""} type="button" aria-pressed={filter.zone === zone}
          onClick={e => {
            resetTop();
            const bar = e.currentTarget.parentElement;
            if (bar) bar.scrollLeft = e.currentTarget.offsetLeft + (e.currentTarget.offsetWidth - bar.clientWidth) / 2;
            filterBy({ ...filter, zone });
          }}>{zone ?? "Все"}</button>)}
      </div>}
    </div>
    <div key={kind} className="hb-price-list" aria-busy={loading}>
      {error ? <p role="alert">Не удалось загрузить прайс. <button type="button" className="hb-default"
        onClick={retry}>Повторить</button></p> : loading ? <p role="status">Загружаем прайс…</p> :
        !sections.length ? <p role="status">{part && filter.model ? <>
          Для этой модели совпадений нет. <button className="hb-default" type="button"
            onClick={() => { resetTop(); filterBy({ ...filter, model: null }); }}>Показать все модели</button>
        </> : query ? "Совпадений нет. Измените запрос." :
          part ? "Запчастей с ценой пока нет." : "Работ с ценой пока нет."}</p> :
        sections.map(({ id, zone, sub, items }, index) => <div key={id} className="hb-price-group">
          {zone && zone !== sections[index - 1]?.zone && <h3>{zone}</h3>}
          <h4>{sub}</h4>
          {items.map(item => <button className="hb-request" type="button" data-row={item.id} key={item.id}
            onClick={e => onPick(item, e.currentTarget)}>
            <span><b>{item.name}</b>{part && item.code && <small>{item.code}</small>}</span>
            <strong>{item.priceA!.toLocaleString("ru-RU")} ₽</strong><ChevronRight size={17}/>
          </button>)}
        </div>)}
    </div>
  </>;
}
