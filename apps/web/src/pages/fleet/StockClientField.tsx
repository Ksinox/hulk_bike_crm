import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronRight, Search } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { initialsOf } from "@/lib/mock/clients";
import { StockPanel } from "./StockPanel";

export type StockClient = { id: number; name: string; phone: string };
type Result = { clients: StockClient[]; hasMore: boolean };

function Customer({ client }: { client: StockClient }) {
  return <>
    <span className="hb-client-avatar" aria-hidden="true">{initialsOf(client.name.trim().replace(/\s+/g, " "))}</span>
    <span><b>{client.name}</b>{client.phone && <small>{client.phone}</small>}</span>
  </>;
}

type Props = {
  value?: StockClient;
  onPick: (client: StockClient) => void;
};

export function StockClientField({ value, onPick }: Props) {
  const me = useMe().data;
  const [origin, show] = useState<DOMRect>();
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [submitted, submit] = useState<string>();
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const top = useRef(0);
  const term = input.trim();
  const result = useQuery({
    queryKey: ["stock-client-list", me?.id, me?.role, query],
    enabled: !!origin,
    queryFn: () => api.get<Result>("/api/service-orders/clients?q=" + encodeURIComponent(query)),
    retry: false,
  });
  const loading = query !== term || result.isPending;
  const rows = result.data?.clients ?? [];
  const close = () => { show(undefined); submit(undefined); };
  function choose(client: StockClient) {
    onPick(client);
    close();
  }
  useEffect(() => {
    if (!origin || term === query) return;
    const timer = window.setTimeout(() => setQuery(term), 180);
    return () => window.clearTimeout(timer);
  }, [term, query, origin]);
  useEffect(() => {
    if (!origin) return;
    const body = list.current?.closest(".hb-panel-body");
    if (body) body.scrollTop = top.current;
    if (matchMedia("(pointer:fine)").matches) search.current?.focus({ preventScroll: true });
    return () => { if (body) top.current = body.scrollTop; };
  }, [origin]);
  useEffect(() => {
    if (!origin || submitted !== query || loading || result.isFetching) return;
    submit(undefined);
    if (!result.isError && rows.length === 1 && !result.data?.hasMore) choose(rows[0]);
    else if (rows.length > 1) list.current?.querySelector("button")?.focus();
  }, [origin, submitted, query, loading, result.isFetching, result.isError, result.data]);

  return <div className="hb-client-field">
    <span>Клиент</span>
    <button type="button" className="hb-client" aria-haspopup="dialog"
      onClick={e => show(e.currentTarget.getBoundingClientRect())}>
      {value ? <Customer client={value}/> : <><Search size={18}/><span>Выберите клиента</span></>}
      <ChevronRight size={17}/>
    </button>
    {origin && <StockPanel title="Выбор клиента" back={close} close={close} origin={origin}>
      <label className="hb-search hb-sticky">
        <Search size={18}/>
        <input ref={search} type="search" aria-label="Поиск клиента" placeholder="Имя или телефон"
          enterKeyHint="search" maxLength={120} value={input} onChange={e => {
            submit(undefined);
            setInput(e.target.value);
            top.current = 0;
            const body = list.current?.closest(".hb-panel-body");
            if (body) body.scrollTop = 0;
          }} onKeyDown={e => {
            if (e.key === "Escape" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              close();
            } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!e.repeat) { setQuery(term); submit(term); }
            } else if (e.key === "ArrowDown" && !loading) {
              e.preventDefault();
              list.current?.querySelector("button")?.focus();
            }
          }}/>
      </label>
      <div className="hb-client-results" ref={list} aria-busy={loading}>
        {loading ? <p role="status">Ищем клиентов…</p> : result.isError ?
          <p role="alert">Не удалось загрузить клиентов. <button type="button" className="hb-default"
            onClick={() => result.refetch()}>Повторить</button></p> : !rows.length ?
          <p role="status">Клиент не найден. Проверьте имя или номер телефона.</p> : <>
          {result.data?.hasMore && <p role="status">Показаны первые {rows.length} клиентов. Уточните имя или телефон.</p>}
          {rows.map(c => <button key={c.id} type="button" className="hb-client" aria-pressed={value?.id === c.id}
            onClick={() => choose(c)} onKeyDown={e => {
              if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
              e.preventDefault();
              const target = e.key === "ArrowDown" ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
              if (target instanceof HTMLButtonElement) target.focus();
              else if (e.key === "ArrowUp") search.current?.focus();
            }}>
            <Customer client={c}/>
            {value?.id === c.id ? <Check size={18}/> : <ChevronRight size={17}/>}
          </button>)}
        </>}
      </div>
    </StockPanel>}
  </div>;
}
