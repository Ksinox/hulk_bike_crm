import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
export type Rules = {
  notify: boolean;
  members: number[];
  assignee: number | null;
  autoClient: boolean;
  autoDeal: boolean;
  autoTask: boolean;
  pipeline: string;
};
export type Account = {
  id: string;
  name: string;
  alias: string;
  avatar: string | null;
  settings: Rules;
  enabled: boolean;
  error?: string;
  synced?: string;
  test: boolean;
  slot: string;
  unread: number;
  capabilities: { text: boolean; images: boolean; receipts: boolean };
};
export type Summary = {
  manage: boolean;
  accounts: Account[];
  slots: { label: string; key: string; test: boolean }[];
  people: { id: number; name: string; manage: boolean }[];
};
export type Thread = {
  id: string;
  name: string;
  avatar?: string;
  account: string;
  preview: string;
  updated: string;
  unread: number;
  assignee: number | null;
  tags: string;
  stage: string;
  starred: boolean;
  archived: boolean;
  item: {
    firstContact?: boolean;
    title?: string;
    price?: string;
    url?: string;
    photo?: string;
  };
  client_id?: number;
  deal_id?: number;
  rental_id?: number;
  complete: boolean;
};
export type Message = {
  id: number;
  author?: number;
  kind: "in" | "out" | "note";
  state: string;
  stamp: string;
  body: string;
  picture?: string;
  failure?: string;
  unread: boolean;
  nonce?: string;
};
type Client = { id: number; name: string; phone: string };
export type Detail = {
  thread: Thread;
  messages: Message[];
  log: { actor: number; action: string; at: string }[];
  context: {
    client?: Client;
    clients?: Client[];
    tasks?: { title: string; done: boolean; due_at: string }[];
    deals?: { id: number; status: string }[];
    rentals?: { id: number; status: string }[];
  };
};
export type Host = {
  user: number;
  enabled: boolean;
  base: string;
  get: <T>(path: string) => Promise<T>;
  post: <T>(path: string, data: unknown) => Promise<T>;
  open: (kind: "client" | "deal" | "rental", id: number) => void;
};
export const root = "/api/messages/";
export const label = (a: Account) => a.alias || a.name;
export const clock = (s: string) =>
  new Date(Number(s)).toLocaleTimeString("ru", {
    hour: "2-digit",
    minute: "2-digit",
  });
export const date = (s: string) =>
  new Date(Number(s)).toLocaleDateString("ru", {
    day: "numeric",
    month: "short",
    year:
      new Date(+s).getFullYear() === new Date().getFullYear()
        ? undefined
        : "numeric",
  });
export const person = (data: Summary, id?: number | null) =>
  data.people.find((p) => p.id === id)?.name;
export const prefix = (h: Host) => ["inbox", h.base, h.user];
export function useSummary(h: Host) {
  return useQuery({
    queryKey: [...prefix(h), "summary"],
    queryFn: () => h.get<Summary>(root + "summary"),
    enabled: h.enabled,
    staleTime: 15000,
    retry: false,
    refetchInterval: 60000,
  });
}
export function useAction(h: Host) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      h.post<{ revoked?: boolean }>(root + path, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: prefix(h) });
    },
  });
}
export function Live({ host: h }: { host: Host }) {
  const qc = useQueryClient();
  const { data } = useSummary(h);
  const connected = !!data?.accounts.length;
  useEffect(() => {
    if (!connected || !h.enabled) return;
    const stream = new EventSource(h.base + root + "events", {
      withCredentials: true,
    });
    let timer: number;
    const update = () => {
      clearTimeout(timer);
      timer = window.setTimeout(
        () => void qc.invalidateQueries({ queryKey: prefix(h) }),
        100,
      );
    };
    stream.onmessage = update;
    stream.onopen = update;
    window.addEventListener("online", update);
    return () => {
      stream.close();
      clearTimeout(timer);
      window.removeEventListener("online", update);
    };
  }, [connected, h.base, h.enabled, h.user, qc]);
  return null;
}
export function useDelay(text: string) {
  const [value, set] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => set(text), 180);
    return () => clearTimeout(timer);
  }, [text]);
  return value;
}
export function Avatar({ name, url }: { name: string; url?: string | null }) {
  return (
    <span className="im-avatar" data-tone={name.charCodeAt(0) % 4} aria-hidden>
      {name
        .split(" ")
        .slice(0, 2)
        .map((p) => p[0])
        .join("")}
      {url && (
        <img
          loading="lazy"
          referrerPolicy="no-referrer"
          alt=""
          src={url}
          onError={(e) => (e.currentTarget.hidden = true)}
        />
      )}
    </span>
  );
}
export function Notice({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div className="im-error" role="alert">
      {error.message === "Failed to fetch"
        ? "Нет связи с сервером"
        : error.message}
      {retry && <button onClick={retry}>Повторить</button>}
    </div>
  );
}

export function Source() {
  return (
    <svg className="im-logo" viewBox="0 0 24 24" role="img" aria-label="Авито">
      <circle cx="7" cy="16.8" r="6.4" fill="#04b0ff" />
      <circle cx="17.5" cy="6.6" r="5.9" fill="#97cf26" />
      <circle cx="18.2" cy="17.3" r="4" fill="#ff4053" />
      <circle cx="6.8" cy="5.6" r="3.35" fill="#965aee" />
    </svg>
  );
}
export function fresh(t: Thread) {
  return t.item.firstContact === true && !t.client_id;
}
