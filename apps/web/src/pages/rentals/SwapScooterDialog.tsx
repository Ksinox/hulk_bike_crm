import { askRefund } from "./RefundChoice";
import {ApiError as RefundApiError} from "@/lib/api";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  Search,
  Settings,
  Wrench,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { compareByRentalNumber } from "@/lib/scooterOrder";
import { useIsMobile } from "@/lib/useIsMobile";
import { confirmDialog, toast } from "@/lib/toast";
import { toastRentalDone } from "./rentalUndo";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { useApiRentals, useSwapScooter } from "@/lib/api/rentals";
import { MODEL_LABEL, type Rental } from "@/lib/mock/rentals";
import { SCOOTER_BASE_STATUS_OPTIONS } from "@/pages/fleet/scooterStatusOptions";
import type { ApiScooter, ScooterBaseStatus } from "@/lib/api/types";
import { ScooterPosterAvatar } from "./ScooterPosterAvatar";
import { ScooterName, scooterModelName } from "@/components/ScooterName";
import { TABLET_WIZARD_PANEL } from "@/mobile/tablet";
import { useTabletLayout } from "@/lib/useIsMobile";
import { setNextApprovalContext } from "@/lib/directorGate";
import { ReturnReasonPicker } from "@/components/ReturnReasonPicker";
import {
  MileageCorrectionBox,
  MileageField,
  MileageHeroInput,
  useMileageCheck,
} from "./mileageCheck";

type OldStatus = ScooterBaseStatus;

/** #20: структурированная причина замены — основное «почему». */
type SwapReasonCategory = "breakdown" | "client_request" | "maintenance" | "other";

const REASON_CATEGORIES: {
  value: SwapReasonCategory;
  label: string;
  icon: LucideIcon;
  /** Куда по умолчанию деть старый скутер при этой причине. */
  defaultOldStatus: OldStatus;
}[] = [
  { value: "breakdown", label: "Поломка", icon: Wrench, defaultOldStatus: "repair" },
  {
    value: "client_request",
    label: "Клиент просит другую модель",
    icon: RefreshCw,
    defaultOldStatus: "rental_pool",
  },
  {
    value: "maintenance",
    label: "Плановое ТО",
    icon: Settings,
    defaultOldStatus: "repair",
  },
  { value: "other", label: "Другое", icon: MoreHorizontal, defaultOldStatus: "repair" },
];

/**
 * Замена скутера в аренде. v0.2.79 — двухколоночный layout.
 *
 *  Сверху: «текущий скутер» — стрелка — «новый скутер» (плейсхолдер до
 *  выбора, потом — постер-аватарка с моделью и номером).
 *
 *  Снизу под левым: picker статуса для старого скутера (7 вариантов).
 *  Снизу под правым: парк свободных скутеров плитками (как на дашборде),
 *  сгруппированы по моделям. Клик подставляет скутер в правую карточку.
 *
 *  Причина замены — обязательное поле (заметка о том, что произошло).
 *  При успехе создаётся child-связка, открывается превью акта приёма-
 *  передачи (см. RentalCard).
 */
export function SwapScooterDialog({
  rental,
  onClose,
  onSwapped,
}: {
  rental: Rental;
  onClose: () => void;
  onSwapped: (newRentalId: number) => void;
}) {
  const [closing, setClosing] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [reasonCategory, setReasonCategory] = useState<SwapReasonCategory | null>(
    null,
  );
  const [categoryError, setCategoryError] = useState(false);
  // 22.10: причина «Поломка» — что именно сломалось (растущий список,
  // как причины возврата); уходит в ремонт снятого скутера.
  const [breakdownReason, setBreakdownReason] = useState<string | null>(null);
  const breakdownMissing = reasonCategory === "breakdown" && !breakdownReason;
  const [search, setSearch] = useState("");
  const [oldStatus, setOldStatus] = useState<OldStatus>("repair");
  const [oldStatusTouched, setOldStatusTouched] = useState(false);
  // Мобильный пошаговый мастер: 0 — старый скутер, 1 — причина,
  // 2 — новый скутер, 3 — подтверждение. На десктопе не используется.
  const [step, setStep] = useState(0);
  const isMobile = useIsMobile();
  /** Планшет: варианты в две колонки, действия справа. */
  const tabletLayout = useTabletLayout();
  /** Список вариантов: телефон — колонкой, планшет — в две. */
  const optionListCls = tabletLayout ? "grid grid-cols-2 gap-2" : "flex flex-col gap-2";

  // #20: выбор категории причины. Если оператор ещё не трогал «куда деть
  // старый скутер» вручную — подставляем умный дефолт под причину
  // (поломка/ТО → в ремонт; клиент просит модель → обратно в парк).
  const pickCategory = (c: SwapReasonCategory) => {
    setReasonCategory(c);
    setCategoryError(false);
    if (!oldStatusTouched) {
      const def = REASON_CATEGORIES.find((r) => r.value === c)?.defaultOldStatus;
      if (def) setOldStatus(def);
    }
  };

  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, 160);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: scooters = [] } = useApiScooters();
  const { data: models = [] } = useApiScooterModels();
  const { data: allRentals = [] } = useApiRentals();
  const swap = useSwapScooter();

  // ID всех скутеров, которые сейчас фактически заняты — у них есть
  // открытая аренда (active/overdue/returning). У такого скутера
  // baseStatus может быть «rental_pool» (потому что мы не меняем
  // baseStatus при выдаче — занятость задаётся наличием rental). Без
  // этого фильтра picker замены показывал бы свободные ВПЕРЕМЕЖКУ с
  // занятыми, и оператор мог бы случайно выдать клиенту скутер,
  // которым уже пользуется другой.
  const busyScooterIds = useMemo(() => {
    const set = new Set<number>();
    allRentals.forEach((r) => {
      if (r.scooterId == null) return;
      if (r.status === "active") {
        set.add(r.scooterId);
      }
    });
    return set;
  }, [allRentals]);

  // Текущий скутер из API (нужен ApiScooter для постер-аватарки).
  const currentScooter = useMemo(
    () =>
      rental.scooterId != null
        ? scooters.find((s) => s.id === rental.scooterId) ?? null
        : null,
    [scooters, rental.scooterId],
  );
  /**
   * 17.10 (заказчик): снятый скутер возвращается в парк — спрашиваем его
   * пробег. Правила — как при приёмке (лишние цифры, меньше записанного).
   */
  const mileage = useMileageCheck(currentScooter?.mileage ?? null);
  /**
   * Компьютер: пробег — отдельный первый шаг (окно по центру), потом уже
   * выбор нового скутера. Заказчик 17.10: поле в карточке терялось, а это
   * главное действие — его нельзя не заметить.
   */
  const [mileageConfirmed, setMileageConfirmed] = useState(false);
  const mileageProblem = (): [string, string] | null =>
    mileage.missing
      ? ["Укажите пробег снятого скутера", "Он возвращается в парк — посмотрите одометр"]
      : mileage.tooBig
        ? ["Проверьте пробег", "Больше 1 000 000 км — похоже на лишние цифры"]
        : mileage.needsDecision
          ? ["Пробег меньше записанного", "Поправьте цифры или отметьте, что это исправление"]
          : null;

  // Доступные скутеры — только из парка аренды, исключая текущий
  // И исключая фактически занятые (есть открытая аренда). См. busyScooterIds.
  const available = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scooters
      .filter(
        (s) =>
          !s.archivedAt &&
          (s.baseStatus === "rental_pool" || s.baseStatus === "repair") &&
          s.id !== rental.scooterId &&
          !busyScooterIds.has(s.id),
      )
      .filter((s) => {
        if (!q) return true;
        const linked = models.find((mo) => mo.id === s.modelId);
        const label = linked?.name ?? MODEL_LABEL[s.model] ?? "";
        const hay = `${s.name} ${label}`.toLowerCase();
        return hay.includes(q);
      });
  }, [scooters, models, search, rental.scooterId, busyScooterIds]);

  // Группировка по enum-полю s.model — оно заполнено всегда (в отличие
  // от опционального modelId). Для имени группы предпочитаем
  // справочник scooter_models если у всех скутеров группы одна FK.
  const byModel = useMemo(() => {
    const map = new Map<string, typeof available>();
    for (const s of available) {
      const arr = map.get(s.model) ?? [];
      arr.push(s);
      map.set(s.model, arr);
    }
    for (const arr of map.values()) {
      // 13.10: внутри модели — по арендному номеру.
      arr.sort((a, b) => compareByRentalNumber(a, b));
    }
    return Array.from(map.entries())
      .map(([modelEnum, items]) => {
        const firstModelId = items[0]?.modelId;
        const sameFk =
          firstModelId != null &&
          items.every((it) => it.modelId === firstModelId);
        const linked = sameFk
          ? models.find((m) => m.id === firstModelId)
          : null;
        const modelName =
          linked?.name ??
          MODEL_LABEL[modelEnum as keyof typeof MODEL_LABEL] ??
          modelEnum;
        return { modelEnum, modelName, items };
      })
      .sort((a, b) => {
        if (b.items.length !== a.items.length)
          return b.items.length - a.items.length;
        return a.modelName.localeCompare(b.modelName, "ru");
      });
  }, [available, models]);

  const totalCount = available.length;
  const newScooter = useMemo(
    () =>
      selectedId != null
        ? scooters.find((s) => s.id === selectedId) ?? null
        : null,
    [scooters, selectedId],
  );

  const submit = async () => {
    if (!selectedId) {
      toast.error("Не выбран скутер", "Кликните плитку из парка аренды");
      return;
    }
    if (!reasonCategory) {
      setCategoryError(true);
      toast.error(
        "Укажите причину замены",
        "Выберите: поломка / другая модель / ТО / другое",
      );
      return;
    }
    const mp = mileageProblem();
    if (mp) {
      toast.error(mp[0], mp[1]);
      return;
    }
    if (breakdownMissing) {
      toast.error("Что сломалось?", "Выберите поломку из списка или впишите свою");
      return;
    }
    // 22.10: снятый скутер меняет категорию — сервер спросит ключ
    // директора; в окне ключа — что именно происходит.
    const repairReady = newScooter?.baseStatus === "repair";
    if (repairReady && !await confirmDialog({
      title: "Завершить ремонт и выдать скутер?",
      message: newScooter.name + " · Подтвердите, что работы закончены и скутер проверен. Открытый ремонт будет закрыт.",
      confirmText: "Исправен, выдать",
    })) return;
    if (currentScooter && currentScooter.baseStatus !== oldStatus && oldStatus !== "repair") {
      setNextApprovalContext({
        summary: `Замена скутера в аренде #${String(rental.id).padStart(4, "0")}`,
        details: [
          `Снятый скутер: ${scooterModelName(rental.scooter)}${currentScooter.rentalSlot ? ` №${currentScooter.rentalSlot}` : ""}`,
          `Переводится в «${SCOOTER_BASE_STATUS_OPTIONS.find((o) => o.value === oldStatus)?.label ?? oldStatus}»`,
        ],
      });
    }
    try {
      const applySwap = (refund?: {to:"cash"|"deposit"; amount:number}) => swap.mutateAsync({
        refund,
        rentalId: rental.id,
        newScooterId: selectedId,
        oldScooterStatus: oldStatus,
        repairReady,
        reasonCategory,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        ...(reasonCategory === "breakdown" && breakdownReason ? { breakdownReason } : {}),
        expectedScooterId: rental.scooterId ?? null,
        prevScooterMileage: mileage.forApi,
        ...(mileage.correctionForApi ? { prevScooterMileageCorrection: true } : {}),
      });
      let updated;
      try {
        updated=await applySwap();
      } catch(e) {
        const info = e instanceof RefundApiError ? e.body as {error?:string;amount?:number;offset?:number} : null;
        if(info?.error!=="refund_required" || !info.amount) throw e;
        const to=await askRefund(info.amount,info.offset,true);
        if(!to) return;
        updated=await applySwap({to,amount:info.amount});
      }
      // Замена теперь in-place: API меняет scooterId в текущей аренде,
      // новой связки не создаётся. Возвращается обновлённый rental
      // с тем же id. Для совместимости с onSwapped (ожидает rentalId
      // для превью акта) передаём rental.id — превью покажет акт замены
      // именно для этой аренды.
      const statusLabel =
        SCOOTER_BASE_STATUS_OPTIONS.find((o) => o.value === oldStatus)?.label ??
        oldStatus;
      toastRentalDone(
        rental,
        "Скутер заменён",
        `Старый → «${statusLabel}»${mileage.forApi != null ? `, пробег ${mileage.forApi.toLocaleString("ru-RU")} км` : ""}. Печатайте акт приёма-передачи.`,
      );
      const previewId = updated?.id ?? rental.id;
      requestClose();
      window.setTimeout(() => onSwapped(previewId), 200);
    } catch (e) {
      toast.error("Не удалось заменить", (e as Error).message ?? "");
    }
  };

  // ============ МОБИЛЬНЫЙ ПОШАГОВЫЙ МАСТЕР ============
  // На телефоне один плотный экран не помещался (вёрстка ехала). Разбиваем
  // на 4 шага с навигацией назад/далее: старый скутер → причина → новый
  // скутер → проверка. Десктоп оставляем как есть (двухколоночный).
  if (isMobile) {
    const STEP_TITLES = ["Старый скутер", "Причина", "Новый скутер", "Проверка"];
    const stepValid = [
      !mileage.blocked,
      !!reasonCategory && !breakdownMissing,
      !!selectedId,
      !!selectedId && !!reasonCategory && !breakdownMissing && !mileage.blocked,
    ];
    const modelNameOf = (sc: ApiScooter | null) => {
      if (!sc) return "—";
      const l = models.find((m) => m.id === sc.modelId);
      return l?.name ?? MODEL_LABEL[sc.model] ?? "—";
    };
    const goBack = () =>
      step === 0 ? requestClose() : setStep((s) => Math.max(0, s - 1));
    const goNext = () => {
      if (!stepValid[step]) {
        const mp = step === 0 ? mileageProblem() : null;
        if (mp) {
          toast.error(mp[0], mp[1]);
        } else if (step === 1) {
          setCategoryError(true);
          toast.error("Укажите причину замены", "Выберите вариант ниже");
        } else if (step === 2) {
          toast.error("Не выбран скутер", "Выберите из парка аренды");
        }
        return;
      }
      setStep((s) => Math.min(3, s + 1));
    };
    const statusLabel =
      SCOOTER_BASE_STATUS_OPTIONS.find((o) => o.value === oldStatus)?.label ??
      oldStatus;
    const reasonLabel =
      REASON_CATEGORIES.find((c) => c.value === reasonCategory)?.label ?? "—";

    return (
      <div
        className={cn(
          "fixed inset-0 z-[120] flex flex-col bg-surface lg:items-center lg:bg-ink/45 lg:backdrop-blur-sm",
          closing ? "animate-modal-out" : "animate-modal-in",
        )}
      >
        {/* Планшет: мастер колонкой по центру (mobile/tablet.ts). */}
        <div className={TABLET_WIZARD_PANEL}>
        {/* HEADER + ПРОГРЕСС */}
        <div className="border-b border-border bg-surface-soft px-4 pb-2.5 pt-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-ink">
                Замена скутера
              </div>
              <div className="text-[11px] text-muted-2">
                Аренда #{String(rental.id).padStart(4, "0")} · шаг {step + 1} из 4
              </div>
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-border hover:text-ink"
            >
              <X size={16} />
            </button>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5">
            {STEP_TITLES.map((t, i) => (
              <div
                key={t}
                className={cn(
                  "h-1.5 flex-1 rounded-full transition-colors",
                  i <= step ? "bg-blue-600" : "bg-border",
                )}
              />
            ))}
          </div>
          <div className="mt-1.5 text-[12px] font-bold text-blue-700">
            {STEP_TITLES[step]}
          </div>
        </div>

        {/* КОНТЕКСТ: текущий → новый */}
        <div className="flex items-center gap-2 border-b border-border bg-white px-4 py-2 text-[12px]">
          <ScooterName
            name={rental.scooter}
            number={currentScooter?.rentalSlot ?? undefined}
            size="sm"
            className="font-semibold text-ink"
          />
          <ArrowRight size={14} className="text-blue-600" />
          <span
            className={cn(
              "font-semibold",
              newScooter ? "text-blue-700" : "text-muted-2",
            )}
          >
            {newScooter ? (
              <ScooterName
                name={newScooter.name}
                number={newScooter.rentalSlot ?? undefined}
                size="sm"
              />
            ) : (
              "не выбран"
            )}
          </span>
        </div>

        {/* ТЕЛО ТЕКУЩЕГО ШАГА */}
        <div className="flex-1 overflow-y-auto p-4">
          {step === 0 && (
            <div>
              <div className={cn("mb-4", tabletLayout ? "grid grid-cols-2 items-stretch gap-3" : "flex flex-col gap-3")}>
              <div className="flex items-center gap-3 rounded-2xl border border-border bg-white p-3">
                <ScooterPosterAvatar scooter={currentScooter} size="md" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                    Текущий скутер
                  </div>
                  <div className="font-display text-[18px] font-extrabold leading-tight text-ink">
                    <ScooterName
                      name={rental.scooter}
                      number={currentScooter?.rentalSlot ?? undefined}
                      size="lg"
                    />
                  </div>
                  <div className="text-[12px] text-muted-2">
                    {modelNameOf(currentScooter)}
                  </div>
                </div>
              </div>
              <div className="flex flex-col justify-center gap-2 rounded-2xl border border-border bg-white p-3">
                <MileageField m={mileage} touch />
                <MileageCorrectionBox m={mileage} />
              </div>
              </div>
              <div className="mb-2 text-[13px] font-bold text-ink">
                Что делаем со старым скутером?
              </div>
              <div className={optionListCls}>
                {SCOOTER_BASE_STATUS_OPTIONS.filter(
                  // Правка 27.08: партнёрская техника не наша — в выкуп её
                  // передать нельзя, статус скрываем.
                  (o) => !(o.value === "buyout" && currentScooter?.isPartner),
                ).map((o) => {
                  const active = o.value === oldStatus;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => {
                        setOldStatus(o.value);
                        setOldStatusTouched(true);
                      }}
                      className={cn(
                        "flex items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors",
                        active
                          ? "border-blue-600 bg-blue-50"
                          : "border-border bg-white active:bg-surface-soft",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                          active
                            ? "bg-blue-600 text-white"
                            : "border border-border bg-white",
                        )}
                      >
                        {active && <Check size={12} strokeWidth={3} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            "text-[14px] font-bold",
                            active ? "text-blue-700" : "text-ink",
                          )}
                        >
                          {o.label}
                        </div>
                        <div className="text-[12px] text-muted">{o.hint}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <div className="mb-2 text-[13px] font-bold text-ink">
                Почему меняем? <span className="text-red-600">*</span>
              </div>
              <div className={optionListCls}>
                {REASON_CATEGORIES.map((c) => {
                  const active = reasonCategory === c.value;
                  const Icon = c.icon;
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => {
                        setReasonCategory(c.value);
                        setCategoryError(false);
                      }}
                      className={cn(
                        "flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors",
                        active
                          ? "border-blue-600 bg-blue-50 text-blue-700"
                          : categoryError
                            ? "border-red-300 bg-white text-ink-2"
                            : "border-border bg-white text-ink-2 active:bg-surface-soft",
                      )}
                    >
                      <Icon
                        size={18}
                        className={active ? "text-blue-600" : "text-muted-2"}
                      />
                      <span className="text-[14px] font-bold">{c.label}</span>
                    </button>
                  );
                })}
              </div>
              {reasonCategory === "breakdown" && (
                <div className="mt-4 rounded-2xl border border-orange-200 bg-orange-soft/20 p-3">
                  <ReturnReasonPicker kind="breakdown" value={breakdownReason} onChange={setBreakdownReason} compact />
                </div>
              )}
              <div className="mb-1.5 mt-4 text-[12px] font-semibold text-muted-2">
                Комментарий (необязательно)
              </div>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                placeholder="Что именно, детали…"
                className="w-full resize-none rounded-2xl border border-border bg-white px-3.5 py-3 text-[14px] outline-none focus:border-blue-600"
              />
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="relative mb-3">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-2"
                />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Поиск по номеру или модели…"
                  className="h-11 w-full rounded-2xl border border-border bg-white pl-9 pr-3 text-[14px] outline-none focus:border-blue-600"
                />
              </div>
              <div className="mb-2 text-[12px] font-bold uppercase tracking-wider text-muted-2">
                Парк аренды · {totalCount} {pluralUnit(totalCount)}
              </div>
              {totalCount === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-8 text-center text-[13px] text-muted-2">
                  Нет доступных скутеров в парке аренды
                  {search ? " по этому запросу" : ""}.
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {byModel.map((group) => (
                    <ParkGroup
                      key={group.modelEnum}
                      title={group.modelName}
                      items={group.items}
                      selectedId={selectedId}
                      onPick={setSelectedId}
                      big
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div>
              <div className="rounded-2xl border border-border bg-white p-4">
                <div className="mb-3 flex items-center justify-center gap-3">
                  <div className="flex flex-col items-center gap-1">
                    <ScooterPosterAvatar scooter={currentScooter} size="md" />
                    <div className="text-[12px] font-bold text-ink">
                      <ScooterName
                        name={rental.scooter}
                        number={currentScooter?.rentalSlot ?? undefined}
                        size="sm"
                      />
                    </div>
                  </div>
                  <ArrowRight size={22} className="text-blue-600" />
                  <div className="flex flex-col items-center gap-1">
                    <ScooterPosterAvatar
                      scooter={newScooter}
                      size="md"
                      highlighted
                    />
                    <div className="text-[12px] font-bold text-blue-700">
                      {newScooter ? (
                        <ScooterName
                          name={newScooter.name}
                          number={newScooter.rentalSlot ?? undefined}
                          size="sm"
                        />
                      ) : (
                        "—"
                      )}
                    </div>
                  </div>
                </div>
                <dl className="border-t border-border">
                  <SwapSummaryRow label="Старый скутер →" value={statusLabel} />
                  {mileage.forApi != null && (
                    <SwapSummaryRow
                      label="Пробег снятого"
                      value={`${mileage.forApi.toLocaleString("ru-RU")} км${mileage.correctionForApi ? " (исправление)" : ""}`}
                    />
                  )}
                  <SwapSummaryRow label="Причина" value={reasonLabel} />
                  {reasonCategory === "breakdown" && breakdownReason && (
                    <SwapSummaryRow label="Что сломалось" value={breakdownReason} />
                  )}
                  {reason.trim() && (
                    <SwapSummaryRow label="Комментарий" value={reason.trim()} />
                  )}
                </dl>
              </div>
              <div className="mt-3 rounded-2xl bg-blue-50 p-3 text-[12px] leading-relaxed text-blue-700">
                Срок аренды (плановый возврат) сохраняется. После замены
                откроется превью акта приёма-передачи.
              </div>
            </div>
          )}
        </div>

        {/* ФУТЕР: назад / далее (или заменить) */}
        <div
          className={cn(
            "flex items-center gap-2.5 border-t border-border bg-white px-4 py-3",
            tabletLayout && "justify-end gap-3 px-7 py-4",
          )}
          style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
        >
          <button
            type="button"
            onClick={goBack}
            className={cn(
              "rounded-2xl bg-surface-soft px-5 py-3 text-[14px] font-semibold text-ink-2 active:bg-surface",
              tabletLayout && "h-14 min-w-[170px] text-[15px]",
            )}
          >
            {step === 0 ? "Отмена" : "← Назад"}
          </button>
          {step < 3 ? (
            <button
              type="button"
              onClick={goNext}
              disabled={!stepValid[step]}
              className={cn(
                "flex-1 rounded-2xl bg-blue-600 px-5 py-3 text-[14px] font-bold text-white active:bg-blue-700 disabled:opacity-50",
                tabletLayout && "h-14 flex-none min-w-[300px] text-[16px]",
              )}
            >
              Далее →
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!selectedId || mileage.blocked || swap.isPending}
              className={cn(
                "flex flex-1 items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 py-3 text-[14px] font-bold text-white active:bg-blue-700 disabled:opacity-50",
                tabletLayout && "h-14 flex-none min-w-[340px] text-[16px]",
              )}
            >
              {swap.isPending && <Loader2 size={16} className="animate-spin" />}
              Заменить и распечатать акт
            </button>
          )}
        </div>
        </div>
      </div>
    );
  }

  const km = (n: number) => n.toLocaleString("ru-RU");
  const confirmMileage = () => {
    const mp = mileageProblem();
    if (mp) {
      toast.error(mp[0], mp[1]);
      return;
    }
    setMileageConfirmed(true);
  };

  // ============ КОМПЬЮТЕР, ШАГ 1: ПРОБЕГ СНЯТОГО СКУТЕРА ============
  if (!mileageConfirmed) {
    return (
      <div
        className={cn(
          "fixed inset-0 z-[120] flex items-center justify-center bg-ink/55 p-4 backdrop-blur-sm",
          closing ? "animate-backdrop-out" : "animate-backdrop-in",
        )}
      >
        <div
          className={cn(
            "flex w-full max-w-[540px] flex-col overflow-hidden rounded-2xl bg-surface shadow-card-lg",
            closing ? "animate-modal-out" : "animate-modal-in",
          )}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-3 border-b border-border bg-surface-soft px-5 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold text-ink">
                Замена скутера — аренда #{String(rental.id).padStart(4, "0")}
              </div>
              <div className="text-[12px] text-muted-2">Шаг 1 из 2 · пробег снятого скутера</div>
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-border hover:text-ink"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex flex-col gap-4 bg-white px-6 pb-5 pt-7">
            <div className="flex items-center gap-4">
              <ScooterPosterAvatar scooter={currentScooter} size="md" />
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                  Снимаем с аренды
                </div>
                <div className="mt-0.5 font-display text-[20px] font-extrabold leading-tight text-ink">
                  <ScooterName
                    name={rental.scooter}
                    number={currentScooter?.rentalSlot ?? undefined}
                    size="lg"
                  />
                </div>
                <div className="mt-1 text-[13px] leading-snug text-muted">
                  Скутер возвращается в парк — посмотрите одометр и запишите пробег.
                </div>
              </div>
            </div>
            <MileageHeroInput m={mileage} onEnter={confirmMileage} />
            <MileageCorrectionBox m={mileage} />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border bg-white px-5 py-3">
            <button
              type="button"
              onClick={requestClose}
              className="rounded-[10px] bg-surface-soft px-4 py-2.5 text-[13px] font-semibold text-ink-2 hover:bg-surface"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={mileage.blocked}
              onClick={confirmMileage}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-blue-600 px-5 py-2.5 text-[13.5px] font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Далее: новый скутер <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "fixed inset-0 z-[120] flex items-stretch justify-center bg-ink/55 p-0 backdrop-blur-sm sm:items-center sm:p-4",
        closing ? "animate-backdrop-out" : "animate-backdrop-in",
      )}
    >
      <div
        className={cn(
          "flex h-[100dvh] max-h-[100dvh] w-full max-w-[1080px] flex-col overflow-hidden rounded-none bg-surface shadow-card-lg sm:h-auto sm:max-h-[94vh] sm:rounded-2xl",
          closing ? "animate-modal-out" : "animate-modal-in",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="flex items-center gap-3 border-b border-border bg-surface-soft px-5 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-ink">
              Замена скутера — аренда #
              {String(rental.id).padStart(4, "0")}
            </div>
            <div className="text-[12px] text-muted-2">
              Шаг 2 из 2 · подберите новый скутер из парка и укажите причину.
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-border hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>

        {/* TOP: TWO POSTER CARDS WITH ARROW */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-border bg-white px-6 py-5">
          {/* Current scooter */}
          <div className="flex items-center gap-4">
            <ScooterPosterAvatar scooter={currentScooter} size="md" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                Текущий
              </div>
              <div className="mt-0.5 font-display text-[18px] font-extrabold leading-tight text-ink">
                <ScooterName
                  name={rental.scooter}
                  number={currentScooter?.rentalSlot ?? undefined}
                  size="lg"
                />
              </div>
              <div className="text-[12px] text-muted-2">
                {(() => {
                  if (!currentScooter) return MODEL_LABEL[rental.model];
                  const linked = models.find(
                    (m) => m.id === currentScooter.modelId,
                  );
                  return (
                    linked?.name ?? MODEL_LABEL[currentScooter.model] ?? "—"
                  );
                })()}
              </div>
              {mileage.forApi != null && (
                <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-surface-soft px-3 py-1 text-[12px]">
                  <span className="text-muted-2">Пробег при снятии</span>
                  <span className="font-bold tabular-nums text-ink">{km(mileage.forApi)} км</span>
                  {mileage.stored != null && mileage.forApi > mileage.stored && (
                    <span className="font-semibold text-green-ink">
                      +{km(mileage.forApi - mileage.stored)}
                    </span>
                  )}
                  {mileage.correctionForApi && (
                    <span className="font-semibold text-orange-ink">исправление</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setMileageConfirmed(false)}
                    className="font-semibold text-blue-600 hover:underline"
                  >
                    Изменить
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Arrow */}
          <ArrowRight size={32} className="text-blue-600" />

          {/* New scooter (placeholder until selected) */}
          <div className="flex items-center gap-4">
            <ScooterPosterAvatar
              scooter={newScooter}
              size="md"
              highlighted={!!newScooter}
            />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-2">
                Новый
              </div>
              {newScooter ? (
                <>
                  <div className="mt-0.5 font-display text-[18px] font-extrabold leading-tight text-blue-700">
                    <ScooterName
                      name={newScooter.name}
                      number={newScooter.rentalSlot ?? undefined}
                      size="lg"
                    />
                  </div>
                  <div className="text-[12px] text-muted-2">
                    {(() => {
                      const linked = models.find(
                        (m) => m.id === newScooter.modelId,
                      );
                      return (
                        linked?.name ?? MODEL_LABEL[newScooter.model] ?? "—"
                      );
                    })()}
                  </div>
                  {newScooter.mileage != null && (
                    <div className="mt-1 text-[11px] text-muted-2">
                      {newScooter.mileageNeedsCheck ? "Проверьте пробег по одометру" : `Пробег: ${newScooter.mileage.toLocaleString("ru-RU")} км`}
                    </div>
                  )}
                </>
              ) : (
                <div className="mt-0.5 text-[14px] font-semibold text-muted-2">
                  Кликните плитку справа →
                </div>
              )}
            </div>
          </div>
        </div>

        {/* BOTTOM: TWO COLUMNS (status picker | park grid) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 flex-1 min-h-0 overflow-hidden">
          {/* LEFT: status picker */}
          <div className="flex min-h-0 flex-col border-b border-border lg:border-b-0 lg:border-r">
            <div className="border-b border-border bg-surface-soft/50 px-5 py-2 text-[11px] font-bold uppercase tracking-wider text-muted-2">
              Куда деть текущий скутер ({scooterModelName(rental.scooter)})
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              <div className="flex flex-col gap-1">
                {SCOOTER_BASE_STATUS_OPTIONS.filter(
                  // Правка 27.08: партнёрская техника не наша — в выкуп её
                  // передать нельзя, статус скрываем.
                  (o) => !(o.value === "buyout" && currentScooter?.isPartner),
                ).map((o) => {
                  const active = o.value === oldStatus;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => {
                        setOldStatus(o.value);
                        setOldStatusTouched(true);
                      }}
                      className={cn(
                        "flex items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors",
                        active
                          ? "bg-blue-50 ring-1 ring-inset ring-blue-600/40"
                          : "hover:bg-surface-soft",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                          active
                            ? "bg-blue-600 text-white"
                            : "border border-border bg-white",
                        )}
                      >
                        {active && <Check size={12} strokeWidth={3} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            "text-[13px] font-bold",
                            active ? "text-blue-700" : "text-ink",
                          )}
                        >
                          {o.label}
                        </div>
                        <div className="text-[11px] text-muted">{o.hint}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* RIGHT: park grid */}
          <div className="flex min-h-0 flex-col">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-surface-soft/50 px-5 py-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted-2">
                Парк аренды · {totalCount} {pluralUnit(totalCount)}
              </div>
              <div className="relative w-[200px]">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-2"
                />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Поиск..."
                  className="h-7 w-full rounded-[8px] border border-border bg-white pl-7 pr-2 text-[12px] outline-none focus:border-blue-600"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              {totalCount === 0 ? (
                <div className="rounded-[10px] border border-dashed border-border p-8 text-center text-[12px] text-muted-2">
                  Нет доступных скутеров в парке аренды
                  {search ? " по этому запросу" : ""}.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {byModel.map((group) => (
                    <ParkGroup
                      key={group.modelEnum}
                      title={group.modelName}
                      items={group.items}
                      selectedId={selectedId}
                      onPick={setSelectedId}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* #20: КАТЕГОРИЯ ПРИЧИНЫ + комментарий (необязательно) */}
        <div className="border-t border-border bg-surface-soft px-5 py-3">
          <div className="mb-1.5 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-muted-2">
            Почему меняем? <span className="text-red-600">*</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REASON_CATEGORIES.map((c) => {
              const active = reasonCategory === c.value;
              const Icon = c.icon;
              return (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => pickCategory(c.value)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-[12.5px] font-semibold transition-colors",
                    active
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : categoryError
                        ? "border-red-300 bg-white text-ink-2 hover:bg-surface-soft"
                        : "border-border bg-white text-ink-2 hover:bg-surface-soft",
                  )}
                >
                  <Icon size={14} />
                  {c.label}
                </button>
              );
            })}
          </div>
          {reasonCategory === "breakdown" && (
            <div className="mt-2.5 rounded-[12px] border border-orange-200 bg-orange-soft/20 p-3">
              <ReturnReasonPicker kind="breakdown" value={breakdownReason} onChange={setBreakdownReason} compact />
            </div>
          )}
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Комментарий (необязательно): что именно, детали…"
            className="mt-2.5 h-9 w-full rounded-[10px] border border-border bg-white px-3 text-[12px] outline-none focus:border-blue-600"
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border bg-white px-4 py-2">
          <div className="text-[11px] text-muted-2">
            Срок аренды (плановый возврат) сохраняется. После замены —
            превью акта приёма-передачи.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={requestClose}
              className="rounded-[10px] bg-surface-soft px-4 py-2 text-[13px] font-semibold text-ink-2 hover:bg-surface"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={!selectedId || mileage.blocked || breakdownMissing || swap.isPending}
              onClick={submit}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-blue-600 px-4 py-2 text-[13px] font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {swap.isPending && <Loader2 size={14} className="animate-spin" />}
              Заменить и распечатать акт
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ParkGroup({
  title,
  items,
  selectedId,
  onPick,
  big = false,
}: {
  title: string;
  items: Pick<ApiScooter, "rentalSlot" | "id" | "name" | "baseStatus">[];
  selectedId: number | null;
  onPick: (id: number) => void;
  /** Крупные плитки для тача (мобильный мастер). */
  big?: boolean;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline gap-2">
        <div
          className={cn("font-bold text-ink", big ? "text-[13px]" : "text-[12px]")}
        >
          {title}
        </div>
        <div className="text-[11px] text-muted-2">
          {items.length} {pluralUnit(items.length)}
        </div>
      </div>
      <div
        className={big ? "grid gap-2" : "grid gap-1.5"}
        style={{
          gridTemplateColumns: big
            ? "repeat(auto-fill, minmax(58px, 1fr))"
            : "repeat(auto-fill, minmax(48px, 1fr))",
        }}
      >
        {items.map((s) => {
          const isSel = selectedId === s.id;
          const num =
            s.rentalSlot != null
              ? String(s.rentalSlot)
              : (s.name.split("#")[1] ?? s.name);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onPick(s.id)}
              title={scooterModelName(s.name)}
              className={cn(
                "flex aspect-square cursor-pointer flex-col items-center justify-center rounded-[12px] border-2 font-bold transition-all",
                big ? "text-[15px]" : "text-[12px] hover:-translate-y-0.5",
                isSel
                  ? "border-blue-600 bg-blue-50 text-blue-700 shadow-card"
                  : s.baseStatus === "repair" ? "border-orange-300 bg-orange-soft text-orange-ink" : "border-green-500/40 bg-green-soft/60 text-green-ink hover:border-green-500",
              )}
            >
              {num}
              {s.baseStatus === "repair" && <span className="text-[10px]">Ремонт</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Строка «метка — значение» в шаге проверки мобильного мастера. */
function SwapSummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border py-2.5 last:border-b-0">
      <dt className="text-[12px] text-muted-2">{label}</dt>
      <dd className="text-right text-[13px] font-semibold text-ink">{value}</dd>
    </div>
  );
}

function pluralUnit(n: number): string {
  const a = Math.abs(n);
  const n10 = a % 10;
  const n100 = a % 100;
  if (n10 === 1 && n100 !== 11) return "скутер";
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return "скутера";
  return "скутеров";
}
