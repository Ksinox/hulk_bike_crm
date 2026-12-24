import { useTabScroll } from "@/lib/useTabScroll";
import { useMemo, useState } from "react";
import { BottomTabs } from "@/mobile/BottomTabs";
import { useCan } from "@/lib/permissions";
import { Bike, Handshake, Users } from "lucide-react";
import { Topbar } from "@/pages/dashboard/Topbar";
import { useIsMobile } from "@/lib/useIsMobile";
import { cn } from "@/lib/utils";
import { useFleetScooters } from "@/pages/fleet/fleetStore";
import { useRentals } from "@/pages/rentals/rentalsStore";
import { ScooterCard } from "@/pages/fleet/ScooterCard";
import type { ScooterDisplayStatus } from "@/lib/mock/fleet";
import { InvestorsTab } from "./InvestorsTab";
import { PartnerFleet } from "./PartnerFleet";
import { PartnerRentals } from "./PartnerRentals";

/**
 * Правки 2.0, п.5 и 9 + правки 27.08: «Партнёрка» — самостоятельное рабочее
 * пространство («отдельное государство»): аренды, электротранспорт и
 * инвесторы партнёрской техники. ВСЁ открывается внутри партнёрки — наружу
 * (в общие «Аренды»/«Скутеры») отсюда не выкидывает:
 *   • аренда → такой же боковой дровер с той же карточкой, что в «Арендах»;
 *   • техника → та же карточка скутера, но внутри партнёрки;
 *   • техника добавляется прямо здесь (кнопка как в «Скутерах»).
 *
 * Порядок вкладок (правка 27.08): «Аренды» — главная (здесь операции),
 * затем «Электротранспорт» (аналог «Скутеров»), «Инвесторы» — последняя.
 *
 * Наружу отсюда уходит только информация о должниках (просрочка или день
 * оплаты) — она попадает в общий дашборд с пометкой, что это электричка.
 */

type Tab = "rentals" | "fleet" | "investors";

const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: "rentals", label: "Аренды", icon: Bike },
  { id: "fleet", label: "Электротранспорт", icon: Handshake },
  { id: "investors", label: "Инвесторы", icon: Users },
];

export function Partners() {
  const isMobile = useIsMobile();
  // 14.09: без права на доли партнёров вкладки «Инвесторы» нет вовсе.
  const canShares = useCan("data.partnerShares");
  const tabs = TABS.filter((t) => t.id !== "investors" || canShares);
  const [tab, setTab] = useState<Tab>("rentals");
  const sectionScroll = useTabScroll(tab,setTab);
  /**
   * Открытая карточка техники — рендерится ВНУТРИ партнёрки на всю ширину
   * (та же ScooterCard, что в «Скутерах»), с возвратом назад в партнёрку.
   */
  const [openScooterId, setOpenScooterId] = useState<number | null>(null);

  const FLEET = useFleetScooters();
  const rentals = useRentals();

  /** Статус техники — та же логика, что в Fleet.tsx. */
  const openScooter = useMemo(() => {
    if (openScooterId == null) return null;
    const s = FLEET.find((x) => x.id === openScooterId);
    if (!s) return null;
    const hasRental = rentals.some(
      (r) =>
        r.scooterId === s.id &&
        (r.status === "active" || r.status === "overdue" || r.status === "returning"),
    );
    const status: ScooterDisplayStatus =
      hasRental && s.baseStatus === "rental_pool" ? "rented" : s.baseStatus;
    return { scooter: s, status };
  }, [openScooterId, FLEET, rentals]);

  return (
    <main ref={sectionScroll.ref} className="flex min-w-0 flex-1 flex-col gap-4">
      {/* На телефоне свой app-shell — десктопная панель дублировала шапку (06.09). */}
      {!isMobile && <Topbar />}
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-[34px] font-extrabold leading-none text-ink">
          Партнёрка
        </h1>
        <span className="rounded-full bg-violet-100 px-3 py-1 text-[11.5px] font-bold text-violet-700">
          электротранспорт инвесторов
        </span>
      </header>

      <div className="flex min-w-0 items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <BottomTabs>
            <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-surface p-1 shadow-card-sm">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => sectionScroll.open(t.id)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition-colors",
                    tab === t.id
                      ? "bg-ink text-white"
                      : "text-muted hover:text-ink",
                  )}
                >
                  <t.icon size={14} />
                  {t.label}
                </button>
              ))}
            </div>
          </BottomTabs>

          {tab === "rentals" && <PartnerRentals />}
          {tab === "fleet" && <PartnerFleet onOpenScooter={setOpenScooterId} />}
          {tab === "investors" && canShares && (
            <InvestorsTab onOpenScooter={setOpenScooterId} />
          )}
        </div>

        {/* Дровер карточки техники — как в «Скутерах» (правка 27.08):
            список сужается, карточка выезжает справа, всё внутри партнёрки. */}
        {openScooter && (
          <div className="drawer-slide-in sticky top-4 hidden h-[calc(100dvh-32px)] w-[480px] xl:w-[560px] 2xl:w-[620px] shrink-0 flex-col overflow-hidden rounded-2xl bg-surface shadow-card lg:flex">
            <ScooterCard
              drawerChrome
              scooter={openScooter.scooter}
              status={openScooter.status}
              onBack={() => setOpenScooterId(null)}
            />
          </div>
        )}
        {openScooter && (
          <div className="fixed inset-0 z-[55] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-surface animate-slide-in-right lg:hidden">
            <ScooterCard
              drawerChrome
              scooter={openScooter.scooter}
              status={openScooter.status}
              onBack={() => setOpenScooterId(null)}
            />
          </div>
        )}
      </div>
    </main>
  );
}
