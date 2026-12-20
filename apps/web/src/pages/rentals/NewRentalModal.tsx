import {DisclosureSummary} from "@/components/ui/DisclosureSummary";
import { ResidenceSheet } from "../clients/ClientResidence";
import { useResidence } from "../clients/useResidence";
import { DepositChoice, useDepositChoice } from "./DepositChoice";
import { unavailable } from "@/lib/api/equipment";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useRef,
} from "react";
import { ArrowLeftRight, Banknote, Bike, Check, CreditCard, Lock, Package, Search, UserPlus, Minus, Plus, ChevronRight, X } from "lucide-react";
import { fileUrl } from "@/lib/files";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { compareByRentalNumber } from "@/lib/scooterOrder";
import { initialsOf } from "@/lib/mock/clients";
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
import "./NewRentalModal.css";
import { useApiEquipment } from "@/lib/api/equipment";
import { DatePicker } from "@/components/ui/date-picker";
import { ChevronLeft, ArrowRight } from "lucide-react";
const LEGACY_MODELS = new Set(["jog", "gear", "honda", "tank"]);
const STEP_TITLES = ["Клиент", "Скутер", "Срок", "Экипировка", "Оплата"];
const STEP_QUESTIONS = ["Кто берёт скутер?", "Выберите скутер", "На какой срок?", "Экипировка", "Залог и оплата"];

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
  const equipmentCatalogQuery = useApiEquipment();
  const { data: equipmentCatalog = [] } = equipmentCatalogQuery;
  const blocked = activeScooters(rentals);
  const [closing, setClosing] = useState(false);
  // Открыли из карточки клиента/скутера — сразу на первый незаполненный шаг.
  const [step, setStep] = useState(() =>
    initialClientId != null ? (preselectedScooterName ? 3 : 2) : 1,
  );

  const [clientId, setClientId] = useState<number | null>(
    initialClientId ?? null,
  );
  const [clientQuery, setClientQuery] = useState("");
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
  const [splitInput, setSplitInput] = useState("");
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

  const wallet = useDepositChoice(clientId, client?.depositBalance ?? 0, sum, "rental");
  const due = wallet.due;
  const fullDeposit = wallet.amount > 0 && !due;
  const [transferFirst,setTransferFirst] = useState(false);
  const entered = Number(splitInput);
  const remainder = Math.max(0, due - entered);
  const splitCash = transferFirst ? remainder : entered;
  const splitTransfer = transferFirst ? entered : remainder;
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
          id: s.id, uid: s.uid, vin: s.vin, mileage: s.mileageNeedsCheck ? null : s.mileage,
          avatar: modelsCatalog.find(m => m.id === s.modelId)?.avatarKey ?? null,
        })),
    [apiScooters, blocked, matchesModel, powerFilter, isElectricScooter, modelNameOf, modelsCatalog],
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

  const residence = useResidence(clientId ?? undefined);
  const [addressOpen,setAddressOpen] = useState(false);
  const prompted = useRef<number | null>(null);
  useEffect(()=>{
    if (clientId && !newClientOpen && !blacklistedClient && residence.isSuccess && !residence.isFetching
        && !residence.data.address && prompted.current !== clientId) {
      prompted.current = clientId;
      setAddressOpen(true);
    }
    if (prompted.current !== clientId) prompted.current = null;
  },[clientId,newClientOpen,blacklistedClient,residence.isSuccess,residence.isFetching,residence.data]);
  const handleSave = async (allowSecondForClient = false) => {
    if (!canSave || !scooterName || saving) return;
    if (!residence.data?.address || residence.isError || residence.isFetching) {
      setAddressOpen(true);
      return;
    }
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
      if (body?.error === "residence_required") {
        void residence.refetch();
        setAddressOpen(true);
        return;
      }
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

  const [scooterQuery, setScooterQuery] = useState("");
  const focus = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [furthest, setFurthest] = useState(step);
  const readyClient = !!client && !blacklistedClient;
  const readyScooter = !!selectedScooter && selectedScooter.baseStatus === "rental_pool"
    && !selectedScooter.archivedAt && !blocked.has(selectedScooter.name);
  const readyTerm = !!startTime && !!ruToIso(start) && Number.isInteger(days) && days > 0 && rate > 0
    && Number.isSafeInteger(sum) && sum < 2_000_000_000 && (!isWeeklyCustom || days % 7 === 0);
  const missing = equipmentCatalogQuery.isSuccess && equipmentIds.some(id => !equipmentCatalog.some(e => e.id === id));
  const readyKit = equipmentCatalogQuery.isSuccess && !missing && !shortages.length;
  const readyCollateral = (depositMode === "sum" ? Number.isSafeInteger(depositSum) && depositSum >= 0 : !!depositItemText.trim());
  const canSave = readyClient && readyScooter && readyTerm && readyKit && readyCollateral && paymentOk && !createdRental;
  const firstGap = !readyClient ? 1 : !readyScooter ? 2 : !readyTerm ? 3 : !readyKit ? 4 : 5;
  const jump = (n: number) => {
    setStep(n);
    setFurthest(value => Math.max(n, value));
  };
  const pickClient = (id: number) => {
    if (clientId !== id) {
      setNote("");
      wallet.change(null);
      setPaymentMethod(null); setSplitMode(false); setSplitInput("");
    }
    setClientId(id);
    setClientQuery("");
    jump(readyScooter && preselectedScooterName ? 3 : 2);
  };
  const pickScooter = (name: string) => {
    if (scooterName !== name) {
      setCustomMode(false); setCustomUnit("day"); setCustomRate("");
    }
    setScooterName(name);
    jump(3);
  };
  const visibleScooters = availableScooters.filter(s =>
    [s.name, s.rentalSlot, s.modelName, s.uid, s.vin].some(v =>
      String(v ?? "").toLowerCase().includes(scooterQuery.trim().toLowerCase().replace(/^#|^№/, ""))));
  const canVisit = (n: number) => n <= firstGap && (n <= furthest || n === 2 || (n === 3 && readyScooter));
  useEffect(() => {
    const prev = document.body.style.overflow;
    const opener = document.activeElement;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    focus.current?.scrollTo(0, 0);
    const search = focus.current?.querySelector<HTMLInputElement>("input[type=search]");
    if (search && window.matchMedia("(pointer:fine)").matches) search.focus({ preventScroll: true });
    else (titleRef.current?.offsetWidth ? titleRef.current : focus.current?.querySelector<HTMLElement>("h2"))?.focus({ preventScroll: true });
  }, [step]);
  useEffect(() => {
    if (addressOpen || newClientOpen || createdRental || saving || secondRentalAsk) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !focus.current) return;
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement && e.target.type === "search" && e.target.value)) requestClose();
      if (e.key !== "Tab") return;
      const panel = focus.current.closest('[role="dialog"]');
      const nodes = [...(panel?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), textarea, summary, [tabindex='0']") ?? [])].filter(e => e.offsetWidth);
      const first = nodes[0], last = nodes.at(-1);
      if (first && last && ((e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last))) {
        e.preventDefault(); (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addressOpen, newClientOpen, createdRental, secondRentalAsk, saving, closing]);

  const rub = (v: number) => v.toLocaleString("ru-RU") + " ₽";
  const collateral = depositMode === "sum" ? depositSum ? rub(depositSum) : "Без залога" : depositItemText.trim();
  const scooterTitle = selectedScooter && (selectedScooter.rentalSlot != null
    ? modelNameOf(selectedScooter) + " №" + selectedScooter.rentalSlot : selectedScooter.name);
  const duration = days + " " + plural(days, ["день","дня","дней"]);
  const stepInfo = [client?.name, scooterTitle,
    readyScooter && readyTerm ? duration + " · до " + endPlanned.slice(0, 5) : null,
    furthest >= 4 ? (equipmentSelected.length ? equipmentSelected.length + " шт." : "Без экипировки") : null,
    paymentOk && paymentLabel];
  const unitRate = rub(rate) + (isWeeklyCustom ? "/нед." : "/сут");
  const readyQuote = readyScooter && readyTerm;
  const issue = !readyClient && clientId ? blacklistedClient ? "Клиент в чёрном списке" : "Выберите клиента"
    : !readyScooter && scooterName ? "Скутер больше недоступен. Выберите другой"
    : step >= 3 && !readyTerm ? "Проверьте время, срок и ставку"
    : step >= 4 && shortages.length ? "Нет на складе. Снимите выбор " + shortages.map(i=>i.name).join(", ")
    : step >= 4 && missing ? "Проверьте комплект из заявки"
    : step >= 5 && depositMode === "item" && !depositItemText.trim() ? "Укажите предмет залога" : null;
  const next = ["К скутеру","К сроку","К экипировке","К оплате"];
  const steps = (rail: boolean) => <nav aria-label="Шаги оформления" className={rail ? "nr-rail" : "nr-progress"}>
    {STEP_TITLES.map((name,i) => {
      const n = i + 1;
      const done = (n < furthest && n < firstGap) || (n === 5 && canSave);
      return <button type="button" key={name} onClick={() => jump(n)} disabled={saving || !canVisit(n)}
        aria-current={step === n ? "step" : undefined} data-done={done}>
        <span className="nr-index">{done ? <Check size={15} strokeWidth={2.6}/> : n}</span>
        <span className="min-w-0"><span>{name}</span>{rail && stepInfo[i] && <small>{stepInfo[i]}</small>}</span>
      </button>;
    })}
  </nav>;
  const breakdown = readyQuote && <div className="nr-cost">
    <div><span>{isWeeklyCustom ? weeks + " нед." : days + " дн."} × {rub(rate)}</span><b>{rub(sum - equipmentExtra)}</b></div>
    {!!equipmentExtra && <div><span>Экипировка</span><b>{rub(equipmentExtra)}</b></div>}
    {!!wallet.amount && <div className="text-green-ink"><span>С депозита</span><b>−{rub(wallet.amount)}</b></div>}
    <div className="nr-total"><span>{wallet.amount ? "Доплата" : "За аренду"}</span><b>{rub(due)}</b></div>
    {furthest >= 5 && collateral && <div className="nr-collateral"><span>Залог отдельно</span><b>{collateral}</b></div>}
  </div>;

  return (
    <div className={cn("nr-overlay fixed inset-0 z-[100] flex items-center justify-center bg-ink/50", closing ? "animate-backdrop-out" : "animate-backdrop-in")}>
      <div role="dialog" aria-modal="true" aria-label="Новая аренда" data-issue-step={step}
        className={cn("nr-shell", closing ? "animate-modal-out" : "animate-modal-in")}>
        <aside>
          <div className="nr-brand"><Bike size={21}/>Новая аренда</div>
          {steps(true)}
        </aside>
        <div className="nr-pane">
          <header>
            <div className="nr-head">
              <div className="nr-mobile-title">Новая аренда</div>
              <h2 className="nr-desktop-title" tabIndex={-1} ref={titleRef}>{STEP_QUESTIONS[step - 1]}</h2>
              <button type="button" className="nr-x" disabled={saving} onClick={requestClose} aria-label="Закрыть оформление"><X size={20}/></button>
            </div>
            {steps(false)}
          </header>
          <div className="nr-content" ref={focus}>
            <div key={step} className="nr-stage">
              <h2 className="nr-mobile-title" tabIndex={-1}>{STEP_QUESTIONS[step - 1]}</h2>
              {step === 1 && <>
                <div className="nr-search-row">
                  <label className="nr-search">
                    <Search size={18}/><input aria-label="Поиск клиента" type="search" placeholder="Имя или телефон" value={clientQuery}
                      onChange={e => setClientQuery(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter" && filteredClients.length === 1) pickClient(filteredClients[0]!.id); }}/>
                  </label>
                  {readyClient && <button type="button" className="nr-soft-btn" onClick={() => setNewClientOpen(true)}><UserPlus size={18}/>Новый клиент</button>}
                </div>
                <div className="nr-list">
                  {client && !clientQuery && !filteredClients.some(c => c.id === client.id) &&
                    <div className="nr-line"><b>{client.name}</b><span>{client.phone}</span></div>}
                  {!filteredClients.length && <p className="nr-empty">Нет доступных клиентов. Проверьте имя или номер телефона.</p>}
                  {filteredClients.map(c => {
                    const debt = clientOwes(c);
                    return <button type="button" key={c.id} aria-pressed={clientId === c.id} onClick={() => pickClient(c.id)}>
                      <span className="nr-avatar">{initialsOf(c.name)}</span>
                      <span className="min-w-0 flex-1"><b>{c.name}</b><small>{c.phone}</small></span>
                      {debt > 0 ? <small className="!text-red-700">Долг {rub(debt)}</small> : !!c.depositBalance && <small className="!text-green-ink">Депозит {rub(c.depositBalance)}</small>}
                      <ChevronRight className="shrink-0 text-muted" size={17}/>
                    </button>;
                  })}
                </div>
              </>}
              {step === 2 && <>
                <label className="nr-search"><Search size={18}/><input type="search" aria-label="Поиск скутера" placeholder="Номер, модель или VIN"
                  value={scooterQuery} onChange={e=>setScooterQuery(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter" && visibleScooters.length === 1) pickScooter(visibleScooters[0]!.name); }}/></label>
                {hasBothPower && <div className="nr-segment">
                  {(["all","petrol","electric"] as const).map((p,i)=><button type="button" key={p} aria-pressed={powerFilter === p}
                    onClick={() => {setPowerFilter(p);setScooterModelFilter("");}}>{["Все","Бензин","Электро"][i]}</button>)}
                </div>}
                {(modelChips.length > 1 || scooterModelFilter) && <div className="nr-chips">
                  <button type="button" aria-pressed={!scooterModelFilter} onClick={()=>setScooterModelFilter("")}>Все модели</button>
                  {modelChips.map(([label,count])=><button type="button" key={label} aria-pressed={scooterModelFilter === label}
                    onClick={()=>setScooterModelFilter(label)}>{label} · {count}</button>)}
                </div>}
                {!visibleScooters.length && <p className="nr-empty">Нет свободной техники по этому запросу</p>}
                <div className="nr-vehicles">
                  {visibleScooters.map(s => {
                    const img = fileUrl(s.avatar, {variant:"view"});
                    return <button key={s.id} type="button" aria-pressed={scooterName === s.name} onClick={()=>pickScooter(s.name)}>
                      <span className="nr-photo">
                        {img && <img src={img} key={img} alt="" onError={e => { e.currentTarget.hidden = true; }}/>}
                        <Bike size={42} className="text-muted"/>
                      </span>
                      <span className="nr-slot">{s.rentalSlot ? "№" + s.rentalSlot : s.name}</span>
                      <b>{s.modelName}</b>
                      <small>{s.electric ? "Электро" : "Бензин"} · {s.mileage != null ? s.mileage.toLocaleString("ru-RU") + " км" : "Сверить пробег"}</small>
                    </button>;
                  })}
                </div>
              </>}
              {step === 3 && <>
                <div className="nr-dates">
                  <div><span className="nr-label">Дата выдачи</span><DatePicker value={ruToIso(start)}
                    onChange={iso=>setStart(iso ? isoToRu(iso) : todayRuDate())} clearable={false}/></div>
                  <label><span className="nr-label">Время</span><input className="nr-field" type="time" value={startTime} onChange={e=>setStartTime(e.target.value)}/></label>
                </div>
                <div>
                  <div className="nr-line">
                    <label className="font-semibold" htmlFor="nr-duration">{isWeeklyCustom ? "Срок в неделях" : "Срок в днях"}</label>
                    <div className="nr-counter">
                      <button type="button" disabled={(isWeeklyCustom ? weeks : days) <= 1} aria-label="Уменьшить срок"
                        onClick={()=>setDays(days - (isWeeklyCustom ? 7 : 1))}><Minus size={17}/></button>
                      <input id="nr-duration" aria-label="Срок аренды" inputMode="numeric"
                        value={days ? isWeeklyCustom ? weeks : days : ""} onFocus={e=>e.target.select()}
                        onChange={e=>{ const n = Number(e.target.value.replace(/\D/g,"").slice(0,3));setDays(isWeeklyCustom ? Math.min(26,n)*7 : n); }}
                        onBlur={()=>{ if (!days) setDays(isWeeklyCustom ? 7 : MIN_RENTAL_DAYS); }}/>
                      <button type="button" disabled={isWeeklyCustom ? weeks >= 26 : days >= 999} aria-label="Увеличить срок"
                        onClick={()=>setDays(days + (isWeeklyCustom ? 7 : 1))}><Plus size={17}/></button>
                    </div>
                  </div>
                  <div className="nr-presets">
                    {(isWeeklyCustom ? [1,2,3,4] : [1,3,7,14,30]).map(n=><button type="button" key={n}
                      aria-pressed={n === (isWeeklyCustom ? weeks : days)}
                      onClick={()=>setDays(n * (isWeeklyCustom ? 7 : 1))}>{n} {isWeeklyCustom ? "нед." : "дн."}</button>)}
                  </div>
                </div>
                <div className="nr-period">
                  <div><span>Возврат</span><b>{endPlanned} · {startTime}</b></div>
                  <ArrowRight size={18}/><div><span>{duration}</span><b>{rub(sum - equipmentExtra)}</b></div>
                </div>
                <div>
                  <div className="nr-line">
                    <b>Тариф</b><label className="nr-switch">Свой тариф<Switch checked={customMode} onChange={toggleCustomMode} label="Свой тариф"/></label>
                  </div>
                  {customMode ? <div className="nr-custom">
                    <div className="nr-segment">{(["day","week"] as const).map((u,i)=><button type="button" key={u} aria-pressed={customUnit===u} onClick={()=>switchCustomUnit(u)}>{i ? "За неделю" : "За сутки"}</button>)}</div>
                    <label className="nr-rub"><input aria-label="Ставка" value={customRate} inputMode="numeric" onFocus={e=>e.target.select()} onChange={e=>setCustomRate(e.target.value.replace(/\D/g,"").slice(0,7))}/> ₽</label>
                  </div> : <div className="nr-rates">
                    {(["day","short","week","month"] as const).map((tier, i) => {
                      const price = modelFromCatalog ? [modelFromCatalog.dayRate,modelFromCatalog.shortRate,modelFromCatalog.weekRate,modelFromCatalog.monthRate][i]! : TARIFF[model][tier];
                      return <div key={tier} aria-current={tier === ratePeriod}><small>{TARIFF_PERIOD_LABEL[tier]}</small><b>{rub(price)}/сут</b></div>;
                    })}
                  </div>}
                </div>
              </>}
              {step === 4 && <>
                <div>
                  <div className="nr-line"><b>Экипировка{equipmentSelected.length ? " · " + equipmentSelected.length : ""}</b>
                    {equipmentSelected.length > 0 && <button type="button" className="nr-link" onClick={()=>setEquipmentIds([])}>Снять выбор</button>}
                  </div>
                  {missing && <button className="nr-link" onClick={()=>setEquipmentIds(equipmentSelected.map(e=>e.id))}>Убрать удалённые позиции</button>}
                  {equipmentCatalogQuery.isError ? <button className="nr-link" onClick={()=>void equipmentCatalogQuery.refetch()}>Загрузить каталог ещё раз</button> :
                    !equipmentCatalog.length && <p className="nr-empty">{equipmentCatalogQuery.isLoading ? "Проверяем склад…" : "В каталоге пока нет экипировки"}</p>}
                  <div className="nr-equipment">
                    {equipmentCatalog.map(it=>{
                      const picked = equipmentIds.includes(it.id);
                      const out = unavailable(it);
                      const img = fileUrl(it.avatarThumbKey ?? it.avatarKey, {variant:"view"});
                      return <button type="button" key={it.id} aria-pressed={picked} disabled={out && !picked}
                        onClick={()=>setEquipmentIds(ids=>picked ? ids.filter(n=>n!==it.id) : [...ids,it.id])}>
                        <span className="nr-thumb">{img ? <img src={img} alt=""/> : <Package size={22}/>}</span>
                        <span><b>{it.name}</b><small className={out ? "!text-orange-ink" : undefined}>
                          {out ? "Нет на складе" : it.isFree || !it.price ? "Бесплатно" : "+" + rub(it.price) + "/сут"}</small></span>
                        {picked ? <Check className="text-blue-700" size={18}/> : !out && <Plus size={17}/>}
                      </button>;
                    })}
                  </div>
                </div>
              </>}
              {step === 5 && <>
                <div className="nr-review">
                  <div className="flex-1 min-w-0">
                    <b>{client?.name}</b>
                    <small>{scooterTitle} · {start.slice(0,5)} — {endPlanned.slice(0,5)} · {duration}</small>
                  </div>
                  <span><small>За аренду</small><strong>{rub(sum)}</strong></span>
                </div>
                <div className="nr-pledge">
                  <div className="nr-line"><b>Залог</b>
                    <div className="nr-segment">
                      <button type="button" aria-pressed={depositMode==="sum"} onClick={()=>setDepositMode("sum")}>Деньги</button>
                      <button type="button" aria-pressed={depositMode==="item"} onClick={()=>setDepositMode("item")}>Предмет</button>
                    </div>
                  </div>
                  {depositMode==="sum" ? <div className="nr-line">
                    <label className="nr-rub"><input aria-label="Сумма залога" value={depositSum} inputMode="numeric" onFocus={e=>e.target.select()}
                      onChange={e=>setDepositSum(Number(e.target.value.replace(/\D/g,"").slice(0,8)))}/> ₽</label>
                    {depositSum !== 2000 && <button type="button" className="nr-soft-btn" onClick={()=>setDepositSum(2000)}>2 000 ₽</button>}
                  </div> : <input className="nr-field" aria-label="Предмет залога" placeholder="Что оставляет клиент" value={depositItemText}
                    maxLength={200} onChange={e=>setDepositItemText(e.target.value)}/>}
                </div>
                <div className="nr-pay" data-rental-pay>
                  <DepositChoice value={wallet} disabled={saving} onChange={()=>setSplitInput("")}/>
                  {!fullDeposit && <>
                    <div className="nr-line"><b>{wallet.enabled ? "Доплата за аренду" : "Способ оплаты"}</b>
                      {wallet.enabled && <strong>{rub(due)}</strong>}</div>
                    <div className="nr-ways">
                      {([{id:"cash",label:"Наличные",Icon:Banknote},{id:"transfer",label:"Перевод",Icon:CreditCard},{id:"split",label:"Разделить",Icon:ArrowLeftRight}] as const)
                        .map(({id,label,Icon})=><button key={id} type="button" disabled={id==="split" && due<2} aria-pressed={payChoice===id}
                          onClick={()=>{setPaymentMethod(id==="split" ? null : id);setSplitMode(id==="split");
                            if(id==="split" && (+splitInput < 1 || +splitInput >= due))setSplitInput(String(Math.floor(due/2)));}}>
                          <Icon size={20}/>{label}</button>)}
                    </div>
                    {splitMode && <div data-rental-split className="nr-dates">
                      {[false,true].map(transfer => <label key={String(transfer)}>
                        <span className="nr-label">{transfer ? "Перевод" : "Наличные"}, ₽</span>
                        <input className="nr-field" inputMode="numeric" aria-invalid={!splitValid}
                          value={transfer === transferFirst ? splitInput : splitInput ? remainder : ""}
                          onFocus={e=>e.currentTarget.select()} onChange={e=>{
                            setTransferFirst(transfer);
                            setSplitInput(e.target.value.replace(/\D/g,"").slice(0,9));
                          }}/>
                      </label>)}
                      {!splitValid && <small role="alert">Введите от 1 до {rub(due-1)}. Вторая сумма рассчитается автоматически.</small>}
                    </div>}
                  </>}
                </div>
                <details className="nr-note" open={!!note || undefined}>
                  <DisclosureSummary>{note ? "Заметка к аренде" : "Добавить заметку"}</DisclosureSummary>
                  <textarea rows={2} value={note} aria-label="Заметка" onChange={e=>setNote(e.target.value)} placeholder="Договорённости с клиентом"/>
                </details>
                <div className="nr-phone-summary">
                  <details>
                    <DisclosureSummary>Проверить выдачу и расчёт</DisclosureSummary>
                    <div className="nr-line"><span>Тариф</span><b>{unitRate}</b></div>
                    <div className="nr-line"><span>Выдача</span><b>{start} · {startTime}</b></div>
                    <div className="nr-line"><span>Возврат</span><b>{endPlanned} · {startTime}</b></div>
                    <p>{equipmentSelected.map(e=>e.name).join(", ") || "Без экипировки"}</p>
                    {breakdown}
                  </details>
                </div>
              </>}
            </div>
          </div>
          <footer>
            {issue && <div role="alert">{issue}</div>}
            {step >= 3 && readyQuote && <div className="nr-payment-summary" aria-live="polite">
              {step >= 5 ? <span>{depositMode === "sum" && !depositSum ? "Без залога" : <>Залог <b>{collateral || "—"}</b></>}</span> : <span>{unitRate}</span>}
              <span>{wallet.amount ? "Доплата" : "За аренду"} <b>{rub(due)}</b></span>
            </div>}
            <div className="nr-actions">
              <button type="button" disabled={saving} onClick={()=>step===1 ? requestClose() : jump(step-1)}>
                {step > 1 && <ChevronLeft size={18}/>}{step === 1 ? "Отмена" : "Назад"}
              </button>
              {step === 1 && !readyClient ? (
                <button type="button" onClick={() => setNewClientOpen(true)}><UserPlus size={18}/>Новый клиент</button>
              ) : step === 2 && !readyScooter ? (
                <small aria-live="polite">Свободно по фильтру · {visibleScooters.length}</small>
              ) : step < 5 ? <button type="button" disabled={firstGap<=step || saving} onClick={()=>jump(step+1)}>
                {next[step-1]}<ArrowRight size={18}/>
              </button> : <button type="button" disabled={!canSave || saving} onClick={()=>void handleSave()}>
                {saving ? "Оформляем…" : "Создать и выдать"}{!saving && <Check size={18}/>}
              </button>}
            </div>
          </footer>
        </div>
      </div>
      {addressOpen && clientId && <ResidenceSheet key={clientId} id={clientId}
        reason="Для выдачи скутера уточните фактический адрес проживания клиента."
        close={()=>setAddressOpen(false)}/>}
      {newClientOpen && (
        <AddClientModal
          onClose={() => setNewClientOpen(false)}
          // 22.10: анкета по шагам, а после неё — сразу к выбору скутера.
          saveLabel="Сохранить и выбрать скутер"
          onCreated={(c) => {
            pickClient(c.id);
            setNewClientOpen(false);
            if (c.blacklisted) jump(1);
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
