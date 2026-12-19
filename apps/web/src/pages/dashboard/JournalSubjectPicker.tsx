import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bike, ChevronRight, Search, UserRound, X } from "lucide-react";
import { useApiClients } from "@/lib/api/clients";
import { useApiRentals, useApiRentalsArchived } from "@/lib/api/rentals";
import {
  journalMatches,
  journalNumber,
  type JournalSubject,
} from "./journalSearch";
import { journalDay } from "./journalModel";
import { matchDeals, type DealInfo } from "./dealJournalModel";

type PickerProps = {
  section?: "sales" | "buyout";
  deals?: DealInfo[];
  choose: (value: JournalSubject) => void;
  close: () => void;
};
export function SubjectPicker(props: PickerProps) {
  return props.section ? <Picker {...props}/> : <RentalPicker {...props}/>;
}
function RentalPicker(props: PickerProps) {
  const live = useApiRentals();
  const archive = useApiRentalsArchived();
  return <Picker {...props} live={live} archive={archive}/>;
}
function Picker({section,deals,choose,close,live,archive}: PickerProps & {
  live?: ReturnType<typeof useApiRentals>;
  archive?: ReturnType<typeof useApiRentalsArchived>;
}) {
  const [term, setTerm] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const customers = useApiClients();
  const names = useMemo(
    () => new Map(customers.data?.map((c) => [c.id, c.name])),
    [customers.data],
  );
  const { people, contracts, rentalFirst } = useMemo(
    () =>
      journalMatches(term, customers.data ?? [], [
        ...(live?.data ?? []),
        ...(archive?.data ?? []),
      ]),
    [term, customers.data, live?.data, archive?.data],
  );
  const pending = customers.isLoading || live?.isLoading || archive?.isLoading;
  const failed = customers.isError || live?.isError || archive?.isError;

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    input.current?.focus();
    return () => dialog.close();
  }, []);
  const pick = (option: JournalSubject) => {
    close();
    choose(option);
  };
  const clients = people.map((c) => ({
    kind: "client" as const,
    id: c.id,
    label: c.name + " · " + journalNumber(c.id),
    title: c.name,
    hint:
      "Клиент " +
      journalNumber(c.id) +
      (c.phone ? " · ••• " + c.phone.replace(/\D/g, "").slice(-4) : ""),
  }));
  const rentals = contracts.map((r) => {
    const title = "Аренда " + journalNumber(r.id);
    const client = names.get(r.clientId);
    return {
      kind: "rental" as const,
      id: r.id,
      title,
      label: title + (client ? " · " + client : ""),
      hint: [
        client,
        journalDay(r.startAt).split("-").reverse().join("."),
        r.archivedAt && "Архив",
      ]
        .filter(Boolean)
        .join(" · "),
    };
  });
  const dealNumber = /^\s*[№#]?\s*0*([1-9]\d{0,8})\s*$/.exec(term)?.[1];
  const options = section ? matchDeals(section, term, deals ?? [], new Set(people.map(c=>c.id))) : rentals;
  const groups = rentalFirst || (section && dealNumber) ? [options, clients] : [clients, options];
  const prompt = section ? "№ сделки, клиент, модель, VIN" : "Имя, телефон или № аренды";

  return createPortal(
    <dialog
      ref={ref}
      aria-label="Поиск по журналу"
      className="fixed inset-0 m-auto h-[100dvh] max-h-[100dvh] w-full max-w-full overflow-hidden bg-surface p-0 text-ink backdrop:bg-ink/50 sm:h-[580px] sm:max-h-[88dvh] sm:max-w-[540px] sm:rounded-3xl sm:shadow-card-lg"
      onCancel={(e) => {
        e.stopPropagation();
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        const results = Array.from(
          ref.current!.querySelectorAll<HTMLButtonElement>(
            "[data-journal-option]",
          ),
        );
        const pos = results.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const at = pos + (e.key === "ArrowDown" ? 1 : -1);
          if (at < 0) input.current?.focus();
          else results[at]?.focus();
        }
        if (
          e.key === "Enter" &&
          e.target === input.current &&
          !e.nativeEvent.isComposing
        ) {
          e.preventDefault();
          results[0]?.click();
        }
      }}
    >
      <div className="flex h-full flex-col pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between px-5 pt-3">
          <h2 className="font-display text-xl font-extrabold">
            Поиск по журналу
          </h2>
          <button
            type="button"
            aria-label="Закрыть поиск"
            className="grid size-11 place-items-center rounded-full text-muted active:bg-surface-soft"
            onClick={close}
          >
            <X size={21} />
          </button>
        </div>
        <div className="mx-5 mb-2 mt-2 flex h-12 shrink-0 items-center gap-2 rounded-2xl bg-surface-soft px-3 focus-within:ring-2 focus-within:ring-blue-600">
          <Search size={18} className="shrink-0 text-muted" />
          <input
            ref={input}
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={100}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-sm max-[359px]:placeholder:text-xs"
            aria-label={section ? prompt : "Имя, телефон или номер аренды"}
            placeholder={prompt}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          {term && (
            <button
              type="button"
              aria-label="Очистить запрос"
              className="-mr-2 grid size-10 place-items-center text-muted"
              onClick={() => {
                setTerm("");
                input.current?.focus();
              }}
            >
              <X size={17} />
            </button>
          )}
        </div>
        <div
          key={term}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(24px,env(safe-area-inset-bottom))]"
        >
          {!term.trim() ? (
            <p className="mt-3 text-sm text-muted">
              {section ? "Можно ввести часть VIN, модель, фамилию или от четырёх цифр телефона." :
                "Ищем и в архиве. Введите фамилию, от четырёх цифр телефона или номер аренды, например №0063."}
            </p>
          ) : (
            groups.map(
              (group) =>
                group.length > 0 && (
                  <section key={group[0].kind} className="mt-4">
                    <h3 className="mb-1 text-[13px] font-semibold text-muted">
                      {group[0].kind === "client" ? "Клиенты" : section ? "Сделки" : "Аренды"} ·{" "}
                      {group.length}
                    </h3>
                    {group.map((option) => (
                      <SubjectOption key={option.id} option={option} pick={pick} />
                    ))}
                  </section>
                ),
            )
          )}
          {failed ? (
            <button
              type="button"
              className="mt-3 min-h-12 text-sm font-semibold text-blue-700"
              onClick={() => {
                for (const q of [customers, live, archive])
                  if (q?.isError) void q.refetch();
              }}
            >
              Не все данные загрузились. Повторить
            </button>
          ) : (
            term.trim() &&
            !people.length &&
            !options.length && (
              <p role="status" className="mt-6 text-center text-sm text-muted">
                {pending ? "Ищем…" : "Совпадений нет"}
              </p>
            )
          )}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

export function SubjectOption({option, pick}: {
  option: JournalSubject & {title: string; hint: string};
  pick: (value: JournalSubject) => void;
}) {
  return (
    <button
      type="button"
      data-journal-option={option.kind + "-" + option.id}
      className="flex w-full items-center gap-3 rounded-xl px-2 [overflow-wrap:anywhere] border-b border-border py-3 text-left hover:bg-surface-soft focus-visible:bg-blue-50 active:bg-blue-50"
      onClick={() =>
        pick({
          kind: option.kind,
          id: option.id,
          label: option.label,
        })
      }
    >
      {option.kind === "client" ? (
        <UserRound
          size={20}
          className="shrink-0 text-blue-700"
        />
      ) : (
        <Bike size={21} className="shrink-0 text-blue-700" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">
          {option.title}
        </span>
        <span className="mt-0.5 block text-[13px] text-muted">
          {option.hint}
        </span>
      </span>
      <ChevronRight
        className="shrink-0 text-muted-2"
        size={17}
      />
    </button>
  );
}
