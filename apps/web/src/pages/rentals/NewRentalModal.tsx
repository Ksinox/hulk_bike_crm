import { DepositChoice, useDepositChoice } from "./DepositChoice";
import { unavailable } from "@/lib/api/equipment";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ArrowLeftRight, Banknote, Bike, CalendarDays, Check, CreditCard, Lock, Package, Search, UserPlus, UserRound, X } from "lucide-react";
import { fileUrl } from "@/lib/files";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { compareByRentalNumber } from "@/lib/scooterOrder";
import { initialsOf, type Client } from "@/lib/mock/clients";
import {
  MIN_RENTAL_DAYS,
  MODEL_LABEL,
  periodForDays,
  ratePeriodForDays,
  TARIFF,
  TARIFF_PERIOD_LABEL,
  type PaymentMethod,
  type Rental,
  type ScooterModel,
} from "@/lib/mock/rentals";
import { addRentalAsync, useRentals } from "./rentalsStore";
import { RentalContractPreview } from "./RentalContractPreview";
import { toast } from "@/lib/toast";
import { ApiError } from "@/lib/api";
import { useAllClients } from "@/pages/clients/clientStore";
import { AddClientModal } from "@/pages/clients/AddClientModal";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { ElectricMark, PetrolMark } from "@/components/PowerTypeBadge";
import { useApiEquipment, type ApiEquipmentItem } from "@/lib/api/equipment";
import { DatePicker } from "@/components/ui/date-picker";
import { useIsMobile, useTabletLayout } from "@/lib/useIsMobile";
import { TABLET_DIALOG_OVERLAY, TABLET_DIALOG_PANEL } from "@/mobile/tablet";
import { ChevronLeft, ArrowRight } from "lucide-react";
import { ScooterName } from "@/components/ScooterName";

// Заголовки шагов мобильного мастера аренды.
// 22.10: «одна мысль — один экран»: выдача (экипировка + залог) и оплата —
// отдельно; вместе с оплатой они не помещались на экран.
const STEP_TITLES = ["Клиент", "Скутер", "Срок", "Выдача", "Оплата"] as const;
/**
 * 22.10 (планшет): у шага — вопрос крупным заголовком, как в приложениях:
 * человек отвечает на один вопрос за раз, а не разглядывает форму целиком.
 */
const STEP_QUESTIONS = [
  "Кто берёт скутер?",
  "Какой скутер выдаём?",
  "На какой срок?",
  "Что выдаём и какой залог?",
  "Как платит клиент?",
] as const;
/** Значок шага — у каждого экрана своё лицо (как в анкете клиента). */
const STEP_ICONS = [
  { Icon: UserRound, tone: "bg-blue-50 text-blue-600" },
  { Icon: Bike, tone: "bg-green-soft text-green-ink" },
  { Icon: CalendarDays, tone: "bg-orange-soft text-orange-ink" },
  { Icon: Package, tone: "bg-violet-50 text-violet-600" },
  { Icon: Banknote, tone: "bg-green-soft text-green-ink" },
] as const;

/** Сегодня в формате DD.MM.YYYY (локальное время). */
function todayRuDate(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getFullYear()}`;
}

/** DD.MM.YYYY → ISO YYYY-MM-DD (для DatePicker). null если невалидно. */
function ruToIso(ru: string): string | null {
  const m = ru.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** ISO YYYY-MM-DD → DD.MM.YYYY (после выбора в DatePicker). */
function isoToRu(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

function currentHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

type ActiveScooterName = Set<string>;

function modelOfScooter(name: string): ScooterModel {
  if (name.startsWith("Jog")) return "jog";
  if (name.startsWith("Gear")) return "gear";
  if (name.startsWith("Tank")) return "tank";
  return "honda";
}

function activeScooters(rentals: Rental[]): ActiveScooterName {
  const set = new Set<string>();
  for (const r of rentals) {
    if (r.status === "active" || r.status === "overdue" || r.status === "returning") {
      set.add(r.scooter);
    }
  }
  return set;
}

function addDays(base: string, days: number): string {
  const m = base.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return base;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  d.setDate(d.getDate() + days);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getFullYear()}`;
}

export function NewRentalModal({
  onClose,
  onCreated,
  preselectedScooterName,
  initialClientId,
  initialModelFilter,
  initialDays,
  initialEquipmentIds,
  initialStart,
}: {
  onClose: () => void;
  onCreated?: (rental: Rental) => void;
  /** Если задан — откроется с уже выбранным скутером. Используется из карточки скутера. */
  preselectedScooterName?: string;
  /** G3: предзаполнение из заявки/конвертации — клиент уже выбран. */
  initialClientId?: number | null;
  /** G3: предвыбранная модель (фильтр списка скутеров) из заявки. */
  initialModelFilter?: string;
  /** G3: предвыбранный срок аренды (дней) из заявки. */
  initialDays?: number;
  /** G3: предвыбранная экипировка (id из каталога) из заявки. */
  initialEquipmentIds?: number[];
  /** G3: желаемая дата начала (ISO YYYY-MM-DD) из заявки — в дату выдачи. */
  initialStart?: string;
}) {
  const rentals = useRentals();
  const allClients = useAllClients();
  const { data: apiScooters } = useApiScooters();
  const { data: modelsCatalog = [] } = useApiScooterModels();
  const { data: equipmentCatalog = [] } = useApiEquipment();
  const blocked = activeScooters(rentals);
  const [closing, setClosing] = useState(false);
  // Мобильный мастер: форма разбивается на 4 шага (Клиент → Скутер →
  // Срок и тариф → Экипировка/залог/оплата). На десктопе все блоки сразу.
  const isMobile = useIsMobile();
  /**
   * Планшет (22.10, заказчик): «создание аренды — по шагам, как в
   * приложениях; у нас сразу все поля и функции, маленькие строчки, всё
   * надо рассматривать». Раньше планшет показывал все четыре блока разом в
   * две колонки. Теперь планшет — тоже мастер по шагам, но свой: шаг во
   * весь экран крупным шрифтом (.tab-xl), шаги наверху можно нажимать,
   * лёжа справа постоянно видна сводка заказа.
   */
  const tabletLayout = useTabletLayout();
  const stepMode = isMobile;
  const sectionCls = undefined;
  const colCls = "contents";
  // Открыли из карточки клиента/скутера — сразу на первый незаполненный шаг.
  const [step, setStep] = useState(() =>
    initialClientId != null ? (preselectedScooterName ? 3 : 2) : 1,
  );

  const [clientId, setClientId] = useState<number | null>(
    initialClientId ?? null,
  );
  const [clientQuery, setClientQuery] = useState("");
  const [clientOpen, setClientOpen] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);
  // Фильтр по модели в селекторе скутеров — пустая строка = все модели.
  /** Категория техники в выборе скутера: все / бензин / электро. */
  const [powerFilter, setPowerFilter] = useState<"all" | "petrol" | "electric">(
    "all",
  );
  const [scooterModelFilter, setScooterModelFilter] = useState<string>(
    initialModelFilter ?? "",
  );
  const [scooterName, setScooterName] = useState<string | null>(
    preselectedScooterName ?? null,
  );
  const [start, setStart] = useState(() => {
    // G3: дата из заявки (ISO) → формат DD.MM.YYYY; иначе сегодня.
    if (initialStart && /^\d{4}-\d{2}-\d{2}/.test(initialStart)) {
      const [y, m, d] = initialStart.slice(0, 10).split("-");
      return `${d}.${m}.${y}`;
    }
    return todayRuDate();
  });
  const [startTime, setStartTime] = useState(() => currentHHMM());
  // 7 дней — самый популярный период проката (тариф «неделя»),
  // ставим дефолтом, чтобы оператор не правил каждый раз.
  const [days, setDays] = useState(initialDays && initialDays > 0 ? initialDays : 7);
  /** Выбранные позиции экипировки — id из equipment_items каталога */
  const [equipmentIds, setEquipmentIds] = useState<number[]>(
    initialEquipmentIds ?? [],
  );
  // v0.9: способ стартового платежа НЕ выбран по умолчанию — оператор
  // обязан осознанно указать нал/безнал (для корректной статистики).
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(
    null,
  );
  /**
   * 2.0.2 (заказчик): при открытии аренды — раздельный (смешанный) платёж.
   * «Разделить» — третья кнопка рядом с «Наличные» и «Перевод», как в окне
   * приёма оплаты: вводят наличную часть, перевод считается сам.
   */
  const [splitMode, setSplitMode] = useState(false);
  const [splitCashStr, setSplitCashStr] = useState("");
  const [note, setNote] = useState("");

  /** Залог: режим — сумма или предмет */
  const [depositMode, setDepositMode] = useState<"sum" | "item">("sum");
  const [depositSum, setDepositSum] = useState<number>(2000);
  const [depositItemText, setDepositItemText] = useState<string>("");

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

  const client = useMemo(
    () =>
      clientId != null
        ? allClients.find((c) => c.id === clientId) ?? null
        : null,
    [clientId, allClients],
  );

  /** Скутер, выбранный для аренды (из списка API) */
  const selectedScooter = useMemo(
    () => (apiScooters ?? []).find((s) => s.name === scooterName) ?? null,
    [apiScooters, scooterName],
  );

  const model: ScooterModel = scooterName ? modelOfScooter(scooterName) : "jog";

  /**
   * Ставка ₽/сутки:
   * 1. Если у скутера modelId → берём ставки из каталога моделей.
   * 2. Иначе fallback на legacy TARIFF по enum-модели.
   */
  // period — для ПОЛЯ tariffPeriod в БД (short/week/month).
  // ratePeriod — для расчёта ставки ₽/сут (знает "day" для 1-2 дней).
  const period = periodForDays(days);
  const ratePeriod = ratePeriodForDays(days);
  const modelFromCatalog = useMemo(
    () =>
      selectedScooter?.modelId
        ? modelsCatalog.find((m) => m.id === selectedScooter.modelId) ?? null
        : null,
    [selectedScooter, modelsCatalog],
  );
  const computedRate = useMemo(() => {
    if (modelFromCatalog) {
      if (ratePeriod === "day") return modelFromCatalog.dayRate;
      if (ratePeriod === "short") return modelFromCatalog.shortRate;
      if (ratePeriod === "week") return modelFromCatalog.weekRate;
      return modelFromCatalog.monthRate;
    }
    return TARIFF[model][ratePeriod];
  }, [modelFromCatalog, ratePeriod, model]);

  /**
   * v0.4.25: чекбокс «Произвольный тариф» + единица измерения внутри.
   *  • customMode=false → ставка из computedRate (по дням, как было)
   *  • customMode=true  → оператор задаёт rate сам
   *      • customUnit='day'  → rate = ₽/сут, days = поле «срок, дней», sum = rate × days
   *      • customUnit='week' → rate = ₽/нед, поле «срок» означает НЕДЕЛИ;
   *                            days_for_API = N×7, sum = rate × N
   * Просрочка для week-режима считается через dailyEquivalent =
   * round(rate / 7); см. dailyRate() в lib/rentalRate.
   */
  const [customMode, setCustomMode] = useState<boolean>(false);
  const [customUnit, setCustomUnit] = useState<"day" | "week">("day");
  const [customRate, setCustomRate] = useState<string>("");

  // Пункт 6 (мерцание при «своём тарифе»): раньше включение произвольного
  // тарифа обнуляло ставку (поле пустое → «Ставка 0 ₽», «Итог 0 ₽»), а
  // переключение сут↔нед заставляло цифры прыгать (7 дн → «1 неделя», ставка
  // оставалась суточной). Теперь переключения БЕСШОВНЫЕ:
  //  • включили «Произвольный тариф» → ставка предзаполняется текущей;
  //  • сут → нед: ставка ×7, срок округляется до целых недель;
  //  • нед → сут: ставка ÷7. Цифры «Ставка/Итог» не мигают нулями.
  const toggleCustomMode = (on: boolean) => {
    setCustomMode(on);
    if (on && !customRate) {
      const base =
        customUnit === "week" ? computedRate * 7 : computedRate;
      if (base > 0) setCustomRate(String(base));
    }
  };
  const switchCustomUnit = (u: "day" | "week") => {
    if (u === customUnit) return;
    const cur = Number(customRate) || 0;
    if (u === "week") {
      if (cur > 0) setCustomRate(String(cur * 7));
      // срок — до целых недель (иначе поле «недель» и дни расходятся)
      setDays(Math.max(7, Math.round(days / 7) * 7));
    } else if (cur > 0) {
      setCustomRate(String(Math.max(1, Math.round(cur / 7))));
    }
    setCustomUnit(u);
  };
  const rate = customMode
    ? Math.max(0, Number(customRate) || 0)
    : computedRate;

  /**
   * Сумма аренды.
   * Платная экипировка считается ЗА СУТКИ и плюсуется к стоимости каждых
   * суток: 500₽/сут + шлем 50₽/сут = 550₽/сут × N дней.
   * Поле `price` экипировки трактуется как стоимость в сутки (а не за весь
   * период) — так договорились с заказчиком, это типовая практика проката.
   */
  const equipmentSelected = useMemo(
    () => equipmentCatalog.filter((e) => equipmentIds.includes(e.id)),
    [equipmentCatalog, equipmentIds],
  );
  /** Доплата за экипировку за СУТКИ (один день). */
  const equipmentPerDay = equipmentSelected.reduce(
    (s, e) => s + (e.isFree ? 0 : e.price),
    0,
  );
  /** Доплата за экипировку за ВЕСЬ период аренды. */
  const equipmentExtra = equipmentPerDay * days;
  // v0.4.25: при недельном customMode sum = rate × weeks (rate в ₽/нед).
  // Экипировка остаётся посуточная и считается × days.
  const isWeeklyCustom = customMode && customUnit === "week";
  const weeks = isWeeklyCustom ? Math.max(1, Math.round(days / 7)) : 0;
  const sum = isWeeklyCustom
    ? rate * weeks + equipmentExtra
    : rate * days + equipmentExtra;
  const endPlanned = addDays(start, days);

  const wallet = useDepositChoice(clientId, client?.depositBalance ?? 0, sum);
  const due = wallet.due;
  const fullDeposit = wallet.amount > 0 && !due;
  const splitCash = Math.min(due, Number(splitCashStr || 0));
  const splitTransfer = due - splitCash;
  const splitValid = splitMode && due > 0 && splitCash >= 1 && splitTransfer >= 1;
  const payChoice: "cash" | "transfer" | "split" | null = splitMode
    ? "split"
    : paymentMethod === "cash"
      ? "cash"
      : paymentMethod === "transfer"
        ? "transfer"
        : null;
  const paymentOk = !wallet.invalid && (fullDeposit || (splitMode ? splitValid : paymentMethod != null));
  const cashLabel = splitValid
    ? `Наличные ${splitCash.toLocaleString("ru-RU")} ₽ + перевод ${splitTransfer.toLocaleString("ru-RU")} ₽`
    : paymentMethod === "cash" ? "Наличные" : paymentMethod === "transfer" ? "Перевод" : null;
  const paymentLabel = wallet.amount
    ? [`Депозит ${wallet.amount.toLocaleString("ru-RU")} ₽`, !fullDeposit && cashLabel].filter(Boolean).join(" + ")
    : cashLabel;

  const blacklistedClient = !!client?.blacklisted;
  const shortages = equipmentSelected.filter(unavailable);
  const canSave = shortages.length === 0 &&
    clientId != null &&
    !blacklistedClient &&
    scooterName != null &&
    days > 0 &&
    paymentOk;

  // Можно ли перейти с шага step на следующий (мобильный мастер).
  const canAdvanceStep = (s: number): boolean => {
    if (s === 1) return clientId != null && !blacklistedClient;
    if (s === 2) return scooterName != null;
    if (s === 4) return !shortages.length;
    return true; // шаг 3 (срок/тариф) всегда валиден — есть значения по умолчанию
  };

  // Множество клиентов с открытой арендой (active/overdue/returning).
  // Им нельзя выдавать новую — пока не закрыли предыдущую.
  const busyClientIds = useMemo(() => {
    const set = new Set<number>();
    for (const r of rentals) {
      if (
        r.status === "active" ||
        r.status === "overdue" ||
        r.status === "returning"
      ) {
        set.add(r.clientId);
      }
    }
    return set;
  }, [rentals]);

  /**
   * Список клиентов в дропдауне.
   *  - Если поле пустое (или 1 символ) — показываем ВСЕХ доступных
   *    (не в ЧС, без открытой аренды). Скролл, лимит 100. Чтобы быстро
   *    выбрать повторного клиента не вспоминая имя.
   *  - Если есть текст — фильтруем по имени или телефону.
   */
  const filteredClients = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, "");
    const base = allClients
      .filter((c) => !c.blacklisted)
      .filter((c) => !busyClientIds.has(c.id));
    if (q.length < 2) {
      return [...base]
        .sort((a, b) => a.name.localeCompare(b.name, "ru"))
        .slice(0, 100);
    }
    return base
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (qDigits.length > 0 &&
            c.phone.replace(/\D/g, "").includes(qDigits)),
      )
      .slice(0, 50);
  }, [clientQuery, allClients, busyClientIds]);

  /**
   * В аренду можно отдавать ТОЛЬКО скутеры со статусом 'rental_pool'
   * (выделенные владельцем в парк аренды).
   */
  /** Электро-модели каталога — по ним помечаем и фильтруем технику. */
  const electricModelIds = useMemo(() => {
    const set = new Set<number>();
    for (const m of modelsCatalog) if (m.isElectric) set.add(m.id);
    return set;
  }, [modelsCatalog]);
  const isElectricScooter = useCallback(
    (s: { modelId?: number | null }) =>
      s.modelId != null && electricModelIds.has(s.modelId),
    [electricModelIds],
  );
  /**
   * Модель для кнопок фильтра — настоящая модель из каталога (19.09, п.6).
   * Раньше фильтр шёл по старому полю `model`, где у всего незнакомого стоит
   * «jog»: электрички AIMA попадали в «Jog» и смешивались с бензиновыми.
   */
  const modelNameOf = useCallback(
    (s: { modelId?: number | null; model: string }) =>
      (s.modelId != null ? modelsCatalog.find((m) => m.id === s.modelId)?.name : null) ??
      MODEL_LABEL[s.model as ScooterModel] ??
      s.model,
    [modelsCatalog],
  );
  /** Из заявки приходит старое значение («jog») — это бензиновые этой модели. */
  const matchesModel = useCallback(
    (s: { modelId?: number | null; model: string }) =>
      scooterModelFilter === "" ||
      (LEGACY_MODELS.has(scooterModelFilter)
        ? s.model === scooterModelFilter && !isElectricScooter(s)
        : modelNameOf(s) === scooterModelFilter),
    [scooterModelFilter, isElectricScooter, modelNameOf],
  );
  /** Есть ли в свободном парке оба типа — иначе выбор категории не нужен. */
  const hasBothPower = useMemo(() => {
    let petrol = false;
    let electric = false;
    for (const s of apiScooters ?? []) {
      if (blocked.has(s.name) || s.baseStatus !== "rental_pool" || s.archivedAt)
        continue;
      if (isElectricScooter(s)) electric = true;
      else petrol = true;
      if (petrol && electric) return true;
    }
    return false;
  }, [apiScooters, blocked, isElectricScooter]);

  const availableScooters = useMemo(
    () =>
      (apiScooters ?? [])
        .filter(
          (s) =>
            !blocked.has(s.name) &&
            s.baseStatus === "rental_pool" &&
            !s.archivedAt &&
            (powerFilter === "all" ||
              (powerFilter === "electric") === isElectricScooter(s)) &&
            matchesModel(s),
        )
        // 13.10: по арендному номеру — 1, 2, 3… (раньше — как пришли с сервера)
        .sort((a, b) => compareByRentalNumber(a, b))
        .map((s) => ({
          name: s.name,
          model: s.model,
          rentalSlot: s.rentalSlot ?? undefined,
          exRentalSlot: s.exRentalSlot ?? undefined,
          electric: isElectricScooter(s),
          modelName: modelNameOf(s),
        })),
    [apiScooters, blocked, matchesModel, powerFilter, isElectricScooter, modelNameOf],
  );

  /** Список моделей с количеством свободных скутеров — для чипов фильтра. */
  const modelChips = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of apiScooters ?? []) {
      if (
        blocked.has(s.name) ||
        s.baseStatus !== "rental_pool" ||
        s.archivedAt
      )
        continue;
      if (
        powerFilter !== "all" &&
        (powerFilter === "electric") !== isElectricScooter(s)
      )
        continue;
      const name = modelNameOf(s);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
  }, [apiScooters, blocked, powerFilter, isElectricScooter, modelNameOf]);

  // Заявка на бензиновую модель («jog» из анкеты) — сразу категория «Бензин»:
  // заказчик видел в «Все» электрички рядом с Jog и думал, что они «в Jog».
  useEffect(() => {
    if (initialModelFilter && LEGACY_MODELS.has(initialModelFilter)) setPowerFilter("petrol");
    // только при открытии окна
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Старое значение из заявки («jog») → кнопка настоящей модели, если она одна.
  useEffect(() => {
    if (!LEGACY_MODELS.has(scooterModelFilter)) return;
    const names = new Set(
      (apiScooters ?? [])
        .filter(
          (s) =>
            s.baseStatus === "rental_pool" &&
            !s.archivedAt &&
            s.model === scooterModelFilter &&
            !isElectricScooter(s),
        )
        .map((s) => modelNameOf(s)),
    );
    if (names.size === 1) setScooterModelFilter([...names][0]!);
  }, [apiScooters, scooterModelFilter, isElectricScooter, modelNameOf]);

  const [saving, setSaving] = useState(false);
  // v0.9.4: после создания аренды СРАЗУ показываем «Договор + Акт» поверх
  // модалки (единый flow печати для ВСЕХ точек входа: Topbar, заявка,
  // карточка скутера, мобилка — раньше договор всплывал только при создании
  // со страницы Аренды). onCreated/закрытие вызываем уже после превью.
  const [createdRental, setCreatedRental] = useState<Rental | null>(null);

  /**
   * Правка 27.08: у клиента уже есть открытая аренда. API отдаёт 409
   * client_busy, и вместо глухой ошибки спрашиваем оператора: закрыть
   * прошлую или это правда вторая единица.
   */
  const [secondRentalAsk, setSecondRentalAsk] = useState<{
    rentalId: number;
    message: string;
  } | null>(null);

  const handleSave = async (allowSecondForClient = false) => {
    if (!canSave || !scooterName || saving) return;
    setSaving(true);

    // equipmentJson отправляем через rentalsStore в API (он прокинет в equipmentJson)
    const equipmentJson = equipmentSelected.map((e) => ({
      itemId: e.id,
      name: e.name,
      price: e.isFree ? 0 : e.price,
      free: e.isFree,
    }));
    const equipmentLegacyNames = equipmentSelected.map((e) => e.name);

    try {
      // ASYNC: ждём реальный ID из API. Stub-id (Date.now()) не подходит,
      // потому что родитель сразу открывает превью документа по ID,
      // а API не знает таких локальных ID — отдаст 404, превью повиснет.
      const created = await addRentalAsync({
        clientId: clientId!,
        scooterId: selectedScooter?.id,
        scooter: scooterName,
        model,
        start,
        startTime,
        endPlanned,
        status: "active",
        // v0.4.25: rateUnit='week' если оператор выбрал недельный
        // произвольный тариф. tariffPeriod ставим 'week' для совместимости.
        tariffPeriod: isWeeklyCustom ? "week" : period,
        rate,
        rateUnit: isWeeklyCustom ? "week" : "day",
        // #168: пометка «свой тариф» — оператор задал ставку вручную.
        customTariff: customMode,
        days,
        sum,
        deposit: depositMode === "sum" ? depositSum : 0,
        depositItem:
          depositMode === "item" ? depositItemText.trim() || null : null,
        equipment: equipmentLegacyNames,
        equipmentJson,
        // Смешанная оплата: способ аренды — по большей доле (его берут
        // продления), сами доли уходят отдельно и пишутся двумя платежами.
        clientDeposit: wallet.amount || undefined,
        expectedBalance: wallet.amount ? wallet.balance : undefined,
        paymentMethod: fullDeposit ? "deposit" : splitValid
          ? splitCash >= splitTransfer
            ? "cash"
            : "transfer"
          : (paymentMethod ?? "cash"),
        paymentSplit: splitValid ? { cash: splitCash, transfer: splitTransfer } : null,
        note: note.trim() || undefined,
        contractUploaded: false,
        paymentConfirmed: null,
        allowSecondForClient,
      });
      // НЕ закрываем сразу: показываем превью договора поверх (z-120).
      // onCreated(created) + requestClose() вызовем при закрытии превью.
      setCreatedRental(created);
      setSecondRentalAsk(null);
    } catch (e) {
      const err = e as ApiError;
      const body = err?.body as
        | { error?: string; message?: string; rentalId?: number }
        | undefined;
      if (err?.status === 409 && body?.error === "client_busy") {
        setSecondRentalAsk({
          rentalId: body.rentalId ?? 0,
          message: body.message ?? "У клиента уже есть открытая аренда.",
        });
      } else {
        toast.error(
          "Не удалось создать аренду",
          (e as Error).message ?? "Попробуйте ещё раз",
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={cn(
        "fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto overflow-x-hidden bg-ink/55 p-0 backdrop-blur-sm sm:p-6",
        tabletLayout && TABLET_DIALOG_OVERLAY,
        closing ? "animate-backdrop-out" : "animate-backdrop-in",
      )}
    >
      <div
        className={cn(
          // Мобайл: полноэкранно (min-h-100dvh, без скруглений). Десктоп: карточка 780.
          "min-h-[100dvh] w-full overflow-hidden bg-surface shadow-card-lg sm:min-h-0 sm:max-w-[780px] sm:rounded-2xl",
          tabletLayout && TABLET_DIALOG_PANEL,
          // телефон: шапка и кнопки на месте, едет только шаг; кнопки — у низа
          stepMode && !tabletLayout && "flex h-[100dvh] flex-col",
          closing ? "animate-modal-out" : "animate-modal-in",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {tabletLayout ? (
          <TabletWizardHeader
            title="Новая аренда"
            step={step}
            onClose={requestClose}
            steps={[
              { title: "Клиент", value: client?.name ?? null },
              {
                title: "Скутер",
                value: scooterName
                  ? `${selectedScooter ? modelNameOf(selectedScooter) : MODEL_LABEL[model]}${selectedScooter?.rentalSlot ? ` №${selectedScooter.rentalSlot}` : ""}`
                  : null,
              },
              {
                title: "Срок",
                value: clientId != null && scooterName ? `${days} ${plural(days, ["день", "дня", "дней"])} · ${sum.toLocaleString("ru-RU")} ₽` : null,
              },
              {
                title: "Выдача",
                value: clientId != null && scooterName && step > 4
                  ? [
                      equipmentSelected.length ? equipmentSelected.map((e) => e.name).join(", ") : null,
                      depositMode === "sum"
                        ? `залог ${depositSum.toLocaleString("ru-RU")} ₽`
                        : `залог: ${depositItemText.trim() || "предмет"}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : null,
              },
              {
                title: "Оплата",
                value: paymentLabel,
              },
            ]}
            canOpen={(n) => {
              for (let i = 1; i < n; i++) if (!canAdvanceStep(i)) return false;
              return true;
            }}
            onStep={setStep}
          />
        ) : (
        <div className="flex items-center gap-3 border-b border-border bg-surface-soft px-5 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-ink">
              Новая аренда
            </div>
            <div className="text-[11px] text-muted-2">
              {stepMode
                ? `Шаг ${step} из ${STEP_TITLES.length}`
                : "заполните 4 блока — ставка и сумма рассчитываются автоматически"}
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
        )}

        {/* Мобильный прогресс шагов мастера (на планшете — шаги в шапке) */}
        {stepMode && !tabletLayout && (
          <div
            className={cn(
              "flex items-center gap-2 border-b border-border bg-surface px-4 py-2.5",
              tabletLayout && "px-7 py-3",
            )}
          >
            {STEP_TITLES.map((t, i) => {
              const n = i + 1;
              const done = n < step;
              const cur = n === step;
              return (
                <div key={t} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                  <div className="flex w-full items-center">
                    <div
                      className={cn(
                        "h-1.5 flex-1 rounded-full",
                        done || cur ? "bg-blue-600" : "bg-surface-soft",
                      )}
                    />
                  </div>
                  <span
                    className={cn(
                      "truncate text-[10px] font-semibold",
                      cur ? "text-blue-600" : done ? "text-ink-2" : "text-muted-2",
                    )}
                  >
                    {n}. {t}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className={tabletLayout ? "flex min-h-0 flex-1" : "contents"}>
        <div
          className={cn(
            "max-h-[calc(100vh-220px)] overflow-y-auto px-5 py-4 sm:max-h-[calc(100vh-220px)]",
            stepMode && !tabletLayout && "!max-h-none min-h-0 flex-1",
            // Планшет: один шаг на весь экран, крупно (.tab-xl — шкала
            // шрифтов и высот под палец, см. index.css). Прокручивается
            // только сам шаг, шапка с шагами и кнопки стоят на месте.
            tabletLayout &&
              "tab-xl scrollbar-thin min-h-0 flex-1 !max-h-none px-10 py-8",
          )}
        >
          {/* 1 Клиент */}
          <div className={colCls}>
          <Section num={1} title="Клиент" mobile={stepMode} current={step} className={sectionCls} big={stepMode} bigTablet={tabletLayout}>
            {client ? (
              <ClientChip
                client={client}
                onRemove={() => {
                  setClientId(null);
                  setClientQuery("");
                }}
              />
            ) : isMobile ? (
              <MobileClientPicker
                query={clientQuery}
                onQuery={setClientQuery}
                clients={filteredClients}
                onPick={(id) => {
                  setClientId(id);
                  // как в приложениях: выбрал — сразу следующий шаг
                  const c = allClients.find((x) => x.id === id);
                  if (stepMode && !c?.blacklisted) setStep(2);
                }}
                onNew={() => setNewClientOpen(true)}
                tablet={tabletLayout}
              />
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search
                      size={14}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-2"
                    />
                    <input
                      type="text"
                      value={clientQuery}
                      onChange={(e) => {
                        setClientQuery(e.target.value);
                        setClientOpen(true);
                      }}
                      onFocus={() => setClientOpen(true)}
                      placeholder="Кликните для списка или начните печатать имя/телефон…"
                      className="h-9 w-full rounded-[10px] border border-border bg-surface pl-9 pr-3 text-[13px] text-ink outline-none focus:border-blue-600"
                    />
                    {clientOpen && (
                      <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-[320px] animate-toast-in overflow-y-auto rounded-[10px] border border-border bg-surface shadow-card-lg">
                        {filteredClients.length === 0 ? (
                          <div className="px-3 py-4 text-center text-[12px] text-muted">
                            не найдено — создайте нового
                          </div>
                        ) : (
                          <>
                          {clientQuery.trim().length < 2 && (
                            <div className="sticky top-0 border-b border-border bg-surface-soft px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-2">
                              Свободные клиенты ({filteredClients.length})
                            </div>
                          )}
                          {filteredClients.map((c) => {
                            // v0.5.6: метка о непогашенном ущербе. Если у
                            // клиента висит долг по прошлым актам — красный
                            // бейдж, чтобы оператор подумал прежде чем
                            // выдавать ему новый скутер.
                            const debt = clientOwes(c);
                            const hasDebt = debt > 0;
                            return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setClientId(c.id);
                                setClientOpen(false);
                              }}
                              className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-blue-50"
                              title={
                                hasDebt
                                  ? `Висит долг в «Должниках»: ${debt.toLocaleString("ru-RU")} ₽`
                                  : undefined
                              }
                            >
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-soft text-[10px] font-bold text-ink-2">
                                {initialsOf(c.name)}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[13px] font-semibold text-ink">
                                  {c.name}
                                </div>
                                <div className="text-[11px] text-muted-2 tabular-nums">
                                  {c.phone}
                                </div>
                              </div>
                              {hasDebt && (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-soft px-2 py-0.5 text-[10px] font-bold text-red-ink tabular-nums">
                                  ⚠ долг {debt.toLocaleString("ru-RU")} ₽
                                </span>
                              )}
                              <span className="shrink-0 text-[11px] font-semibold text-muted-2">
                                {c.rating}
                              </span>
                            </button>
                            );
                          })}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewClientOpen(true)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-[10px] bg-ink px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-ink-2"
                  >
                    <UserPlus size={14} /> Новый клиент
                  </button>
                </div>
                {clientQuery.trim().length < 2 && (
                  <div className="text-[11px] text-muted-2">
                    Введите минимум 2 символа для поиска. Клиенты в чёрном
                    списке не предлагаются.
                  </div>
                )}
              </div>
            )}
            {blacklistedClient && (
              <div className="mt-2 rounded-[10px] bg-red-soft/70 px-3 py-2 text-[12px] text-red-ink">
                Клиент в чёрном списке — аренда запрещена
              </div>
            )}
          </Section>

          {/* 2 Скутер */}
          <Section num={2} title="Скутер" mobile={stepMode} current={step} className={sectionCls} big={stepMode} bigTablet={tabletLayout}>
            {scooterName ? (
              <button
                type="button"
                onClick={() => setScooterName(null)}
                className="flex w-full items-center justify-between rounded-[10px] bg-blue-50 px-3 py-2.5 text-left"
              >
                <div>
                  <div className="text-[13px] font-semibold text-ink">
                    <ScooterName
                      name={scooterName}
                      number={selectedScooter?.rentalSlot ?? undefined}
                      size="sm"
                    />
                  </div>
                  <div className="text-[11px] text-muted-2">
                    {selectedScooter ? modelNameOf(selectedScooter) : MODEL_LABEL[model]} · тариф{" "}
                    {TARIFF_PERIOD_LABEL[ratePeriod]} · {rate} ₽/сут
                  </div>
                </div>
                <X size={14} className="text-muted-2" />
              </button>
            ) : isMobile ? (
              <MobileScooterPicker
                scooters={availableScooters}
                modelChips={modelChips}
                filter={scooterModelFilter}
                onFilter={setScooterModelFilter}
                power={powerFilter}
                onPower={hasBothPower ? setPowerFilter : undefined}
                onPick={(name) => {
                  setScooterName(name);
                  if (stepMode) setStep(3);
                }}
                tablet={tabletLayout}
              />
            ) : (
              <>
              {hasBothPower && (
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ["all", "Все"],
                      ["petrol", "Бензин"],
                      ["electric", "Электро"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setPowerFilter(key);
                        setScooterModelFilter("");
                      }}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                        powerFilter === key
                          ? "border-blue-600 bg-blue-50 text-blue-700"
                          : "border-border bg-surface text-muted hover:border-blue-600/40",
                      )}
                    >
                      {key === "electric" && <ElectricMark size="sm" />}
                      {key === "petrol" && <PetrolMark size="sm" />}
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {modelChips.length > 1 && (
                <div className="mb-2 flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setScooterModelFilter("")}
                    className={cn(
                      "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                      scooterModelFilter === ""
                        ? "bg-ink text-white"
                        : "bg-surface-soft text-muted-2 hover:text-ink",
                    )}
                  >
                    Все ({modelChips.reduce((s, [, c]) => s + c, 0)})
                  </button>
                  {modelChips.map(([m, count]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setScooterModelFilter(m)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                        scooterModelFilter === m
                          ? "bg-ink text-white"
                          : "bg-surface-soft text-muted-2 hover:text-ink",
                      )}
                    >
                      {MODEL_LABEL[m as ScooterModel] ?? m} ({count})
                    </button>
                  ))}
                </div>
              )}
              <div className="flex max-h-[160px] flex-wrap gap-1.5 overflow-y-auto rounded-[10px] border border-border p-2">
                {availableScooters.length === 0 ? (
                  <div className="w-full py-4 text-center text-[12px] text-muted">
                    нет свободных скутеров
                  </div>
                ) : (
                  availableScooters.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => setScooterName(s.name)}
                      className="rounded-full bg-surface-soft px-2.5 py-1 text-[11px] font-semibold text-ink transition-colors hover:bg-blue-50 hover:text-blue-700"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {s.electric && <ElectricMark size="sm" />}
                        <ScooterName
                          name={s.name}
                          number={s.rentalSlot}
                          size="sm"
                        />
                      </span>
                    </button>
                  ))
                )}
              </div>
              </>
            )}
          </Section>

          {/* 3 Срок и тариф */}
          <Section num={3} title="Срок и тариф" mobile={stepMode} current={step} className={sectionCls} big={stepMode} bigTablet={tabletLayout}>
            <div
              className={cn(
                "grid grid-cols-2 gap-3 sm:grid-cols-3",
                // Планшет стоя: в колонке шириной ~370px три поля в ряд не
                // помещаются — дата обрезалась до «21.09.202».
                tabletLayout && "portrait:grid-cols-2 portrait:[&>label:first-child]:col-span-2",
              )}
            >
              <label className="text-[12px] font-semibold text-ink">
                Дата выдачи
                <div className="mt-1">
                  <DatePicker
                    value={ruToIso(start)}
                    onChange={(iso) =>
                      setStart(iso ? isoToRu(iso) : todayRuDate())
                    }
                    clearable={false}
                  />
                </div>
              </label>
              <label className="text-[12px] font-semibold text-ink">
                Время
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[10px] border border-border bg-surface px-3 text-[13px] text-ink outline-none focus:border-blue-600"
                />
                <div className="mt-1 text-[10px] text-muted-2">
                  то же время = дедлайн возврата
                </div>
              </label>
              {/* v0.4.25: в week-режиме поле означает «Срок, недель»;
                  под капотом days = weeks × 7. */}
              <label className="text-[12px] font-semibold text-ink">
                {customMode && customUnit === "week" ? "Срок, недель" : "Срок, дней"}
                <input
                  type="number"
                  min={1}
                  max={customMode && customUnit === "week" ? 26 : 90}
                  value={
                    customMode && customUnit === "week"
                      ? Math.max(1, Math.round(days / 7))
                      : days
                  }
                  onChange={(e) => {
                    const raw = Number(e.target.value) || 1;
                    if (customMode && customUnit === "week") {
                      const weeks = Math.max(1, Math.min(26, raw));
                      setDays(weeks * 7);
                    } else {
                      setDays(Math.max(MIN_RENTAL_DAYS, raw));
                    }
                  }}
                  className="mt-1 h-9 w-full rounded-[10px] border border-border bg-surface px-3 text-[13px] text-ink outline-none focus:border-blue-600"
                />
                <div className="mt-1 text-[10px] text-muted-2">
                  {customMode && customUnit === "week"
                    ? `= ${days} дн (× 7)`
                    : `минимум ${MIN_RENTAL_DAYS} ${MIN_RENTAL_DAYS === 1 ? "сутки" : "суток"}`}
                </div>
              </label>
            </div>
            {/*
              Тарифы показываем только когда выбран конкретный скутер —
              ставки берутся из его модели (modelFromCatalog).
              До выбора показывать «эталонную сетку TARIFF» нет смысла:
              у каждой модели свои цены, общий прайс вводит в заблуждение.
            */}
            {selectedScooter && modelFromCatalog && (
              <>
                <div className="mt-3 text-[10.5px] font-semibold uppercase tracking-wider text-muted-2">
                  Тариф подбирается по числу дней автоматически
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(["day", "short", "week", "month"] as const).map((p) => {
                    const rateP =
                      p === "day"
                        ? modelFromCatalog.dayRate
                        : p === "short"
                          ? modelFromCatalog.shortRate
                          : p === "week"
                            ? modelFromCatalog.weekRate
                            : modelFromCatalog.monthRate;
                    // Активен ровно тот тир, что соответствует числу дней
                    // (и только если тариф не задан вручную). Остальные —
                    // визуально «заблокированы» (замок + приглушение), чтобы
                    // оператор видел: к этому сроку они не применяются.
                    const active = !customMode && p === ratePeriod;
                    return (
                      <div
                        key={p}
                        aria-disabled={!active}
                        className={cn(
                          "relative rounded-[10px] border px-3 py-2 text-[11px] transition-colors",
                          active
                            ? "border-blue-500 bg-blue-50 text-blue-700 ring-1 ring-blue-500"
                            : "border-transparent bg-surface-soft text-muted-2 opacity-55",
                        )}
                      >
                        <span className="absolute right-1.5 top-1.5">
                          {active ? (
                            <Check size={12} className="text-blue-600" />
                          ) : (
                            <Lock size={10} className="text-muted-2/60" />
                          )}
                        </span>
                        <div className="pr-4 font-semibold uppercase tracking-wider">
                          {TARIFF_PERIOD_LABEL[p]}
                        </div>
                        <div className="mt-0.5 tabular-nums">{rateP} ₽/сут</div>
                      </div>
                    );
                  })}
                </div>
                {customMode && (
                  <div className="mt-2 rounded-[8px] bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-700">
                    Тариф задан вручную — стандартные ставки модели не
                    применяются.
                  </div>
                )}
              </>
            )}
            {!selectedScooter && (
              <div className="mt-3 rounded-[10px] bg-surface-soft px-3 py-2 text-[12px] text-muted-2">
                Выберите скутер выше — тарифы подтянутся из его модели.
              </div>
            )}
            {/* v0.4.25: чекбокс «Произвольный тариф» (как было) +
                переключатель единицы измерения «₽/сут / ₽/нед» внутри.
                В режиме «нед» поле «Срок» означает НЕДЕЛИ. */}
            <div className="mt-3 flex items-start gap-2 rounded-[10px] border border-border bg-surface-soft p-2">
              <label className="flex min-h-8 cursor-pointer items-center gap-2">
                <Switch
                  checked={customMode}
                  onChange={(v) => toggleCustomMode(v)}
                  label="Произвольный тариф"
                />
                <span className="text-[12px] font-semibold">
                  Произвольный тариф
                </span>
              </label>
              {customMode && (
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={customRate}
                    onChange={(e) =>
                      setCustomRate(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder="3000"
                    className="h-8 w-24 rounded-[8px] border border-border bg-surface px-2 text-[12px] tabular-nums text-ink outline-none focus:border-blue-600"
                  />
                  <div className="inline-flex rounded-[8px] bg-white p-0.5 ring-1 ring-border">
                    {(["day", "week"] as const).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => switchCustomUnit(u)}
                        className={cn(
                          "rounded-[6px] px-2 py-1 text-[11px] font-semibold transition-colors",
                          customUnit === u
                            ? "bg-blue-600 text-white"
                            : "text-muted hover:text-ink",
                        )}
                      >
                        {u === "day" ? "₽/сут" : "₽/нед"}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-[13px]">
              <Calc
                label="Ставка"
                value={`${rate} ₽/${isWeeklyCustom ? "нед" : "сут"}`}
              />
              <Calc
                label="Возврат"
                value={`${endPlanned} ${startTime}`}
                hint={`+${days} дн от ${start} ${startTime}`}
              />
              <Calc
                label="Итог"
                value={`${sum.toLocaleString("ru-RU")} ₽`}
                hint={
                  isWeeklyCustom
                    ? equipmentPerDay > 0
                      ? `${rate}×${weeks} нед + ${equipmentPerDay}×${days}`
                      : `${rate} × ${weeks} нед`
                    : equipmentPerDay > 0
                      ? `(${rate}+${equipmentPerDay}) × ${days}`
                      : `${rate} × ${days}`
                }
                emphasize
              />
            </div>
            {equipmentPerDay > 0 && (
              <div className="mt-2 rounded-[10px] bg-blue-50 px-3 py-2 text-[12px] text-blue-700">
                Платная экипировка добавляет{" "}
                <b>+{equipmentPerDay} ₽/сут</b> · {" "}
                <b>+{equipmentExtra.toLocaleString("ru-RU")} ₽</b> выручки
                за {days} {plural(days, ["день", "дня", "дней"])}
                {equipmentSelected.filter((e) => !e.isFree).length > 0 && (
                  <>
                    {" "}
                    (
                    {equipmentSelected
                      .filter((e) => !e.isFree)
                      .map((e) => `${e.name} +${e.price} ₽`)
                      .join(", ")}
                    )
                  </>
                )}
              </div>
            )}
          </Section>
          </div>
          <div className={colCls}>

          {/* 4 Экипировка + залог + оплата */}
          <Section num={4} title="Экипировка, залог и оплата" mobile={stepMode} current={step} className={sectionCls} big={stepMode} bigTablet={tabletLayout}>
            <div>
              <div className={cn("mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-2", stepMode && "mb-3 text-[13px] text-ink-2")}>
                Выданная экипировка {equipmentExtra > 0 && (
                  <span className="text-blue-700">+{equipmentExtra}₽</span>
                )}
              </div>
              {!!shortages.length && <p role="alert" className="my-2 text-sm font-semibold text-red-600">
                Снимите недоступные позиции · {shortages.map(e => e.name).join(", ")}
              </p>}
              {equipmentCatalog.length === 0 ? (
                <div className="text-[12px] text-muted">
                  Каталог пуст — добавьте позиции в «Гараж → Экипировка».
                </div>
              ) : stepMode ? (
                /* 22.10 (заказчик): экипировку выбирают глазами — плитки с
                   фото, ценой и галочкой. Планшет — сетка квадратов, телефон —
                   лента вбок (как фото в заявке). */
                <div
                  className={cn(
                    tabletLayout
                      ? "grid grid-cols-4 gap-3 portrait:grid-cols-4"
                      : "no-scrollbar -mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-1",
                  )}
                >
                  {equipmentCatalog
                    .filter((e) => e.quickPick || equipmentIds.includes(e.id))
                    .map((e) => (
                      <EquipmentTile
                        key={e.id}
                        item={e}
                        on={equipmentIds.includes(e.id)}
                        tablet={tabletLayout}
                        onToggle={() =>
                          setEquipmentIds((prev) =>
                            prev.includes(e.id) ? prev.filter((x) => x !== e.id) : [...prev, e.id],
                          )
                        }
                      />
                    ))}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {equipmentCatalog
                    .filter((e) => e.quickPick || equipmentIds.includes(e.id))
                    .map((e) => {
                      const on = equipmentIds.includes(e.id);
                      return (
                        <button
                          key={e.id}
                          disabled={!on && unavailable(e)}
                          type="button"
                          onClick={() =>
                            setEquipmentIds((prev) =>
                              on ? prev.filter((x) => x !== e.id) : [...prev, e.id],
                            )
                          }
                          title={e.isFree ? "бесплатно" : `+${e.price}₽`}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-semibold transition-colors",
                            on
                              ? "bg-blue-600 text-white"
                              : "bg-surface-soft text-muted hover:bg-border",
                          )}
                        >
                          {on && <Check size={11} />} {e.name} {unavailable(e) && "· Нет в наличии"}
                          {!e.isFree && (
                            <span className="opacity-70">+{e.price}₽</span>
                          )}
                        </button>
                      );
                    })}
                </div>
              )}
            </div>

          </Section>
          {/* 5 Залог (на компьютере — продолжение блока 4, без своего заголовка) */}
          <Section num={4} title="Залог" mobile={stepMode} current={step} className={sectionCls} headless={!stepMode}>
            <div className={cn(!stepMode && "mt-3")}>
              <div
                className={cn(
                  "mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-2",
                  // мастер: подзаголовок второй половины шага «Выдача»
                  stepMode && "mb-3 text-[13px] text-ink-2",
                )}
              >
                Залог
              </div>
              <div className="mb-2 inline-flex rounded-full bg-surface-soft p-0.5">
                <button
                  type="button"
                  onClick={() => setDepositMode("sum")}
                  className={cn(
                    "rounded-full px-3 py-1 text-[12px] font-semibold transition-colors",
                    depositMode === "sum"
                      ? "bg-ink text-white"
                      : "text-muted hover:text-ink",
                  )}
                >
                  Сумма
                </button>
                <button
                  type="button"
                  onClick={() => setDepositMode("item")}
                  className={cn(
                    "rounded-full px-3 py-1 text-[12px] font-semibold transition-colors",
                    depositMode === "item"
                      ? "bg-ink text-white"
                      : "text-muted hover:text-ink",
                  )}
                >
                  Предмет
                </button>
              </div>
              {depositMode === "sum" ? (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={depositSum}
                    onChange={(e) =>
                      setDepositSum(Math.max(0, Number(e.target.value) || 0))
                    }
                    className={cn(
                      "h-9 w-40 rounded-[10px] border border-border bg-surface px-3 text-[13px] outline-none focus:border-blue-600",
                      // мастер: сумма залога — крупно, это главное на шаге
                      stepMode && "!h-14 !w-52 rounded-2xl text-[20px] font-bold tabular-nums",
                    )}
                  />
                  <span className="text-[12px] text-muted-2">₽</span>
                  <button
                    type="button"
                    onClick={() => setDepositSum(2000)}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-soft px-3 py-1 text-[11px] font-semibold text-ink-2 hover:bg-blue-50 hover:text-blue-700"
                  >
                    2000₽
                  </button>
                </div>
              ) : (
                <input
                  type="text"
                  value={depositItemText}
                  onChange={(e) => setDepositItemText(e.target.value)}
                  maxLength={200}
                  placeholder="Например: паспорт, iPhone, ключи от квартиры"
                  className="h-9 w-full rounded-[10px] border border-border bg-surface px-3 text-[13px] outline-none focus:border-blue-600"
                />
              )}
            </div>
          </Section>
          {/* 6 Оплата */}
          <Section num={5} title="Оплата" mobile={stepMode} current={step} className={sectionCls} big={stepMode} bigTablet={tabletLayout} headless={!stepMode}>
            <div className={cn(!stepMode && "mt-3")} data-rental-pay>
              {wallet.max > 0 && <div className="mb-3 space-y-3">
                <DepositChoice value={wallet} disabled={saving} onChange={() => setSplitCashStr("")}/>
                {wallet.enabled && !wallet.invalid && <div aria-live="polite" className="flex items-center justify-between gap-2 text-sm font-medium">
                  {due ? "Доплата за аренду" : "Аренда покрыта депозитом"}
                  <strong className="text-xl tabular-nums text-blue-700">{due.toLocaleString("ru-RU")} ₽</strong>
                </div>}
              </div>}
              {!fullDeposit && <>
              <div className={cn("mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-2", stepMode && "hidden")}>
                Способ оплаты
                {payChoice === null && (
                  <span className="rounded-full bg-orange-soft px-1.5 py-0.5 text-[9px] font-bold normal-case text-orange-ink">
                    выберите
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "cash", label: "Наличные", Icon: Banknote },
                    { id: "transfer", label: "Перевод", Icon: CreditCard },
                    { id: "split", label: "Разделить", Icon: ArrowLeftRight },
                  ] as const
                ).map((o) => {
                  const active = payChoice === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => {
                        if (o.id === "split") {
                          setSplitMode(true);
                          setPaymentMethod(null);
                          if (!splitCashStr && due > 1) setSplitCashStr(String(Math.floor(due / 2)));
                        } else {
                          setSplitMode(false);
                          setPaymentMethod(o.id);
                        }
                      }}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-[10px] px-2 font-semibold transition-colors",
                        isMobile ? "h-12 text-[13.5px]" : "h-10 text-[12.5px]",
                        active
                          ? "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-600"
                          : payChoice === null
                            ? "bg-orange-soft/40 text-ink ring-1 ring-inset ring-orange-ink/30 hover:bg-orange-soft/60"
                            : "bg-surface-soft text-muted hover:bg-border",
                      )}
                    >
                      <o.Icon size={isMobile ? 16 : 14} className="shrink-0" />
                      <span className="truncate">{o.label}</span>
                    </button>
                  );
                })}
              </div>
              {splitMode && (
                <div className="mt-2 grid grid-cols-2 gap-2 rounded-xl border border-blue-200 bg-blue-50/40 p-2.5" data-rental-split>
                  <label className="flex flex-col gap-1">
                    <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-2">
                      <Banknote size={11} /> Наличными
                    </span>
                    <span className="flex items-center gap-1 rounded-lg border border-border bg-surface px-2 focus-within:border-blue-600">
                      <input
                        inputMode="numeric"
                        value={splitCashStr}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setSplitCashStr(e.target.value.replace(/\D/g, "").slice(0, 7))}
                        aria-label="Наличными"
                        className={cn(
                          "w-full bg-transparent font-bold tabular-nums text-ink outline-none",
                          isMobile ? "h-11 text-[16px]" : "h-9 text-[14px]",
                        )}
                      />
                      <span className="text-[12px] text-muted">₽</span>
                    </span>
                  </label>
                  <div className="flex flex-col gap-1">
                    <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-2">
                      <CreditCard size={11} /> Переводом
                    </span>
                    <span
                      className={cn(
                        "flex items-center justify-between rounded-lg bg-surface-soft px-2",
                        isMobile ? "h-11" : "h-9",
                      )}
                    >
                      <span className={cn("font-bold tabular-nums text-ink", isMobile ? "text-[16px]" : "text-[14px]")}>
                        {Math.max(0, splitTransfer).toLocaleString("ru-RU")}
                      </span>
                      <span className="text-[12px] text-muted">₽</span>
                    </span>
                  </div>
                  <div className="col-span-2 text-[11px] font-semibold">
                    {splitValid ? (
                      <span className="text-muted">
                        Всего {due.toLocaleString("ru-RU")} ₽ — пройдут двумя платежами: наличные и перевод.
                      </span>
                    ) : (
                      <span className="text-orange-ink">
                        Обе части больше нуля, вместе — {due.toLocaleString("ru-RU")} ₽.
                      </span>
                    )}
                  </div>
                </div>
              )}
              </>}
            </div>
            <div className="mt-3">
              <label className="text-[12px] font-semibold text-ink">
                Заметка (необязательно)
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Например: планирует продление на второй срок"
                  rows={2}
                  className="mt-1 w-full resize-y rounded-[10px] border border-border bg-surface px-3 py-2 text-[13px] text-ink outline-none placeholder:text-muted-2 focus:border-blue-600"
                />
              </label>
            </div>
            <div className="mt-3 flex items-center justify-between rounded-[10px] bg-surface-soft px-3 py-2 text-[12px]">
              <span className="text-muted">
                Залог {depositMode === "item" ? "(предмет)" : "(возвращается без ущерба)"}
              </span>
              <span className="font-bold tabular-nums text-ink">
                {depositMode === "sum"
                  ? `${depositSum.toLocaleString("ru-RU")} ₽`
                  : depositItemText.trim() || "—"}
              </span>
            </div>

            {/* Сводка заказа на мобиле — обзор перед созданием. Планшет лёжа
                видит её справа постоянно — здесь не дублируем. */}
            {isMobile && (
              <div className={cn(tabletLayout && "landscape:hidden")}>
              <OrderSummary
                clientName={client?.name ?? "—"}
                scooterName={scooterName}
                scooterNumber={selectedScooter?.rentalSlot ?? undefined}
                model={selectedScooter ? modelNameOf(selectedScooter) : MODEL_LABEL[model]}
                period={`${start} ${startTime} → ${endPlanned} ${startTime}`}
                days={days}
                rate={rate}
                rateUnit={isWeeklyCustom ? "нед" : "сут"}
                deposit={
                  depositMode === "sum"
                    ? `${depositSum.toLocaleString("ru-RU")} ₽`
                    : depositItemText.trim() || "предмет не указан"
                }
                payment={paymentLabel ?? "—"}
                total={due}
              />
              </div>
            )}
          </Section>
          </div>
        </div>
        {tabletLayout && (
          <TabletOrderAside
            onStep={setStep}
            canOpen={(n) => {
              for (let i = 1; i < n; i++) if (!canAdvanceStep(i)) return false;
              return true;
            }}
            rows={[
              { step: 1, label: "Клиент", value: client?.name ?? null },
              {
                step: 2,
                label: "Скутер",
                value: scooterName ? (
                  <span className="inline-flex items-center gap-1.5">
                    <ScooterName name={scooterName} number={selectedScooter?.rentalSlot ?? undefined} size="sm" />
                  </span>
                ) : null,
              },
              { step: 3, label: "Выдача", value: clientId != null && scooterName ? `${start} ${startTime}` : null },
              { step: 3, label: "Возврат", value: clientId != null && scooterName ? `${endPlanned} ${startTime}` : null },
              { step: 4, label: "Экипировка", value: equipmentSelected.length ? equipmentSelected.map((e) => e.name).join(", ") : clientId != null && scooterName && step > 4 ? "без экипировки" : null },
              { step: 3, label: "Тариф", value: scooterName ? `${rate} ₽/${isWeeklyCustom ? "нед" : "сут"} × ${isWeeklyCustom ? `${weeks} нед` : `${days} дн`}` : null },
              {
                step: 4,
                label: "Залог",
                value:
                  depositMode === "sum"
                    ? `${depositSum.toLocaleString("ru-RU")} ₽`
                    : depositItemText.trim() || null,
              },
              {
                step: 5,
                label: "Оплата",
                value: paymentLabel,
              },
            ]}
            total={scooterName ? due : null}
          />
        )}
        </div>

        {stepMode ? (
          /* Мобильный футер мастера: Назад · Далее (последний шаг — Создать). */
          <div
            className={cn(
              "flex items-center gap-2 border-t border-border bg-surface px-4 py-3 pb-[calc(12px+env(safe-area-inset-bottom))]",
              // Планшет: действия прижаты вправо, как в компьютерных мастерах,
              // и крупные — кнопка на всю ширину 1180px выглядит нелепо.
              tabletLayout && "justify-end gap-4 px-10 py-5",
            )}
          >
            {tabletLayout && scooterName && (
              // Стоя сводки справа нет — итог держим перед глазами внизу.
              <div className="mr-auto hidden flex-col portrait:flex">
                <span className="text-[14px] font-semibold text-muted-2">Принять за аренду</span>
                <span className="font-display text-[28px] font-extrabold leading-none tabular-nums text-ink">
                  {due.toLocaleString("ru-RU")} ₽
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => (step === 1 ? requestClose() : setStep((s) => s - 1))}
              className={cn(
                "flex min-h-[48px] items-center justify-center gap-1 rounded-xl border border-border px-4 text-[14px] font-semibold text-muted active:bg-surface-soft",
                tabletLayout && "h-16 min-w-[190px] rounded-2xl text-[18px]",
              )}
            >
              <ChevronLeft size={tabletLayout ? 22 : 18} />
              {step === 1 ? "Отмена" : "Назад"}
            </button>
            {step < STEP_TITLES.length ? (
              <button
                type="button"
                disabled={!canAdvanceStep(step)}
                onClick={() => canAdvanceStep(step) && setStep((s) => s + 1)}
                className={cn(
                  "flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl text-[14px] font-bold transition-colors",
                  tabletLayout && "h-16 flex-none min-w-[320px] rounded-2xl text-[19px]",
                  canAdvanceStep(step)
                    ? "bg-blue-600 text-white active:bg-blue-700"
                    : "cursor-not-allowed bg-surface-soft text-muted-2",
                )}
              >
                Далее <ArrowRight size={tabletLayout ? 22 : 16} />
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSave || saving}
                onClick={() => void handleSave()}
                className={cn(
                  "flex min-h-[48px] flex-1 items-center justify-center rounded-xl text-[14px] font-bold transition-colors",
                  tabletLayout && "h-16 flex-none min-w-[320px] rounded-2xl text-[19px]",
                  canSave && !saving
                    ? "bg-blue-600 text-white active:bg-blue-700"
                    : "cursor-not-allowed bg-surface-soft text-muted-2",
                )}
              >
                Создать и выдать
              </button>
            )}
          </div>
        ) : (
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-soft px-5 py-3",
              tabletLayout && "px-7 py-4",
            )}
          >
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-[11px] text-muted-2",
                // Планшет стоя: подсказка упиралась в кнопки — прячем.
                tabletLayout && "portrait:hidden",
              )}
            >
              После создания нужно подтвердить выдачу (договор, аренда, залог).
            </span>
            <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
              <button
                type="button"
                onClick={requestClose}
                className={cn(
                  "rounded-full border border-border bg-surface px-4 py-1.5 text-[12px] font-semibold text-muted hover:bg-border",
                  tabletLayout && "h-14 min-w-[170px] text-[15px]",
                )}
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={!canSave}
                onClick={() => void handleSave()}
                className={cn(
                  "rounded-full px-4 py-1.5 text-[12px] font-semibold transition-colors",
                  tabletLayout && "h-14 min-w-[300px] text-[16px]",
                  canSave
                    ? "bg-blue-600 text-white hover:bg-blue-700"
                    : "cursor-not-allowed bg-surface-soft text-muted-2",
                )}
              >
                Создать и выдать
              </button>
            </div>
          </div>
        )}
      </div>

      {newClientOpen && (
        <AddClientModal
          onClose={() => setNewClientOpen(false)}
          // 22.10: анкета по шагам, а после неё — сразу к выбору скутера.
          saveLabel={tabletLayout ? "Сохранить и выбрать скутер →" : stepMode ? "Сохранить →" : undefined}
          onCreated={(c) => {
            setClientId(c.id);
            setClientQuery("");
            setNewClientOpen(false);
            if (stepMode && !c.blacklisted) setStep(2);
          }}
        />
      )}

      {/* v0.9.4: единый flow — сразу после создания аренды показываем
          «Договор + Акт» для печати (поверх модалки, z-120). При закрытии
          превью отдаём созданную аренду наверх и закрываем модалку. */}
      {createdRental && (
        <RentalContractPreview
          rentalId={createdRental.id}
          onClose={() => {
            onCreated?.(createdRental);
            requestClose();
          }}
        />
      )}

      {/* Правка 27.08: у клиента уже открыта аренда. Чаще всего это забытая
          незакрытая сделка — по ней потом двоятся долги и залог. Показываем,
          какая именно открыта, и требуем осознанного решения. */}
      {secondRentalAsk && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-ink/55 p-4 backdrop-blur-sm">
          <div className="w-full max-w-[420px] rounded-2xl bg-surface p-5 shadow-card-lg">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                <Lock size={18} />
              </span>
              <div className="min-w-0">
                <div className="font-display text-[17px] font-bold text-ink">
                  У клиента уже есть аренда
                </div>
                <p className="mt-1 text-[13px] leading-snug text-muted">
                  {secondRentalAsk.message}
                </p>
                <p className="mt-2 text-[12px] leading-snug text-muted-2">
                  Если прошлую сделку просто забыли закрыть — закройте её, иначе
                  долги и залог будут считаться по двум арендам сразу.
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
              <button
                type="button"
                onClick={() => setSecondRentalAsk(null)}
                className="h-11 flex-1 rounded-xl bg-blue-600 px-4 text-[14px] font-bold text-white active:scale-[0.99]"
              >
                Вернуться и проверить
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave(true)}
                className="h-11 flex-1 rounded-xl border border-border px-4 text-[14px] font-semibold text-ink disabled:opacity-60"
              >
                Это вторая единица
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────── Экипировка плитками (телефон и планшет, 22.10) ───────── */

function EquipmentTile({
  item,
  on,
  tablet,
  onToggle,
}: {
  item: ApiEquipmentItem;
  on: boolean;
  tablet: boolean;
  onToggle: () => void;
}) {
  const src = fileUrl(item.avatarThumbKey ?? item.avatarKey ?? null, { variant: "view" });
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={!on && unavailable(item)}
      aria-pressed={on}
      className={cn(
        "relative flex shrink-0 snap-start flex-col overflow-hidden rounded-2xl border-2 text-left transition-colors active:scale-[0.98]",
        tablet ? "w-auto" : "w-[132px]",
        on ? "border-blue-600 bg-blue-50" : "border-border bg-surface",
      )}
    >
      {/* планшет лёжа: плитка пониже — вместе с залогом шаг помещается на экран */}
      <span className={cn("relative flex w-full items-center justify-center bg-white p-2", tablet ? "h-[112px]" : "aspect-square")}>
        {src ? (
          <img src={src} alt={item.name} className="h-full w-full object-contain" />
        ) : (
          <Package size={tablet ? 44 : 34} strokeWidth={1.4} className="text-muted-2" />
        )}
        <span
          // размер — стилем: шкала .tab-xl поднимает h-8, и круг сплющивался
          style={{ width: tablet ? 34 : 28, height: tablet ? 34 : 28 }}
          className={cn(
            "absolute right-2 top-2 flex items-center justify-center rounded-full border-2 transition-colors",
            on ? "border-blue-600 bg-blue-600 text-white" : "border-border bg-white/90 text-transparent",
          )}
        >
          <Check size={tablet ? 18 : 15} strokeWidth={3} />
        </span>
      </span>
      <span className={cn("flex flex-col gap-0.5 px-3 pb-3 pt-2", tablet && "px-3.5")}>
        <span className={"line-clamp-2 text-[13.5px] font-bold leading-tight text-ink"}>
          {item.name}{unavailable(item) && <span className="block text-red-600">Нет в наличии</span>}
        </span>
        <span
          className={cn(
            // на планшете .tab-xl сам поднимет до 16.5 / 15.5px
            "text-[12.5px] font-semibold tabular-nums",
            item.isFree ? "text-green-ink" : "text-blue-700",
          )}
        >
          {item.isFree ? "бесплатно" : `+${item.price} ₽/сут`}
        </span>
      </span>
    </button>
  );
}

/* ───────── Планшет: шапка с шагами и сводка заказа (22.10) ───────── */

function TabletWizardHeader({
  title,
  step,
  steps,
  canOpen,
  onStep,
  onClose,
}: {
  title: string;
  step: number;
  steps: { title: string; value: string | null }[];
  /** Можно ли открыть шаг n (все предыдущие заполнены). */
  canOpen: (n: number) => boolean;
  onStep: (n: number) => void;
  onClose: () => void;
}) {
  return (
    <div className="shrink-0 border-b border-border bg-surface px-10 pb-5 pt-6">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-muted-2">
            Шаг {step} из {steps.length}
          </div>
          <div className="font-display text-[26px] font-extrabold leading-tight text-ink">{title}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-soft text-muted active:bg-border"
        >
          <X size={22} />
        </button>
      </div>
      {/* Шаги: нажимаются — можно вернуться к любому заполненному. */}
      <div className="mt-5 grid gap-3" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((st, i) => {
          const n = i + 1;
          const cur = n === step;
          const done = !cur && st.value != null && canOpen(n);
          const open = canOpen(n);
          return (
            <button
              key={st.title}
              type="button"
              disabled={!open}
              onClick={() => onStep(n)}
              className={cn(
                "flex min-w-0 items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition-colors",
                cur
                  ? "bg-blue-600 text-white shadow-[0_6px_18px_rgba(37,99,235,0.28)]"
                  : open
                    ? "bg-surface-soft text-ink active:bg-border"
                    : "bg-surface-soft/60 text-muted-2",
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[16px] font-extrabold",
                  cur ? "bg-white/20 text-white" : done ? "bg-green-ink text-white" : "bg-white text-muted",
                )}
              >
                {done ? <Check size={18} strokeWidth={3} /> : n}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[16px] font-bold leading-tight">{st.title}</span>
                <span
                  className={cn(
                    "block truncate text-[13.5px] leading-tight",
                    cur ? "text-white/75" : "text-muted",
                  )}
                >
                  {st.value ?? (cur ? "сейчас" : "—")}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TabletOrderAside({
  rows,
  total,
  canOpen,
  onStep,
}: {
  rows: { step: number; label: string; value: ReactNode | null }[];
  total: number | null;
  canOpen: (n: number) => boolean;
  onStep: (n: number) => void;
}) {
  return (
    <aside className="hidden w-[380px] shrink-0 flex-col border-l border-border bg-surface-soft/60 landscape:flex">
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-7 py-8">
        <div className="text-[13px] font-bold uppercase tracking-[0.12em] text-muted-2">Сводка заказа</div>
        <div className="mt-4 flex flex-col">
          {rows.map((r, i) => (
            <button
              key={i}
              type="button"
              disabled={!canOpen(r.step)}
              onClick={() => onStep(r.step)}
              className="flex min-h-[46px] items-center justify-between gap-3 border-b border-border/70 py-1.5 text-left last:border-0 active:opacity-70 disabled:active:opacity-100"
            >
              <span className="shrink-0 text-[15px] text-muted">{r.label}</span>
              <span
                className={cn(
                  "min-w-0 truncate text-right text-[16px] font-semibold",
                  r.value == null ? "text-muted-2" : "text-ink",
                )}
              >
                {r.value ?? "—"}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="shrink-0 border-t border-border bg-surface px-7 py-5">
        <div className="text-[14px] font-semibold text-muted-2">Принять за аренду</div>
        <div className="mt-0.5 font-display text-[38px] font-extrabold leading-none tabular-nums text-ink">
          {total != null ? `${total.toLocaleString("ru-RU")} ₽` : "—"}
        </div>
      </div>
    </aside>
  );
}

function Section({
  num,
  title,
  children,
  mobile,
  current,
  className,
  big,
  bigTablet,
  headless,
}: {
  num: number;
  title: string;
  children: React.ReactNode;
  // На мобиле (mobile=true) показываем только секцию активного шага current.
  mobile?: boolean;
  current?: number;
  /** Планшет: блок живёт в своей клетке сетки и прокручивается сам. */
  className?: string;
  /** Мастер (телефон и планшет): шаг — вопрос крупным заголовком. */
  big?: boolean;
  bigTablet?: boolean;
  /** Продолжение предыдущего блока на компьютере: без заголовка и отступа. */
  headless?: boolean;
}) {
  if (mobile && current != null && current !== num) return null;
  if (headless) return <section className={cn("-mt-5 mb-5 last:mb-0", className)}>{children}</section>;
  return (
    <section className={cn("mb-5 last:mb-0", className)}>
      {big && (
        <div className={cn("mb-4 flex items-center gap-3.5", bigTablet && "mb-6 gap-4")}>
          {STEP_ICONS[num - 1] && (() => {
            const { Icon, tone } = STEP_ICONS[num - 1]!;
            return (
              <span className={cn("flex shrink-0 items-center justify-center rounded-2xl", bigTablet ? "h-14 w-14" : "h-11 w-11", tone)}>
                <Icon size={bigTablet ? 27 : 21} strokeWidth={1.9} />
              </span>
            );
          })()}
          <h2
            className={cn(
              "font-display text-[23px] font-extrabold leading-tight tracking-tight text-ink",
              bigTablet && "text-[30px]",
            )}
          >
            {STEP_QUESTIONS[num - 1]}
          </h2>
        </div>
      )}
      {/* На мобиле номер-шага дублируется в прогресс-баре сверху — здесь скрываем. */}
      <header className={cn("mb-2 flex items-center gap-2", mobile && "hidden")}>
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-50 text-[11px] font-bold text-blue-700">
          {num}
        </span>
        <h3 className="font-display text-[16px] font-extrabold text-ink">
          {title}
        </h3>
      </header>
      <div>{children}</div>
    </section>
  );
}

function ClientChip({
  client: c,
  onRemove,
}: {
  client: Client;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-[10px] bg-blue-50 px-3 py-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[12px] font-bold text-ink">
        {initialsOf(c.name)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-semibold text-ink">
          {c.name}
          {c.blacklisted && (
            <span className="ml-2 text-[10px] font-bold text-red-ink">ЧС</span>
          )}
        </div>
        <div className="text-[11px] text-muted-2 tabular-nums">{c.phone}</div>
      </div>
      <button
        type="button"
        onClick={onRemove}
        className="flex h-7 w-7 items-center justify-center rounded-full text-muted-2 hover:bg-border"
        title="Сменить"
      >
        <X size={14} />
      </button>
    </div>
  );
}

function Calc({
  label,
  value,
  hint,
  emphasize,
}: {
  label: string;
  value: string;
  hint?: string;
  emphasize?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-[10px] px-3 py-2",
        emphasize ? "bg-blue-50 text-blue-700" : "bg-surface-soft text-ink",
      )}
    >
      <div className="text-[11px] text-muted-2">{label}</div>
      <div
        className={cn(
          "font-semibold tabular-nums",
          emphasize ? "text-[16px]" : "text-[13px]",
        )}
      >
        {value}
      </div>
      {hint && <div className="text-[10px] text-muted-2">{hint}</div>}
    </div>
  );
}

// ===== Мобильные шаги мастера (нативные UI, не показываются на десктопе) =====

function MobileClientPicker({
  query,
  onQuery,
  clients,
  onPick,
  onNew,
  tablet = false,
}: {
  query: string;
  onQuery: (v: string) => void;
  clients: Client[];
  onPick: (id: number) => void;
  onNew: () => void;
  /** Планшет: поиск и кнопка в строку, клиенты — в две колонки. */
  tablet?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className={cn(tablet && "flex items-center gap-3")}>
      <div className="relative flex-1">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-2"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Имя или телефон…"
          className="h-12 w-full rounded-xl border border-border bg-surface pl-10 pr-3 text-[15px] text-ink outline-none focus:border-blue-600"
        />
      </div>
      <button
        type="button"
        onClick={onNew}
        className={cn(
          "mt-2.5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 text-[14px] font-bold text-white active:bg-ink-2",
          tablet && "mt-0 h-12 w-auto shrink-0 px-6 text-[15px]",
        )}
      >
        <UserPlus size={16} /> Новый клиент
      </button>
      </div>
      <div
        className={cn(
          "flex flex-col gap-1.5",
          // Планшет: шаг во весь экран — клиенты плитками в две колонки,
          // прокручивается сам шаг.
          tablet && "grid grid-cols-2 gap-3",
        )}
      >
        {clients.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-6 text-center text-[13px] text-muted">
            Не найдено — создайте нового
          </div>
        ) : (
          clients.map((c) => {
            const debt = clientOwes(c);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onPick(c.id)}
                className={cn(
                  "flex items-center gap-3 rounded-xl border border-border bg-surface p-3 text-left active:bg-surface-soft",
                  tablet && "min-h-[84px] gap-4 rounded-2xl px-4 active:border-blue-600 active:bg-blue-50",
                )}
              >
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-soft text-[12px] font-bold text-ink-2",
                    tablet && "h-12 w-12",
                  )}
                >
                  {initialsOf(c.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-bold text-ink">{c.name}</div>
                  <div className="text-[12px] text-muted-2 tabular-nums">{c.phone}</div>
                </div>
                {debt > 0 && (
                  <span className="shrink-0 rounded-full bg-red-soft px-2 py-0.5 text-[10px] font-bold text-red-ink tabular-nums">
                    долг {debt.toLocaleString("ru-RU")} ₽
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

/** Старое поле модели (до каталога): так модель приходит из заявки. */
const LEGACY_MODELS = new Set(["jog", "gear", "honda", "tank"]);

function MobileScooterPicker({
  scooters,
  modelChips,
  filter,
  onFilter,
  power,
  onPower,
  onPick,
  tablet = false,
}: {
  scooters: {
    name: string;
    model: ScooterModel;
    rentalSlot?: number;
    exRentalSlot?: number;
    electric?: boolean;
    modelName?: string;
  }[];
  modelChips: [string, number][];
  filter: string;
  onFilter: (m: string) => void;
  /** Категория техники; onPower не задан — в парке один тип, выбор не нужен. */
  power: "all" | "petrol" | "electric";
  onPower?: (p: "all" | "petrol" | "electric") => void;
  onPick: (name: string) => void;
  /** Планшет: плитки техники прокручиваются внутри своей половины экрана. */
  tablet?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      {onPower && (
        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
          {(
            [
              ["all", "Все"],
              ["petrol", "Бензин"],
              ["electric", "Электро"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                onPower(key);
                onFilter("");
              }}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold",
                power === key
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : "border-border bg-surface text-muted",
              )}
            >
              {key === "electric" && <ElectricMark size="sm" />}
              {key === "petrol" && <PetrolMark size="sm" />}
              {label}
            </button>
          ))}
        </div>
      )}
      {modelChips.length > 1 && (
        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
          <button
            type="button"
            onClick={() => onFilter("")}
            className={cn(
              "shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold",
              filter === "" ? "bg-ink text-white" : "bg-surface-soft text-muted",
            )}
          >
            Все ({modelChips.reduce((s, [, c]) => s + c, 0)})
          </button>
          {modelChips.map(([m, count]) => (
            <button
              key={m}
              type="button"
              onClick={() => onFilter(m)}
              className={cn(
                "shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold",
                filter === m ? "bg-ink text-white" : "bg-surface-soft text-muted",
              )}
            >
              {MODEL_LABEL[m as ScooterModel] ?? m} ({count})
            </button>
          ))}
        </div>
      )}
      {scooters.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-6 text-center text-[13px] text-muted">
          Нет свободных скутеров
        </div>
      ) : (
        <div
          className={cn("grid grid-cols-2 gap-2", tablet && "grid-cols-3 gap-3")}
        >
          {scooters.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => onPick(s.name)}
              className={cn(
                "flex flex-col gap-0.5 rounded-xl border border-border bg-surface p-3 text-left active:bg-blue-50",
                tablet && "min-h-[96px] justify-center gap-1.5 rounded-2xl px-4 active:border-blue-600",
              )}
            >
              <span className="flex items-center gap-1.5">
                {s.electric && <ElectricMark size="sm" />}
                <ScooterName
                  name={s.name}
                  number={s.rentalSlot}
                  className="text-[15px] font-bold text-ink"
                />
              </span>
              <span className="text-[12px] text-muted-2">{s.modelName ?? MODEL_LABEL[s.model]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function OrderSummary({
  clientName,
  scooterName,
  scooterNumber,
  model,
  period,
  days,
  rate,
  rateUnit,
  deposit,
  payment,
  total,
}: {
  clientName: string;
  scooterName: string | null;
  /** Арендный номер выбранного скутера — для круглого бейджа. */
  scooterNumber?: number;
  model: string;
  period: string;
  days: number;
  rate: number;
  rateUnit: string;
  deposit: string;
  payment: string;
  total: number;
}) {
  return (
    <div className="mt-4 rounded-2xl border border-blue-100 bg-blue-50/50 p-4">
      <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-blue-700">
        Сводка заказа
      </div>
      <dl className="space-y-1.5 text-[13px]">
        <SummaryRow label="Клиент" value={clientName} />
        <SummaryRow
          label="Скутер"
          value={
            scooterName ? (
              <span className="inline-flex items-center gap-1.5">
                <ScooterName
                  name={scooterName}
                  number={scooterNumber}
                  size="sm"
                />
                <span>· {model}</span>
              </span>
            ) : (
              "—"
            )
          }
        />
        <SummaryRow label="Срок" value={`${period} · ${days} дн`} />
        <SummaryRow label="Тариф" value={`${rate} ₽/${rateUnit}`} />
        <SummaryRow label="Залог" value={deposit} />
        <SummaryRow label="Оплата" value={payment} />
      </dl>
      <div className="mt-3 flex items-center justify-between border-t border-blue-200 pt-3">
        <span className="text-[13px] font-semibold text-ink">Принять за аренду</span>
        <span className="font-display text-[22px] font-extrabold tabular-nums text-blue-700">
          {total.toLocaleString("ru-RU")} ₽
        </span>
      </div>
    </div>
  );
}

function SummaryRow({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-muted-2">{label}</dt>
      <dd className="min-w-0 text-right font-semibold text-ink">{value}</dd>
    </div>
  );
}

function plural(n: number, forms: [string, string, string]): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

/**
 * 23.10: сколько клиент должен по делам «Должников» — ущерб (вкл. акты без
 * дела) + открытые дела «долг за аренду» и прочие. Для предупреждения при
 * выдаче новой аренды.
 */
function clientOwes(c: {
  unpaidDamageDebt?: number;
  debtorCases?: { type: string; active: boolean; totalAmount: number; paid: number }[];
}): number {
  const other = (c.debtorCases ?? [])
    .filter((x) => x.active && x.type !== "damage")
    .reduce((s, x) => s + Math.max(0, x.totalAmount - x.paid), 0);
  return (c.unpaidDamageDebt ?? 0) + other;
}
