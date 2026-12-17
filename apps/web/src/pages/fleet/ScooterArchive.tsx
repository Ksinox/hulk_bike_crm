import { useMemo } from "react";
import { Archive, Bike, RotateCcw, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMe } from "@/lib/api/auth";
import {
  useApiScootersArchived,
  usePurgeScooter,
  useRestoreScooter,
} from "@/lib/api/scooters";
import type { ApiScooter } from "@/lib/api/types";
import { confirmDialog } from "@/lib/toast";
import { ExNumberTag, ScooterName } from "@/components/ScooterName";
import { isTouchPrimary } from "@/lib/useIsMobile";

/** На пальце кнопки строки архива — не мельче 44px. */
const TAP = isTouchPrimary() ? "min-h-[44px]" : "";

export function ScooterArchive() {
  const { data: items = [], isLoading } = useApiScootersArchived();
  const { data: me } = useMe();
  const canManage = me?.role === "director" || me?.role === "creator";

  const archived = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          new Date(b.archivedAt ?? b.createdAt).getTime() -
          new Date(a.archivedAt ?? a.createdAt).getTime(),
      ),
    [items],
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="text-[13px] text-muted">
        {isLoading
          ? <span role="status" aria-label="Загружаем данные" className="inline-block h-3 w-24 rounded bg-border-strong motion-safe:animate-pulse"/>
          : `${items.length} в архиве — хранятся бессрочно. Удалить позицию навсегда может только директор.`}
      </div>

      {archived.length === 0 && !isLoading && (
        <div className="rounded-2xl bg-surface p-8 text-center text-muted shadow-card-sm">
          <Archive size={24} className="mx-auto mb-2" />
          Архив пуст.
        </div>
      )}

      <div className="flex flex-col gap-2">
        {archived.map((s) => (
          <ArchiveRow
            key={s.id}
            scooter={s}
            canManage={canManage}
          />
        ))}
      </div>
    </div>
  );
}

function ArchiveRow({
  scooter: s,
  canManage,
}: {
  scooter: ApiScooter;
  canManage: boolean;
}) {
  const restore = useRestoreScooter();
  const purge = usePurgeScooter();

  const onRestore = async () => {
    const ok = await confirmDialog({
      title: `Вернуть «${s.name}» из архива?`,
      message: "Скутер появится в основном списке парка.",
      confirmText: "Вернуть",
    });
    if (ok) restore.mutate(s.id);
  };
  const onPurge = async () => {
    const ok = await confirmDialog({
      title: `Удалить «${s.name}» навсегда?`,
      message:
        "Скутер будет физически удалён вместе с документами и историей. Операция необратима.",
      confirmText: "Удалить навсегда",
      danger: true,
    });
    if (ok) purge.mutate(s.id);
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-card-sm",
        "sm:flex-row sm:items-center sm:gap-3",
      )}
    >
      {/* На узком экране карточка идёт в столбик: описание сверху, кнопки снизу. */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-soft text-muted-2">
        <Bike size={18} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[14px] font-semibold">
          <ScooterName
            name={s.name}
            number={s.rentalSlot}
          />
          <ExNumberTag number={s.exRentalSlot} current={s.rentalSlot} />
        </div>
        {s.archivedReason && (
          <div className="mt-0.5 line-clamp-2 text-[12px] font-medium text-ink-2 sm:truncate">
            Причина: {s.archivedReason}
          </div>
        )}
        <div className="mt-0.5 text-[11px] text-muted">
          {s.archivedBy ?? "система"} ·{" "}
          {s.archivedAt ? formatDate(s.archivedAt) : "—"}
        </div>
      </div>
      </div>
      <div className="flex shrink-0 gap-2 sm:gap-1">
        <button
          type="button"
          onClick={onRestore}
          disabled={restore.isPending}
          title="Восстановить"
          className={cn("inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-surface-soft px-3 py-1.5 text-[12px] font-semibold text-ink-2 hover:bg-blue-50 hover:text-blue-700 sm:flex-none", TAP)}
        >
          <RotateCcw size={13} /> Восстановить
        </button>
        {canManage && (
          <button
            type="button"
            onClick={onPurge}
            disabled={purge.isPending}
            title="Удалить навсегда"
            className={cn("inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-soft px-3 py-1.5 text-[12px] font-semibold text-red-ink hover:bg-red hover:text-white sm:flex-none", TAP)}
          >
            <Trash2 size={13} /> Удалить
          </button>
        )}
      </div>
    </div>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
