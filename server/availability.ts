import type { Engine } from "./engine.js";
import type { Channel } from "./provider.js";

export function normalizePhone(value: string | null | undefined) {
  if (!value || !/^[+]?[0-9 ()-]+$/.test(value.trim())) return null;
  let digits = value.replace(/[^0-9]/g, "");
  if (!value.trim().startsWith("+")) {
    if (digits.length === 11 && digits.startsWith("8"))
      digits = "7" + digits.slice(1);
    else if (digits.length === 10) digits = "7" + digits;
  }
  if (
    !/^[1-9][0-9]{7,14}$/.test(digits) ||
    (digits.startsWith("7") && digits.length !== 11)
  )
    return null;
  return "+" + digits;
}

export type LookupAccount = {
  provider: Exclude<Channel, "avito">;
  slot: string;
  remote: string;
  capabilities: { phoneLookup?: boolean };
};
const services = ["max", "telegram", "whatsapp"] as const;
export async function availability(
  engine: Engine,
  accounts: LookupAccount[],
  values: (string | null | undefined)[],
) {
  const phones = [...new Set(values.filter((v): v is string => !!v))];
  const checks = new Map<
    string,
    Promise<{ provider: string; status: string; test?: boolean }[]>
  >();
  return Promise.all(
    phones.map(async (raw) => {
      const phone = normalizePhone(raw);
      if (!phone) return { raw, invalid: true };
      if (!checks.has(phone))
        checks.set(
          phone,
          Promise.all(
            services.map(async (provider) => {
              const candidates = accounts.filter(
                (a) => a.provider === provider,
              );
              const configured = candidates.map((a) => ({
                a,
                slot: engine.options.slots.find(
                  (s) =>
                    s.org === engine.options.org &&
                    s.key === a.slot &&
                    s.provider === provider,
                ),
              }));
              // Не смешиваем ответы стенда и настоящих аккаунтов.
              const test =
                configured.length > 0 && configured.every((x) => x.slot?.test);
              const group = configured.filter((x) => !!x.slot?.test === test);
              const active = group.flatMap(({ a, slot }) =>
                slot?.allowPhoneLookup && a.capabilities.phoneLookup
                  ? [{ a, slot }]
                  : [],
              );
              if (!active.length) return { provider, status: "unsupported" };
              const api = engine.provider(provider);
              const results = await Promise.all(
                active.map(async ({ a, slot }) => {
                  try {
                    return (
                      (await api.lookup?.(slot, a.remote, phone)) ?? "unknown"
                    );
                  } catch {
                    return "error";
                  }
                }),
              );
              const status = results.includes("available")
                ? "available"
                : results.every((r) => r === "unavailable") &&
                    results.length === group.length
                  ? "unavailable"
                  : results.includes("error")
                    ? "error"
                    : "unknown";
              return { provider, status, test };
            }),
          ),
        );
      return { raw, channels: await checks.get(phone) };
    }),
  );
}
