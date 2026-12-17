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

export function SubjectPicker({
  choose,
  close,
}: {
  choose: (value: JournalSubject) => void;
  close: () => void;
}) {
  const [term, setTerm] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const customers = useApiClients();
  const live = useApiRentals();
  const archive = useApiRentalsArchived();
  const names = useMemo(
    () => new Map(customers.data?.map((c) => [c.id, c.name])),
    [customers.data],
  );
  const { people, contracts, rentalFirst } = useMemo(
    () =>
      journalMatches(term, customers.data ?? [], [
        ...(live.data ?? []),
        ...(archive.data ?? []),
      ]),
    [term, customers.data, live.data, archive.data],
  );
  const pending = customers.isLoading || live.isLoading || archive.isLoading;
  const failed = customers.isError || live.isError || archive.isError;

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
  const groups = rentalFirst ? [rentals, clients] : [clients, rentals];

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
            aria-label="Имя, телефон или номер аренды"
            placeholder="Имя, телефон или № аренды"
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
              Ищем и в архиве. Введите фамилию, от четырёх цифр телефона или
              номер аренды, например №0063.
            </p>
          ) : (
            groups.map(
              (group) =>
                group.length > 0 && (
                  <section key={group[0].kind} className="mt-4">
                    <h3 className="mb-1 text-[13px] font-semibold text-muted">
                      {group[0].kind === "client" ? "Клиенты" : "Аренды"} ·{" "}
                      {group.length}
                    </h3>
                    {group.map((option) => (
                      <button
                        type="button"
                        key={option.id}
                        data-journal-option={option.kind + "-" + option.id}
                        className="flex w-full items-center gap-3 border-b border-border py-3 text-left hover:bg-surface-soft focus-visible:bg-blue-50 active:bg-blue-50"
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
                  if (q.isError) void q.refetch();
              }}
            >
              Не все данные загрузились. Повторить
            </button>
          ) : (
            term.trim() &&
            !people.length &&
            !contracts.length && (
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
