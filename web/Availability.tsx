import { channels, Source, type Channel, type Host, root } from "./data";
import "./availability.css";
export const messengers = ["max", "telegram", "whatsapp"] as const;
export type Messenger = Exclude<Channel, "avito">;
const statusText = {
  available: "Доступен",
  unavailable: "Недоступен",
  unknown: "Неизвестно",
  unsupported: "Нет проверки",
  error: "Ошибка проверки",
  invalid: "Проверьте номер",
  pending: "Проверяем…",
};
type Status = keyof typeof statusText;
type Result = { provider: Messenger; status: Status; test?: boolean };
export type PhoneReport = {
  checkedAt: number;
  numbers: { raw: string; invalid?: boolean; channels?: Result[] }[];
};
export function availabilityOptions(
  host: Pick<Host, "post" | "user">,
  id: number,
) {
  return {
    queryKey: ["phoneAvailability", host.user, id],
    queryFn: () =>
      host.post<PhoneReport>(root + "clients/" + id + "/availability", {}),
    refetchInterval: false as const,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 0,
    gcTime: 60_000,
  };
}
function comparable(raw: string) {
  const digits = raw.replace(/[ ()+-]/g, "");
  return !raw.startsWith("+") && /^8[0-9]{10}$/.test(digits)
    ? "7" + digits.slice(1)
    : digits;
}
export function lookupResult(
  report: PhoneReport | undefined,
  phone: string,
  pending: boolean,
  error: boolean,
) {
  const row = report?.numbers.find(
    (n) => comparable(n.raw) === comparable(phone),
  );
  const fallback: Status = pending
    ? "pending"
    : error
      ? "error"
      : row?.invalid
        ? "invalid"
        : "unknown";
  return messengers.map((provider) => {
    const result =
      !pending && !error
        ? row?.channels?.find((c) => c.provider === provider)
        : undefined;
    const status = result?.status ?? fallback;
    const name = channels[provider];
    return {
      provider,
      name,
      status,
      test: !!result?.test,
      text: statusText[status],
    };
  });
}
export type PhoneStatuses = ReturnType<typeof lookupResult>;
export function ChannelActions({
  states,
  onSelect,
}: {
  states: PhoneStatuses;
  onSelect: (provider: Messenger) => void;
}) {
  return (
    <>
      {states.map(({ provider, name, status, text }) => (
        <button
          type="button"
          key={provider}
          disabled={status === "invalid" || status === "unavailable"}
          onClick={() => onSelect(provider)}
        >
          <span aria-hidden="true">
            <Source provider={provider} />
          </span>
          <span>{name}</span>
          <small data-status={status}>{text}</small>
        </button>
      ))}
    </>
  );
}

export function ChannelMarks({ states }: { states: PhoneStatuses }) {
  return (
    <span className="im-phone-marks">
      {states.map(({ provider, name, status, text, test }) => (
        <span
          key={provider}
          data-status={status}
          title={name + " · " + text + (test ? " (тест)" : "")}
        >
          <Source provider={provider} />
          <b aria-hidden>
            {status === "available"
              ? "✓"
              : status === "unavailable"
                ? "−"
                : status === "error"
                  ? "!"
                  : status === "pending"
                    ? "…"
                    : "?"}
          </b>
        </span>
      ))}
    </span>
  );
}
