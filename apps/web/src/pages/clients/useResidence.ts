import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { clientsKeys } from "@/lib/api/clients";

export type Residence = {
  id: number;
  name: string;
  address: string | null;
  registration: string | null;
  applicationId: number | null;
  recordedAt: string | null;
};

export function useResidenceAccess() {
  const role = useMe().data?.role;
  return role === "admin" || role === "creator" || role === "director";
}

export function useMissingResidences() {
  const enabled = useResidenceAccess();
  return useQuery({
    queryKey: [...clientsKeys.all, "missing-residences"],
    queryFn: () => api.get<{ items: {id: number; name: string}[] }>("/api/clients/missing-residences").then(r => r.items),
    enabled,
    staleTime: 30_000,
    refetchInterval: 90_000,
    retry: 1,
  });
}

export function useResidence(id?: number) {
  const allowed = useResidenceAccess();
  return useQuery({
    queryKey: [...clientsKeys.all, "residence", id],
    queryFn: () => api.get<Residence>("/api/clients/" + id + "/residence"),
    enabled: allowed && !!id,
    staleTime: 0,
    retry: 1,
  });
}

export function residenceSource(data?: Residence) {
  if (!data?.address) return "";
  const from = data.applicationId ? "Заявка №" + data.applicationId : "Уточнено в CRM";
  return from + (data.recordedAt ? " · " + new Date(data.recordedAt).toLocaleDateString("ru-RU") : "");
}
