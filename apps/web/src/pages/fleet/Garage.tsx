import { useTabScroll } from "@/lib/useTabScroll";
import { useState } from "react";
import {
  Archive,
  HandCoins,
  HelpCircle,
  Key,
  Layers,
  ScrollText,
  Tag, Printer } from "lucide-react";
import { cn } from "@/lib/utils";
import { Topbar } from "@/pages/dashboard/Topbar";
import { Fleet } from "./Fleet";
import { ModelsCatalog } from "./ModelsCatalog";
import { ScooterArchive } from "./ScooterArchive";
import { ScooterJournal } from "./ScooterJournal";
import { InventoryPreview } from "@/pages/fleet/InventoryPreview";
import { useInventorySheet } from "./useInventorySheet";
import { BatchesPanel } from "./BatchesPanel";
import { navigate } from "@/app/navigationStore";
import type { ApiScooter } from "@/lib/api/types";

/**
 * «Скутеры» — контейнер рабочих режимов (правки 2.0, п.10).
 *
 * Заказчик: подразделения должны быть изолированы. Вместо одной вкладки
 * «Скутеры» — выбор режима: с какой техникой мы сейчас работаем.
 *   • Аренда — техника арендного контура (в аренде, свободна, ремонт, ДТП);
 *   • Продажа — выставленная на витрину и проданная;
 *   • Выкуп — передана клиенту по договору выкупа (пока платит — наша);
 *   • Не распределены — заведена, но режим ещё не выбран.
 * Справа за разделителем — общие настройки: модели, экипировка, архив.
 */

export type FleetMode = "rental" | "sale" | "buyout" | "unassigned";
type GarageTab = FleetMode | "batches" | "models" | "archive" | "journal";

const MODES: { id: FleetMode; label: string; icon: typeof Key }[] = [
  { id: "rental", label: "Аренда", icon: Key },
  { id: "sale", label: "Продажа", icon: Tag },
  { id: "buyout", label: "Аренда с выкупом", icon: HandCoins },
  { id: "unassigned", label: "Не распределены", icon: HelpCircle },
];

const SETTINGS: { id: GarageTab; label: string; icon: typeof Tag }[] = [
  // 2.0.1: сводка по партиям — как отбилась поставка.
  { id: "batches", label: "Партии", icon: Layers },
  { id: "models", label: "Модели", icon: Tag },
  { id: "archive", label: "Архив", icon: Archive },
  // Правка 31.08: журнал техники — все действия со скутерами в одном окне.
  { id: "journal", label: "Журнал", icon: ScrollText },
];

function modeOfStatus(status: ApiScooter["baseStatus"]): FleetMode {
  if (status === "for_sale" || status === "sold") return "sale";
  if (status === "buyout") return "buyout";
  if (status === "ready") return "unassigned";
  return "rental";
}

export function Garage() {
  /** Печатная «Ревизия парка» (заказчик 06.09, п.2). */
  const [revisionOpen, setRevisionOpen] = useState(false);
  const revision = useInventorySheet();
  const [tab, setTab] = useState<GarageTab>(() => {
    try {
      const saved = localStorage.getItem("hulk.garageTab") as GarageTab | null;
      // Миграция со старого значения "scooters" на режим аренды.
      if (!saved || (saved as string) === "scooters") return "rental";
      return saved;
    } catch {
      return "rental";
    }
  });

  const sectionScroll = useTabScroll(tab,setTab);
  const changeTab = (t: GarageTab) => {
    sectionScroll.open(t);
    try {
      localStorage.setItem("hulk.garageTab", t);
    } catch {
      /* noop */
    }
  };

  const isMode = (t: GarageTab): t is FleetMode =>
    t === "rental" || t === "sale" || t === "buyout" || t === "unassigned";

  return (
    <main ref={sectionScroll.ref} className="flex min-w-0 flex-1 flex-col gap-4">
      <Topbar />

      <div className="flex items-center gap-3">
        <h1 className="font-display text-[34px] font-extrabold leading-none text-ink">
          Скутеры
        </h1>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Рабочие режимы: с какой техникой работаем */}
        <div className="inline-flex gap-1 rounded-full bg-surface p-1 shadow-card-sm">
          {MODES.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => changeTab(t.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-bold transition-colors",
                  tab === t.id ? "bg-ink text-white" : "text-muted hover:text-ink",
                )}
              >
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        {/* Общие справочники — отделены от режимов */}
        <div className="inline-flex gap-1 rounded-full bg-surface/70 p-1">
          {SETTINGS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => changeTab(t.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors",
                  tab === t.id
                    ? "bg-ink text-white"
                    : "text-muted-2 hover:text-ink",
                )}
              >
                <Icon size={13} /> {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!revision.ready} onClick={() => setRevisionOpen(true)}
          title="Печатный лист для пересчёта техники: категории, VIN, клетки для галочек"
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-surface px-3.5 text-[12.5px] font-semibold text-ink shadow-card-sm transition-colors hover:bg-surface-soft"
        >
          <Printer size={14} /> Ревизия парка
          <span className="rounded-full bg-surface-soft px-1.5 text-[11px] font-bold text-muted">
            {revision.ready?revision.total:revision.failed?"Ошибка загрузки":"…"}
          </span>
        </button>
      </div>

      {revisionOpen && (
        <InventoryPreview groups={revision.groups} onClose={() => setRevisionOpen(false)} />
      )}

      {isMode(tab) && <Fleet embedded mode={tab} />}
      {tab === "batches" && (
        <BatchesPanel
          onOpenScooter={(s: ApiScooter) => {
            // Карточку открывает режим, где эта техника живёт.
            navigate({ route: "fleet", scooterId: s.id });
            changeTab(modeOfStatus(s.baseStatus));
          }}
        />
      )}
      {tab === "models" && <ModelsCatalog />}
      {tab === "archive" && <ScooterArchive />}
      {tab === "journal" && <ScooterJournal />}
    </main>
  );
}
