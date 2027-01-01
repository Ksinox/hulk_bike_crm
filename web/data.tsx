import { useEffect, useState, useId } from "react";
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
export const channels = {
  avito: "Авито",
  max: "MAX",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
};
export type Channel = keyof typeof channels;
export type Account = {
  provider: Channel;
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
  slots: { provider: Channel; label: string; key: string; test: boolean }[];
  people: { id: number; name: string; manage: boolean }[];
};
export type Thread = {
  provider: Channel;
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
          key={url}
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

export function Source({ provider }: { provider: Channel }) {
  const gradient = useId().replace(/:/g, "");
  const props = {
    className: "im-logo",
    viewBox: "0 0 24 24",
    role: "img",
    "aria-label": channels[provider],
  };
  if (provider === "telegram")
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="12" fill="#229ED9" />
        <path
          fill="white"
          d="M5 11.6 18.1 6c.8-.3 1.2.1 1 .95l-2.25 11c-.15.87-.83 1-1.42.6l-4.1-3.1c-.7-.5-.63-.85-.06-1.4l5.15-4.92c.26-.26.05-.46-.22-.28L9.1 13.3c-.43.26-.83.33-1.4.17l-2.72-.88c-.73-.25-.67-.68.02-.99Z"
        />
      </svg>
    );
  if (provider === "max")
    return (
      <svg {...props}>
        <defs>
          <linearGradient id={gradient} x1="0%" y1="100%" x2="95%" y2="0%">
            <stop stopColor="#10bbee" />
            <stop offset=".48" stopColor="#2164ff" />
            <stop offset="1" stopColor="#9227ee" />
          </linearGradient>
        </defs>
        <rect width="24" height="24" rx="8" fill={"url(#" + gradient + ")"} />
        <path
          fill="white"
          fillRule="evenodd"
          d="M3.3 12c0-5.2 3.8-9 8.9-9 5.2 0 9 3.9 9 9a9 9 0 0 1-13.3 7.9c-1.4 1-3.4 1.1-4.3.8-.4-.12-.55-.45-.4-.9.85-2.4.1-5.4.1-7.8Zm4.15.1c0 1.6.26 3.33 1.14 4.65l1.48-.55A4.9 4.9 0 1 0 7.45 12.1Z"
        />
      </svg>
    );
  if (provider === "whatsapp")
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="12" fill="#20be62" />
        <path
          d="M5.2 16.1a8 8 0 1 1 2.85 2.81L4 20Z"
          fill="none"
          stroke="white"
          strokeWidth="1.55"
        />
        <path
          fill="white"
          d="M8.6 7.5h.85c.25 0 .4.16.55.48l.96 2.24c.12.29.05.47-.14.75l-.77.92c-.12.16-.11.31.02.53.77 1.3 1.7 2.04 3.06 2.67.22.1.4.05.53-.11l1.02-1.26c.16-.19.34-.2.56-.1l2.25 1.07c.25.13.26.26.22.53-.12 1.11-.61 1.79-1.76 2.12-1.15.34-2.82-.24-4.42-1.17-1.65-.95-3.29-2.9-4.02-4.42-.78-1.62-.48-3.06.47-3.99.17-.16.37-.26.62-.26Z"
          transform="translate(.45 .3) scale(.93)"
        />
      </svg>
    );

  return (
    <svg {...props}>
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
