/**
 * Подстановка переменных в пользовательские HTML-шаблоны.
 *
 * В HTML переменные представлены как:
 *   <span data-var="client.name">{{client.name}}</span>
 *
 * Тут мы парсим этот HTML, заменяя каждый `<span data-var="...">...</span>`
 * на реальное значение из bundle. Если переменная не найдена — оставляем
 * метку «—» чтобы документ не разваливался визуально.
 */
import type { Bundle } from "./render.js";
import { LANDLORD } from "./landlord.js";

/** Описание одной переменной для UI sidebar в редакторе. */
export type VariableDescriptor = {
  /** ключ — `client.name`, `rental.startDate`, ... */
  key: string;
  /** Человеческое название — «ФИО», «Дата выдачи», ... */
  label: string;
  /** Подсказка / пример */
  hint?: string;
};

export type VariableGroup = {
  id: string;
  label: string;
  variables: VariableDescriptor[];
};

/**
 * Полный каталог переменных, доступных в редакторе шаблонов.
 * Используется и UI (для sidebar), и движком подстановки.
 */
export const VARIABLE_CATALOG: VariableGroup[] = [
  {
    id: "client",
    label: "Арендатор (клиент)",
    variables: [
      { key: "client.name", label: "ФИО арендатора" },
      { key: "client.phone", label: "Телефон" },
      { key: "client.birthDate", label: "Дата рождения" },
      { key: "client.passportSeries", label: "Серия паспорта" },
      { key: "client.passportNumber", label: "Номер паспорта" },
      { key: "client.passportIssuedOn", label: "Дата выдачи паспорта" },
      { key: "client.passportIssuer", label: "Кем выдан паспорт" },
      { key: "client.passportDivisionCode", label: "Код подразделения" },
      { key: "client.passportRegistration", label: "Адрес регистрации" },
      {
        key: "client.citizenshipPhrase",
        label: "Гражданство фразой",
        hint: "«гражданин РФ» / «иностранный гражданин»",
      },
      {
        key: "client.passportSummary",
        label: "Паспорт строкой",
        hint: "Для РФ — серия/номер/выдан/код/адрес одной строкой; для иностранца — passportRaw",
      },
    ],
  },
  {
    id: "landlord",
    label: "Арендодатель",
    variables: [
      { key: "landlord.fullName", label: "ФИО арендодателя" },
      { key: "landlord.passportSeries", label: "Серия паспорта" },
      { key: "landlord.passportNumber", label: "Номер паспорта" },
      { key: "landlord.passportIssuedOn", label: "Дата выдачи" },
      { key: "landlord.passportIssuer", label: "Кем выдан" },
      { key: "landlord.passportDivisionCode", label: "Код подразделения" },
      { key: "landlord.registrationAddress", label: "Адрес регистрации" },
      { key: "landlord.phone", label: "Телефон" },
      { key: "landlord.inn", label: "ИНН" },
      { key: "landlord.ogrn", label: "ОГРН" },
      { key: "landlord.city", label: "Город" },
    ],
  },
  {
    id: "scooter",
    label: "Скутер",
    variables: [
      { key: "model.name", label: "Модель (Yamaha Gear / Jog)" },
      { key: "scooter.name", label: "Внутренний номер (Gear #22)" },
      { key: "scooter.frameNumber", label: "Номер рамы / шасси" },
      { key: "scooter.engineNo", label: "Номер двигателя" },
      { key: "scooter.year", label: "Год выпуска" },
      { key: "scooter.color", label: "Цвет" },
      { key: "scooter.mileage", label: "Пробег, км" },
      { key: "scooter.marketValue", label: "Рыночная стоимость, ₽" },
      { key: "scooter.marketValueWords", label: "Рыночная стоимость прописью" },
      { key: "scooter.purchasePrice", label: "Стоимость скутера (рыночная), ₽" },
      { key: "scooter.purchasePriceWords", label: "Стоимость скутера прописью" },
    ],
  },
  {
    id: "damage",
    label: "Акт о повреждениях",
    variables: [
      { key: "damage.reportNumber", label: "Номер акта" },
      { key: "damage.reportDate", label: "Дата составления акта" },
      { key: "damage.itemsTable", label: "Таблица позиций (вся таблица)" },
      { key: "damage.total", label: "Итого по акту, ₽" },
      { key: "damage.totalWords", label: "Итого прописью" },
      { key: "damage.depositCovered", label: "Зачёт из залога, ₽" },
      { key: "damage.paidSum", label: "Уплачено по акту, ₽" },
      { key: "damage.debt", label: "К доплате (остаток долга), ₽" },
      { key: "damage.note", label: "Комментарий к акту" },
      { key: "damage.payDueDate", label: "Срок оплаты ущерба (дата)" },
      { key: "damage.payTerms", label: "Срок оплаты ущерба (абзац)" },
    ],
  },
  {
    id: "prevScooter",
    label: "Предыдущий скутер (замена)",
    variables: [
      { key: "prevModel.name", label: "Модель (Yamaha Gear / Jog)" },
      { key: "prevScooter.name", label: "Внутренний номер (Gear #22)" },
      { key: "prevScooter.frameNumber", label: "Номер рамы / шасси" },
      { key: "prevScooter.engineNo", label: "Номер двигателя" },
      { key: "prevScooter.year", label: "Год выпуска" },
      { key: "prevScooter.color", label: "Цвет" },
      { key: "prevScooter.mileage", label: "Пробег, км" },
    ],
  },
  {
    id: "swap",
    label: "Замена",
    variables: [
      { key: "swap.reason", label: "Причина замены" },
      { key: "swap.date", label: "Дата замены" },
    ],
  },
  {
    id: "rental",
    label: "Аренда",
    variables: [
      { key: "rental.id", label: "Номер договора" },
      { key: "rental.startDate", label: "Дата выдачи (ДД.ММ.ГГГГ)" },
      { key: "rental.startDateShort", label: "Дата выдачи (ДД.ММ.ГГ)" },
      { key: "rental.startTime", label: "Время выдачи" },
      { key: "rental.endDate", label: "Плановая дата возврата" },
      { key: "rental.endDateShort", label: "Дата возврата (ДД.ММ.ГГ)" },
      { key: "rental.endTime", label: "Время возврата" },
      { key: "rental.equipment", label: "Выданная экипировка", hint: "Из аренды, с тарифом для платных позиций" },
      { key: "rental.days", label: "Количество дней аренды" },
      { key: "rental.sum", label: "Сумма аренды, ₽" },
      { key: "rental.sumWords", label: "Сумма аренды прописью" },
      { key: "rental.deposit", label: "Залог, ₽" },
      { key: "rental.depositWords", label: "Залог прописью" },
      { key: "rental.rate", label: "Тариф ₽/сутки" },
      { key: "rental.weeklyAmount", label: "Сумма за неделю (тариф×7)" },
      { key: "rental.contractDate", label: "Дата составления договора" },
      { key: "rental.mileageAtStart", label: "Пробег при выдаче, км" },
      { key: "rental.mileageAtReturn", label: "Пробег при возврате, км" },
    ],
  },
  {
    id: "buyout",
    label: "Выкуп (сделка)",
    variables: [
      { key: "buyout.number", label: "Номер договора выкупа" },
      { key: "buyout.date", label: "Дата договора (ДД.ММ.ГГГГ)" },
      { key: "buyout.dateLong", label: "Дата договора («7» июля 2026 г.)" },
      { key: "buyout.termDays", label: "Срок аренды, дней" },
      { key: "buyout.endDate", label: "Дата окончания срока аренды" },
      { key: "buyout.validityDays", label: "Срок действия договора, дней" },
      { key: "buyout.validityEnd", label: "Дата окончания действия договора" },
      { key: "buyout.total", label: "Выкупная стоимость, ₽" },
      { key: "buyout.totalWords", label: "Выкупная стоимость прописью" },
      { key: "buyout.scooterPrice", label: "Стоимость техники без наценки, ₽" },
      { key: "buyout.markup", label: "Наценка за срок, ₽" },
      { key: "buyout.downPayment", label: "Гарантийный взнос (аванс), ₽" },
      { key: "buyout.downPaymentWords", label: "Взнос прописью" },
      { key: "buyout.financed", label: "Остаток к выплате, ₽" },
      { key: "buyout.financedWords", label: "Остаток прописью" },
      { key: "buyout.paymentAmount", label: "Платёж за период, ₽" },
      { key: "buyout.paymentAmountWords", label: "Платёж прописью" },
      { key: "buyout.periodWord", label: "Период платежа («в неделю» / «в месяц»)" },
      { key: "buyout.paymentsCount", label: "Количество платежей" },
      { key: "buyout.scheduleTable", label: "График платежей (вся таблица)" },
      { key: "buyout.subject", label: "Предмет аренды строкой (техника, VIN, двигатель)" },
      { key: "buyout.scooterModel", label: "Марка, модель техники" },
      { key: "buyout.scooterFrame", label: "№ шасси (рама) / VIN" },
      { key: "buyout.scooterEngine", label: "№ двигателя" },
      { key: "buyout.scooterYear", label: "Год выпуска" },
      { key: "buyout.scooterColor", label: "Цвет" },
      { key: "buyout.scooterMileage", label: "Пробег при передаче, км" },
    ],
  },
];

/* ============ helpers ============ */

function fmtDateRu(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return "—";
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}
function fmtDateShort(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return "—";
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${String(dt.getFullYear()).slice(-2)}г.`;
}
function fmtTimeMsk(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return "—";
  const msk = new Date(dt.getTime() + 3 * 3600 * 1000);
  return `${String(msk.getUTCHours()).padStart(2, "0")}:${String(msk.getUTCMinutes()).padStart(2, "0")}`;
}
function fmtMoney(n: number | null | undefined): string {
  if (n == null) return "0";
  return Math.abs(Math.round(n)).toLocaleString("ru-RU");
}

/** Упрощённое словесное представление чисел до 9 999 999. */
function moneyWords(n: number | null | undefined): string {
  if (!n) return "ноль";
  const num = Math.abs(Math.round(n));
  if (num === 0) return "ноль";
  const u = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
  const t = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
  const teens = ["десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать"];
  const h = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"];
  const triple = (n3: number, fem = false): string => {
    const out: string[] = [];
    if (n3 >= 100) out.push(h[Math.floor(n3 / 100)] ?? "");
    const rem = n3 % 100;
    if (rem >= 10 && rem < 20) out.push(teens[rem - 10] ?? "");
    else {
      if (rem >= 20) out.push(t[Math.floor(rem / 10)] ?? "");
      const last = rem % 10;
      if (last) {
        if (fem && last === 1) out.push("одна");
        else if (fem && last === 2) out.push("две");
        else out.push(u[last] ?? "");
      }
    }
    return out.filter(Boolean).join(" ");
  };
  const millions = Math.floor(num / 1_000_000);
  const thousands = Math.floor((num % 1_000_000) / 1_000);
  const ones = num % 1_000;
  const parts: string[] = [];
  if (millions > 0) {
    const w = millions % 10 === 1 && millions % 100 !== 11 ? "миллион" : millions % 10 >= 2 && millions % 10 <= 4 && (millions % 100 < 12 || millions % 100 > 14) ? "миллиона" : "миллионов";
    parts.push(`${triple(millions)} ${w}`);
  }
  if (thousands > 0) {
    const w = thousands % 10 === 1 && thousands % 100 !== 11 ? "тысяча" : thousands % 10 >= 2 && thousands % 10 <= 4 && (thousands % 100 < 12 || thousands % 100 > 14) ? "тысячи" : "тысяч";
    parts.push(`${triple(thousands, true)} ${w}`);
  }
  if (ones > 0 || parts.length === 0) {
    parts.push(triple(ones));
  }
  const result = parts.join(" ").trim();
  return result.charAt(0).toUpperCase() + result.slice(1);
}

/**
 * Резолвит значение переменной по ключу из bundle.
 * Возвращает строку для подстановки в HTML.
 */
export function resolveVariable(key: string, b: Bundle): string {
  const { rental, client, scooter, model } = b;

  // landlord.*
  if (key.startsWith("landlord.")) {
    const prop = key.slice("landlord.".length) as keyof typeof LANDLORD;
    const v = LANDLORD[prop];
    return v != null ? String(v) : "—";
  }

  // client.*
  if (key.startsWith("client.")) {
    const prop = key.slice("client.".length);
    if (prop === "birthDate") return fmtDateRu(client.birthDate);
    // Для иностранного гражданина РФ-паспортные плашки пустые. Без этого
    // в overrides, сделанных под РФ-формат («Паспорт серия [pill] номер
    // [pill]. Дата выдачи [pill]. Кем выдан: [pill]. Код подразделения
    // [pill]»), вместо данных подставлялись прочерки. Сейчас плашки
    // возвращают пустую строку, а сам РФ-параграф мы потом коллапсируем
    // в substituteVariables: целиком заменяем на passportRaw (одна
    // свободная строка, как клиент ввёл при редактировании).
    if (client.isForeigner) {
      if (
        prop === "passportSeries" ||
        prop === "passportNumber" ||
        prop === "passportIssuer" ||
        prop === "passportIssuedOn" ||
        prop === "passportDivisionCode"
      ) {
        return "";
      }
    }
    if (prop === "passportIssuedOn") return fmtDateRu(client.passportIssuedOn);
    // Гражданство фразой — для шаблона договора. РФ → «гражданин РФ»,
    // иначе → «иностранный гражданин». Используется как подстановка
    // в текст «Мы, нижеподписавшиеся, [фраза] Иванов И.И., …».
    if (prop === "citizenshipPhrase") {
      return client.isForeigner ? "иностранный гражданин" : "гражданин РФ";
    }
    // Паспорт строкой — все паспортные данные одной фразой. Для РФ
    // собираем из стандартных полей, для иностранца берём свободный
    // passportRaw (заказчик сам пишет «паспорт RB1234567 Беларусь,
    // выдан...» в форме клиента).
    if (prop === "passportSummary") {
      if (client.isForeigner) {
        return client.passportRaw && client.passportRaw.trim() !== ""
          ? client.passportRaw.trim()
          : "—";
      }
      const parts: string[] = [];
      if (client.passportSeries || client.passportNumber) {
        parts.push(
          `паспорт серия ${client.passportSeries ?? "____"} номер ${client.passportNumber ?? "______"}`,
        );
      }
      if (client.passportIssuedOn) {
        parts.push(`выдан ${fmtDateRu(client.passportIssuedOn)}`);
      }
      if (client.passportIssuer) parts.push(client.passportIssuer);
      if (client.passportDivisionCode) {
        parts.push(`код подразделения ${client.passportDivisionCode}`);
      }
      if (client.passportRegistration) {
        parts.push(`зарегистрирован: ${client.passportRegistration}`);
      }
      return parts.length > 0 ? parts.join(", ") : "—";
    }
    const v = (client as unknown as Record<string, unknown>)[prop];
    return v != null && v !== "" ? String(v) : "—";
  }

  // model.*
  if (key.startsWith("model.")) {
    const prop = key.slice("model.".length);
    if (prop === "name") {
      if (model?.name) return model.name;
      const map: Record<string, string> = {
        jog: "Yamaha Jog",
        gear: "Yamaha Gear",
        honda: "Honda Dio",
        tank: "Tank T150",
      };
      return map[scooter?.model ?? ""] ?? "—";
    }
    const v = (model as unknown as Record<string, unknown> | null)?.[prop];
    return v != null ? String(v) : "—";
  }

  // scooter.*
  if (key.startsWith("scooter.")) {
    const prop = key.slice("scooter.".length);
    // Стоимость скутера для договора — РЫНОЧНАЯ (marketValue); если не задана,
    // fallback на закупочную (purchasePrice). Та же формула, что в системном
    // шаблоне (п.4.1). Пользовательские шаблоны исторически используют пилюлю
    // scooter.purchasePrice — поэтому она тоже отдаёт рыночную стоимость,
    // иначе в кастомном «Договоре + Акте» подставлялся 0 (purchasePrice пуст).
    if (prop === "purchasePrice" || prop === "marketValue")
      return fmtMoney(scooter?.marketValue ?? scooter?.purchasePrice ?? 0);
    if (prop === "purchasePriceWords" || prop === "marketValueWords")
      return moneyWords(scooter?.marketValue ?? scooter?.purchasePrice ?? 0);
    if (prop === "mileage") return scooter?.mileage != null ? String(scooter.mileage) : "—";
    const v = (scooter as unknown as Record<string, unknown> | null)?.[prop];
    return v != null && v !== "" ? String(v) : "—";
  }

  // prevScooter.* — старый скутер до замены (читается из rental.parentRentalId)
  if (key.startsWith("prevScooter.")) {
    const prop = key.slice("prevScooter.".length);
    const ps = b.prevScooter ?? null;
    if (prop === "mileage")
      return ps?.mileage != null ? String(ps.mileage) : "—";
    const v = (ps as unknown as Record<string, unknown> | null)?.[prop];
    return v != null && v !== "" ? String(v) : "—";
  }

  // prevModel.* — модель старого скутера
  if (key.startsWith("prevModel.")) {
    const prop = key.slice("prevModel.".length);
    if (prop === "name") {
      if (b.prevModel?.name) return b.prevModel.name;
      const map: Record<string, string> = {
        jog: "Yamaha Jog",
        gear: "Yamaha Gear",
        honda: "Honda Dio",
        tank: "Tank T150",
      };
      return map[b.prevScooter?.model ?? ""] ?? "—";
    }
    const v = (b.prevModel as unknown as Record<string, unknown> | null)?.[prop];
    return v != null ? String(v) : "—";
  }

  // swap.* — параметры замены скутера
  if (key.startsWith("swap.")) {
    const prop = key.slice("swap.".length);
    if (prop === "reason") return b.swapReason ?? "—";
    if (prop === "date")
      return fmtDateRu(rental.startAt); // дата замены = startAt новой связки
    return "—";
  }

  // rental.*
  if (key.startsWith("rental.")) {
    const prop = key.slice("rental.".length);
    switch (prop) {
      case "id":
        // Номер договора = id корневой связки. Для продлений и legacy-замен
        // (child rentals) подставляется тот же номер, что и в исходном
        // договоре, а не id текущей дочерней аренды — клиент видит везде
        // один номер по сделке.
        return String(b.rootRentalId ?? rental.id);
      case "startDate":
        return fmtDateRu(rental.startAt);
      case "startDateShort":
        return fmtDateShort(rental.startAt);
      case "startTime":
        return fmtTimeMsk(rental.startAt);
      case "endDate":
        return fmtDateRu(rental.endPlannedAt);
      case "endDateShort":
        return fmtDateShort(rental.endPlannedAt);
      case "endTime":
        return fmtTimeMsk(rental.endPlannedAt);
      case "equipment":
        return equipmentText(rental);
      case "days":
        return String(rental.days ?? "—");
      case "sum":
        return fmtMoney(rental.sum);
      case "sumWords":
        return moneyWords(rental.sum);
      case "deposit":
        return fmtMoney(rental.deposit);
      case "depositWords":
        return moneyWords(rental.deposit);
      case "rate":
        return fmtMoney(rental.rate);
      case "weeklyAmount":
        return fmtMoney((rental.rate ?? 0) * 7);
      case "contractDate":
        // Дата составления договора = дата корневой связки. Для продлений
        // акт говорит «К договору от <дата>» — это дата подписания, а
        // не дата продления.
        return fmtDateRu(b.rootStartAt ?? rental.startAt);
      case "mileageAtStart":
        // v0.4.60: snapshot пробега на момент выдачи. Не используем
        // {scooter.mileage} (live) — оно меняется после возврата.
        return rental.mileageAtStart != null
          ? rental.mileageAtStart.toLocaleString("ru-RU")
          : "—";
      case "mileageAtReturn":
        // v0.4.60: пробег из inspection (заполняется при /complete).
        // null если возврат ещё не оформлен.
        return b.inspection?.mileageAtReturn != null
          ? b.inspection.mileageAtReturn.toLocaleString("ru-RU")
          : "—";
      default: {
        const v = (rental as unknown as Record<string, unknown>)[prop];
        return v != null ? String(v) : "—";
      }
    }
  }

  return "—";
}

/**
 * Подставляет в HTML значения переменных. Поддерживает два формата:
 *
 *   1. <span data-var="client.name">{{client.name}}</span>
 *      → значение
 *   2. {{client.name}} (просто метки в тексте)
 *      → значение
 *
 * Возвращает HTML без меток переменных, готовый к вставке в финальный
 * шаблон документа.
 */
export function substituteVariables(html: string, b: Bundle): string {
  // Один проход: название вещи с фигурными скобками не должно стать
  // второй переменной после подстановки. Все значения остаются текстом.
  const markers = /<span\b[^>]*?\bdata-var="([^"]+)"[^>]*>[\s\S]*?<\/span>|\{\{\s*([\w.]+)\s*\}\}/gi;
  let out = html.replace(markers, (_match, spanKey: string, key: string) =>
    escapeForHtml(resolveVariable(spanKey ?? key, b)),
  );

  // Иностранный гражданин: коллапсируем РФ-параграф паспорта в одну
  // свободную строку passportRaw. Override-шаблоны под РФ-формат сделаны
  // как «Паспорт серия [pill] номер [pill]. Дата выдачи [pill]. Кем
  // выдан: [pill]. Код подразделения [pill].». Для иностранца плашки
  // возвращают пустую строку — остаётся «Паспорт серия  номер . Дата
  // выдачи . Кем выдан: . Код подразделения .» — заменяем весь блок
  // на passportRaw.
  //
  // Регекс СТРОГИЙ: между «серия» и «номер» только whitespace (т.е. блок
  // с пустыми значениями), и между остальными подписями — только пробелы
  // и точки. Это не ловит landlord-блок, где между «серия» и «номер»
  // стоит реальный номер серии (например, «серия 0313 номер 294328»).
  // Раньше менее строгий регекс портил данные арендодателя — заменял
  // его паспортный блок на passportRaw клиента.
  if (b.client.isForeigner) {
    const raw = (b.client.passportRaw ?? "").trim();
    out = out.replace(
      /Паспорт\s+серия\s+номер\s*\.\s*Дата\s+выдачи\s*\.\s*Кем\s+выдан:?\s*\.\s*Код\s+подразделения\s*\.?/gi,
      raw ? escapeForHtml(raw) + "." : "",
    );
  }

  return omitEmptyEquipmentIntro(out);
}

// Убираем только стандартную вводную строку непосредственно перед
// сообщением об отсутствии экипировки. Свои формулировки остаются.
export function omitEmptyEquipmentIntro(html: string): string {
  return html.replace(
    /<(p|div)\b[^>]*>\s*Одновременно (?:со Скутером|со? Электровелосипедом) (?:Арендодатель передал, а Арендатор принял|возвращены) следующие запасные части, аксессуары, дополнительное оборудование:\s*<\/\1>\s*(?=<(?:p|div)\b[^>]*>\s*Дополнительное оборудование не выдавалось\.)/gi,
    "",
  );
}

/** Экранирует значение для безопасной вставки в HTML (без потерь форматирования). */
export function escapeForHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Экранирует значение для использования внутри атрибута HTML. */
function escapeAttr(s: string): string {
  return escapeForHtml(s).replace(/"/g, "&quot;");
}

/**
 * Делает «фикстура»-Bundle где каждое поле имеет уникальное значение —
 * специальный маркер. После прогона через системный шаблон договора в
 * HTML появятся эти маркеры; их потом заменяем на пилюли <span data-var>
 * через replaceFixtureWithPlaceholders() ниже. Это даёт «голый» шаблон
 * для редактора (с переменными вместо подставленных значений).
 *
 * Уникальные даты подобраны не пересекающимися — чтобы fmtDateRu/Short
 * выдавали разные строки для разных полей (client.birthDate ≠
 * client.passportIssuedOn ≠ rental.startAt и т.д.).
 */
export function makeFixtureBundle(): Bundle {
  // Каждой дате — свой день, чтобы строки 01.01.1990, 02.02.1990 и т.д.
  // не сталкивались. Важно для replaceFixtureWithPlaceholders.
  const dt = (m: number, d: number, h = 12, mm = 0) =>
    new Date(`1990-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00.000Z`);

  return {
    rental: {
      id: 1234567,
      clientId: 0,
      scooterId: 0,
      parentRentalId: null,
      status: "active",
      startAt: dt(3, 3, 9, 0),
      endPlannedAt: dt(4, 4, 9, 0),
      endActualAt: null,
      tariffPeriod: "week",
      rate: 5555,
      days: 4242,
      sum: 7777777,
      deposit: 8888888,
      depositReturned: false,
      depositItem: null,
      paymentMethod: "cash",
      paymentConfirmed: false,
      paymentConfirmedAt: null,
      paymentConfirmerRole: null,
      damageAmount: 0,
      paidTowardDamage: 0,
      sourceChannel: null,
      note: null,
      archivedAt: null,
      archivedBy: null,
      contractNumber: null,
      equipmentJson: [{ name: "__PH_rentalEquipment__", price: 0, free: true }],
      confirmDepositReceived: false,
      createdAt: dt(1, 1),
      updatedAt: dt(1, 2),
    } as unknown as Bundle["rental"],
    client: {
      id: 0,
      name: "__PH_clientName__",
      phone: "__PH_clientPhone__",
      extraPhone: null,
      birthDate: dt(5, 5).toISOString().slice(0, 10),
      passportSeries: "__PH_clientPassSeries__",
      passportNumber: "__PH_clientPassNumber__",
      passportIssuedOn: dt(6, 6).toISOString().slice(0, 10),
      passportIssuer: "__PH_clientPassIssuer__",
      passportDivisionCode: "__PH_clientPassDivCode__",
      passportRegistration: "__PH_clientPassReg__",
      rating: 0,
      sourceCustom: null,
      source: null,
      sourceUpdatedAt: null,
      tags: null,
      notes: null,
      addressActual: null,
      mustChangePassword: false,
      createdAt: dt(1, 1),
      updatedAt: dt(1, 2),
    } as unknown as Bundle["client"],
    scooter: {
      id: 0,
      name: "__PH_scooterName__",
      modelId: 0,
      model: "gear",
      // Уникальный номер: не должен пересекаться с rental.id (1234567),
      // иначе при рендере без форматирования "1234567 км" textMap заменит
      // его на rental.id-плашку и в шаблоне «Пробег: <Номер договора> км».
      mileage: 6543210,
      baseStatus: "rental_pool",
      vin: "__PH_scooterVin__",
      engineNo: "__PH_scooterEngineNo__",
      frameNumber: "__PH_scooterFrameNumber__",
      year: 1989,
      color: "__PH_scooterColor__",
      plate: "__PH_scooterPlate__",
      purchasePrice: 9999999,
      avatarKey: null,
      archivedAt: null,
      createdAt: dt(1, 1),
      updatedAt: dt(1, 2),
    } as unknown as Bundle["scooter"],
    model: {
      id: 0,
      name: "__PH_modelName__",
      avatarKey: null,
      avatarFileName: null,
      quickPick: false,
      active: true,
      dayRate: 0,
      shortRate: 0,
      weekRate: 0,
      monthRate: 0,
      maxSpeedKmh: null,
      tankVolumeL: null,
      fuelLPer100Km: null,
      coolingType: null,
      note: null,
      createdAt: dt(1, 1),
      updatedAt: dt(1, 2),
    } as unknown as Bundle["model"],
    rootRentalId: 1234567,
    rootStartAt: dt(3, 3, 9, 0),
    damageTotal: 0,
  };
}

/**
 * Расширение фикстуры для шаблона act_swap. Помимо обычной аренды
 * добавляет prevScooter/prevModel с уникальными маркерами и swapReason —
 * чтобы их потом можно было поймать regex'ом и превратить в плашки.
 */
export function makeSwapFixtureBundle(): Bundle {
  const base = makeFixtureBundle();
  const dt = (m: number, d: number, h = 12, mm = 0) =>
    new Date(`1990-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00.000Z`);
  return {
    ...base,
    rental: {
      ...base.rental,
      parentRentalId: 9999999, // фикция, чтобы template-логика «это child аренда» включалась
    } as unknown as Bundle["rental"],
    // У свап-фикстуры корень — родитель: id=9999999, дата подписания —
    // фиктивная (чтобы не пересекалась с rental.startAt в textMap).
    rootRentalId: 9999999,
    rootStartAt: dt(7, 7, 8, 0),
    prevScooter: {
      id: 0,
      name: "__PH_prevScooterName__",
      modelId: 0,
      model: "jog",
      mileage: 7654321,
      baseStatus: "repair",
      vin: "__PH_prevScooterVin__",
      engineNo: "__PH_prevScooterEngineNo__",
      frameNumber: "__PH_prevScooterFrameNumber__",
      year: 1985,
      color: "__PH_prevScooterColor__",
      plate: "__PH_prevScooterPlate__",
      purchasePrice: 0,
      avatarKey: null,
      archivedAt: null,
      createdAt: dt(1, 1),
      updatedAt: dt(1, 2),
    } as unknown as Bundle["scooter"],
    prevModel: {
      id: 0,
      name: "__PH_prevModelName__",
      avatarKey: null,
      avatarFileName: null,
      quickPick: false,
      active: true,
      dayRate: 0,
      shortRate: 0,
      weekRate: 0,
      monthRate: 0,
      maxSpeedKmh: null,
      tankVolumeL: null,
      fuelLPer100Km: null,
      coolingType: null,
      note: null,
      createdAt: dt(1, 1),
      updatedAt: dt(1, 2),
    } as unknown as Bundle["model"],
    swapReason: "__PH_swapReason__",
  };
}

/**
 * После рендера системного шаблона на fixture-bundle проходим регексом
 * по HTML и заменяем все маркеры/специальные значения на пилюли
 * <span data-var="X.Y" class="tpl-var">{{X.Y}}</span>.
 *
 * Замены упорядочены так, чтобы более длинные/специфичные шли первыми
 * (например «8 888 888» — депозит, не пересекается с другими цифрами).
 */
export function replaceFixtureWithPlaceholders(html: string): string {
  // Ищем человеческое название переменной по ключу — чтобы внутри пилюли
  // отображалось «Серия паспорта», а не {{client.passportSeries}}.
  const labelByKey = new Map<string, string>();
  for (const g of VARIABLE_CATALOG) {
    for (const v of g.variables) {
      labelByKey.set(v.key, v.label);
    }
  }
  const pill = (key: string) => {
    const label = labelByKey.get(key) ?? key;
    return `<span data-var="${key}" data-label="${escapeAttr(label)}" class="tpl-var">${escapeForHtml(label)}</span>`;
  };

  // moneyWords для трёх ключевых fixture-чисел — заранее вычисляем,
  // чтобы заменить «прописью»-фразы на соответствующие плашки. Иначе
  // когда пользователь сохранял override в Tiptap, фраза «Восемь
  // миллионов восемьсот восемьдесят восемь тысяч восемьсот восемьдесят
  // восемь» попадала в БД как обычный текст — и в финальном договоре
  // в любых аренде показывалась эта же фейковая фразаm вместо
  // реального moneyWords(deposit).
  const wordsDeposit = moneyWords(8888888); // rental.depositWords
  const wordsSum = moneyWords(7777777); // rental.sumWords
  const wordsPurchasePrice = moneyWords(9999999); // scooter.purchasePriceWords

  // Текстовые маркеры — простой replaceAll.
  const textMap: Record<string, string> = {
    "__PH_rentalEquipment__": "rental.equipment",
    "__PH_clientName__": "client.name",
    "__PH_clientPhone__": "client.phone",
    "__PH_clientPassSeries__": "client.passportSeries",
    "__PH_clientPassNumber__": "client.passportNumber",
    "__PH_clientPassIssuer__": "client.passportIssuer",
    "__PH_clientPassDivCode__": "client.passportDivisionCode",
    "__PH_clientPassReg__": "client.passportRegistration",
    // Свободная строка паспорта для contract_full_intl-фикстуры —
    // в шаблоне для иностранца это единственная плашка вместо РФ-полей.
    "__PH_clientPassportRaw__": "client.passportRaw",
    [wordsDeposit]: "rental.depositWords",
    [wordsSum]: "rental.sumWords",
    [wordsPurchasePrice]: "scooter.purchasePriceWords",
    "__PH_scooterName__": "scooter.name",
    "__PH_scooterVin__": "scooter.frameNumber",
    "__PH_scooterEngineNo__": "scooter.engineNo",
    "__PH_scooterFrameNumber__": "scooter.frameNumber",
    "__PH_scooterColor__": "scooter.color",
    "__PH_scooterPlate__": "scooter.frameNumber",
    "__PH_modelName__": "model.name",
    // act_swap-фикстура: предыдущий скутер + причина замены.
    "__PH_prevScooterName__": "prevScooter.name",
    "__PH_prevScooterVin__": "prevScooter.frameNumber",
    "__PH_prevScooterEngineNo__": "prevScooter.engineNo",
    "__PH_prevScooterFrameNumber__": "prevScooter.frameNumber",
    "__PH_prevScooterColor__": "prevScooter.color",
    "__PH_prevScooterPlate__": "prevScooter.frameNumber",
    "__PH_prevModelName__": "prevModel.name",
    "__PH_swapReason__": "swap.reason",
  };

  let out = html;
  for (const [marker, key] of Object.entries(textMap)) {
    out = out.split(marker).join(pill(key));
  }

  // Численные маркеры — частоты «4 242», «5 555», «7 777 777», «8 888 888»,
  // «9 999 999», «1 234 567», «1989» — типичны и могут пересечься с другими
  // цифрами. Делаем замену с учётом возможных пробелов между разрядами
  // (toLocaleString ставит non-breaking space).
  const numericMap: Array<[string, string]> = [
    ["1234567", "rental.id"], ["9999999", "rental.id"],          // rental.id (без форматирования)
    // scooter.mileage в шаблонах рендерится как `${scooter.mileage} км` —
    // без форматирования. Без этой записи mileage не попадал бы в плашку
    // (а раньше и того хуже — съедал rental.id-плашку, потому что
    // mileage был 1234567 == rental.id).
    ["6543210", "scooter.mileage"],
    ["9 999 999", "scooter.purchasePrice"],
    ["9 999 999", "scooter.purchasePrice"],
    ["8 888 888", "rental.deposit"],
    ["8 888 888", "rental.deposit"],
    ["7 777 777", "rental.sum"],
    ["7 777 777", "rental.sum"],
    ["5 555", "rental.rate"],
    ["5 555", "rental.rate"],
    ["4 242", "rental.days"],
    ["4 242", "rental.days"],
    ["38 885", "rental.weeklyAmount"], // 5555*7=38885
    ["38 885", "rental.weeklyAmount"],
    ["1989", "scooter.year"],
    // act_swap фикстура
    ["7 654 321", "prevScooter.mileage"],
    ["7654321", "prevScooter.mileage"],
    ["1985", "prevScooter.year"],
  ];
  for (const [marker, key] of numericMap) {
    out = out.split(marker).join(pill(key));
  }

  // Денежные «прописью» — moneyWords(7777777) даёт длинную фразу «Семь миллионов...»
  // Их сложно надёжно ловить regex. Оставляем как есть в тексте — пользователь
  // увидит дублирующее представление и сам заменит на нужную переменную через
  // sidebar (rental.sumWords / depositWords / scooter.purchasePriceWords).

  // Даты — порядок важен (длинные форматы раньше, чтобы не сожрало "03.03"
  // от "03.03.1990г." при раннем match).
  const dateMap: Array<[string, string]> = [
    ["03.03.90г.", "rental.startDateShort"],
    ["04.04.90г.", "rental.endDateShort"],
    ["05.05.90г.", "client.birthDate"],
    ["06.06.90г.", "client.passportIssuedOn"],
    ["03.03.1990", "rental.startDate"],
    ["07.07.1990", "rental.contractDate"], // rootStartAt у swap-фикстуры
    ["04.04.1990", "rental.endDate"],
    ["05.05.1990", "client.birthDate"],
    ["06.06.1990", "client.passportIssuedOn"],
  ];
  for (const [marker, key] of dateMap) {
    out = out.split(marker).join(pill(key));
  }

  // Время (МСК) — fmtTimeMsk прибавляет 3ч к UTC. dt(3,3,9,0) = 09:00 UTC = 12:00 МСК.
  const timeMap: Array<[string, string]> = [
    ["12:00", "rental.startTime"],
    // endPlannedAt тоже 09:00 UTC = 12:00 МСК — совпадает; берём один.
  ];
  for (const [marker, key] of timeMap) {
    out = out.split(marker).join(pill(key));
  }

  // Гражданство клиента — заменяем «гражданин РФ» ИМЕННО перед именем
  // клиента (в шаблоне это `<b>__PH_clientName__</b>` → после textMap-
  // прохода превращается в `<b><span data-var="client.name">…</span></b>`,
  // а sometimes без <b>). Регекс ловит этот контекст и не трогает
  // «гражданин РФ» перед landlordBlock — арендодатель всегда РФ,
  // у него хардкод. После замены плашка client.citizenshipPhrase
  // подставит правильную фразу: «гражданин РФ» для РФ-клиента,
  // «иностранный гражданин» для иностранца.
  out = out.replace(
    /гражданин РФ(\s+)(<b>)?(\s*<span[^>]*\bdata-var="client\.name"[^>]*>)/g,
    (_m, ws: string, b: string | undefined, span: string) =>
      `${pill("client.citizenshipPhrase")}${ws}${b ?? ""}${span}`,
  );

  // ВАЖНО: пояснительные слова перед плашками («Дата рождения», «Паспорт
  // серия», «Кем выдан:», «Зарегистрирован:» и т.п.) НЕ удаляем. Раньше
  // мы их вычищали чтобы не было дубля «Дата рождения [Дата рождения]» в
  // редакторе, но это ломало финальный документ: после подстановки
  // оставались голые значения подряд («14.02.2000. 4520 112358. ...»),
  // и пользователь не понимал что есть что. Сохраняем семантику в
  // шаблоне — дубль в редакторе небольшая UX-плата за читаемый
  // документ. Пользователь при желании может удалить дубль вручную.

  return out;
}

/** Снимок выдачи. Не используем пожелания заявки или текущие цены каталога. */
export function equipmentText(rental: Pick<Bundle["rental"], "equipmentJson" | "equipment">): string {
  const snapshot = rental.equipmentJson;
  const items: unknown[] = Array.isArray(snapshot) && snapshot.length ? snapshot : rental.equipment ?? [];
  const labels = items.map((item) => {
    if (typeof item === "string") return item.trim();
    if (!item || typeof item !== "object") return "";
    const { name, free, price } = item as Record<string, unknown>;
    if (typeof name !== "string" || !name.trim()) return "";
    return !free && typeof price === "number" && price > 0
      ? name.trim() + " (" + price.toLocaleString("ru-RU") + " ₽/сут)"
      : name.trim();
  }).filter(Boolean);
  return labels.length ? labels.join(", ") : "Дополнительное оборудование не выдавалось.";
}

// Старый редактор сохранял результат пустой тестовой аренды в виде
// абзаца. Подменяем только этот абзац при чтении, без перезаписи шаблона.
export function withEquipmentField(type: string, body: string): string {
  if (!["contract", "contract_full", "contract_full_intl", "contract_ebike", "contract_full_ebike",
    "act_transfer", "act_return", "act_swap"].includes(type)) return body;
  const empty = /(<(p|div)\b[^>]*>)\s*(?:<(?:i|em)\b[^>]*>\s*)?Дополнительное оборудование не выдавалось\.?\s*(?:<\/(?:i|em)>\s*)?(<\/\2>)/gi;
  const field = '<span data-var="rental.equipment" data-label="Выданная экипировка" class="tpl-var">Выданная экипировка</span>';
  const hasField = /data-var="rental\.equipment"|\{\{\s*rental\.equipment\s*\}\}/.test(body);
  return body.replace(empty, (_match, open, _tag, close) => hasField ? "" : open + field + close);
}
