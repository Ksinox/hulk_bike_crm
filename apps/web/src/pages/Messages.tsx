import { useQuery } from "@tanstack/react-query";

import { navigate } from "@/app/navigationStore";
import { useMe } from "@/lib/api/auth";
import { api } from "@/lib/api";
import { Inbox } from "@/communications/Inbox";
import {
  Live,
  Source,
  channels,
  root,
  prefix,
  useSummary,
  type Thread,
  type Host,
} from "@/communications/data";
function useHost(): Host {
  const { data: me } = useMe();
  return {
    user: me?.id ?? 0,
    enabled: !!me && ["director", "creator", "admin"].includes(me.role),
    base:
      import.meta.env.VITE_API_URL?.replace(/\/$/, "") ??
      "http://localhost:4000",
    get: api.get,
    post: api.post,
    open: (kind, id) =>
      navigate(
        kind === "client"
          ? { route: "clients", clientId: id }
          : kind === "rental"
            ? { route: "rentals", rentalId: id }
            : { route: "sales", saleDealId: id },
      ),
  };
}
export function Messages() {
  const host = useHost();
  return <Inbox key={host.user} host={host} />;
}
export function MessageEvents() {
  return <Live host={useHost()} />;
}
export function useMessageCount(notifications = false) {
  const { data } = useSummary(useHost());
  return (
    data?.accounts.reduce(
      (n, a) =>
        n + (a.enabled && (!notifications || a.settings.notify) ? a.unread : 0),
      0,
    ) ?? 0
  );
}
export function MessageLinks({
  relation,
  close,
}: {
  relation?: string;
  close?: () => void;
}) {
  const host = useHost();
  const { data } = useSummary(host);
  const q = useQuery({
    queryKey: [...prefix(host), "links", relation],
    enabled: host.enabled && !!data?.accounts.length,
    queryFn: () =>
      api.get<Thread[]>(root + "threads?" + (relation || "filter=unread")),
  });
  return (
    <>
      {q.data
        ?.filter(
          (t) =>
            relation ||
            data?.accounts.some((a) => a.id === t.account && a.settings.notify),
        )
        .map((t) => (
          <button
            type="button"
            className="flex items-center gap-2 py-2 text-sm font-semibold text-blue-700"
            key={t.id}
            onClick={() => {
              close?.();
              sessionStorage.setItem("im:" + host.user + ":id", t.id);
              sessionStorage.setItem("im:" + host.user + ":account", t.account);
              navigate({ route: "messages" });
              window.dispatchEvent(new Event("im-open"));
            }}
          >
            <span className="size-4">
              <Source provider={t.provider} />
            </span>
            {channels[t.provider]} · {t.name}
            {t.unread ? " (" + t.unread + ")" : ""}
          </button>
        ))}
    </>
  );
}
