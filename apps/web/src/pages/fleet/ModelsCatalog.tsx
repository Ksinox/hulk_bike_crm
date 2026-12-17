import { useMemo, useState } from "react";
import {
  Plus,
  Star,
  Tag,
  Trash2,
  Pencil,
  X,
  Check,
  Loader2,
  Image as ImageIcon,
  Wallet,
  Settings2,
  Zap,
  Fuel,
  Eye,
  Key,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Segmented } from "@/components/ui/picker";
import { useTabletLayout } from "@/lib/useIsMobile";
import { TABLET_DIALOG_PANEL } from "@/mobile/tablet";
import {
  modelForRent,
  modelForSale,
  useApiScooterModels,
  useCreateScooterModel,
  useDeleteScooterModel,
  useDeleteScooterModelAvatar,
  usePatchScooterModel,
  useUploadScooterModelAvatar,
  type ApiScooterModel,
  type CreateModelInput,
} from "@/lib/api/scooter-models";
import { fileUrl } from "@/lib/files";
import { AvatarUpload } from "./AvatarUpload";
import { confirmDialog } from "@/lib/toast";

export function ModelsCatalog() {
  const { data: items = [], isLoading } = useApiScooterModels();
  const [editing, setEditing] = useState<ApiScooterModel | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  // 2.0.1: какие модели показывать — все, которые сдаём, которые продаём.
  const [purpose, setPurpose] = useState<"all" | "rent" | "sale">("all");
  const rentCount = items.filter(modelForRent).length;
  const saleCount = items.filter(modelForSale).length;

  const sorted = useMemo(
    () =>
      items
        .filter((m) =>
          purpose === "all" ? true : purpose === "rent" ? modelForRent(m) : modelForSale(m),
        )
        .sort((a, b) => {
        if (a.quickPick !== b.quickPick) return a.quickPick ? -1 : 1;
        return a.name.localeCompare(b.name, "ru");
      }),
    [items, purpose],
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-full bg-surface p-1 shadow-card-sm">
            {(
              [
                ["all", "Все", items.length],
                ["rent", "Сдаём", rentCount],
                ["sale", "Продаём", saleCount],
              ] as const
            ).map(([key, label, n]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPurpose(key)}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors",
                  purpose === key ? "bg-ink text-white" : "text-muted hover:text-ink",
                )}
              >
                {label} <span className="tabular-nums opacity-70">{n}</span>
              </button>
            ))}
          </div>
          <div className="text-[13px] text-muted">
            {isLoading
              ? <span role="status" aria-label="Загружаем данные" className="inline-block h-3 w-24 rounded bg-border-strong motion-safe:animate-pulse"/>
              : `${items.filter((x) => x.quickPick).length} в быстром выборе`}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[13px] font-bold text-white hover:bg-blue-600"
        >
          <Plus size={14} /> Добавить модель
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {sorted.map((m) => (
          <ModelCard key={m.id} model={m} onEdit={() => setEditing(m)} />
        ))}
        {sorted.length === 0 && !isLoading && (
          <div className="col-span-full rounded-2xl bg-surface p-8 text-center text-muted shadow-card-sm">
            <Tag size={24} className="mx-auto mb-2" />
            {items.length === 0
              ? "Пока ни одной модели. Добавьте первую."
              : purpose === "sale"
                ? "Ни одна модель не отмечена «Продаём». Откройте модель и отметьте."
                : "Ни одна модель не отмечена «Сдаём в аренду»."}
          </div>
        )}
      </div>

      {addOpen && <ModelFormModal onClose={() => setAddOpen(false)} />}
      {editing && (
        <ModelFormModal
          initial={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function ModelCard({
  model,
  onEdit,
}: {
  model: ApiScooterModel;
  onEdit: () => void;
}) {
  const del = useDeleteScooterModel();
  const onDelete = async () => {
    const ok = await confirmDialog({
      title: `Удалить модель «${model.name}»?`,
      message:
        "Модель пропадёт из каталога. Скутеры, которые на неё ссылаются, потеряют привязку к тарифам.",
      confirmText: "Удалить модель",
      danger: true,
    });
    if (ok) del.mutate(model.id);
  };
  // v0.4.62: карточка модели в каталоге — крупная (~280px),
  // используем view-вариант (≤2000px, ~300 КБ).
  const avatarSrc = fileUrl(model.avatarKey, { variant: "view" });
  const isInactive = model.active === false;
  return (
    <div
      className={cn(
        "group relative flex w-full flex-col overflow-visible rounded-2xl border border-border bg-surface shadow-card-sm transition-transform hover:-translate-y-1",
        isInactive && "opacity-70",
      )}
    >
      {/* Светлый фото-блок: белый фон, без glow. Берём с лендинга только
          форму карточки и крупность аватарки — фотография крупная, на
          прозрачном фоне, слегка приподнята так что часть скутера
          визуально торчит над карточкой. */}
      <div className="relative aspect-[4/3] overflow-visible rounded-t-2xl bg-white">
        {avatarSrc ? (
          <img
            src={avatarSrc}
            alt={model.name}
            className="absolute inset-0 h-full w-full object-contain p-2 drop-shadow-[0_12px_18px_rgba(15,23,42,0.18)] transition-transform duration-200 group-hover:scale-110"
            style={{ transform: "translateY(-6%) scale(1.18)" }}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-2">
            <Tag size={48} strokeWidth={1.5} />
          </div>
        )}

        {/* Top-left: бейджи quickPick / электро / партнёрская (пункт 14) */}
        <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
          {model.quickPick && model.active !== false && (
            <div className="inline-flex items-center gap-1 rounded-full bg-amber-400/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-950 shadow">
              <Star size={10} className="fill-amber-950" /> быстрый
            </div>
          )}
          {model.isElectric ? (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/95 px-2 py-1 shadow">
              <Zap size={12} strokeWidth={2.8} className="fill-white text-white" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-white">
                электро
              </span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2 py-1 shadow">
              <Fuel size={12} strokeWidth={2.4} className="text-muted" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                бензин
              </span>
            </div>
          )}
        </div>
        {/* Top-right: бейдж «не активна» */}
        {isInactive && (
          <div className="absolute right-2 top-2 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted shadow">
            не активна
          </div>
        )}

        {/* Кнопки управления — поверх фото, видны при hover */}
        <div className="absolute right-2 bottom-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            onClick={onEdit}
            title="Изменить"
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-ink shadow hover:bg-blue-50 hover:text-blue-700"
          >
            <Pencil size={13} />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Удалить"
            disabled={del.isPending}
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-muted shadow hover:bg-red-soft hover:text-red-ink"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* Body карточки — как на лендинге */}
      <div className="relative z-10 flex flex-col gap-2 rounded-b-2xl bg-surface p-4">
        <div
          className={cn(
            "truncate text-[16px] font-bold",
            isInactive ? "text-muted-2" : "text-ink",
          )}
        >
          {model.name}
        </div>
        <PurposeBadges forRent={modelForRent(model)} forSale={modelForSale(model)} />
        {modelForRent(model) ? (
          <RatesGrid
            dayRate={model.dayRate}
            shortRate={model.shortRate}
            weekRate={model.weekRate}
            monthRate={model.monthRate}
          />
        ) : (
          <div className="text-[11px] text-muted-2">
            Только продажа — тарифов нет, на лендинге и в аренде не видна
          </div>
        )}
        {model.note && (
          <div className="text-[11px] text-muted line-clamp-2">{model.note}</div>
        )}
      </div>
    </div>
  );
}

function ModelFormModal({
  initial,
  onClose,
}: {
  initial?: ApiScooterModel;
  onClose: () => void;
}) {
  const isEdit = !!initial;
  /** Планшет: окно модели во весь экран, а не карточка по центру. */
  const tabletLayout = useTabletLayout();
  const createMut = useCreateScooterModel();
  const patchMut = usePatchScooterModel();

  const [name, setName] = useState(initial?.name ?? "");
  const [dayRate, setDayRate] = useState(initial?.dayRate ?? 1300);
  const [shortRate, setShortRate] = useState(initial?.shortRate ?? 700);
  const [weekRate, setWeekRate] = useState(initial?.weekRate ?? 500);
  const [monthRate, setMonthRate] = useState(initial?.monthRate ?? 400);
  const [quickPick, setQuickPick] = useState(initial?.quickPick ?? false);
  // active=true по умолчанию для новой модели. Если редактируем —
  // берём текущее значение. false означает «модель в систему добавлена,
  // но временно не используется» — её скрывают везде в CRM и на лендинге.
  const [active, setActive] = useState(initial?.active ?? true);
  // Пункт 14: тип техники — электро / партнёрская.
  const [isElectric, setIsElectric] = useState(initial?.isElectric ?? false);
  // 2.0.1: назначение модели. Хотя бы одно — иначе модель нигде не видна.
  const [forRent, setForRent] = useState(initial ? modelForRent(initial) : true);
  const [forSale, setForSale] = useState(initial ? modelForSale(initial) : false);
  const [maxSpeedKmh, setMaxSpeedKmh] = useState<string>(
    initial?.maxSpeedKmh != null ? String(initial.maxSpeedKmh) : "",
  );
  const [tankVolumeL, setTankVolumeL] = useState<string>(initial?.tankVolumeL ?? "");
  const [fuelLPer100Km, setFuelLPer100Km] = useState<string>(
    initial?.fuelLPer100Km ?? "",
  );
  const [coolingType, setCoolingType] = useState<"" | "air" | "liquid">(
    initial?.coolingType ?? "",
  );
  const [note, setNote] = useState(initial?.note ?? "");
  const [err, setErr] = useState<string | null>(null);

  const pending = createMut.isPending || patchMut.isPending;
  const noPurpose = !forRent && !forSale;
  const canSave = name.trim().length >= 1 && !noPurpose;
  // Аватарку читаем из кеша: после загрузки превью должно обновиться сразу,
  // а в props у модалки останется прежний (stale) ключ.
  const { data: allModels = [] } = useApiScooterModels();
  const liveAvatarKey = isEdit
    ? (allModels.find((m) => m.id === initial.id)?.avatarKey ?? initial.avatarKey)
    : null;

  const submit = async () => {
    setErr(null);
    const speedNum = maxSpeedKmh.trim() ? Number(maxSpeedKmh) : null;
    const tankStr = tankVolumeL.trim().replace(",", ".");
    const tankNum = tankStr ? Number(tankStr) : null;
    const fuelStr = fuelLPer100Km.trim().replace(",", ".");
    const fuelNum = fuelStr ? Number(fuelStr) : null;
    const body: CreateModelInput = {
      name: name.trim(),
      dayRate,
      shortRate,
      weekRate,
      monthRate,
      quickPick: forRent ? quickPick : false,
      active,
      isElectric,
      forRent,
      forSale,
      maxSpeedKmh:
        speedNum != null && Number.isFinite(speedNum) && speedNum >= 0
          ? Math.round(speedNum)
          : null,
      tankVolumeL:
        tankNum != null && Number.isFinite(tankNum) && tankNum >= 0
          ? tankStr
          : null,
      fuelLPer100Km:
        fuelNum != null && Number.isFinite(fuelNum) && fuelNum >= 0
          ? fuelStr
          : null,
      coolingType: coolingType || null,
      note: note.trim() || null,
    };
    try {
      if (isEdit) {
        await patchMut.mutateAsync({ id: initial.id, patch: body });
      } else {
        await createMut.mutateAsync(body);
      }
      onClose();
    } catch (e) {
      // Показываем реальную ошибку сервера (через ApiError.message — туда
      // попадает body.message / body.error). Так понятно, в чём беда:
      // имя занято / валидация / доступ запрещён.
      const fallback =
        isEdit
          ? "Не удалось сохранить изменения."
          : "Не удалось создать модель. Возможно имя уже занято.";
      setErr((e as Error)?.message || fallback);
    }
  };

  return (
    // v0.4.40: переверстка — единый стиль секций с заголовками, более
    // широкая модалка для 4-х тарифов в строку, sticky-footer с
    // основной кнопкой как primary blue, не серый ink. Лейблы в lower-
    // case с цветным акцентом, без UPPERCASE-крика. Чекбоксы переделаны
    // в карточки-toggle, где хинт читается без потери приоритета.
    <div className="fixed inset-0 z-[100] flex items-stretch justify-center overflow-y-auto bg-ink/55 p-0 backdrop-blur-sm sm:items-start sm:p-6">
      <div
        className={cn(
          // max-h: окно не вылезает за экран — иначе на планшете кнопка
          // сохранения оказывалась ниже нижнего края.
          "flex max-h-[100dvh] min-h-[100dvh] w-full flex-col overflow-hidden rounded-none bg-surface shadow-card-lg sm:mt-10 sm:min-h-0 sm:max-h-[calc(100dvh-80px)] sm:max-w-[940px] sm:rounded-2xl",
          tabletLayout && TABLET_DIALOG_PANEL,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Шапка */}
        <header className="flex items-center justify-between gap-3 border-b border-border bg-white px-6 py-4">
          <div>
            <div className="font-display text-[18px] font-extrabold leading-tight text-ink">
              {isEdit ? "Изменить модель" : "Новая модель"}
            </div>
            <div className="mt-0.5 text-[12px] text-muted-2">
              {isEdit
                ? forRent
                  ? "Тарифы и характеристики применяются к будущим арендам."
                  : "Модель для продажи — тарифы не нужны."
                : "Создайте модель, потом добавите аватарку и скутера в парк."}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-2 hover:bg-surface-soft hover:text-ink"
            aria-label="Закрыть"
          >
            <X size={18} />
          </button>
        </header>

        {/* Тело: слева поля, справа — живое превью и аватарка. */}
        <div className="grid gap-6 overflow-y-auto px-6 py-5 lg:grid-cols-[1fr_300px]">
          <div className="flex min-w-0 flex-col gap-5">
          <Field label="Название модели" required>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              placeholder="Yamaha Jog"
              className="h-11 w-full rounded-[10px] border border-border bg-white px-3.5 text-[14px] font-medium outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Field>

          {/* 2.0.1: для чего модель — от этого зависят тарифы и где она видна. */}
          <Section
            icon={<Tag size={13} />}
            title="Для чего модель"
            hint="Можно оба варианта"
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <ToggleCard
                checked={forRent}
                onChange={setForRent}
                icon={<Key size={15} />}
                title="Сдаём в аренду"
                hint="Тарифы, лендинг, анкета клиента, калькулятор"
              />
              <ToggleCard
                checked={forSale}
                onChange={setForSale}
                icon={<Tag size={15} />}
                title="Продаём"
                hint="Технику этой модели можно заводить на продажу"
              />
            </div>
            {noPurpose && (
              <div className="mt-1.5 text-[12px] font-semibold text-red-600">
                Отметьте хотя бы одно — иначе модель нигде не будет видна.
              </div>
            )}
          </Section>

          {/* Тарифы — только у модели, которую сдаём */}
          {forRent ? (
            <Section
              icon={<Wallet size={13} />}
              title="Тарифы"
              hint="Цена за сутки в зависимости от срока аренды"
            >
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <RateField label="1–2 дня" value={dayRate} onChange={setDayRate} />
                <RateField label="3–6 дней" value={shortRate} onChange={setShortRate} />
                <RateField label="7–29 дней" value={weekRate} onChange={setWeekRate} />
                <RateField label="30+ дней" value={monthRate} onChange={setMonthRate} />
              </div>
            </Section>
          ) : (
            <div className="rounded-[10px] bg-surface-soft px-3.5 py-2.5 text-[12.5px] text-muted">
              Тарифы не нужны: модель только для продажи. Цена продажи
              указывается у каждой единицы при добавлении.
            </div>
          )}

          {/* Тех.характеристики */}
          <Section
            icon={<Settings2 size={13} />}
            title="Технические характеристики"
            hint={forRent ? "Показываются на лендинге для клиентов" : "Для карточки техники"}
          >
            <div className="grid grid-cols-2 gap-2.5">
              <Field label="Макс. скорость, км/ч">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={400}
                  value={maxSpeedKmh}
                  onChange={(e) => setMaxSpeedKmh(e.target.value)}
                  placeholder="60"
                  className="h-11 w-full rounded-[10px] border border-border bg-white px-3.5 text-[14px] outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </Field>
              <Field label="Объём бака, л">
                <input
                  type="text"
                  inputMode="decimal"
                  value={tankVolumeL}
                  onChange={(e) => setTankVolumeL(e.target.value)}
                  placeholder="5.5"
                  className="h-11 w-full rounded-[10px] border border-border bg-white px-3.5 text-[14px] outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </Field>
              <Field label="Расход, л/100 км">
                <input
                  type="text"
                  inputMode="decimal"
                  value={fuelLPer100Km}
                  onChange={(e) => setFuelLPer100Km(e.target.value)}
                  placeholder="1.5"
                  className="h-11 w-full rounded-[10px] border border-border bg-white px-3.5 text-[14px] outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </Field>
              <Field label="Охлаждение">
                {/* Вариантов три — показываем сразу все, без выпадашки. */}
                <Segmented
                  value={coolingType}
                  onChange={(v) => setCoolingType(v)}
                  options={[
                    { value: "", label: "Не указано" },
                    { value: "air", label: "Воздушное" },
                    { value: "liquid", label: "Жидкостное" },
                  ]}
                />
              </Field>
            </div>
          </Section>

          {/* Видимость */}
          <div className="grid gap-2 sm:grid-cols-2">
            <ToggleCard
              checked={active}
              onChange={setActive}
              title="Активна"
              hint={
                forRent
                  ? "Показывать на лендинге и в выборе техники"
                  : "Показывать в выборе техники"
              }
            />
            <ToggleCard
              checked={forRent && quickPick}
              onChange={setQuickPick}
              disabled={!active || !forRent}
              title="Быстрый выбор"
              hint={
                forRent
                  ? "Отображать первой в форме новой аренды"
                  : "Только для моделей, которые сдаём"
              }
            />
          </div>

          {/* Пункт 14: тип техники. «Партнёрская» переехала в карточку
              конкретного скутера (правка 24.08): у одной модели бывают и
              наши экземпляры, и партнёрские. */}
          <div className="grid gap-2 sm:grid-cols-2">
            <ToggleCard
              checked={isElectric}
              onChange={setIsElectric}
              title="Электро"
              hint="Электротранспорт — своё направление и отметка в CRM"
            />
          </div>

          <Field label="Примечание (необязательно)">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Например: жёлтые рамы, заводской объём масла 0.9 л."
              className="w-full resize-none rounded-[10px] border border-border bg-white px-3.5 py-2.5 text-[13px] outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Field>
          </div>

          {/* ── Правая колонка: как это будет выглядеть ── */}
          <aside className="flex flex-col gap-4 lg:sticky lg:top-0 lg:self-start">
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-2">
                <Eye size={12} /> Так будет выглядеть
              </div>
              <ModelPreviewCard
                name={name}
                dayRate={dayRate}
                shortRate={shortRate}
                weekRate={weekRate}
                monthRate={monthRate}
                quickPick={forRent && quickPick}
                active={active}
                isElectric={isElectric}
                forRent={forRent}
                forSale={forSale}
                avatarKey={isEdit ? liveAvatarKey : null}
              />
            </div>

            {isEdit ? (
              <AvatarEditor model={initial} />
            ) : (
              <div className="rounded-[14px] border border-dashed border-border bg-surface-soft/60 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-2">
                  <ImageIcon size={12} /> Фото модели
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-muted">
                  Загрузите сразу после создания — модель откроется снова
                  кнопкой «Изменить», и фото встанет в карточку.
                </p>
                <AvatarHints />
              </div>
            )}
          </aside>

          {err && (
            <div className="flex items-start gap-2 rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
              <X size={14} className="mt-0.5 shrink-0" />
              <span>{err}</span>
            </div>
          )}
        </div>

        {/* Sticky-футер */}
        <footer className="flex items-center justify-end gap-2 border-t border-border bg-surface-soft/50 px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[13px] font-semibold text-muted hover:bg-surface-soft hover:text-ink"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!canSave || pending}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-[13px] font-bold transition-colors",
              !canSave || pending
                ? "cursor-not-allowed bg-blue-200 text-white/80"
                : "bg-blue-600 text-white shadow-sm hover:bg-blue-700",
            )}
          >
            {pending ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Check size={14} />
            )}
            {isEdit ? "Сохранить" : "Создать модель"}
          </button>
        </footer>
      </div>
    </div>
  );
}

/* v0.4.40: визуальные хелперы для модалки модели */

function Section({
  icon,
  title,
  hint,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex items-baseline gap-2">
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-blue-50 text-blue-600">
          {icon}
        </span>
        <h3 className="text-[13px] font-bold text-ink">{title}</h3>
        {hint && <span className="text-[11px] text-muted-2">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function RateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col">
      <span className="mb-1 text-[11px] font-semibold text-muted">{label}</span>
      <div className="relative">
        <input
          type="number"
          value={value}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          className="h-11 w-full rounded-[10px] border border-border bg-white pl-3.5 pr-7 text-[14px] tabular-nums outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-muted-2">
          ₽
        </span>
      </div>
    </label>
  );
}

function ToggleCard({
  checked,
  onChange,
  disabled,
  title,
  hint,
  icon,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  title: string;
  hint: string;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex min-h-[56px] items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-left transition-colors",
        disabled
          ? "cursor-not-allowed border-border bg-surface-soft/50 opacity-60"
          : checked
            ? "border-blue-400 bg-blue-50/60 hover:border-blue-500"
            : "border-border bg-white hover:border-blue-300",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors",
          checked ? "border-blue-600 bg-blue-600 text-white" : "border-border-strong bg-white",
        )}
      >
        {checked && <Check size={12} strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          {icon && <span className={checked ? "text-blue-600" : "text-muted-2"}>{icon}</span>}
          {title}
        </span>
        <span className="mt-0.5 block text-[11px] leading-snug text-muted-2">
          {hint}
        </span>
      </span>
    </button>
  );
}

/** Назначение модели — две метки под названием. */
function PurposeBadges({ forRent, forSale }: { forRent: boolean; forSale: boolean }) {
  return (
    <div className="flex flex-wrap gap-1">
      {forRent && (
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-700">
          <Key size={10} /> аренда
        </span>
      )}
      {forSale && (
        <span className="inline-flex items-center gap-1 rounded-full bg-green-soft px-2 py-0.5 text-[10.5px] font-bold text-green-ink">
          <Tag size={10} /> продажа
        </span>
      )}
    </div>
  );
}

function RatesGrid({
  dayRate,
  shortRate,
  weekRate,
  monthRate,
}: {
  dayRate: number;
  shortRate: number;
  weekRate: number;
  monthRate: number;
}) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted-2">
      <span>
        1–2 дн: <b className="text-ink">{dayRate}₽</b>
      </span>
      <span>
        3–6 дн: <b className="text-ink">{shortRate}₽</b>
      </span>
      <span>
        7–29 дн: <b className="text-ink">{weekRate}₽</b>
      </span>
      <span>
        30+ дн: <b className="text-ink">{monthRate}₽</b>
      </span>
    </div>
  );
}

/**
 * Живое превью карточки модели — та же вёрстка, что в каталоге: фото 4:3,
 * бейджи, название и сетка тарифов. Обновляется по мере заполнения формы,
 * чтобы было видно результат ещё до сохранения (правка заказчика 24.08).
 */
function ModelPreviewCard({
  name,
  dayRate,
  shortRate,
  weekRate,
  monthRate,
  quickPick,
  active,
  isElectric,
  forRent,
  forSale,
  avatarKey,
}: {
  name: string;
  dayRate: number;
  shortRate: number;
  weekRate: number;
  monthRate: number;
  quickPick: boolean;
  active: boolean;
  isElectric: boolean;
  forRent: boolean;
  forSale: boolean;
  avatarKey: string | null;
}) {
  const src = fileUrl(avatarKey, { variant: "view" });
  return (
    <div
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-card-sm",
        !active && "opacity-70",
      )}
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-t-2xl bg-white">
        {src ? (
          <img
            src={src}
            alt={name || "модель"}
            className="absolute inset-0 h-full w-full object-contain p-2 drop-shadow-[0_12px_18px_rgba(15,23,42,0.18)]"
            style={{ transform: "translateY(-6%) scale(1.18)" }}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-2">
            <Tag size={34} strokeWidth={1.5} />
            <span className="text-[10.5px]">фото не загружено</span>
          </div>
        )}
        <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
          {quickPick && active && (
            <div className="inline-flex items-center gap-1 rounded-full bg-amber-400/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-950 shadow">
              <Star size={10} className="fill-amber-950" /> быстрый
            </div>
          )}
          {isElectric ? (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/95 px-2 py-1 shadow">
              <Zap size={12} strokeWidth={2.8} className="fill-white text-white" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-white">
                электро
              </span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2 py-1 shadow">
              <Fuel size={12} strokeWidth={2.4} className="text-muted" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                бензин
              </span>
            </div>
          )}
        </div>
        {!active && (
          <div className="absolute right-2 top-2 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted shadow">
            не активна
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2 p-3.5">
        <div
          className={cn(
            "truncate text-[15px] font-bold",
            name.trim() ? "text-ink" : "text-muted-2",
          )}
        >
          {name.trim() || "Название модели"}
        </div>
        <PurposeBadges forRent={forRent} forSale={forSale} />
        {forRent ? (
          <RatesGrid
            dayRate={dayRate}
            shortRate={shortRate}
            weekRate={weekRate}
            monthRate={monthRate}
          />
        ) : (
          <div className="text-[11px] text-muted-2">Только продажа — без тарифов</div>
        )}
      </div>
    </div>
  );
}

/** Требования к фото — чтобы не гадать, какую картинку готовить. */
function AvatarHints() {
  return (
    <ul className="mt-2.5 flex flex-col gap-1 text-[11.5px] leading-snug text-muted-2">
      <li>• PNG или WEBP на прозрачном фоне — скутер «парит» в карточке</li>
      <li>• пропорции 4:3, от 1200×900 — рамка кропа ровно такая же</li>
      <li>• скутер боком, целиком, по центру, без лишних предметов</li>
      <li>• после выбора файла откроется обрезка — впишите технику в рамку</li>
      <li>• кадр можно поправить позже кнопкой «Перекадрировать» — файл не нужен</li>
    </ul>
  );
}

function AvatarEditor({ model }: { model: ApiScooterModel }) {
  const uploadMut = useUploadScooterModelAvatar();
  const deleteMut = useDeleteScooterModelAvatar();
  // Читаем актуальное состояние из кеша React Query, а не из props — иначе
  // после upload preview исчезнет, но avatarKey в props будет stale → url=null →
  // кнопка «Удалить» пропадёт.
  const { data: models = [] } = useApiScooterModels();
  const live = models.find((m) => m.id === model.id) ?? model;
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-2">
        <ImageIcon size={12} /> Фото модели
      </div>
      <AvatarUpload
        avatarKey={live.avatarKey}
        avatarThumbKey={live.avatarThumbKey}
        originalKey={live.avatarOriginalKey}
        crop={live.avatarCrop ?? null}
        uploading={uploadMut.isPending}
        removing={deleteMut.isPending}
        // Рамка-ориентир и живое превью карточек (06.09): менеджеру не надо
        // подбирать крупность на глаз — вписал технику в рамку и видит, как
        // она сядет в карточку модели, в анкету и в карточку аренды.
        guide
        previews={["model", "application", "rental"]}
        previewName={model.name}
        onUpload={({ full, thumb, original, meta }) =>
          uploadMut.mutateAsync({
            id: model.id,
            file: full,
            thumb,
            original,
            crop: meta,
          })
        }
        onRemove={() => deleteMut.mutateAsync(model.id)}
        // Карточка модели и постер скутера показывают аватарку в рамке 4:3
        // (ModelCard aspect-[4/3], ScooterPosterAvatar object-contain) —
        // кропаем тем же соотношением, чтобы рамка кропа = контейнер показа.
        cropAspect={4 / 3}
        cropTitle={`Кропнуть аватарку «${model.name}»`}
      />
      <div className="mt-1.5 text-[11px] text-muted-2">
        Показывается в карточке модели, у скутера и в блоке «Скутер» при аренде.
      </div>
      <AvatarHints />
    </div>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col">
      <span className="mb-1.5 text-[12px] font-semibold text-muted">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </span>
      {children}
    </label>
  );
}
