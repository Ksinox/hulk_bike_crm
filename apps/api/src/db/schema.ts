/**
 * Схема БД Халк Байк CRM.
 *
 * Источник истины по бизнес-модели: папка Скутеры_CRM_Бизнес/ +
 * существующие TypeScript-типы в apps/web/src/lib/mock/* и *Store.ts.
 *
 * Договорённости:
 * — деньги хранятся как int в рублях (копейки не нужны — шкала бизнеса мелкая,
 *   все расчёты в целых ₽). При необходимости позже перейдём на numeric(12,2).
 * — временные метки — timestamptz (UTC), даты без времени — date.
 * — id — bigserial. Для ссылок — bigint references.
 * — soft-delete не вводим, history будет через отдельные audit-таблицы (позже).
 */

import {
  pgEnum,
  pgTable,
  bigserial,
  bigint,
  text,
  integer,
  boolean,
  date,
  timestamp,
  uniqueIndex,
  unique,
  index,
  primaryKey,
  jsonb,
  numeric,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

/* ============================================================
 * ENUMS — отражают доменные статусы из TS-типов
 * ============================================================ */

export const userRoleEnum = pgEnum("user_role", [
  "creator", // Разработчик/владелец системы. Скрыт из списка тайлов,
  //            может импёрсонить любую другую роль без пароля.
  "director", // Владелец бизнеса. Все бизнес-права включая ROI и управление сотрудниками.
  "admin", // Администратор. Операционка без финансов.
  "mechanic", // Механик. Только скутеры — пробег, замены масла, ремонты. (в разработке)
  "accountant", // Бухгалтер. Платежи, отчёты. (в разработке)
]);

export const clientSourceEnum = pgEnum("client_source", [
  "avito",
  "repeat",
  "ref",
  "maps",
  "other",
]);

export const scooterModelEnum = pgEnum("scooter_model", [
  "jog",
  "gear",
  "honda",
  "tank",
]);

export const scooterBaseStatusEnum = pgEnum("scooter_base_status", [
  "ready", // «Не распределён» — только что заведён, админ ещё не решил что с ним
  "rental_pool", // «Парк аренды» — выделен под аренду, доступен к сдаче
  "repair", // на ремонте
  "buyout", // передан клиенту в рассрочку (выкуп)
  "for_sale", // выставлен на продажу
  "sold", // продан, в обороте не участвует
  "disassembly", // «В разборке» — на запчасти, из оборота выведен, но учитывается
  "dtp", // «ДТП» — попал в аварию, выведен из аренды до разбирательства/ремонта
]);

export const rentalStatusEnum = pgEnum("rental_status", [
  // v0.5.0: упрощение до двух базовых статусов.
  //   active    — аренда идёт. Просрочка («overdue») и «возврат сегодня»
  //               («returning») теперь computed на фронте через
  //               effectiveRentalStatus() — БД-статуса для них нет.
  //   completed — завершена. С ущербом или без — отдельного
  //               completed_damage больше нет; наличие долга по ущербу
  //               выясняется по damage_reports.debt > 0.
  "active",
  "completed",
]);

export const rentalSourceChannelEnum = pgEnum("rental_source_channel", [
  "avito",
  "repeat",
  "ref",
  "passing",
  "other",
]);

export const tariffPeriodEnum = pgEnum("tariff_period", [
  "short", // 3–6 дней
  "week", // 7–29 дней
  "month", // 30+ дней
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "cash",
  "card",
  "transfer",
  // v0.4.34: спец-метод для оплат, профинансированных из залога
  // (rental.deposit) или из депозита клиента (clients.deposit_balance).
  // Не попадает в revenue — иначе двойной счёт (залог уже был выручкой
  // при создании аренды как type='deposit').
  "deposit",
]);

export const paymentTypeEnum = pgEnum("payment_type", [
  "rent",
  "deposit",
  "fine",
  "damage",
  "refund",
  /** Доплата за замену скутера на другую модель — разница тарифов
   *  × оставшиеся дни. Создаётся автоматически при /swap-scooter
   *  если ставка нового скутера выше. */
  "swap_fee",
  /** v0.4.49: доплата за изменение состава экипировки активной
   *  аренды. Считается delta × оставшиеся дни. Попадает в revenue
   *  как обычная выручка. */
  "equipment_fee",
  /** v0.8.0: оплата паркинга (1-е сутки бесплатно, далее 250 ₽/сут).
   *  Попадает в revenue и в «За всё время» клиента. */
  "parking",
  /** Зачёт залога в счёт ущерба. Когда залог удержан (depositCovered на
   *  акте) — он перестаёт быть возвратным и становится ВЫРУЧКОЙ. Это
   *  отдельный платёж только для учёта дохода; на расчёт долга НЕ влияет
   *  (долг = total − depositCovered − Σ damage-платежей, deposit_forfeit
   *  туда не входит). amount = depositCovered, method = 'deposit'. */
  "deposit_forfeit",
  /** 2.1: оплата по ручному делу «Должников» (без акта/аренды/выкупа) —
   *  выручка «Долг по делу». Привязывается к последней аренде клиента. */
  "debtor",
]);

export const clientDocKindEnum = pgEnum("client_doc_kind", [
  "photo", // основная аватарка клиента
  "passport", // паспорт
  "license", // водительские права
  "extra", // прочее (селфи, доп. документы, скриншоты переписок)
]);

export const clientApplicationStatusEnum = pgEnum("client_application_status", [
  "draft", // клиент начал заполнять, ещё не нажал «Отправить»
  "new", // отправлено, ждёт менеджера; виджет на дашборде «пульсирует»
  "viewed", // менеджер открыл — пульсация спадает, заявка ещё в списке
  "accepted", // оформлен в клиента — finalize-статус, FK clientId не null
  "rejected", // менеджер отклонил с причиной (не подошёл — пустые фото и т.п.)
  "spam", // менеджер пометил как спам/бот
  "cancelled", // legacy, оставлен для миграции старых записей
]);

export const clientApplicationFileKindEnum = pgEnum(
  "client_application_file_kind",
  [
    "passport_main", // главный разворот паспорта (фото с лицом)
    "passport_reg", // разворот с пропиской
    "license", // фото водительского удостоверения
    "selfie", // селфи с паспортом в руке
  ],
);

export const scooterDocKindEnum = pgEnum("scooter_doc_kind", [
  "pts", // паспорт транспортного средства
  "sts", // свидетельство о регистрации
  "osago", // полис ОСАГО
  "purchase", // договор покупки (только директору)
  "photo", // фотография скутера (дополнительно к аватарке, до 10 штук)
]);

/* ============================================================
 * users — сотрудники (director / admin)
 * На MVP: хранит учётки для входа в CRM.
 * ============================================================ */

export const fittingDesigns = pgTable("fitting_designs", {
  id: text("id").primaryKey(),
  owner: bigint("owner_id", { mode: "number" }).notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  config: jsonb("config").notNull(),
  thumb: text("thumb").notNull(),
  token: text("share_token").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => ({ ownerCreated: index("fitting_owner_created").on(table.owner, table.createdAt.desc()) }));

export const users = pgTable("users", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  name: text("name").notNull(),
  login: text("login").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull().default("admin"),
  active: boolean("active").notNull().default(true),
  /** Цвет тайла на экране входа: blue / purple / green / orange / pink */
  stockIcon: text("stock_icon"),
  avatarColor: text("avatar_color").notNull().default("blue"),
  /**
   * true → при ближайшем входе юзер обязан поменять пароль, до смены
   * фронт показывает блокирующую модалку и не пускает в CRM.
   * Ставим при создании / при сбросе пароля creator'ом/director'ом.
   */
  mustChangePassword: boolean("must_change_password")
    .notNull()
    .default(false),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  /** Должность словами (14.09): «Менеджер по продажам» и т.п. */
  position: text("position"),
  /**
   * Права на щепетильные данные (14.09): { "data.profit": false, … }.
   * Ключи и умолчания — apps/api/src/auth/permissions.ts. Директору и
   * создателю не нужны: у них полный доступ по роли.
   */
  permissions: jsonb("permissions")
    .$type<Record<string, boolean>>()
    .notNull()
    .default({}),
  /**
   * Версия сессий (14.09). Токен помнит её при входе; увеличили —
   * все старые токены недействительны: «выйти на всех устройствах».
   */
  sessionVersion: integer("session_version").notNull().default(0),
  /** Ответ директора при создании: 'existing' — уже работает, 'new' — новый. */
  staffKind: text("staff_kind"),
  /**
   * 22.10: коды восстановления пароля (директор/создатель) — только
   * bcrypt-хэши, каждый код одноразовый.
   */
  recoveryCodes: jsonb("recovery_codes").$type<{
    createdAt: string;
    codes: { h: string; usedAt: string | null }[];
  }>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Показ обновления сотруднику (15.09, релиз 2.0). Одна строка на человека и
 * версию: отложил / досмотрел, закрытые подсказки, посещённые новые разделы.
 */
export const releaseViews = pgTable(
  "release_views",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: bigint("user_id", { mode: "number" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    /** postponed — отложил или ещё смотрит; completed — долистал до конца. */
    status: text("status").notNull().default("postponed"),
    postponedCount: integer("postponed_count").notNull().default(0),
    cardsSeen: integer("cards_seen").notNull().default(0),
    hintsDone: jsonb("hints_done").$type<string[]>().notNull().default([]),
    sectionsVisited: jsonb("sections_visited").$type<string[]>().notNull().default([]),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    userVersion: uniqueIndex("release_views_user_version_unique").on(t.userId, t.version),
  }),
);

/* ============================================================
 * clients — клиенты (арендаторы)
 *
 * Паспортные/водительские данные ФЛАТТЕНИМ сюда nullable-полями
 * (не все клиенты имеют заполненную анкету — новая заявка,
 * проходящий спросил «сколько стоит»).
 * Если анкета разрастётся — вынесем в client_details 1:1.
 * ============================================================ */

export const clients = pgTable(
  "clients",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    extraPhone: text("extra_phone"),
    rating: integer("rating").notNull().default(80), // 0..100, стартовое 80
    source: clientSourceEnum("source").notNull().default("other"),
    /**
     * Произвольный источник, если ни один из enum-вариантов не подходит.
     * Когда заполнено — UI показывает эту строку вместо лейбла enum.
     * source при этом ставится в 'other'.
     */
    sourceCustom: text("source_custom"),

    /**
     * Иностранный гражданин — у него «свободная форма» паспортных данных,
     * потому что у него нет привычной нам серии/номера/кода подразделения.
     * Вся информация в `passportRaw` (произвольный текст). Структурные
     * поля выше при этом могут быть пустыми.
     */
    isForeigner: boolean("is_foreigner").notNull().default(false),
    passportRaw: text("passport_raw"),
    addedOn: date("added_on").notNull().defaultNow(),
    comment: text("comment"),

    /**
     * v0.3.9: баланс депозита (неиспользованные средства, которые
     * подтянутся в счёт оплаты следующей аренды). Это НЕ залог под
     * скутер (rentals.deposit) — это переплата клиента «на будущее».
     */
    depositBalance: integer("deposit_balance").notNull().default(0),

    // Флаги
    blacklisted: boolean("blacklisted").notNull().default(false),
    blacklistReason: text("blacklist_reason"),
    blacklistAt: date("blacklist_at"),
    blacklistBy: text("blacklist_by"),
    /** «Не выходит на связь» — двусторонняя метка client↔rentals */
    unreachable: boolean("unreachable").notNull().default(false),
    /**
     * v0.9.7: клиент создан из публичной заявки (анкета по ссылке). Нужен
     * для дашборд-метрики «заявки → аренда»: счёт устойчив к удалению самой
     * заявки (флаг живёт на клиенте), убирается только когда удалены все его
     * аренды. Ставится при convert; для старых клиентов проставляется
     * backfill-ом в миграции по принятым заявкам.
     */
    fromApplication: boolean("from_application").notNull().default(false),

    // Паспорт
    birthDate: date("birth_date"),
    passportSeries: text("passport_series"),
    passportNumber: text("passport_number"),
    passportIssuedOn: date("passport_issued_on"),
    passportIssuer: text("passport_issuer"),
    passportDivisionCode: text("passport_division_code"),
    passportRegistration: text("passport_registration"),

    // Права
    licenseNumber: text("license_number"),
    licenseCategories: text("license_categories"),
    licenseIssuedOn: date("license_issued_on"),
    licenseExpiresOn: date("license_expires_on"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    phoneIdx: index("clients_phone_idx").on(t.phone),
    nameIdx: index("clients_name_idx").on(t.name),
    blacklistedIdx: index("clients_blacklisted_idx").on(t.blacklisted),
    unreachableIdx: index("clients_unreachable_idx").on(t.unreachable),
  }),
);

/* ============================================================
 * client_documents — фото клиента, сканы паспорта и т.п.
 * ============================================================ */

export const clientDocuments = pgTable(
  "client_documents",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    clientId: bigint("client_id", { mode: "number" })
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    kind: clientDocKindEnum("kind").notNull(),
    /** Ключ в объектном хранилище (S3/MinIO) */
    fileKey: text("file_key").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(), // байт
    title: text("title"), // «Селфи с паспортом», «Скрин переписки»
    comment: text("comment"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    clientIdx: index("client_documents_client_idx").on(t.clientId),
  }),
);

/* ============================================================
 * scooters — парк скутеров
 * ============================================================ */

export const scooters = pgTable(
  "scooters",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** Отображаемое имя: «Jog #07». Уникально в пределах парка. */
    name: text("name").notNull().unique(),
    /** Модель как enum — legacy, оставлено для совместимости. */
    model: scooterModelEnum("model").notNull(),
    /**
     * Новый FK на каталог моделей (scooter_models). Источник тарифов и
     * аватарки. Nullable на время миграции данных — новые скутеры
     * создаются только через modelId, старые досовместимы через enum.
     */
    modelId: bigint("model_id", { mode: "number" }),
    vin: text("vin").unique(),
    engineNo: text("engine_no"),
    /** Номер рамы/шасси — в договоре идёт отдельной строкой от VIN */
    frameNumber: text("frame_number"),
    /**
     * Пункт 15: порядковый номер места в арендном парке (1..N, N — настройка
     * app_settings['rental_slots_total']). Занят, пока скутер в аренде
     * (rental_pool / repair / dtp); при уходе в продажу и т.п. освобождается.
     * Уникален среди живых скутеров (частичный индекс в миграции 0071).
     */
    rentalSlot: integer("rental_slot"),
    /**
     * Правки 7.0 (п.5): ряд номера — 'petrol' или 'electric'. У электро своя
     * нумерация с 1; номер уникален внутри ряда (миграция 0095).
     */
    slotPool: text("slot_pool").notNull().default("petrol"),
    /** Пункт 16: последний арендный номер — ярлык «был в аренде». */
    exRentalSlot: integer("ex_rental_slot"),
    /** Пункт 15: уникальный ID техники — 4 последние цифры номера рамы. */
    uid: text("uid"),
    /**
     * Пункт 11 (правка 24.08): партнёрская техника — свойство КОНКРЕТНОГО
     * скутера, а не модели: у одной модели могут быть и наши экземпляры,
     * и партнёрские.
     */
    isPartner: boolean("is_partner").notNull().default(false),
    /**
     * Правки 2.0, п.7: инвестор партнёрской техники. Техника добавляется
     * ЧЕРЕЗ инвестора; задан investor_id → единица партнёрская.
     */
    investorId: bigint("investor_id", { mode: "number" }),
    /**
     * Процент инвестора по этой единице. null → берётся общий процент
     * из настроек (app_settings['partner_share_default'], по умолчанию 50).
     */
    partnerShare: integer("partner_share"),
    /** Год выпуска — для договора проката */
    year: integer("year"),
    /** Цвет — для договора */
    color: text("color"),
    mileage: integer("mileage").notNull().default(0),
    mileageNeedsCheck: boolean("mileage_needs_check").notNull().default(true),
    baseStatus: scooterBaseStatusEnum("base_status")
      .notNull()
      .default("ready"),
    purchaseDate: date("purchase_date"),
    /** Цена закупа, ₽. Читается только директором на уровне API. */
    purchasePrice: integer("purchase_price"),
    /** Рыночная стоимость, ₽. Подставляется в договор (п. 4.1 «стоимость
     *  Скутера при утрате»). NULL → договор берёт purchasePrice (back-compat). */
    marketValue: integer("market_value"),
    /** Блок «Продажи» (31.08): цена, по которой единица выставлена в продажу.
     *  Живёт в карточке техники — «Продажи» и «Скутеры» смотрят в одно поле. */
    salePrice: integer("sale_price"),
    /** Партия закупа — в какой поставке приехала единица (для детализации
     *  сделки: «партия»). Свободный текст: «Партия 3, апрель 2026». */
    purchaseBatch: text("purchase_batch"),
    /** Пробег на момент последней замены масла, км */
    lastOilChangeMileage: integer("last_oil_change_mileage"),
    note: text("note"),
    /**
     * Перемещён в архив (soft-delete). В обычных списках не отображается,
     * но история аренд сохраняется. Можно восстановить или удалить навсегда.
     */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: text("archived_by"),
    /** Причина переноса в архив (продан / списан / разбит / дубль / своё). */
    archivedReason: text("archived_reason"),
    /**
     * Помечен к окончательному удалению — через 7 дней будет физически удалён
     * фоновой задачей (и вместе с ним документы). До истечения срока можно
     * отменить (set deleted_at = null, archived_at = now()).
     */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: text("deleted_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    modelIdx: index("scooters_model_idx").on(t.model),
    modelFkIdx: index("scooters_model_id_idx").on(t.modelId),
    baseStatusIdx: index("scooters_base_status_idx").on(t.baseStatus),
    archivedIdx: index("scooters_archived_idx").on(t.archivedAt),
  }),
);

/* ============================================================
 * scooter_documents — ПТС/СТС/ОСАГО/договор покупки
 * ============================================================ */

export const scooterDocuments = pgTable(
  "scooter_documents",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    scooterId: bigint("scooter_id", { mode: "number" })
      .notNull()
      .references(() => scooters.id, { onDelete: "cascade" }),
    kind: scooterDocKindEnum("kind").notNull(),
    fileKey: text("file_key").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    /** Только для kind='osago' — дата окончания полиса */
    osagoValidUntil: date("osago_valid_until"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    scooterIdx: index("scooter_documents_scooter_idx").on(t.scooterId),
    /** Один «активный» документ каждого «официального» вида на скутер
     *  (pts/sts/osago/purchase — их заменяем через UPDATE).
     *  Для kind='photo' этого ограничения нет — там до 10 фото на скутер. */
    scooterKindUnique: uniqueIndex("scooter_documents_scooter_kind_uq")
      .on(t.scooterId, t.kind)
      .where(sql`kind <> 'photo'`),
  }),
);

/* ============================================================
 * rentals — аренды
 *
 * Продления реализованы через parent_rental_id:
 *   rental[123] --parent--> rental[122] --parent--> rental[121]
 * Финансы и длительность считаются по цепочке.
 * ============================================================ */

export const rentals = pgTable(
  "rentals",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),

    clientId: bigint("client_id", { mode: "number" })
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    scooterId: bigint("scooter_id", { mode: "number" }).references(
      () => scooters.id,
      { onDelete: "set null" },
    ),

    /** Продление → ссылка на предыдущую аренду. null у корневой. */
    parentRentalId: bigint("parent_rental_id", { mode: "number" }),

    status: rentalStatusEnum("status").notNull().default("active"),
    sourceChannel: rentalSourceChannelEnum("source_channel"),

    // Тариф и финансы
    tariffPeriod: tariffPeriodEnum("tariff_period").notNull(),
    rate: integer("rate").notNull(), // ₽ / сут (или ₽ / нед если rateUnit='week')
    /**
     * v0.4.25: единица измерения ставки.
     *  • 'day'  (default) — rate в ₽/сут, sum = rate × days
     *  • 'week' — rate в ₽/нед, days = N×7, sum = rate × N
     * Используется только в произвольных тарифах с режимом «по неделям».
     */
    rateUnit: text("rate_unit").notNull().default("day"),
    /**
     * v0.9.8: аренда создана по ПРОИЗВОЛЬНОМУ («своему») тарифу — оператор
     * ввёл ставку вручную, не по стандартной сетке модели. Для бейджа
     * «свой тариф» в составе аренды (история + детализация выручки).
     */
    customTariff: boolean("custom_tariff").notNull().default(false),
    /**
     * Сумма залога в ₽. 0 если залог неденежный — тогда в depositItem
     * хранится описание предмета (например «паспорт», «iPhone»).
     */
    deposit: integer("deposit").notNull().default(2000),
    /** v0.4.49: snapshot исходной суммы залога при создании аренды.
     *  Используется как «минимально требуемая сумма» — если текущий
     *  deposit < deposit_original, оператор может пополнить через
     *  /security-topup. Не уменьшается автоматически. */
    depositOriginal: integer("deposit_original").notNull().default(0),
    /** Описание предмета, если залог неденежный. null → залог деньгами. */
    depositItem: text("deposit_item"),
    depositReturned: boolean("deposit_returned"),

    // Период (timestamptz — время важно: 12:00 по договору)
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endPlannedAt: timestamp("end_planned_at", {
      withTimezone: true,
    }).notNull(),
    endActualAt: timestamp("end_actual_at", { withTimezone: true }),
    /** Пункт 4: причина возврата при закрытии аренды (обязательна в UI) —
     *  для отслеживания аргументированного негатива от клиентов. */
    returnReason: text("return_reason"),

    // Денормализованные для скорости (пересчитываются на write)
    days: integer("days").notNull(),
    sum: integer("sum").notNull(), // rate * days

    paymentMethod: paymentMethodEnum("payment_method").notNull(),
    /**
     * Смешанная оплата при открытии (2.0.2): доли наличных и перевода.
     * paymentMethod при этом — способ большей доли (его берут продления).
     */
    paymentSplit: jsonb("payment_split").$type<{ cash: number; transfer: number } | null>(),

    // Контроль выдачи
    contractUploaded: boolean("contract_uploaded").notNull().default(false),

    /** Legacy: массив названий. Оставлен для совместимости. */
    equipment: text("equipment").array().notNull().default([]),
    /**
     * Новый формат: массив объектов { itemId?, name, price, free }.
     * itemId — ссылка на equipment_items.id (если выбран из каталога),
     * name и price — снимок на момент аренды (если каталог изменят позже).
     * free=true → цена в итоговую сумму не входит.
     */
    equipmentJson: jsonb("equipment_json").notNull().default([]),

    /** Сумма ущерба, выставлена вручную (ДТП, поломка). null — ущерба нет. */
    damageAmount: integer("damage_amount"),

    /**
     * v0.4.60: snapshot пробега скутера на момент выдачи. Нужен для
     * корректного рендера актов выдачи: до v0.4.60 шаблон использовал
     * {scooter.mileage} (live), и если открыть «Акт выдачи» после
     * возврата — там уже новый пробег. Теперь используем
     * {rental.mileageAtStart}, который snapshot-ится при создании
     * аренды и при swap скутера.
     */
    mileageAtStart: integer("mileage_at_start"),

    note: text("note"),

    /**
     * Архив (soft-delete). Удалённая аренда уходит сюда — не показывается
     * в основных списках, но историю клиента и платежи не теряем. Может
     * быть восстановлена директором.
     */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: text("archived_by"),
    // v0.6.51: причина удаления аренды в архив («Создано случайно» / тест /
    // дубль / своё). Показывается в списке архива.
    archivedReason: text("archived_reason"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    clientIdx: index("rentals_client_idx").on(t.clientId),
    scooterIdx: index("rentals_scooter_idx").on(t.scooterId),
    statusIdx: index("rentals_status_idx").on(t.status),
    parentIdx: index("rentals_parent_idx").on(t.parentRentalId),
    endPlannedIdx: index("rentals_end_planned_idx").on(t.endPlannedAt),
  }),
);

/* ============================================================
 * payments — платежи по аренде
 * ============================================================ */

export const payments = pgTable(
  "payments",
  {
    debtorReceiptId: text("debtor_receipt_id"),
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rentalId: bigint("rental_id", { mode: "number" })
      .notNull()
      .references(() => rentals.id, { onDelete: "cascade" }),
    type: paymentTypeEnum("type").notNull(),
    amount: integer("amount").notNull(), // ₽
    method: paymentMethodEnum("method").notNull(),
    /** true — уже получено, false — ожидается (начисление/план) */
    paid: boolean("paid").notNull().default(false),
    /** Дата фактической оплаты (или null, пока не оплачен) */
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** Дата, на которую начислен (для fine/рент-рассрочки) */
    scheduledOn: date("scheduled_on"),
    note: text("note"),
    /**
     * Кто принял деньги (для отчётности и судебных выписок).
     * Заполняется автоматически = текущий пользователь при создании платежа.
     */
    receivedByUserId: bigint("received_by_user_id", { mode: "number" }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    /**
     * Привязка платежа к конкретному акту о повреждениях (для type=damage).
     * Чтобы по акту считать остаток долга = total - depositCovered - sum(payments).
     */
    damageReportId: bigint("damage_report_id", { mode: "number" }),
    /**
     * Снимок пред-состояния аренды на момент действия, создавшего этот платёж
     * (продление / платная смена экипировки). Нужен для «отката в день
     * действия»: откатывая платёж, восстанавливаем аренду из этого снимка.
     * NULL — у платежей, которые аренду не меняли (обычная оплата): их откат
     * = снять флаг «оплачено».
     */
    rollbackSnapshot: jsonb("rollback_snapshot"),
    /**
     * Пункт 2: платёж исключён из выручки. Ставится при ручном удалении
     * аренды (её оплаты не должны оставаться в выручке), снимается при
     * восстановлении из архива. Сам платёж НЕ удаляем — финансовая
     * история неприкосновенна, карточка аренды его по-прежнему покажет.
     */
    excludedFromRevenue: boolean("excluded_from_revenue")
      .notNull()
      .default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    rentalIdx: index("payments_rental_idx").on(t.rentalId),
    paidIdx: index("payments_paid_idx").on(t.paid),
  }),
);

/* ============================================================
 * rental_incidents — инциденты (ДТП, поломки, невозвраты)
 * ============================================================ */

export const rentalIncidents = pgTable(
  "rental_incidents",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rentalId: bigint("rental_id", { mode: "number" })
      .notNull()
      .references(() => rentals.id, { onDelete: "cascade" }),
    /** Для удобной фильтрации «все инциденты по скутеру» без джойна */
    scooterId: bigint("scooter_id", { mode: "number" }).references(
      () => scooters.id,
      { onDelete: "set null" },
    ),
    type: text("type").notNull(), // ДТП, Поломка, Эвакуация, Кража…
    occurredOn: date("occurred_on").notNull(),
    damage: integer("damage").notNull().default(0), // ₽
    paidTowardDamage: integer("paid_toward_damage").notNull().default(0),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    rentalIdx: index("rental_incidents_rental_idx").on(t.rentalId),
    scooterIdx: index("rental_incidents_scooter_idx").on(t.scooterId),
  }),
);

/* ============================================================
 * rental_tasks — задачи-напоминания (встречи, звонки, осмотры)
 * ============================================================ */

export const rentalTasks = pgTable(
  "rental_tasks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** Привязка к конкретной аренде (чаще всего) */
    rentalId: bigint("rental_id", { mode: "number" }).references(
      () => rentals.id,
      { onDelete: "cascade" },
    ),
    /** Или просто к клиенту (перезвонить, напомнить) */
    clientId: bigint("client_id", { mode: "number" }).references(
      () => clients.id,
      { onDelete: "cascade" },
    ),
    title: text("title").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    done: boolean("done").notNull().default(false),
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    dueIdx: index("rental_tasks_due_idx").on(t.dueAt),
    doneIdx: index("rental_tasks_done_idx").on(t.done),
  }),
);

/* ============================================================
 * return_inspections — чек-лист возврата (1 : 1 с арендой)
 * ============================================================ */

export const returnInspections = pgTable(
  "return_inspections",
  {
    rentalId: bigint("rental_id", { mode: "number" })
      .notNull()
      .references(() => rentals.id, { onDelete: "cascade" }),
    inspectedOn: date("inspected_on").notNull(),
    conditionOk: boolean("condition_ok").notNull(),
    equipmentOk: boolean("equipment_ok").notNull(),
    depositReturned: boolean("deposit_returned").notNull(),
    mileageAtReturn: integer("mileage_at_return"),
    earlyLotId: bigint("early_lot_id", { mode: "number" }),
    earlyCredit: integer("early_credit").notNull().default(0),
    damageNotes: text("damage_notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.rentalId] }),
  }),
);

/* ============================================================
 * RELATIONS — для Drizzle query API
 * ============================================================ */

export const clientResidences = pgTable("client_residences", {
  clientId: bigint("client_id", { mode: "number" }).primaryKey()
    .references(() => clients.id, { onDelete: "cascade" }),
  liveAddress: text("live_address"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const clientsRelations = relations(clients, ({ many }) => ({
  documents: many(clientDocuments),
  rentals: many(rentals),
  tasks: many(rentalTasks),
}));

/* ============================================================
 * scooter_models — каталог моделей скутеров
 *
 * Вручную заполняет владелец: название, аватарка, тарифы, быстрый выбор.
 * Тарифы подтягиваются в аренду в зависимости от выбранного скутера.
 * ============================================================ */

/**
 * Параметры кадрирования аватарки (06.09): чтобы «Перекадрировать»
 * открывало рамку там же, где её оставили.
 */
export type AvatarCrop = {
  /** Позиция кадра в координатах react-easy-crop. */
  crop: { x: number; y: number };
  zoom: number;
  rotation: number;
  /** Картинку отзеркалили по горизонтали. */
  flipped: boolean;
  /** Соотношение сторон рамки, с которым кадрировали. */
  aspect?: number;
};

export const scooterModels = pgTable(
  "scooter_models",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    name: text("name").notNull().unique(),
    /** Ключ оригинального файла аватарки в MinIO + имя файла. */
    avatarKey: text("avatar_key"),
    avatarFileName: text("avatar_file_name"),
    /** Ключ кропнутой миниатюры (≤512px JPEG) — используется в плитках/списках,
     *  чтобы не дёргать оригинал при каждом рендере. */
    avatarThumbKey: text("avatar_thumb_key"),
    avatarThumbFileName: text("avatar_thumb_file_name"),
    /**
     * Исходник до кадрирования (06.09) — по нему работает «Перекадрировать»:
     * рамку можно подвинуть, не имея файла под рукой.
     */
    avatarOriginalKey: text("avatar_original_key"),
    avatarOriginalFileName: text("avatar_original_file_name"),
    /** Параметры последнего кадра: зум, сдвиг, поворот, отзеркаливание. */
    avatarCrop: jsonb("avatar_crop").$type<AvatarCrop | null>(),
    /**
     * true → показывается в быстром пикере при создании аренды.
     * Обычно 4 самых частых моделей отмечены true, остальное ищется
     * через строку поиска.
     */
    quickPick: boolean("quick_pick").notNull().default(false),
    /**
     * Активна ли модель в системе. false → модель не показывается
     * на лендинге и в выборах CRM (выбор скутера в форме новой аренды,
     * фильтры и т.п.). Используется когда модель временно «выведена
     * из обращения», но удалять её нельзя — за ней есть история.
     */
    active: boolean("active").notNull().default(true),
    /** Пункт 14: электротранспорт (задел под направление «электро», п. 11). */
    isElectric: boolean("is_electric").notNull().default(false),
    /** Пункт 14: партнёрская техника (выручка делится с партнёром, п. 11). */
    isPartner: boolean("is_partner").notNull().default(false),
    /**
     * Релиз 2.0.1: назначение модели. «Сдаём» — модель видна в аренде
     * (лендинг, анкета, калькулятор) и у неё есть тарифы. «Продаём» — её
     * можно завести на продажу. Хотя бы один флаг включён.
     */
    forRent: boolean("for_rent").notNull().default(true),
    forSale: boolean("for_sale").notNull().default(false),
    /** Ставки ₽/сут по периодам аренды */
    dayRate: integer("day_rate").notNull().default(1300), // 1–2 дня
    shortRate: integer("short_rate").notNull().default(700), // 3–6 дней
    weekRate: integer("week_rate").notNull().default(500), // 7–29 дней
    monthRate: integer("month_rate").notNull().default(400), // 30+ дней
    /** Технические характеристики — показываются на лендинге.
     * Все необязательные: модель без них на лендинг попадёт всё равно
     * (фильтр там только по наличию аватарки), но без бейджей. */
    maxSpeedKmh: integer("max_speed_kmh"),
    tankVolumeL: numeric("tank_volume_l", { precision: 4, scale: 1 }),
    /** Расход топлива, л на 100 км (например 1.50). */
    fuelLPer100Km: numeric("fuel_l_per_100km", { precision: 4, scale: 2 }),
    /** 'air' (воздушное) | 'liquid' (жидкостное) */
    coolingType: text("cooling_type"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    quickPickIdx: index("scooter_models_quick_pick_idx").on(t.quickPick),
  }),
);

/* ============================================================
 * equipment_items — каталог экипировки (шлем, замок, цепь, багажник, …)
 *
 * Каждая позиция имеет цену и флаг «бесплатно». Если free=true — цена
 * в итог аренды не добавляется. При создании модели аренды из каталога
 * берётся снимок (цена замораживается в equipmentJson аренды).
 * ============================================================ */

export const equipmentItems = pgTable(
  "equipment_items",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    stockTotal: integer("stock_total"),
    name: text("name").notNull().unique(),
    avatarKey: text("avatar_key"),
    avatarFileName: text("avatar_file_name"),
    avatarThumbKey: text("avatar_thumb_key"),
    avatarThumbFileName: text("avatar_thumb_file_name"),
    /** Исходник и параметры кадра — для «Перекадрировать» (06.09). */
    avatarOriginalKey: text("avatar_original_key"),
    avatarOriginalFileName: text("avatar_original_file_name"),
    avatarCrop: jsonb("avatar_crop").$type<AvatarCrop | null>(),
    quickPick: boolean("quick_pick").notNull().default(true),
    /** Цена за всю аренду (не за сутки) */
    price: integer("price").notNull().default(0),
    /** true → бесплатно, цена игнорируется при расчёте суммы аренды */
    isFree: boolean("is_free").notNull().default(true),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

/* ============================================================
 * scooter_maintenance — журнал обслуживания скутеров
 *
 * Реальные расходы по конкретному скутеру: замена масла, ремонт,
 * покупка запчастей. Агрегируется в карточке скутера.
 * ============================================================ */

export const scooterMaintenance = pgTable(
  "scooter_maintenance",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    scooterId: bigint("scooter_id", { mode: "number" })
      .notNull()
      .references(() => scooters.id, { onDelete: "cascade" }),
    /** Тип работы: oil (замена масла) / repair (ремонт) / parts (запчасти) / other */
    kind: text("kind").notNull().default("other"),
    /** Дата работы */
    performedOn: date("performed_on").notNull(),
    /** Сумма расходов в ₽ */
    amount: integer("amount").notNull().default(0),
    /** Пробег на момент работы, км — опционально (важно для ТО) */
    mileage: integer("mileage"),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    scooterIdx: index("scooter_maintenance_scooter_idx").on(t.scooterId),
    dateIdx: index("scooter_maintenance_date_idx").on(t.performedOn),
  }),
);

/* ============================================================
 * activity_log — журнал действий пользователей
 *
 * Логируем создание/редактирование/удаление ключевых сущностей
 * (клиенты, скутеры, аренды, платежи, сотрудники). Показывается в
 * ленте «Последние действия» на дашборде для всех активных ролей.
 * ============================================================ */

export const activityLog = pgTable(
  "activity_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** Кто сделал. Nullable если действие системное (seed, миграции). */
    userId: bigint("user_id", { mode: "number" }),
    userName: text("user_name").notNull().default("система"),
    userRole: text("user_role"),
    /** Категория — для группировки в UI */
    entity: text("entity").notNull(), // 'client' | 'scooter' | 'rental' | 'payment' | 'user' | 'model' | 'equipment' | 'maintenance'
    entityId: bigint("entity_id", { mode: "number" }),
    /** Глагол действия — 'created' / 'updated' / 'deleted' / 'archived' / 'restored' / 'confirmed_payment' / … */
    action: text("action").notNull(),
    /** Человекочитаемое описание, уже собранное на бэке */
    summary: text("summary").notNull(),
    /** Доп данные в свободной форме (diff, доп. контекст) */
    meta: jsonb("meta"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    createdIdx: index("activity_log_created_idx").on(t.createdAt),
    entityIdx: index("activity_log_entity_idx").on(t.entity, t.entityId),
    userIdx: index("activity_log_user_idx").on(t.userId),
  }),
);

/* ============================================================
 * scooter_swaps — история замен скутера в рамках одной аренды.
 *
 * Замена скутера — это in-place операция (rental.scooterId меняется),
 * связка не плодится. Все факты замен пишутся сюда: кто на кого
 * заменён, причина, плата за замену модели если другая (или 0).
 * Документ «Акт приёма-передачи и замены скутера» формируется по
 * последней записи; в журнале действий аренды видно всю историю.
 * ============================================================ */
export const scooterSwaps = pgTable(
  "scooter_swaps",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rentalId: bigint("rental_id", { mode: "number" })
      .notNull()
      .references(() => rentals.id, { onDelete: "cascade" }),
    /** Скутер до замены. null если запись о первоначальной выдаче пропущена. */
    prevScooterId: bigint("prev_scooter_id", { mode: "number" }).references(
      () => scooters.id,
      { onDelete: "set null" },
    ),
    newScooterId: bigint("new_scooter_id", { mode: "number" })
      .notNull()
      .references(() => scooters.id, { onDelete: "set null" }),
    swapAt: timestamp("swap_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    reason: text("reason"),
    /**
     * Доплата за замену модели, ₽. Если новая модель дороже старой —
     * = (новая ставка − старая) × оставшиеся дни. Иначе 0.
     * Платёж с типом 'swap_fee' создаётся отдельно в payments.
     */
    feeAmount: integer("fee_amount").notNull().default(0),
    createdByUserId: bigint("created_by_user_id", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    rentalIdx: index("scooter_swaps_rental_idx").on(t.rentalId),
    swapAtIdx: index("scooter_swaps_swap_at_idx").on(t.swapAt),
  }),
);

/* ============================================================
 * rental_document_snapshots — сохранённые версии документов аренды.
 *
 * При каждом «Сохранить» в превью оператор замораживает текущий рендер:
 * договор/акт со всеми подставленными значениями (паспорт клиента, цена,
 * дата выдачи и т.д. в том виде в каком они были на момент сохранения)
 * сохраняется в S3 + здесь индексируется. Потом через ленту событий или
 * отдельную вкладку в карточке аренды можно открыть конкретную версию,
 * увидеть условия по которым выдавали скутер.
 *
 * Это снапшот, не «текущая генерация» — нужно для разборок (суд,
 * переписка с клиентом «вы говорили X, мы давали Y»). Текущий рендер
 * на лету продолжает работать через GET /api/rentals/:id/document/:type.
 * ============================================================ */
export const rentalDocumentSnapshots = pgTable(
  "rental_document_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rentalId: bigint("rental_id", { mode: "number" })
      .notNull()
      .references(() => rentals.id, { onDelete: "cascade" }),
    /** Тип документа — contract / act_transfer / act_return / act_swap / contract_full */
    docType: text("doc_type").notNull(),
    /** Заголовок для отображения — «Договор аренды от 04.05.2026» */
    title: text("title").notNull(),
    /** Ключ HTML-снапшота в S3. */
    htmlFileKey: text("html_file_key").notNull(),
    /** Ключ Word-снапшота в S3 (тот же контент в .doc). */
    docxFileKey: text("docx_file_key"),
    /** Размер HTML-файла в байтах. */
    size: integer("size").notNull(),
    /** Кто сохранил — login. null если автомат/seed. */
    savedByUserLogin: text("saved_by_user_login"),
    savedAt: timestamp("saved_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    rentalIdx: index("rental_doc_snapshots_rental_idx").on(t.rentalId),
    savedAtIdx: index("rental_doc_snapshots_saved_at_idx").on(t.savedAt),
  }),
);

export const clientDocumentsRelations = relations(
  clientDocuments,
  ({ one }) => ({
    client: one(clients, {
      fields: [clientDocuments.clientId],
      references: [clients.id],
    }),
  }),
);

export const scootersRelations = relations(scooters, ({ many }) => ({
  documents: many(scooterDocuments),
  rentals: many(rentals),
  incidents: many(rentalIncidents),
}));

export const scooterDocumentsRelations = relations(
  scooterDocuments,
  ({ one }) => ({
    scooter: one(scooters, {
      fields: [scooterDocuments.scooterId],
      references: [scooters.id],
    }),
  }),
);

export const rentalsRelations = relations(rentals, ({ one, many }) => ({
  client: one(clients, {
    fields: [rentals.clientId],
    references: [clients.id],
  }),
  scooter: one(scooters, {
    fields: [rentals.scooterId],
    references: [scooters.id],
  }),
  parent: one(rentals, {
    fields: [rentals.parentRentalId],
    references: [rentals.id],
    relationName: "parentRental",
  }),
  children: many(rentals, { relationName: "parentRental" }),
  payments: many(payments),
  incidents: many(rentalIncidents),
  tasks: many(rentalTasks),
  inspection: one(returnInspections),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  rental: one(rentals, {
    fields: [payments.rentalId],
    references: [rentals.id],
  }),
}));

export const rentalIncidentsRelations = relations(
  rentalIncidents,
  ({ one }) => ({
    rental: one(rentals, {
      fields: [rentalIncidents.rentalId],
      references: [rentals.id],
    }),
    scooter: one(scooters, {
      fields: [rentalIncidents.scooterId],
      references: [scooters.id],
    }),
  }),
);

export const rentalTasksRelations = relations(rentalTasks, ({ one }) => ({
  rental: one(rentals, {
    fields: [rentalTasks.rentalId],
    references: [rentals.id],
  }),
  client: one(clients, {
    fields: [rentalTasks.clientId],
    references: [clients.id],
  }),
}));

export const returnInspectionsRelations = relations(
  returnInspections,
  ({ one }) => ({
    rental: one(rentals, {
      fields: [returnInspections.rentalId],
      references: [rentals.id],
    }),
  }),
);

/* ============================================================
 * Прейскурант — справочник цен на запчасти / штрафы / экипировку.
 * Используется при фиксации ущерба (мультивыбор → автосумма).
 * Структура: группы (Детали / Штрафы / Повреждения / Экипировка)
 * + позиции с одной или двумя ценами (для Деталей: Gear / Jog).
 * ============================================================ */

export const priceGroups = pgTable(
  "price_groups",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    /**
     * Привязка группы к конкретной модели скутера. NULL = группа общая
     * (Штрафы, Экипировка, Повреждения — применимы ко всем).
     * Используется при фиксации ущерба для авто-фильтра позиций по модели аренды.
     */
    scooterModelId: bigint("scooter_model_id", { mode: "number" }).references(
      () => scooterModels.id,
      { onDelete: "set null" },
    ),
    /**
     * Legacy: true → у позиций две колонки цен (Gear / Jog).
     * В новых группах не используем — переходим на одна группа = одна модель.
     */
    hasTwoPrices: boolean("has_two_prices").notNull().default(false),
    /**
     * 'damage' — прайс ущерба (по моделям нашей техники),
     * 'service' — прайс работ для сторонних ремонтов (модели не нужны),
     * 'part' — прайс запчастей для сторонних ремонтов (2.0.2, с закупом).
     */
    kind: text("kind").notNull().default("damage"),
    priceALabel: text("price_a_label").notNull().default("Цена"),
    priceBLabel: text("price_b_label"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    modelIdx: index("price_groups_model_idx").on(t.scooterModelId),
  }),
);

export const priceItems = pgTable(
  "price_items",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    groupId: bigint("group_id", { mode: "number" })
      .notNull()
      .references(() => priceGroups.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Цена в ₽. Nullable если для конкретной модели позиция не применяется. */
    priceA: integer("price_a"),
    priceB: integer("price_b"),
    /** Закуп за штуку — у позиций прайса запчастей (2.0.2). */
    cost: integer("cost"),
    /** Каталожный код (2.0.2) — постоянный, одинаковый на всех базах. */
    code: text("code"),
    /** Ключ картинки детали: /parts/<imageKey>.webp (генерация по плану). */
    imageKey: text("image_key"),
    sortOrder: integer("sort_order").notNull().default(0),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    groupIdx: index("price_items_group_idx").on(t.groupId),
  }),
);

export const priceGroupsRelations = relations(priceGroups, ({ many }) => ({
  items: many(priceItems),
}));

export const priceItemsRelations = relations(priceItems, ({ one }) => ({
  group: one(priceGroups, {
    fields: [priceItems.groupId],
    references: [priceGroups.id],
  }),
}));

/* ============================================================
 * damage_reports — акт о повреждениях по аренде.
 * Создаётся при фиксации ущерба. Иммутабельный snapshot цен:
 * если позже прейскурант меняется — старый акт остаётся как был.
 *
 * Долг по акту = total - depositCovered - sum(payments[type=damage]).
 * Когда долг = 0, аренду можно архивировать.
 * ============================================================ */
export type DamageSettlement = {
  originalTotal: number;
  previousTotal: number;
  amount: number;
  discount: number;
  reason: string;
  paid: number;
  depositCovered: number;
  remaining: number;
  actorId: number;
  actorName: string;
  agreedAt: string;
  approvedBy: string | null;
  approverId: number | null;
  requestId: number | null;
};

export const damageReports = pgTable(
  "damage_reports",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rentalId: bigint("rental_id", { mode: "number" })
      .notNull()
      .references(() => rentals.id, { onDelete: "cascade" }),
    createdByUserId: bigint("created_by_user_id", { mode: "number" }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    /** Итоговая сумма по всем позициям с учётом скидок и количества. */
    total: integer("total").notNull().default(0),
    settlement: jsonb("settlement").$type<DamageSettlement>(),
    /** Сколько зачли из залога клиента. От 0 до min(total, deposit). */
    depositCovered: integer("deposit_covered").notNull().default(0),
    /** Произвольный комментарий к акту (например, обстоятельства). */
    note: text("note"),
    /**
     * Реакция клиента на акт после печати. v0.2.75.
     *  - 'pending' — акт создан, реакции ещё нет.
     *  - 'agreed' — клиент согласен платить, аренда продолжается.
     *  - 'disputed' — клиент не согласен, печатается претензия,
     *    аренда переводится в статус 'problem'.
     */
    clientAgreement: text("client_agreement").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /**
     * Партия 23.10: срок оплаты ущерба по акту (п. 2.3.15 договора). По
     * умолчанию +7 дней от акта. До него дело в «Должниках» ждёт оплату.
     */
    payDueDate: date("pay_due_date"),
    /** Этап 2: номер текущей ревизии (1 = создание, +1 на каждую правку). */
    revisionNo: integer("revision_no").notNull().default(1),
    /** Head-хэш цепочки ревизий (SHA-256). Защита от подделки. */
    contentHash: text("content_hash"),
    /** Кто внёс последнюю правку. */
    updatedByUserId: bigint("updated_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
  },
  (t) => ({
    rentalIdx: index("damage_reports_rental_idx").on(t.rentalId),
  }),
);

/**
 * Этап 2 — иммутабельный журнал ревизий акта о повреждениях.
 * Создание = ревизия 1, каждая правка = новая ревизия (снимок позиций/сумм/
 * автора/согласия). Старые версии не стираются. Хэш-цепочка
 * (prevHash → contentHash) не даёт подделать историю незаметно даже в БД.
 */
export const damageReportRevisions = pgTable(
  "damage_report_revisions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    reportId: bigint("report_id", { mode: "number" })
      .notNull()
      .references(() => damageReports.id, { onDelete: "cascade" }),
    /** 1 = создание акта, далее +1 на каждую правку. */
    revisionNo: integer("revision_no").notNull(),
    total: integer("total").notNull(),
    depositCovered: integer("deposit_covered").notNull(),
    note: text("note"),
    settlement: jsonb("settlement").$type<DamageSettlement>(),
    /** Снимок позиций на момент ревизии (иммутабельно). */
    itemsJson: jsonb("items_json").notNull(),
    /** Снимок статуса согласия на момент ревизии. */
    clientAgreement: text("client_agreement").notNull(),
    editedByUserId: bigint("edited_by_user_id", { mode: "number" }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    /** Снимок имени автора (переживает удаление пользователя). */
    editedByUserName: text("edited_by_user_name"),
    /** Хэш предыдущей ревизии (null для первой) — звено цепочки. */
    prevHash: text("prev_hash"),
    /** SHA-256 канонического содержимого + prevHash. */
    contentHash: text("content_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportIdx: index("damage_report_revisions_report_idx").on(t.reportId),
  }),
);

export const damageReportItems = pgTable(
  "damage_report_items",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    reportId: bigint("report_id", { mode: "number" })
      .notNull()
      .references(() => damageReports.id, { onDelete: "cascade" }),
    /** Источник из прейскуранта (nullable — если позицию позже удалили). */
    priceItemId: bigint("price_item_id", { mode: "number" }).references(
      () => priceItems.id,
      { onDelete: "set null" },
    ),
    /** Snapshot имени позиции на момент создания акта. */
    name: text("name").notNull(),
    /** Цена из прейскуранта на момент создания акта. */
    originalPrice: integer("original_price").notNull(),
    /** Фактическая цена за единицу (после скидки). */
    finalPrice: integer("final_price").notNull(),
    quantity: integer("quantity").notNull().default(1),
    comment: text("comment"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportIdx: index("damage_report_items_report_idx").on(t.reportId),
  }),
);

/**
 * Фото/видео повреждений к акту (v0.8.x). Оператор прикладывает прямо при
 * приёмке — с камеры телефона. Заменяет ручную фиксацию в Telegram.
 * Фото получают thumb/view-варианты (как везде), видео хранится как есть.
 */
export const damageReportMedia = pgTable(
  "damage_report_media",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    // Part B: nullable — медиа может быть загружено ДО создания акта (eager
    // upload новой формы). Привязывается к акту при сохранении.
    reportId: bigint("report_id", { mode: "number" }).references(
      () => damageReports.id,
      { onDelete: "cascade" },
    ),
    /** Токен черновика для медиа-сирот (reportId IS NULL). По нему фронт
     *  грузит/листает/привязывает медиа новой формы. Крон чистит старых сирот. */
    draftToken: text("draft_token"),
    /** 'photo' | 'video' — определяется по mime на загрузке. */
    kind: text("kind").notNull().default("photo"),
    fileKey: text("file_key").notNull(),
    /** Кадр-обложка (JPEG) для видео — кадр из ролика. NULL для фото. */
    posterKey: text("poster_key"),
    /** 'processing' — ffmpeg ещё перекодирует видео; 'ready' — готово/фото. */
    status: text("status").notNull().default("ready"),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull().default(0),
    /** Длительность видео в секундах (0/NULL для фото). */
    durationSec: integer("duration_sec"),
    uploadedByUserId: bigint("uploaded_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    reportIdx: index("damage_report_media_report_idx").on(t.reportId),
    draftTokenIdx: index("damage_report_media_draft_token_idx").on(
      t.draftToken,
    ),
  }),
);

export const damageReportsRelations = relations(damageReports, ({ many, one }) => ({
  items: many(damageReportItems),
  media: many(damageReportMedia),
  rental: one(rentals, {
    fields: [damageReports.rentalId],
    references: [rentals.id],
  }),
}));

export const damageReportItemsRelations = relations(damageReportItems, ({ one }) => ({
  report: one(damageReports, {
    fields: [damageReportItems.reportId],
    references: [damageReports.id],
  }),
}));

/* ============================================================
 * repair_jobs / repair_progress / repair_progress_photos
 *
 * Журнал ремонта скутера: цикл «ушёл в repair → готов к аренде».
 * Создаётся автоматически при создании damage_report с
 * sendScooterToRepair=true. Каждый damage_report_item становится
 * пунктом чек-листа (repair_progress) с возможностью прикрепить
 * фото повреждения / результата работ.
 * ============================================================ */

export const repairJobs = pgTable(
  "repair_jobs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    scooterId: bigint("scooter_id", { mode: "number" })
      .notNull()
      .references(() => scooters.id, { onDelete: "cascade" }),
    rentalId: bigint("rental_id", { mode: "number" }).references(
      () => rentals.id,
      { onDelete: "set null" },
    ),
    damageReportId: bigint("damage_report_id", { mode: "number" }).references(
      () => damageReports.id,
      { onDelete: "set null" },
    ),
    /** 'in_progress' | 'completed' */
    status: text("status").notNull().default("in_progress"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdByUserId: bigint("created_by_user_id", { mode: "number" }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    completedByUserId: bigint("completed_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    note: text("note"),
    /** 22.10: что сломалось — указали при замене или сдаче в ремонт. */
    breakdownReason: text("breakdown_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    scooterIdx: index("repair_jobs_scooter_idx").on(t.scooterId),
    statusIdx: index("repair_jobs_status_idx").on(t.status),
  }),
);

export const repairProgress = pgTable(
  "repair_progress",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    repairJobId: bigint("repair_job_id", { mode: "number" })
      .notNull()
      .references(() => repairJobs.id, { onDelete: "cascade" }),
    /** Снимок ссылается на позицию акта ущерба (если nullable — пункт
     *  добавлен вручную или акт удалён). */
    damageReportItemId: bigint("damage_report_item_id", {
      mode: "number",
    }).references(() => damageReportItems.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    qty: integer("qty").notNull().default(1),
    /** Цена позиции на момент создания пункта (для отображения, не для биллинга). */
    priceSnapshot: integer("price_snapshot").notNull().default(0),
    done: boolean("done").notNull().default(false),
    notes: text("notes"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedByUserId: bigint("completed_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    jobIdx: index("repair_progress_job_idx").on(t.repairJobId),
  }),
);

export const repairProgressPhotos = pgTable(
  "repair_progress_photos",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    progressId: bigint("progress_id", { mode: "number" })
      .notNull()
      .references(() => repairProgress.id, { onDelete: "cascade" }),
    fileKey: text("file_key").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull().default(0),
    uploadedByUserId: bigint("uploaded_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    progressIdx: index("repair_progress_photos_progress_idx").on(t.progressId),
  }),
);

export const repairJobsRelations = relations(repairJobs, ({ many, one }) => ({
  progress: many(repairProgress),
  scooter: one(scooters, {
    fields: [repairJobs.scooterId],
    references: [scooters.id],
  }),
  rental: one(rentals, {
    fields: [repairJobs.rentalId],
    references: [rentals.id],
  }),
  damageReport: one(damageReports, {
    fields: [repairJobs.damageReportId],
    references: [damageReports.id],
  }),
}));

export const repairProgressRelations = relations(
  repairProgress,
  ({ one, many }) => ({
    job: one(repairJobs, {
      fields: [repairProgress.repairJobId],
      references: [repairJobs.id],
    }),
    photos: many(repairProgressPhotos),
  }),
);

export const repairProgressPhotosRelations = relations(
  repairProgressPhotos,
  ({ one }) => ({
    progress: one(repairProgress, {
      fields: [repairProgressPhotos.progressId],
      references: [repairProgress.id],
    }),
  }),
);

/* ============================================================
 * client_applications — публичные заявки клиентов (как Google Forms).
 *
 * Постоянная ссылка вида https://crm.hulk-bike.ru/apply открывает
 * форму без авторизации. Каждый заход = новая заявка.
 * Поля зеркалят `clients`, кроме менеджерских (source, blacklist*, license*).
 * Менеджер при «Оформить» создаёт клиента и переносит файлы.
 * ============================================================ */

export const clientApplications = pgTable(
  "client_applications",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    status: clientApplicationStatusEnum("status").notNull().default("draft"),
    /**
     * Зачем клиент пришёл: 'rent' — аренда (анкета по умолчанию),
     * 'sale' — покупка. У покупателя своя анкета: без выбора модели,
     * экипировки, срока и водительских прав — только паспорт и его фото.
     */
    purpose: text("purpose").notNull().default("rent"),

    // Поля как в clients (всё nullable — черновик может быть неполным)
    name: text("name"),
    phone: text("phone"),
    extraPhone: text("extra_phone"),
    isForeigner: boolean("is_foreigner").notNull().default(false),
    passportRaw: text("passport_raw"),
    birthDate: date("birth_date"),
    passportSeries: text("passport_series"),
    passportNumber: text("passport_number"),
    passportIssuedOn: date("passport_issued_on"),
    passportIssuer: text("passport_issuer"),
    passportDivisionCode: text("passport_division_code"),
    passportRegistration: text("passport_registration"),
    /** Исходное значение анкеты. Уточнения хранятся в client_residences. */
    liveAddress: text("live_address"),
    /** Если true, liveAddress = passportRegistration (поле скрыто в UI). */
    sameAddress: boolean("same_address").notNull().default(true),

    // Аудит / токен
    /** Короткий random для PATCH/file-операций до submit. После submit — null. */
    uploadToken: text("upload_token"),
    uploadTokenExpiresAt: timestamp("upload_token_expires_at", {
      withTimezone: true,
    }),
    /** Когда менеджер впервые открыл (mark-viewed) — для подсветки. */
    viewedAt: timestamp("viewed_at", { withTimezone: true }),
    /** Когда клиент нажал Submit. До этого row — draft. */
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    userAgent: text("user_agent"),
    ipAddress: text("ip_address"),
    /** Honeypot: должно быть пустым. Если есть значение — спам, в БД не пишем. */
    honeypot: text("honeypot"),

    /** Откуда клиент о нас узнал — выбирается им же в анкете на отдельном
     *  шаге. При convert копируется в clients.source. Тот же enum, что
     *  у clients.source. NULL — клиент не дошёл до шага «источник». */
    source: clientSourceEnum("source"),
    /** Произвольный текст когда выбран source='other'. */
    sourceCustom: text("source_custom"),

    /** G3: что клиент хочет арендовать (предзаявка). Выбирается им же в
     *  анкете на шаге «Что хотите арендовать». При convert модель/срок
     *  подставляются в форму «Новая аренда». NULL — клиент не указал. */
    requestedModel: scooterModelEnum("requested_model"),
    /** G3: точное имя модели из каталога, как выбрал клиент («Yamaha Jog»,
     *  «Honda Dio», «aima» …). requestedModel — это грубый enum (jog/gear/
     *  honda/tank) для префилла-фильтра «Новая аренда»; он не покрывает
     *  кастомные модели каталога. Это поле хранит реальное выбранное имя
     *  для отображения в заявке. NULL — заявки до появления поля. */
    requestedModelName: text("requested_model_name"),
    requestedDays: integer("requested_days"),
    /** G3: id выбранной экипировки (equipment_items) — мультивыбор в анкете. */
    requestedEquipmentIds: jsonb("requested_equipment_ids").$type<number[]>(),
    /** G3: желаемая дата начала аренды («мягкая бронь»). Подставляется в
     *  дату выдачи при конвертации. Скутеры НЕ блокируем — это ориентир. */
    requestedStartDate: date("requested_start_date"),

    /** Заполняется при convert: ссылка на созданного клиента. NULL — заявка
     *  ещё не оформлена. ON DELETE SET NULL — если клиента удалили,
     *  заявка остаётся в архиве (история). */
    clientId: bigint("client_id", { mode: "number" }).references(
      () => clients.id,
      { onDelete: "set null" },
    ),
    /** Когда менеджер нажал «Оформить» (status=accepted). */
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    /** Когда менеджер нажал «Отклонить» (status=rejected). */
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    /** Когда менеджер пометил как спам (status=spam). */
    spamAt: timestamp("spam_at", { withTimezone: true }),
    /** Текст причины отклонения/спама — короткое объяснение менеджера. */
    rejectionReason: text("rejection_reason"),
    /** Код-пресет (empty_photos / unreadable / repeat_fake / bot / other). */
    rejectionReasonCode: text("rejection_reason_code"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    statusIdx: index("client_applications_status_idx").on(t.status),
    createdIdx: index("client_applications_created_idx").on(t.createdAt),
    tokenIdx: index("client_applications_token_idx").on(t.uploadToken),
  }),
);

export const clientApplicationFiles = pgTable(
  "client_application_files",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    applicationId: bigint("application_id", { mode: "number" })
      .notNull()
      .references(() => clientApplications.id, { onDelete: "cascade" }),
    kind: clientApplicationFileKindEnum("kind").notNull(),
    fileKey: text("file_key").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    applicationIdx: index("client_application_files_application_idx").on(
      t.applicationId,
    ),
    /** Один активный файл каждого kind на заявку (перезагрузка через DELETE+POST) */
    appKindUnique: uniqueIndex("client_application_files_app_kind_uq").on(
      t.applicationId,
      t.kind,
    ),
  }),
);

export const clientApplicationsRelations = relations(
  clientApplications,
  ({ many }) => ({
    files: many(clientApplicationFiles),
  }),
);

export const clientApplicationFilesRelations = relations(
  clientApplicationFiles,
  ({ one }) => ({
    application: one(clientApplications, {
      fields: [clientApplicationFiles.applicationId],
      references: [clientApplications.id],
    }),
  }),
);

/* ============================================================
 * document_templates — пользовательские шаблоны документов.
 *
 * Системные шаблоны (договор, акт возврата, акт повреждений, выписка)
 * хардкодятся в render.ts. Эта таблица — для пользовательских правок:
 *  - kind='override' — оверрайд для системного templateKey (contract_full,
 *    act_return, damage, statement). При рендере если есть override —
 *    используется он, иначе системный.
 *  - kind='custom'   — самостоятельный пользовательский шаблон, не
 *    привязан к существующему типу. templateKey уникальный.
 *
 * body — HTML строка с <span data-var="path.to.value">{{var}}</span>
 * пилюлями переменных. При рендере подставляются реальные значения.
 * ============================================================ */
export const documentTemplates = pgTable(
  "document_templates",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    templateKey: text("template_key").notNull(),
    /** override (для системного шаблона) | custom (новый пользовательский) */
    kind: text("kind").notNull().default("override"),
    name: text("name").notNull(),
    /** HTML с пилюлями <span data-var="..."> для переменных */
    body: text("body").notNull(),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    keyIdx: index("document_templates_key_idx").on(t.templateKey),
  }),
);

/* ============================================================
 * app_settings — глобальные настройки (v0.4.1).
 * key-value стор. Доступ только director / creator.
 * ============================================================ */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedByUserId: bigint("updated_by_user_id", { mode: "number" }).references(
    () => users.id,
    { onDelete: "set null" },
  ),
});

/* ============================================================
 * billing_period_anchors — история переключений расчётного периода (v0.7).
 *
 * Один глобальный billing_period_start_day в app_settings ломал прошлое:
 * при смене 15→1 ВСЯ история пересчитывалась задним числом по новой
 * формуле, цифры на дашборде/в KPI прыгали. Здесь храним «якоря» — кто
 * и с какой даты ввёл правило. Резолвер для каждой даты берёт активный
 * на тот момент якорь.
 *
 * kind:
 *   'regular'    — обычный месячный период с rule_start_day.
 *   'transition' — переходный период от effective_from до
 *                  transition_end_date (включительно). После окончания
 *                  transition этот же якорь действует как regular с
 *                  rule_start_day (новой схемой).
 * ============================================================ */
export const billingPeriodAnchors = pgTable(
  "billing_period_anchors",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    effectiveFrom: date("effective_from").notNull(),
    ruleStartDay: integer("rule_start_day").notNull(),
    kind: text("kind").notNull(), // 'regular' | 'transition'
    transitionEndDate: date("transition_end_date"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
  },
  (t) => ({
    effectiveIdx: index("billing_period_anchors_effective_idx").on(
      t.effectiveFrom,
    ),
  }),
);

/* ============================================================
 * debt_entries — лента событий по долгу аренды (v0.3.8).
 *
 * Источники долга в системе три:
 *  1) «просрочка» — derived: 1.5 × rate × overdueDays на момент now()
 *  2) «ущерб»     — damage_reports.debt (живёт в своих таблицах)
 *  3) «ручной»    — этот журнал (manual_charge / manual_forgive)
 *
 * Здесь же фиксируются «сбросы просрочки» — списания (overdue_forgive),
 * чтобы можно было восстановить историю кто/когда/сколько простил.
 * ============================================================ */
export const debtEntries = pgTable(
  "debt_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rentalId: bigint("rental_id", { mode: "number" })
      .notNull()
      .references(() => rentals.id, { onDelete: "cascade" }),
    /**
     * - manual_charge   — оператор начислил долг (+amount)
     * - manual_forgive  — оператор списал часть ручного долга (-amount)
     * - overdue_forgive — оператор сбросил просрочку (списал computed-долг)
     * - overdue_payment — оплата просрочки (зарезервировано под §18)
     */
    kind: text("kind").notNull(),
    /** Сумма всегда положительная; знак подразумевается видом события. */
    amount: integer("amount").notNull(),
    comment: text("comment"),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    /**
     * v0.4.56: применён ли сдвиг end_planned_at для этой записи.
     * Только для kind IN ('overdue_days_forgive', 'overdue_days_payment',
     * 'overdue_forgive', 'overdue_payment') — оплата/прощение
     * просроченных дней должны сдвигать end_planned_at вперёд.
     * Защищает от двойного сдвига при повторных запусках бэкфила
     * или при изменениях в endpoint'ах.
     */
    fineBasis: jsonb("fine_basis").$type<import("../services/overdueBill.js").FineBasis>(),
    appliedToEndPlanned: boolean("applied_to_endplanned")
      .notNull()
      .default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    rentalIdx: index("debt_entries_rental_idx").on(t.rentalId),
    kindIdx: index("debt_entries_kind_idx").on(t.kind),
  }),
);

/* ============================================================
 * parking_sessions — паркинг (пауза аренды)
 *
 * Клиент держит скутер у себя, но не катается. Дни паркинга НЕ
 * «съедают» оплаченные дни аренды — плановый возврат (rentals.end_planned_at)
 * сдвигается вперёд на число дней паркинга. За паркинг берётся льготная
 * плата: 1-е сутки бесплатно, далее 250 ₽/сут. Максимум 7 суток за сессию.
 *
 * Инвариант: rentals.end_planned_at = базовый возврат + Σ days всех сессий.
 * Поэтому просрочка (она считается от end_planned_at) автоматически
 * пересчитывается — в т.ч. при паркинге задним числом по просроченным дням.
 *
 * Неоплаченная стоимость паркинга (amount − paid_amount) попадает в долг
 * по аренде с подписью «паркинг», но не блокирует операции.
 * ============================================================ */
export const parkingSessions = pgTable(
  "parking_sessions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rentalId: bigint("rental_id", { mode: "number" })
      .notNull()
      .references(() => rentals.id, { onDelete: "cascade" }),
    /** Дата начала паркинга (включительно), YYYY-MM-DD. */
    startDate: date("start_date").notNull(),
    /** Дата конца паркинга (включительно), YYYY-MM-DD. */
    endDate: date("end_date").notNull(),
    /** Кол-во суток = endDate − startDate + 1 (1..7). */
    days: integer("days").notNull(),
    /** Ставка за платные сутки (по умолчанию 250 ₽). */
    ratePerDay: integer("rate_per_day").notNull().default(250),
    /** 1-е сутки бесплатные. */
    freeFirstDay: boolean("free_first_day").notNull().default(true),
    /**
     * true — предоплаченный ФИКСИРОВАННЫЙ период (дни/endDate закреплены при
     * постановке, НЕ растут по дню; авто-закрытие по окончании периода).
     * false — открытый паркинг (растёт по дню, постоплата). По умолчанию false
     * — совместимо с существующими открытыми сессиями.
     */
    prepaid: boolean("prepaid").notNull().default(false),
    /** balance — прощён остаток, full — весь период с возвратом внесённого. */
    waiver: text("waiver").$type<"balance" | "full">(),
    stickerId: bigint("sticker_id", { mode: "number" }),
    /** Стоимость = ratePerDay × (days − 1) при freeFirstDay. */
    amount: integer("amount").notNull(),
    /** Сколько уже оплачено по этой сессии. */
    paidAmount: integer("paid_amount").notNull().default(0),
    /** active — действует/запланирован; ended — снят вручную/закрыт. */
    status: text("status").notNull().default("active"),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => ({
    rentalIdx: index("parking_sessions_rental_idx").on(t.rentalId),
    statusIdx: index("parking_sessions_status_idx").on(t.status),
  }),
);

/**
 * v0.8.12: «стикеры» — заметки-наклейки на карточках. На одну сущность можно
 * прикрепить несколько. entity: 'rental' | 'client'. kind: 'note' — обычная
 * заметка; 'contact' — комментарий к статусу «не выходит на связь».
 * dismissedAt != null → стикер снят (остаётся в БД для истории/аудита).
 */
export const noteStickers = pgTable(
  "note_stickers",
  {
    placement: jsonb("placement").$type<{ anchor: string; x: number; y: number }>(),
    id: bigserial("id", { mode: "number" }).primaryKey(),
    entity: text("entity").notNull(),
    entityId: bigint("entity_id", { mode: "number" }).notNull(),
    kind: text("kind").notNull().default("note"),
    text: text("text").notNull(),
    color: text("color").notNull().default("yellow"),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    dismissedByName: text("dismissed_by_name"),
    /**
     * 22.10: копия стикера аренды в «Заметках» клиента — ссылка на исходный
     * стикер и аренду. Копия живёт отдельно (история по клиенту).
     */
    sourceStickerId: bigint("source_sticker_id", { mode: "number" }),
    sourceRentalId: bigint("source_rental_id", { mode: "number" }),
  },
  (t) => ({
    entityIdx: index("note_stickers_entity_idx").on(t.entity, t.entityId),
    activeIdx: index("note_stickers_active_idx").on(t.dismissedAt),
  }),
);

/* ============================================================
 * Должники (v0.8) — standalone-модуль для контроля долгов.
 * Перенесено из ветки main (порт в v0.6). Жизненный цикл стадий —
 * конечный автомат в services/debtorStages.ts; БД хранит текущую stage.
 * ============================================================ */

export const debtorTypeEnum = pgEnum("debtor_type", [
  "dtp_guilty",
  "dtp_victim",
  "damage",
  "theft",
  "rental_overdue",
  // Партия 23.10: долг по выкупу (передан кнопкой из сделки).
  "buyout_overdue",
]);

export const debtorStageEnum = pgEnum("debtor_stage", [
  "created",
  "pretrial",
  "lawyer",
  "court",
  "insurance_docs",
  "insurance_eval",
  "insurance_wait",
  "payment_schedule",
  "police",
  "criminal_case",
  "closed_paid",
  "closed_recovered",
  "closed_written_off",
  "closed_settled",
  "closed_court",
]);

export const debtorClientStatusEnum = pgEnum("debtor_client_status", [
  "active",
  "closed",
]);

export const debtorPaymentMethodEnum = pgEnum("debtor_payment_method", [
  "transfer",
  "cash",
  // 2.1: смешанно — доли в cashAmount / transferAmount.
  "mixed",
]);

export const debtorCallOutcomeEnum = pgEnum("debtor_call_outcome", [
  "answered",
  "no_answer",
  "promised",
  "refused",
]);

export const debtors = pgTable(
  "debtors",
  {
    assignedUserId: bigint("assigned_user_id", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
    id: bigserial("id", { mode: "number" }).primaryKey(),
    caseNumber: text("case_number").notNull().unique(),
    // person
    clientId: bigint("client_id", { mode: "number" }).references(
      () => clients.id,
      { onDelete: "set null" },
    ),
    externalName: text("external_name"),
    externalPhone: text("external_phone"),
    // debt
    type: debtorTypeEnum("type").notNull(),
    stage: debtorStageEnum("stage").notNull().default("created"),
    stageEnteredAt: timestamp("stage_entered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    totalAmount: integer("total_amount").notNull(),
    psyRating: integer("psy_rating").notNull().default(3),
    clientStatus: debtorClientStatusEnum("client_status")
      .notNull()
      .default("active"),
    comment: text("comment"),
    // insurance (dtp_victim)
    insuranceCompany: text("insurance_company"),
    insuranceEstimate: integer("insurance_estimate"),
    insurancePayout: integer("insurance_payout"),
    repairCost: integer("repair_cost"),
    // lawyer
    lawyerName: text("lawyer_name"),
    lastLawyerUpdateAt: timestamp("last_lawyer_update_at", {
      withTimezone: true,
    }),
    // related
    relatedRentalId: bigint("related_rental_id", { mode: "number" }).references(
      () => rentals.id,
      { onDelete: "set null" },
    ),
    // Этап 3: прямая связь с актом о повреждениях (досудебка заводится из акта).
    damageReportId: bigint("damage_report_id", { mode: "number" }).references(
      () => damageReports.id,
      { onDelete: "set null" },
    ),
    // Партия 23.10: дело по сделке выкупа (кнопка «Передать в «Должники»»).
    buyoutDealId: bigint("buyout_deal_id", { mode: "number" }),
    // Партия 23.10: «ждём оплату до» — пока дата не наступила, дело не в
    // прозвоне; в срок CRM спрашивает «Пришла ли оплата?».
    paymentDueDate: date("payment_due_date"),
    // Пеня по п. 5.7 договора (1 000 ₽/день неоплаты ущерба). По умолчанию
    // выключена — включает менеджер. Считается с penaltyFrom по penaltyUntil
    // (день полного возмещения ущерба) или по сегодня.
    penaltyEnabled: boolean("penalty_enabled").notNull().default(false),
    penaltyFrom: date("penalty_from"),
    penaltyUntil: date("penalty_until"),
    // closing
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedReason: text("closed_reason"),
    // audit
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
  },
  (t) => ({
    stageIdx: index("debtors_stage_idx").on(t.stage),
    clientIdx: index("debtors_client_idx").on(t.clientId),
    rentalIdx: index("debtors_rental_idx").on(t.relatedRentalId),
    damageReportIdx: index("debtors_damage_report_idx").on(t.damageReportId),
    createdAtIdx: index("debtors_created_at_idx").on(t.createdAt),
  }),
);

export const debtorPayments = pgTable(
  "debtor_payments",
  {
    receiptId: text("receipt_id"),
    scheduleAllocations: jsonb("schedule_allocations").$type<{
      planId: number | null;
      remainingAfter?: number;
      dueDate: string | null;
      amount: number;
    }[]>(),
    id: bigserial("id", { mode: "number" }).primaryKey(),
    debtorId: bigint("debtor_id", { mode: "number" })
      .notNull()
      .references(() => debtors.id, { onDelete: "cascade" }),
    n: integer("n").notNull(),
    scheduledDate: date("scheduled_date").notNull(),
    scheduledAmount: integer("scheduled_amount").notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paidAmount: integer("paid_amount"),
    paidMethod: debtorPaymentMethodEnum("paid_method"),
    /** 2.1: доли смешанной оплаты (paidMethod = mixed). */
    depositSpent: integer("deposit_spent").notNull().default(0),
    cashAmount: integer("cash_amount"),
    transferAmount: integer("transfer_amount"),
    /** Партия 23.10: часть платежа, ушедшая на пеню по п. 5.7 (не на акт). */
    penaltyAmount: integer("penalty_amount").notNull().default(0),
    /** Партия 23.10: реальный платёж (аренды/акта), который отражает строка. */
    sourcePaymentId: bigint("source_payment_id", { mode: "number" }),
    /** …или платёж по выкупу. */
    sourceBuyoutPaymentId: bigint("source_buyout_payment_id", { mode: "number" }),
    paidByUserId: bigint("paid_by_user_id", { mode: "number" }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    uniqueN: uniqueIndex("debtor_payments_unique_n").on(t.debtorId, t.n),
  }),
);

export const debtorCalls = pgTable("debtor_calls", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  debtorId: bigint("debtor_id", { mode: "number" })
    .notNull()
    .references(() => debtors.id, { onDelete: "cascade" }),
  outcome: debtorCallOutcomeEnum("outcome").notNull(),
  promisedDate: date("promised_date"),
  promisedAmount: integer("promised_amount"),
  followUpAt: timestamp("follow_up_at", { withTimezone: true }),
  note: text("note"),
  userId: bigint("user_id", { mode: "number" }).references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const debtorStageEvents = pgTable(
  "debtor_stage_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    debtorId: bigint("debtor_id", { mode: "number" })
      .notNull()
      .references(() => debtors.id, { onDelete: "cascade" }),
    fromStage: debtorStageEnum("from_stage"),
    toStage: debtorStageEnum("to_stage").notNull(),
    reason: text("reason"),
    userId: bigint("user_id", { mode: "number" }).references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    debtorIdx: index("debtor_stage_events_debtor_idx").on(
      t.debtorId,
      t.createdAt,
    ),
  }),
);

export const debtorNotes = pgTable("debtor_notes", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  debtorId: bigint("debtor_id", { mode: "number" })
    .notNull()
    .references(() => debtors.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  userId: bigint("user_id", { mode: "number" }).references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/* ============================================================
   Ключ директора — подтверждение защищённых действий (пункт 1)
   ============================================================ */

/**
 * Очередь подтверждений «ключом директора». Менеджер, не знающий ключа,
 * отправляет запрос — директор видит его (в т.ч. с телефона), знакомится
 * с кратким отчётом операции и подтверждает вводом ключа. Сам ключ
 * хранится bcrypt-хэшем в app_settings ('director_key_hash').
 *
 *  - action  — машинное имя защищённого действия ('rental_delete',
 *              'scooter_status_change', 'scooter_remove', …)
 *  - summary — человекочитаемо «что произойдёт»
 *  - detailsJson — строки-детали для окна (что/на что повлияет)
 *  - payloadJson — параметры для выполнения (id сущности и т.п.)
 *  - status  — pending → approved / rejected / cancelled;
 *              approved потребляется ровно один раз (consumedAt).
 */
export const approvalRequests = pgTable(
  "approval_requests",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    detailsJson: jsonb("details_json"),
    payloadJson: jsonb("payload_json"),
    status: text("status").notNull().default("pending"),
    requestedByUserId: bigint("requested_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    requestedByName: text("requested_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByUserId: bigint("resolved_by_user_id", {
      mode: "number",
    }).references(() => users.id, { onDelete: "set null" }),
    resolvedByName: text("resolved_by_name"),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (t) => ({
    statusIdx: index("approval_requests_status_idx").on(t.status, t.createdAt),
  }),
);

/* ─────────────── Правки 2.0: партнёрка ─────────────── */

/**
 * Инвесторы партнёрской техники (п.7-8). Вся партнёрская техника (пока
 * это электротранспорт) принадлежит какому-то инвестору; у каждого свои
 * настройки выплат (п.6): периодичность и день.
 */
export const investors = pgTable("investors", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  note: text("note"),
  /** 'week' | 'month' */
  payoutPeriod: text("payout_period").notNull().default("week"),
  /** week: 1 (пн) … 7 (вс); month: 1…31 (число). */
  payoutDay: integer("payout_day").notNull().default(5),
  /**
   * Правка 27.08: процент инвестора — свойство ИНВЕСТОРА, задаётся при
   * добавлении/изменении. Его техника наследует процент автоматически.
   */
  share: integer("share").notNull().default(50),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

/**
 * Факт выплаты инвестору.
 *
 * Правка 27.08: механика «накопилось → выплатили». Доля инвестора копится с
 * каждой оплаченной аренды его техники; кнопка «Выплатить» фиксирует запись
 * с датой и суммой и обнуляет счётчик. Период (period_start/period_end) —
 * legacy от старого «графика периодов», для новых записей null.
 */
export const investorPayouts = pgTable("investor_payouts", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  investorId: bigint("investor_id", { mode: "number" }).notNull(),
  periodStart: date("period_start"),
  periodEnd: date("period_end"),
  /** Сумма выплаты, ₽ — доля инвестора от выручки его техники. */
  amount: integer("amount").notNull(),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
  paidBy: bigint("paid_by", { mode: "number" }),
  /** Как выплатили: cash | transfer | mixed (01.09). */
  method: text("method").notNull().default("cash"),
  cashAmount: integer("cash_amount").notNull().default(0),
  transferAmount: integer("transfer_amount").notNull().default(0),
  note: text("note"),
});


/* ============================================================
 * ПРОДАЖИ (задание 31.08)
 *
 * sale_managers — кто продаёт. Это не учётки CRM: продавец может не иметь
 *   доступа в систему. commissionPct — его процент (считаем с прибыли).
 * sale_deals — сделка. Ведётся по шагам: клиент → скутер → цена →
 *   менеджер → договор → подпись со сканом. Числовые поля снимаются на
 *   момент продажи, чтобы правка карточки техники не переписала отчёт.
 * sale_deal_documents — скан/фото подписанного договора.
 * sale_plans — план продаж на месяц (единицы, выручка, прибыль, маржа).
 * ============================================================ */

export const saleDealStatusEnum = pgEnum("sale_deal_status", [
  "draft", // сделка собирается: выбираем клиента, технику, цену, менеджера
  "contract", // договор сформирован, ждём подписания
  "signed", // подписан — продажа состоялась, техника переведена в «Продан»
  "cancelled", // отменена
]);

export const saleManagers = pgTable("sale_managers", {
  motivation: jsonb("motivation").$type<import("../services/saleMotivation.js").Motivation>(),
  id: bigserial("id", { mode: "number" }).primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  /** Цвет аватара-плитки: blue / purple / green / orange / pink — как на
   *  экране входа, чтобы менеджер узнавался в списках по цвету и инициалам. */
  avatarColor: text("avatar_color").notNull().default("blue"),
  /** Процент менеджера с прибыли сделки. */
  commissionPct: integer("commission_pct").notNull().default(0),
  /** Опциональная связь с учёткой CRM (если у продавца есть логин). */
  userId: bigint("user_id", { mode: "number" }),
  active: boolean("active").notNull().default(true),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

export const saleDeals = pgTable(
  "sale_deals",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    status: saleDealStatusEnum("status").notNull().default("draft"),
    urgent: boolean("urgent").notNull().default(false),
    urgentCost: integer("urgent_cost"),
    investments: jsonb("investments").$type<{ name: string; amount: number }[]>().notNull().default([]),
    motivationSnapshot: jsonb("motivation_snapshot").$type<import("../services/saleMotivation.js").Motivation>(),
    manualBuyer: boolean("manual_buyer").notNull().default(false),
    clientId: bigint("client_id", { mode: "number" }),
    scooterId: bigint("scooter_id", { mode: "number" }),
    managerId: bigint("manager_id", { mode: "number" }),
    /** Продажная стоимость сделки, ₽ (может отличаться от цены в карточке). */
    price: integer("price").notNull().default(0),
    /** Снимок цены закупа — база для прибыли. */
    purchasePrice: integer("purchase_price"),
    managerCommissionPct: integer("manager_commission_pct"),
    managerCommission: integer("manager_commission"),
    /** Как рассчитались за технику: cash | transfer | mixed (01.09). */
    payMethod: text("pay_method").notNull().default("cash"),
    depositSpent: integer("deposit_spent").notNull().default(0),
    payCash: integer("pay_cash").notNull().default(0),
    payTransfer: integer("pay_transfer").notNull().default(0),
    // Снимки техники — чтобы сделку можно было прочитать даже если
    // технику потом отредактировали или удалили.
    scooterName: text("scooter_name"),
    modelName: text("model_name"),
    vin: text("vin"),
    engineNo: text("engine_no"),
    frameNumber: text("frame_number"),
    purchaseBatch: text("purchase_batch"),
    mileage: integer("mileage"),
    comment: text("comment"),
    cancelReason: text("cancel_reason"),
    contractAt: timestamp("contract_at", { withTimezone: true }),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    /** Дата продажи — по ней сделка попадает в показатели периода. */
    soldAt: timestamp("sold_at", { withTimezone: true }),
    createdByUserId: bigint("created_by_user_id", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    statusIdx: index("sale_deals_status_idx").on(t.status),
    soldIdx: index("sale_deals_sold_at_idx").on(t.soldAt),
    managerIdx: index("sale_deals_manager_idx").on(t.managerId),
  }),
);

export const saleDealDocuments = pgTable(
  "sale_deal_documents",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    dealId: bigint("deal_id", { mode: "number" }).notNull(),
    fileKey: text("file_key").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    title: text("title"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    dealIdx: index("sale_deal_documents_deal_idx").on(t.dealId),
  }),
);

export const salePlans = pgTable("sale_plans", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  /** Начало периода плана (любой день — заказчик 06.09: «с 15 по 15»). */
  period: date("period").notNull(),
  /** Конец периода включительно; null у старых строк = конец месяца. */
  periodTo: date("period_to"),
  units: integer("units").notNull().default(0),
  revenue: integer("revenue").notNull().default(0),
  profit: integer("profit").notNull().default(0),
  marginPct: integer("margin_pct").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});


/* ============================================================
 * АРЕНДА С ВЫКУПОМ (задание 01.09)
 *
 * Клиент забирает технику сразу, вносит первоначальный взнос и гасит
 * остаток равными платежами. Стоимость увеличивается на наценку за срок
 * (справочник в app_settings, правится с ключом директора).
 *
 * График (buyoutSchedule) и факт (buyoutPayments) разделены намеренно:
 * только так видно просрочку, частичную оплату и досрочное погашение —
 * без переписывания истории.
 * ============================================================ */

export const buyoutStatusEnum = pgEnum("buyout_status", [
  "draft",
  "contract",
  "active",
  "closed",
  "defaulted",
  "cancelled",
]);

export const buyoutDeals = pgTable(
  "buyout_deals",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    status: buyoutStatusEnum("status").notNull().default("draft"),
    clientId: bigint("client_id", { mode: "number" }),
    scooterId: bigint("scooter_id", { mode: "number" }),
    managerId: bigint("manager_id", { mode: "number" }),
    /** Базовая стоимость техники на момент сделки. */
    extraCharges: integer("extra_charges").notNull().default(0),
    scooterPrice: integer("scooter_price").notNull().default(0),
    customTariff: boolean("custom_tariff").notNull().default(false),
    termMonths: integer("term_months").notNull().default(1),
    earlySettlement: jsonb("early_settlement").$type<import("../services/buyoutSettlement.js").Settlement>(),
    /** Наценка за срок — из справочника, но в сделке это снимок. */
    markup: integer("markup").notNull().default(0),
    total: integer("total").notNull().default(0),
    downPayment: integer("down_payment").notNull().default(0),
    /** Сколько остаётся выплатить после взноса. */
    financed: integer("financed").notNull().default(0),
    /** Периодичность платежей: month | week. */
    period: text("period").notNull().default("month"),
    paymentAmount: integer("payment_amount").notNull().default(0),
    paymentsCount: integer("payments_count").notNull().default(0),
    startDate: date("start_date"),
    /** Менеджер отметил, что проверил клиента по чёрным спискам. */
    blacklistChecked: boolean("blacklist_checked").notNull().default(false),
    /** Подтверждено, что на технику установлен AirTag. */
    airtagConfirmed: boolean("airtag_confirmed").notNull().default(false),
    scooterName: text("scooter_name"),
    modelName: text("model_name"),
    vin: text("vin"),
    engineNo: text("engine_no"),
    frameNumber: text("frame_number"),
    mileage: integer("mileage"),
    comment: text("comment"),
    /**
     * Свой график платежей (06.09, п.15): [{dueDate, amount, paidAt?}].
     * null — график строится автоматически при подписании.
     */
    customSchedule: jsonb("custom_schedule").$type<
      { dueDate: string; amount: number; paidAt?: string | null }[] | null
    >(),
    cancelReason: text("cancel_reason"),
    contractAt: timestamp("contract_at", { withTimezone: true }),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdByUserId: bigint("created_by_user_id", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    statusIdx: index("buyout_deals_status_idx").on(t.status),
    clientIdx: index("buyout_deals_client_idx").on(t.clientId),
  }),
);

export const buyoutRevisions = pgTable("buyout_revisions", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  dealId: bigint("deal_id", { mode: "number" }).notNull().references(()=>buyoutDeals.id),
  userId: bigint("user_id", { mode: "number" }).notNull().references(()=>users.id),
  createdAt: timestamp("created_at", {withTimezone:true}).notNull().defaultNow(),
  reason: text("reason").notNull(),
  entry: jsonb("entry").$type<import("../services/buyoutCorrection.js").Entry>(),
  before: jsonb("before_state").$type<import("../services/applyBuyoutCorrection.js").Snapshot>().notNull(),
  after: jsonb("after_state").$type<import("../services/applyBuyoutCorrection.js").Snapshot>().notNull(),
  reversedAt: timestamp("reversed_at", {withTimezone:true}),
  reversedBy: bigint("reversed_by", {mode:"number"}).references(()=>users.id),
  reversalReason: text("reversal_reason"),
});

export const buyoutSchedule = pgTable(
  "buyout_schedule",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    dealId: bigint("deal_id", { mode: "number" }).notNull(),
    /** Порядковый номер платежа, с 1. */
    seq: integer("seq").notNull(),
    dueDate: date("due_date").notNull(),
    amount: integer("amount").notNull(),
    paidAmount: integer("paid_amount").notNull().default(0),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    note: text("note"),
  },
  (t) => ({
    dealIdx: index("buyout_schedule_deal_idx").on(t.dealId),
    dueIdx: index("buyout_schedule_due_idx").on(t.dueDate),
  }),
);

export const buyoutPayments = pgTable(
  "buyout_payments",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    dealId: bigint("deal_id", { mode: "number" }).notNull(),
    amount: integer("amount").notNull(),
    directReceipt: boolean("direct_receipt").notNull().default(false),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    /** cash | transfer | mixed — как пришли деньги (правка 01.09). */
    method: text("method").notNull().default("cash"),
    /** Разбивка смешанной оплаты: без неё «смешанный» не свести с кассой. */
    depositSpent: integer("deposit_spent").notNull().default(0),
    cashAmount: integer("cash_amount").notNull().default(0),
    transferAmount: integer("transfer_amount").notNull().default(0),
    /** down_payment | regular | early_partial | early_full */
    kind: text("kind").notNull().default("regular"),
    userId: bigint("user_id", { mode: "number" }),
    note: text("note"),
  },
  (t) => ({
    dealIdx: index("buyout_payments_deal_idx").on(t.dealId),
  }),
);

/* ============================================================
 * service_orders / service_order_items — СТОРОННИЕ РЕМОНТЫ (06.09)
 *
 * Заказчик: «Ремонты включают в себя только сторонние ремонты и имеют
 * возможность создания прайса на работу. Создаём ремонт → добавляем
 * услуги из прайса → добавляем наименование и стоимость запчастей →
 * система считает прибыль с ремонта и выручку».
 *
 * Это чужая техника, поэтому scooter_id тут нет вовсе: марка и номер —
 * свободный текст. Ремонты своей техники живут отдельно, в repair_jobs.
 * Выручка отсюда НЕ подтягивается в дашборд (как и партнёрка) — считается
 * внутри своего блока.
 * ============================================================ */

/**
 * Механики сторонних ремонтов (правки 7.0, п.2). Не учётки CRM — как
 * менеджеры продаж: имя и процент с конечной прибыли ремонта.
 */
export const serviceMechanics = pgTable("service_mechanics", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  name: text("name").notNull(),
  /** Процент с прибыли ремонта (к оплате − закуп запчастей). */
  percent: integer("percent").notNull().default(0),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const serviceOrders = pgTable(
  "service_orders",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** Сквозной номер заказ-наряда, растёт сам. */
    number: integer("number").notNull(),
    /** 'in_work' | 'done' | 'paid' | 'cancelled' */
    status: text("status").notNull().default("in_work"),

    /** Клиент из базы, если он у нас есть; иначе — только имя и телефон. */
    clientId: bigint("client_id", { mode: "number" }).references(
      () => clients.id,
      { onDelete: "set null" },
    ),
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone"),

    /** Чужая техника — свободным текстом. */
    vehicle: text("vehicle").notNull(),
    vehicleNumber: text("vehicle_number"),
    /** С чем приехали. */
    complaint: text("complaint"),
    note: text("note"),

    acceptedAt: timestamp("accepted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** 'cash' | 'transfer' | 'mixed' */
    paymentMethod: text("payment_method"),
    paidAmount: integer("paid_amount"),
    /** Доли смешанной оплаты (07.09) — как у выкупов и продаж. */
    cashAmount: integer("cash_amount").notNull().default(0),
    transferAmount: integer("transfer_amount").notNull().default(0),

    masterUserId: bigint("master_user_id", { mode: "number" }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    /** Механик (правки 7.0) и его процент — копия на момент назначения. */
    mechanicId: bigint("mechanic_id", { mode: "number" }).references(
      () => serviceMechanics.id,
      { onDelete: "set null" },
    ),
    mechanicPercent: integer("mechanic_percent"),
    /** Скидка при расчёте (2.0.2): к оплате = работы + запчасти − скидка. */
    discount: integer("discount").notNull().default(0),
    /** Статус до отмены — «Вернуть в работу» возвращает его (2.0.2). */
    statusBeforeCancel: text("status_before_cancel"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdByUserId: bigint("created_by_user_id", { mode: "number" }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    numberIdx: uniqueIndex("service_orders_number_idx").on(t.number),
    statusIdx: index("service_orders_status_idx").on(t.status),
    acceptedIdx: index("service_orders_accepted_idx").on(t.acceptedAt),
  }),
);

export const serviceOrderItems = pgTable(
  "service_order_items",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    orderId: bigint("order_id", { mode: "number" })
      .notNull()
      .references(() => serviceOrders.id, { onDelete: "cascade" }),
    /** 'work' — работа из прайса, 'part' — запчасть. */
    kind: text("kind").notNull(),
    /** Позиция прайса, из которой взяли работу (для истории цен). */
    priceItemId: bigint("price_item_id", { mode: "number" }).references(
      () => priceItems.id,
      { onDelete: "set null" },
    ),
    name: text("name").notNull(),
    qty: integer("qty").notNull().default(1),
    /** Цена клиенту за единицу. */
    price: integer("price").notNull().default(0),
    /** Закупочная цена запчасти за единицу (у работ 0). */
    cost: integer("cost").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    orderIdx: index("service_order_items_order_idx").on(t.orderId),
  }),
);

/**
 * Деньги по стороннему ремонту (2.0.2): аванс, расчёт при выдаче, возврат.
 * Выручка блока — сумма этих строк по дате оплаты, а не цена наряда.
 */
export const serviceOrderPayments = pgTable(
  "service_order_payments",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    orderId: bigint("order_id", { mode: "number" })
      .notNull()
      .references(() => serviceOrders.id, { onDelete: "cascade" }),
    /** 'advance' | 'payment' | 'refund' (у возврата сумма отрицательная) */
    kind: text("kind").notNull(),
    amount: integer("amount").notNull(),
    /** 'cash' | 'transfer' | 'mixed' */
    method: text("method").notNull(),
    depositSpent: integer("deposit_spent").notNull().default(0),
    cashAmount: integer("cash_amount").notNull().default(0),
    transferAmount: integer("transfer_amount").notNull().default(0),
    /** Скидка, данная этим расчётом, — снимается при отмене расчёта. */
    discount: integer("discount").notNull().default(0),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
    /** Статус наряда до платежа — отмена платежа возвращает его. */
    prevStatus: text("prev_status"),
    createdByUserId: bigint("created_by_user_id", { mode: "number" }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    orderIdx: index("service_order_payments_order_idx").on(t.orderId),
    paidIdx: index("service_order_payments_paid_idx").on(t.paidAt),
  }),
);

export const serviceOrdersRelations = relations(serviceOrders, ({ many, one }) => ({
  items: many(serviceOrderItems),
  client: one(clients, {
    fields: [serviceOrders.clientId],
    references: [clients.id],
  }),
}));

export const serviceOrderItemsRelations = relations(serviceOrderItems, ({ one }) => ({
  order: one(serviceOrders, {
    fields: [serviceOrderItems.orderId],
    references: [serviceOrders.id],
  }),
}));

/* ────────────────────────────────────────────────────────────────────────
 * Блок «Финансы» (20.09) — форма ДДС.
 *
 * Изолирован от аренд, ремонтов и продаж: суммы вносятся руками, чтобы
 * цифры блока не спорили с операционным учётом. Период — общий расчётный
 * период CRM; ключ периода (`periodKey`) — дата его первого дня.
 * ──────────────────────────────────────────────────────────────────────── */

export const financeCategories = pgTable("finance_categories", {
  systemKey: text("system_key"),
  id: bigserial("id", { mode: "number" }).primaryKey(),
  /** income — приход, expense — расход. */
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  /** Постоянная статья: аренда помещения, связь, коммунальные. */
  monthlyBudget: integer("monthly_budget"),
  fixed: boolean("fixed").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Постоянная издержка: шаблон, который повторяется в каждом периоде. */
export const financeRecurring = pgTable("finance_recurring", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  kind: text("kind").notNull().default("expense"),
  categoryId: bigint("category_id", { mode: "number" }),
  name: text("name").notNull(),
  amount: integer("amount").notNull().default(0),
  /** Ключ периода, с которого шаблон действует. */
  startPeriod: text("start_period").notNull(),
  active: boolean("active").notNull().default(true),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

export const financeEntries = pgTable(
  "finance_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull(),
    categoryId: bigint("category_id", { mode: "number" }),
    name: text("name").notNull(),
    amount: integer("amount").notNull().default(0),
    at: date("at").notNull(),
    periodKey: text("period_key").notNull(),
    /** manual — внесли руками, recurring — создано из постоянной издержки. */
    source: text("source").notNull().default("manual"),
    recurringId: bigint("recurring_id", { mode: "number" }),
    note: text("note"),
    createdBy: bigint("created_by", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({
    periodIdx: index("finance_entries_period_idx").on(t.periodKey),
  }),
);

/** Человек в ФОТ. Это не учётка CRM: у механика и подсобника логина нет. */
export const financePeople = pgTable("finance_people", {
  saleManagerId: bigint("sale_manager_id", { mode: "number" }),
  id: bigserial("id", { mode: "number" }).primaryKey(),
  name: text("name").notNull(),
  role: text("role"),
  salaryDefault: integer("salary_default").notNull().default(0),
  /** Процент с продаж, который получает человек сверх оклада. */
  salesPct: integer("sales_pct").notNull().default(0),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** ФОТ за период: оклад + процент с продаж. */
export const financePayroll = pgTable(
  "finance_payroll",
  {
    saleManagerId: bigint("sale_manager_id", { mode: "number" }),
    bonusApproval: jsonb("bonus_approval").$type<import("../services/payrollBonus.js").BonusApproval>(),
    id: bigserial("id", { mode: "number" }).primaryKey(),
    periodKey: text("period_key").notNull(),
    personId: bigint("person_id", { mode: "number" }),
    /** Имя на момент периода — переименование не переписывает прошлое. */
    personName: text("person_name").notNull(),
    salary: integer("salary").notNull().default(0),
    /** Продажи периода, с которых считается процент. */
    salesBase: integer("sales_base").notNull().default(0),
    /** Процент, действовавший в этом периоде. */
    salesPct: integer("sales_pct").notNull().default(0),
    /** Подтверждённая сумма. Исторические ручные начисления хранятся без снимка. */
    salesBonus: integer("sales_bonus").notNull().default(0),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    periodPersonUq: uniqueIndex("finance_payroll_period_person_uq").on(
      t.periodKey,
      t.personId,
    ),
  }),
);
