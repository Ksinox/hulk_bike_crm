import { SectionLoader } from "@/components/SectionLoader";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Check } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { applicationApi, type RentalContacts } from "@/public/applicationApi";

const queryKey = ["rental-contacts"] as const;
const validation = {
  chatUrl: "Укажите полную ссылку-приглашение, начинающуюся с https://",
  phone: "Проверьте номер телефона и код страны.",
  message: "Добавьте подсказку к номеру, до 400 символов.",
};

export function RentalContactSettings() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<RentalContacts>();
  const cache = useQueryClient();
  const { data, isError, refetch } = useQuery({
    queryKey, queryFn: applicationApi.rentalContacts, enabled: open, retry: 1,
  });
  const save = useMutation({
    mutationFn: (next: RentalContacts) => api.put<RentalContacts>("/api/app-settings/rental-contacts", next),
    onSuccess: saved => {
      cache.setQueryData(queryKey, saved);
      setDraft(undefined);
    },
  });
  const values = draft ?? data;
  const changed = draft && data && (Object.keys(data) as (keyof RentalContacts)[]).some(k => draft[k] !== data[k]);
  const invalid = save.error instanceof ApiError && save.error.status === 400
    ? (save.error.body as { field?: keyof RentalContacts } | null)?.field
    : undefined;

  function field(key: keyof RentalContacts) {
    return {
      className: "mt-1.5 block min-h-11 w-full rounded-[10px] border border-border bg-white px-3 py-2 text-base font-normal text-ink outline-none focus:border-blue aria-invalid:border-red-500 sm:text-sm",
      name: key, required: true, disabled: save.isPending, value: values?.[key] ?? "",
      "aria-invalid": invalid === key, "aria-describedby": invalid === key ? "contacts-error" : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (values) setDraft({ ...values, [key]: event.target.value });
        save.reset();
      },
    };
  }

  return (
    <details className="group border-y border-border" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-4 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-sm font-bold text-ink">Анкета аренды</span>
          <span className="mt-1 block text-xs text-muted">Общий чат и телефон администратора</span>
        </span>
        <ChevronDown size={18} aria-hidden className="shrink-0 text-muted group-open:rotate-180" />
      </summary>
      {isError ? (
        <div role="alert" className="pb-4 text-sm">
          Не удалось загрузить контакты.{" "}
          <button type="button" className="font-semibold text-blue" onClick={() => void refetch()}>Повторить</button>
        </div>
      ) : !values ? (
        <SectionLoader compact label="Загружаем контакты…"/>
      ) : (
        <form className="space-y-4 pb-4 text-[13px] font-semibold text-ink"
          onSubmit={event => {
            event.preventDefault();
            if (changed && !save.isPending) save.mutate(values);
          }}>
          <label className="block">
            Ссылка на общий чат
            <input {...field("chatUrl")} type="url" maxLength={1000} autoComplete="off" />
          </label>
          <label className="block">
            Телефон администратора
            <input {...field("phone")} type="tel" maxLength={35} autoComplete="off" />
          </label>
          <label className="block">
            Текст под номером
            <textarea {...field("message")} rows={4} maxLength={400} />
          </label>
          {save.isError && <p id="contacts-error" role="alert" className="text-red-ink">
            {invalid ? validation[invalid] : "Не удалось сохранить контакты. Повторите попытку."}
          </p>}
          <button type="submit" disabled={!changed || save.isPending}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 font-bold text-white hover:bg-blue-600 disabled:bg-surface-soft disabled:text-muted-2">
            <Check size={15} aria-hidden />{save.isPending ? "Сохраняем…" : "Сохранить контакты"}
          </button>
          <p role="status" className="text-xs font-normal text-muted">
            {save.isSuccess ? "Контакты сохранены. Обновите открытую анкету, чтобы увидеть изменения."
              : "Эти контакты видны всем, кто открывает анкету аренды."}
          </p>
        </form>
      )}
    </details>
  );
}
