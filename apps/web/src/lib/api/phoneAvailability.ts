import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { authKeys, useMe, type AuthUser } from "./auth";
import { availabilityOptions } from "@/communications/Availability";

function allowed(user?: AuthUser) {
  return !!user && ["director", "creator", "admin"].includes(user.role);
}
function options(userId: number, id: number) {
  return availabilityOptions({ post: api.post, user: userId }, id);
}
export function checkSavedPhones(id: number) {
  const user = queryClient.getQueryData<AuthUser>(authKeys.me);
  if (user && allowed(user)) {
    const opts = options(user.id, id);
    void queryClient
      .cancelQueries({ queryKey: opts.queryKey })
      .then(() => queryClient.prefetchQuery(opts));
  }
}
export function usePhoneAvailability(
  id: number,
  phone?: string | null,
  extra?: string | null,
) {
  const { data: user } = useMe();
  const enabled = allowed(user) && id > 0 && !!(phone || extra);
  const check = useQuery({
    ...options(user?.id ?? 0, id),
    enabled,
    refetchOnMount: "always",
  });
  const previous = useRef({ id, phone, extra });
  useEffect(() => {
    const before = previous.current;
    previous.current = { id, phone, extra };
    if (
      enabled &&
      before.id === id &&
      (before.phone !== phone || before.extra !== extra)
    )
      void check.refetch({ cancelRefetch: false });
  }, [enabled, id, phone, extra, check.refetch]);
  return { ...check, enabled };
}
