import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Search,
  Plus,
  Minus,
  Trash2,
  Pencil,
  X,
  Wrench,
  Loader2,
  Camera,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { CheckBox } from "@/components/ui/picker";
import { type Rental } from "@/lib/mock/rentals";
import { toast } from "@/lib/toast";
import { deleteFileWithUndo } from "@/lib/deleteFileWithUndo";
import {
  type ApiPriceGroup,
  type ApiPriceItem,
  useApiPriceList,
} from "@/lib/api/price-list";
import {
  useCreateDamageReport,
  usePatchDamageReport,
  useUploadDamageMedia,
  useUploadDraftDamageMedia,
  fetchDraftDamageMedia,
  useDeleteDamageMedia,
  type ApiDamageReport,
  type ApiDamageMedia,
  type CreateDamageItem,
} from "@/lib/api/damage-reports";
import { usePersistedState } from "@/lib/usePersistedState";
import { useApiScooters } from "@/lib/api/scooters";
import { useApiScooterModels } from "@/lib/api/scooter-models";
import { useApiClients } from "@/lib/api/clients";
import {
  DamageMediaCapture,
  analyzeFile,
  type StagedMedia,
} from "./DamageMediaCapture";
import { ScooterName } from "@/components/ScooterName";
import { useIsMobile, useTabletLayout } from "@/lib/useIsMobile";
import { MobileNumPad } from "@/mobile/MobileNumPad";
import { TABLET_WIZARD_PANEL } from "@/mobile/tablet";

function fmt(n: number) {
  return n.toLocaleString("ru-RU");
}

type Selected = CreateDamageItem & {
  /** uid внутри корзины — позиция прейскуранта может выбираться несколько раз */
  uid: string;
};

/**
 * Модалка фиксации ущерба по аренде.
 *  - Слева: группы прейскуранта (свернутые карточки), фильтр по модели,
 *    поиск по позициям. По клику на позицию она улетает в «выбранные».
 *  - Справа: «Выбранные позиции» с кол-вом, переопределяемой ценой,
 *    обязательным комментарием, авто-итогом, зачётом залога.
 *  - При сохранении: создаётся damage_report, аренда → completed_damage,
 *    скутер (опц.) → repair, открывается превью документа для печати.
 */
/**
 * Позиция для предзаполнения корзины при открытии диалога из потока
 * «Завершить аренду → Есть ущерб». Совпадает по форме с CreateDamageItem.
 */
export type DamageSeedItem = {
  priceItemId?: number | null;
  name: string;
  originalPrice: number;
  finalPrice: number;
  quantity: number;
  comment?: string | null;
};

export function DamageReportDialog({
  rental,
  existing,
  seedItems,
  submitLabel,
  onClose,
  onCreated,
}: {
  rental: Rental;
  /** Существующий акт — если передан, диалог работает в режиме редактирования. */
  existing?: ApiDamageReport | null;
  /**
   * v0.8.34 (F2): предзаполнить корзину при создании нового акта. Используется
   * потоком завершения аренды «с ущербом» — оператор получает тот же
   * полноценный диалог (редактируемые суммы, зачёт залога, тумблер «в ремонт»),
   * что и при «Зафиксировать ущерб» на активной аренде.
   */
  seedItems?: DamageSeedItem[];
  /** v0.8.34: переопределить подпись кнопки подтверждения (для flow завершения). */
  submitLabel?: string;
  onClose: () => void;
  onCreated?: (reportId: number) => void;
}) {
  const isEdit = !!existing;
  const [closing, setClosing] = useState(false);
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

  // Найдём modelId аренды через скутер + список моделей.
  const scooters = useApiScooters();
  const scooter = scooters.data?.find((s) => s.id === rental.scooterId);
  const scooterModelId = scooter?.modelId ?? null;
  const models = useApiScooterModels();
  const modelName =
    models.data?.find((m) => m.id === scooterModelId)?.name ?? null;
  const clients = useApiClients();
  const clientName =
    clients.data?.find((c) => c.id === rental.clientId)?.name ?? "—";

  const list = useApiPriceList();

  // Если у аренды модель есть, но в прейскуранте для неё нет своей группы
  // «Детали», предлагаем выбрать «по какому прайсу считать» из существующих
  // моделей-аналогов.
  const [fallbackModelId, setFallbackModelId] = useState<number | null>(null);
  const groups = list.data ?? [];
  const ownGroups = groups.filter(
    (g) => g.scooterModelId != null && g.scooterModelId === scooterModelId,
  );
  const fallbackGroups =
    fallbackModelId != null
      ? groups.filter((g) => g.scooterModelId === fallbackModelId)
      : [];
  const generalGroups = groups.filter((g) => g.scooterModelId == null);
  const otherModelGroups = groups.filter(
    (g) =>
      g.scooterModelId != null &&
      g.scooterModelId !== scooterModelId &&
      g.scooterModelId !== fallbackModelId,
  );
  const needsFallback =
    scooterModelId != null && ownGroups.length === 0 && otherModelGroups.length > 0;

  // Показываем ВСЕ группы прейскуранта — модельные текущей аренды
  // первыми, затем fallback (если выбран), затем общие (Штрафы /
  // Повреждения / Экипировка), затем группы под другие модели (на
  // случай если оператор хочет взять цену из чужой группы).
  const visibleGroups = [
    ...ownGroups,
    ...fallbackGroups,
    ...generalGroups,
    ...otherModelGroups.filter((g) => g.scooterModelId !== fallbackModelId),
  ];

  const [openGroups, setOpenGroups] = useState<Set<number>>(new Set());
  useEffect(() => {
    // По умолчанию раскроем модельные/fallback группы.
    setOpenGroups(
      new Set([...ownGroups, ...fallbackGroups].map((g) => g.id)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, fallbackModelId, scooterModelId]);

  const [search, setSearch] = useState("");
  const searchLower = search.trim().toLowerCase();

  const matchItem = (it: ApiPriceItem) =>
    !searchLower || it.name.toLowerCase().includes(searchLower);

  // === Корзина «выбранных позиций» ===
  // Переживает F5 (draft per rental): оператор не теряет расчёт при обновлении
  // страницы / обрыве сети. Только для нового акта; чистим при сохранении.
  const [selected, setSelected, clearSelectedDraft] = usePersistedState<
    Selected[]
  >(
    `damage-draft-items:rental-${rental.id}`,
    () => {
    if (existing?.items?.length) {
      return existing.items.map((it, i) => ({
        uid: `existing-${it.id}-${i}`,
        priceItemId: it.priceItemId,
        name: it.name,
        originalPrice: it.originalPrice,
        finalPrice: it.finalPrice,
        quantity: it.quantity,
        comment: it.comment ?? "",
      }));
    }
    // v0.8.34 (F2): предзаполнение из потока завершения «с ущербом».
    if (seedItems?.length) {
      return seedItems.map((it, i) => ({
        uid: `seed-${i}-${Date.now()}`,
        priceItemId: it.priceItemId ?? null,
        name: it.name,
        originalPrice: it.originalPrice,
        finalPrice: it.finalPrice,
        quantity: it.quantity,
        comment: it.comment ?? "",
      }));
    }
    return [];
    },
    { disabled: isEdit },
  );

  const addItem = (g: ApiPriceGroup, it: ApiPriceItem) => {
    // Для legacy двух-колоночных групп берём приоритетно цену по модели аренды.
    const useB =
      g.hasTwoPrices &&
      modelName &&
      modelName.toLowerCase().includes("jog");
    const price = useB ? it.priceB ?? it.priceA ?? 0 : it.priceA ?? it.priceB ?? 0;
    const uid = `${it.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setSelected((prev) => [
      ...prev,
      {
        uid,
        priceItemId: it.id,
        name: it.name,
        originalPrice: price,
        finalPrice: price,
        quantity: 1,
        comment: "",
      },
    ]);
  };

  const removeUid = (uid: string) =>
    setSelected((p) => p.filter((s) => s.uid !== uid));

  const patchSel = (uid: string, patch: Partial<Selected>) =>
    setSelected((p) =>
      p.map((s) => (s.uid === uid ? { ...s, ...patch } : s)),
    );

  const total = selected.reduce(
    (s, it) => s + it.finalPrice * it.quantity,
    0,
  );

  // === Зачёт из залога ===
  // Залог-предмет: rental.deposit === 0 — деньгами зачитывать нечего, предмет
  // удерживается у нас до полного покрытия долга (информационный режим).
  // При правке текущий зачёт уже вычтен из остатка залога аренды.
  const availableSecurity = (rental.deposit ?? 0) + (existing?.depositCovered ?? 0);
  const depositIsItem = availableSecurity <= 0;
  const alreadyPaid = existing?.paidSum ?? 0;
  const depositMax = Math.min(availableSecurity, total);
  const [depositCovered, setDepositCovered, clearDepositDraft] =
    usePersistedState<number>(
      `damage-draft-deposit:rental-${rental.id}`,
      () => {
    if (existing) return existing.depositCovered ?? 0;
    // v0.8.34 (F2): при предзаполнении из потока завершения по умолчанию
    // зачитываем весь применимый залог (как делал прежний finalizeWithAct).
    if (seedItems?.length) {
      const seedTotal = seedItems.reduce(
        (s, it) => s + it.finalPrice * it.quantity,
        0,
      );
      return Math.min(rental.deposit ?? 0, seedTotal);
    }
    return 0;
      },
      { disabled: isEdit },
    );
  useEffect(() => {
    // Если итог уменьшился ниже текущего зачёта — ужмём.
    setDepositCovered((c) => Math.min(c, depositMax));
  }, [depositMax]);
  const debt = Math.max(0, total - depositCovered - alreadyPaid);
  const changeIssue = existing?.settlement ? "Сумма уже согласована. Дальнейшее снижение доступно в карточке акта."
    : existing && total < existing.total ? "Для снижения суммы выберите «По договорённости» в карточке акта."
    : alreadyPaid + depositCovered > total ? "Уже внесено больше. Проверьте сумму и зачёт залога."
    : null;
  const paymentInfo = <>
    {alreadyPaid > 0 && <div className="flex items-center justify-between gap-2 text-[13px]">
      <span className="text-muted">Уже оплачено</span><span className="tabular-nums">−{fmt(alreadyPaid)} ₽</span>
    </div>}
    {changeIssue && <p role="alert" className="rounded-xl bg-amber-50 p-2 text-xs text-amber-900">{changeIssue}</p>}
  </>;

  // Партия 23.10: срок оплаты ущерба (п. 2.3.15 договора) — по умолчанию 7
  // дней. Остаток уходит делом в «Должники»: до этой даты «ждём оплату», в
  // срок CRM спросит, пришли ли деньги.
  const initialPayDays = useMemo(() => {
    if (!existing?.payDueDate) return 7;
    const t = new Date();
    const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
    const due = new Date(`${existing.payDueDate}T00:00:00Z`).getTime();
    return Math.max(0, Math.round((due - today) / 86_400_000));
  }, [existing?.payDueDate]);
  const [payDays, setPayDays] = useState(initialPayDays);
  const payDueYmd = useMemo(() => {
    const t = new Date();
    t.setDate(t.getDate() + payDays);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  }, [payDays]);

  // По умолчанию ВЫКЛ — сотрудник явно решает, отправлять ли скутер в ремонт.
  const [sendToRepair, setSendToRepair] = useState(false);
  const [note, setNote, clearNoteDraft] = usePersistedState<string>(
    `damage-draft-note:rental-${rental.id}`,
    () => existing?.note ?? "",
    { disabled: isEdit },
  );

  const create = useCreateDamageReport();
  const patch = usePatchDamageReport();
  const isPending = create.isPending || patch.isPending;

  // === Фото/видео повреждений ===
  // В режиме редактирования (акт уже есть) грузим сразу к existing.id.
  // При создании — стейджим локально и грузим после создания акта.
  const uploadMedia = useUploadDamageMedia();
  const deleteMedia = useDeleteDamageMedia();
  const uploadDraftMedia = useUploadDraftDamageMedia();
  // Part B: стабильный токен черновика нового акта (per rental). Медиа грузится
  // сразу на сервер по этому токену → переживает refresh; при создании акта
  // привязывается. Для редактирования не нужен (медиа уже на акте).
  const [draftToken, , clearDraftToken] = usePersistedState<string>(
    `damage-draft-token:rental-${rental.id}`,
    () => `dmg-${rental.id}-${Math.random().toString(36).slice(2, 12)}`,
    { disabled: isEdit },
  );
  const [staged, setStaged] = useState<StagedMedia[]>([]);
  const [uploadedMedia, setUploadedMedia] = useState<ApiDamageMedia[]>(
    existing?.media ?? [],
  );
  const [mediaBusy, setMediaBusy] = useState(false);
  // Прогресс заливки текущего файла (0..100) — для полосы «как в телеге».
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  // Чистим objectURL'ы при размонтировании, чтобы не текла память.
  useEffect(() => {
    return () => {
      for (const s of staged) URL.revokeObjectURL(s.previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Подхватываем обновления медиа с сервера в уже открытом диалоге: например
  // видео доперекодировалось (processing → ready, появилась обложка) — список
  // обновляется по поллингу запроса акта.
  useEffect(() => {
    if (existing?.media) setUploadedMedia(existing.media);
  }, [existing?.media]);

  // Part B: восстановить eager-загруженное медиа НОВОГО акта после refresh.
  // При первом открытии токен свежий → список пуст. После F5 + переоткрытия
  // тот же токен (sessionStorage) вернёт уже загруженные на сервер фото/видео.
  useEffect(() => {
    if (isEdit || !draftToken) return;
    let cancelled = false;
    void fetchDraftDamageMedia(draftToken).then((items) => {
      if (cancelled || !items.length) return;
      setUploadedMedia((u) => {
        const have = new Set(u.map((m) => m.id));
        return [...u, ...items.filter((m) => !have.has(m.id))];
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEdit, draftToken]);

  const onPickMedia = async (files: File[]) => {
    const items = await Promise.all(files.map((f) => analyzeFile(f)));
    if (isEdit && existing) {
      // Акт уже есть — грузим сразу.
      setMediaBusy(true);
      setStaged((s) => [...s, ...items]);
      for (const it of items) {
        try {
          setUploadProgress(0);
          const m = await uploadMedia.mutateAsync({
            reportId: existing.id,
            file: it.file,
            durationSec: it.durationSec,
            onProgress: setUploadProgress,
          });
          setUploadedMedia((u) => [...u, m]);
        } catch (e) {
          toast.error("Не удалось загрузить медиа", (e as Error).message ?? "");
        } finally {
          setStaged((s) => s.filter((x) => x.id !== it.id));
          URL.revokeObjectURL(it.previewUrl);
          setUploadProgress(null);
        }
      }
      setMediaBusy(false);
    } else {
      // Part B: новый акт — грузим медиа СРАЗУ на сервер по draft-токену
      // (eager), чтобы переживало refresh. Успех → в uploadedMedia; неудача →
      // остаётся в staged и догрузится при сохранении (fallback).
      setMediaBusy(true);
      setStaged((s) => [...s, ...items]);
      for (const it of items) {
        try {
          setUploadProgress(0);
          const m = await uploadDraftMedia.mutateAsync({
            draftToken,
            file: it.file,
            durationSec: it.durationSec,
            onProgress: setUploadProgress,
          });
          setUploadedMedia((u) => [...u, m]);
          setStaged((s) => s.filter((x) => x.id !== it.id));
          URL.revokeObjectURL(it.previewUrl);
        } catch (e) {
          toast.error(
            "Медиа загрузится при сохранении",
            (e as Error).message ?? "",
          );
        } finally {
          setUploadProgress(null);
        }
      }
      setMediaBusy(false);
    }
  };

  const removeStaged = (id: string) => {
    setStaged((s) => {
      const it = s.find((x) => x.id === id);
      if (it) URL.revokeObjectURL(it.previewUrl);
      return s.filter((x) => x.id !== id);
    });
  };

  const removeUploaded = (mediaId: number) => {
    const idx = uploadedMedia.findIndex((m) => m.id === mediaId);
    if (idx < 0) return;
    const item = uploadedMedia[idx];
    void deleteFileWithUndo({
      what: item.kind === "video" ? "видео" : "фото",
      onRemove: () => setUploadedMedia((u) => u.filter((m) => m.id !== mediaId)),
      onRestore: () =>
        setUploadedMedia((u) => {
          if (u.some((m) => m.id === mediaId)) return u;
          const copy = [...u];
          copy.splice(Math.min(idx, copy.length), 0, item);
          return copy;
        }),
      onCommit: async () => {
        try {
          await deleteMedia.mutateAsync(mediaId);
        } catch (e) {
          toast.error("Не удалось удалить медиа", (e as Error).message ?? "");
          setUploadedMedia((u) =>
            u.some((m) => m.id === mediaId) ? u : [...u, item],
          );
        }
      },
    });
  };

  // === Мобильный пошаговый мастер ===
  // На телефоне диалог разворачивается в полноэкранный мастер из 3 шагов:
  //  0 — что повреждено (поиск/прейскурант/своя позиция),
  //  1 — суммы и зачёт залога (правка через нативную клавиатуру MobileNumPad),
  //  2 — фото, комментарий, «в ремонт» и сохранение.
  // Десктоп использует прежний двухколоночный layout ниже без изменений.
  const isMobile = useIsMobile();
  /** Планшет: прейскурант в две колонки, действия справа. */
  const tabletLayout = useTabletLayout();
  const [step, setStep] = useState(0);
  const [stepDir, setStepDir] = useState<"fwd" | "back">("fwd");
  const [numpad, setNumpad] = useState<null | {
    label: string;
    sublabel?: string;
    hint?: string;
    initial: number;
    max?: number;
    onConfirm: (n: number) => void;
  }>(null);
  const goStep = (n: number) => {
    setStepDir(n >= step ? "fwd" : "back");
    setStep(n);
  };
  // «Своя позиция» — добавляем строку с priceItemId=null; имя/цену оператор
  // правит на шаге сумм (имя — инпут, цена — нативная клавиатура).
  const addCustomItem = () => {
    const uid = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setSelected((p) => [
      ...p,
      {
        uid,
        priceItemId: null,
        // Пустое имя → оператор вписывает название сам (плейсхолдер
        // подсказывает). На сохранении пустое имя добираем из комментария.
        name: "",
        originalPrice: 0,
        finalPrice: 0,
        quantity: 1,
        comment: "",
      },
    ]);
  };
  const toggleGroup = (id: number) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // Защита от случайного закрытия: если есть несохранённые фото/видео (или при
  // создании — выбранные позиции) — переспрашиваем, чтобы работу не потерять.
  const guardedClose = () => {
    const hasUnsaved =
      staged.length > 0 ||
      (!isEdit && (selected.length > 0 || uploadedMedia.length > 0));
    if (
      hasUnsaved &&
      !window.confirm(
        "Закрыть без сохранения? Приложенные фото/видео и изменения пропадут.",
      )
    )
      return;
    // Part B: новый акт закрыли без сохранения → чистим черновик. Удаляем
    // eager-загруженные orphan-медиа с сервера и сбрасываем токен, иначе при
    // переоткрытии они «воскреснут». (F5 сюда НЕ заходит → медиа переживает.)
    if (!isEdit) {
      for (const m of uploadedMedia) deleteMedia.mutate(m.id);
      clearDraftToken();
      clearSelectedDraft();
      clearDepositDraft();
      clearNoteDraft();
    }
    requestClose();
  };

  // Минимальная валидация: должна быть выбрана хотя бы одна позиция.
  // Комментарии «где конкретно» опциональны — необязательно их заполнять,
  // чтобы создать акт.
  const valid = selected.length > 0 && !changeIssue;

  const onSubmit = async () => {
    if (!valid) {
      toast.error(
        "Не выбрано ни одной позиции",
        "Выберите позицию из прейскуранта",
      );
      return;
    }
    try {
      const items = selected.map((s) => ({
        priceItemId: s.priceItemId ?? null,
        // Своя позиция: название = что вписал оператор, иначе из комментария,
        // иначе дефолт. Так в акте/претензии она печатается как обычная
        // позиция, а не служебным «Прочее повреждение».
        name:
          s.priceItemId == null
            ? s.name.trim() || (s.comment ?? "").trim() || "Прочее повреждение"
            : s.name,
        originalPrice: s.originalPrice,
        finalPrice: s.finalPrice,
        quantity: s.quantity,
        comment: s.comment ?? null,
      }));
      const created = isEdit
        ? await patch.mutateAsync({
            id: existing!.id,
            patch: {
              items,
              depositCovered,
              note: note.trim() || null,
              ...(payDays !== initialPayDays ? { payDueDate: payDueYmd } : {}),
            },
          })
        : await create.mutateAsync({
            rentalId: rental.id,
            items,
            depositCovered,
            note: note.trim() || null,
            payDays,
            sendScooterToRepair: sendToRepair,
            // Part B: привязать eager-загруженные медиа к новому акту.
            draftToken,
          });
      // Safety: API мог вернуть некорректный объект — защищаемся от null.
      if (!created || typeof created.id !== "number") {
        toast.error(
          "Акт создан, но превью недоступно",
          "Откройте акт через таб «Документы» в карточке аренды",
        );
        requestClose();
        return;
      }
      toast.success(
        isEdit ? "Акт обновлён" : "Акт создан",
        `Сумма ${fmt(created.total ?? 0)} ₽${
          !isEdit && sendToRepair ? ", скутер отправлен в ремонт" : ""
        }`,
      );
      // Закрываем сначала диалог. Превью открывается в parent через
      // onCreated после небольшой задержки чтобы избежать race condition
      // с одновременным unmount этого компонента.
      const reportId = created.id;
      // Догружаем приложенные при создании фото/видео к новому акту.
      // Best-effort: акт уже создан, при сбое медиа можно добавить позже.
      if (!isEdit && staged.length > 0) {
        setMediaBusy(true);
        for (const it of staged) {
          try {
            await uploadMedia.mutateAsync({
              reportId,
              file: it.file,
              durationSec: it.durationSec,
            });
          } catch {
            /* ignore — отчёт уже сохранён */
          }
          URL.revokeObjectURL(it.previewUrl);
        }
        setStaged([]);
        setMediaBusy(false);
      }
      // Акт сохранён, медиа привязаны → черновик больше не нужен.
      if (!isEdit) {
        clearDraftToken();
        clearSelectedDraft();
        clearDepositDraft();
        clearNoteDraft();
      }
      requestClose();
      window.setTimeout(() => onCreated?.(reportId), 200);
    } catch (e) {
      console.error("damage report submit failed", e);
      toast.error(
        isEdit ? "Не удалось сохранить акт" : "Не удалось создать акт",
        (e as Error).message ?? "",
      );
    }
  };

  // ===================== МОБИЛЬНЫЙ МАСТЕР =====================
  if (isMobile) {
    const stepTitles = ["Что повреждено", "Расчёт и сохранение"];
    const stepCount = 2;
    const canNext = selected.length > 0;
    const stepAnim = stepDir === "fwd" ? "animate-wz-fwd" : "animate-wz-back";
    // Тап по позиции каталога: уже выбрана → +1 к кол-ву, иначе добавить.
    const addOrInc = (g: ApiPriceGroup, it: ApiPriceItem) => {
      const ex = selected.find((s) => s.priceItemId === it.id);
      if (ex) patchSel(ex.uid, { quantity: ex.quantity + 1 });
      else addItem(g, it);
    };
    const qtyFor = (id: number) =>
      selected
        .filter((s) => s.priceItemId === id)
        .reduce((n, s) => n + s.quantity, 0);
    // Карточка выбранной позиции — складывается наверх, редактируется тут же:
    // имя (для своей), цена/кол-во через нативную клавиатуру, комментарий, ×.
    const renderSelectedCard = (s: Selected) => (
      <div
        key={s.uid}
        className="animate-item-pop rounded-2xl border border-orange-200 bg-surface p-3 shadow-card-sm"
      >
        <div className="flex items-start gap-2">
          {s.priceItemId == null ? (
            <input
              value={s.name}
              onChange={(e) => patchSel(s.uid, { name: e.target.value })}
              placeholder="Название повреждения (напр. Карбюратор)"
              className="min-w-0 flex-1 rounded-lg border border-border bg-surface-soft px-2 py-1.5 text-[14px] font-semibold text-ink outline-none focus:border-blue-600"
            />
          ) : (
            <div className="min-w-0 flex-1 text-[14px] font-semibold leading-snug text-ink">
              {s.name}
            </div>
          )}
          <button
            type="button"
            onClick={() => removeUid(s.uid)}
            className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-full text-muted-2 active:bg-red-soft active:text-red-600"
          >
            <Trash2 size={15} />
          </button>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="flex items-center rounded-xl border border-border bg-surface-soft">
            <button
              type="button"
              onClick={() =>
                patchSel(s.uid, { quantity: Math.max(1, s.quantity - 1) })
              }
              className="flex h-10 w-10 items-center justify-center text-ink-2 active:bg-border"
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              onClick={() =>
                setNumpad({
                  label: "Количество",
                  sublabel: s.name,
                  initial: s.quantity,
                  onConfirm: (n) =>
                    patchSel(s.uid, { quantity: Math.max(1, n) }),
                })
              }
              className="min-w-[34px] text-center text-[15px] font-semibold tabular-nums text-ink"
            >
              {s.quantity}
            </button>
            <button
              type="button"
              onClick={() => patchSel(s.uid, { quantity: s.quantity + 1 })}
              className="flex h-10 w-10 items-center justify-center text-ink-2 active:bg-border"
            >
              <Plus size={15} />
            </button>
          </div>
          <button
            type="button"
            onClick={() =>
              setNumpad({
                label: "Цена позиции",
                sublabel: s.name,
                hint:
                  s.originalPrice > 0
                    ? `из прейскуранта: ${fmt(s.originalPrice)} ₽`
                    : undefined,
                initial: s.finalPrice,
                onConfirm: (n) => patchSel(s.uid, { finalPrice: n }),
              })
            }
            className="flex h-10 flex-1 items-center justify-between rounded-xl border border-border bg-surface-soft px-3 active:border-blue-400"
          >
            <span className="text-[15px] font-semibold tabular-nums text-ink">
              {fmt(s.finalPrice)} ₽
            </span>
            <Pencil size={13} className="text-muted-2" />
          </button>
          <span className="shrink-0 text-[15px] font-bold tabular-nums text-orange-ink">
            {fmt(s.finalPrice * s.quantity)} ₽
          </span>
        </div>
        <input
          value={s.comment ?? ""}
          onChange={(e) => patchSel(s.uid, { comment: e.target.value })}
          placeholder="Комментарий — где именно (необязательно)"
          className="mt-2 w-full rounded-lg border border-border bg-surface-soft px-2.5 py-2 text-[13px] outline-none focus:border-blue-600"
        />
      </div>
    );

    const fallbackChips = needsFallback ? (
      <div className="mt-2 rounded-xl bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
        <div className="font-semibold">По какому прайсу считать «Детали»?</div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {Array.from(
            new Set(
              otherModelGroups
                .map((g) => g.scooterModelId)
                .filter((x): x is number => x != null),
            ),
          ).map((mid) => {
            const m = models.data?.find((x) => x.id === mid);
            if (!m) return null;
            return (
              <button
                key={mid}
                type="button"
                onClick={() => setFallbackModelId(mid)}
                className={cn(
                  "rounded-lg border border-border bg-white px-3 py-1.5 text-[13px] font-semibold",
                  fallbackModelId === mid && "border-amber-500 bg-amber-100",
                )}
              >
                {m.name}
              </button>
            );
          })}
        </div>
      </div>
    ) : null;

    return (
      <div
        className={cn(
          "fixed inset-0 z-[120] flex flex-col bg-surface lg:items-center lg:bg-ink/45 lg:backdrop-blur-sm",
          closing ? "animate-fade-out" : "animate-fade-in",
        )}
      >
        {/* Планшет: мастер колонкой по центру (mobile/tablet.ts). */}
        <div className={TABLET_WIZARD_PANEL}>
        {/* HEADER */}
        <div className="flex items-center gap-2 border-b border-border bg-surface-soft px-3 py-2.5">
          <button
            type="button"
            onClick={step === 0 ? guardedClose : () => goStep(step - 1)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-ink-2 active:bg-border"
          >
            {step === 0 ? <X size={18} /> : <ChevronLeft size={20} />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold text-ink">
              {isEdit ? "Изменить акт" : "Зафиксировать ущерб"}
            </div>
            <div className="truncate text-[11px] text-muted-2">
              <ScooterName
                name={rental.scooter}
                number={scooter?.rentalSlot ?? undefined}
                size="sm"
              />
              {modelName ? ` · ${modelName}` : ""} · {clientName}
            </div>
          </div>
          <div className="text-[11px] font-semibold text-muted-2">
            {step + 1}/{stepCount}
          </div>
        </div>
        {/* PROGRESS */}
        <div className="h-1 w-full bg-border">
          <div
            className="h-full bg-blue-600 transition-all duration-300"
            style={{ width: `${((step + 1) / stepCount) * 100}%` }}
          />
        </div>
        <div className="px-4 pb-1 pt-3">
          <div className="text-[12px] font-bold uppercase tracking-wider text-blue-700">
            Шаг {step + 1} · {stepTitles[step]}
          </div>
        </div>

        {/* BODY */}
        <div key={step} className={cn("flex-1 overflow-y-auto px-4 pb-3", stepAnim)}>
          {/* ---------- ШАГ 0: что повреждено ---------- */}
          {step === 0 && (
            <>
              {/* Выбранные позиции — складываются НАВЕРХ, правятся тут же */}
              {selected.length > 0 && (
                <div className="flex flex-col gap-2 pb-1 pt-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-orange-ink">
                    Выбранные позиции ({selected.length})
                  </div>
                  {selected.map(renderSelectedCard)}
                </div>
              )}

              <div
                className={cn(
                  "sticky top-0 z-10 -mx-4 border-b border-border bg-surface px-4 pb-2 pt-2",
                  // Планшет: поиск и «своя позиция» — в одну строку.
                  tabletLayout && "flex items-center gap-3",
                )}
              >
                <div className="relative flex-1">
                  <Search
                    size={16}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-2"
                  />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Поиск по позициям…"
                    className="h-11 w-full rounded-xl border border-border bg-surface-soft pl-9 pr-3 text-[14px] outline-none focus:border-blue-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={addCustomItem}
                  className={cn(
                    "mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-blue-300 bg-blue-50 text-[14px] font-semibold text-blue-700 transition-transform active:scale-[0.99]",
                    tabletLayout && "mt-0 w-auto shrink-0 px-6",
                  )}
                >
                  <Plus size={16} /> Своя позиция
                </button>
              </div>
              {fallbackChips}
              {list.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-muted-2">
                  <Loader2 size={14} className="animate-spin" /> Загружаем…
                </div>
              ) : visibleGroups.length === 0 ? (
                <div className="mt-2 rounded-xl border border-dashed border-border p-6 text-center text-[13px] text-muted-2">
                  Прейскурант пуст. Заполните его в «Документы → Прейскурант».
                </div>
              ) : (
                <div
                  className={cn(
                    "flex flex-col gap-2 pt-2",
                    // Планшет: прейскурант в две колонки — 25 позиций в одну
                    // колонку на 1180px читаются как телефон во всю ширину.
                    tabletLayout &&
                      "block columns-2 gap-x-3 [&>*]:mb-2 [&>*]:break-inside-avoid",
                  )}
                >
                  {visibleGroups.map((g) => {
                    const isOpen = openGroups.has(g.id);
                    const items = g.items.filter(matchItem);
                    if (searchLower && items.length === 0) return null;
                    const linkedModel =
                      g.scooterModelId != null
                        ? models.data?.find((m) => m.id === g.scooterModelId)
                        : null;
                    return (
                      <div
                        key={g.id}
                        className="overflow-hidden rounded-2xl border border-border"
                      >
                        <button
                          type="button"
                          onClick={() => toggleGroup(g.id)}
                          className="flex w-full items-center gap-2 bg-surface-soft px-3 py-3 text-left active:bg-blue-50"
                        >
                          {isOpen || searchLower ? (
                            <ChevronDown size={16} className="text-muted-2" />
                          ) : (
                            <ChevronRight size={16} className="text-muted-2" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[14px] font-semibold text-ink">
                                {g.name}
                              </span>
                              {linkedModel ? (
                                <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-blue-700">
                                  {linkedModel.name}
                                </span>
                              ) : (
                                <span className="rounded-full bg-surface px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-2">
                                  общая
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-muted-2">
                              {g.items.length} поз.
                            </div>
                          </div>
                        </button>
                        {(isOpen || searchLower) && (
                          <div className="divide-y divide-border">
                            {items.map((it) => {
                              const useB =
                                g.hasTwoPrices &&
                                modelName?.toLowerCase().includes("jog");
                              const price = useB
                                ? it.priceB
                                : it.priceA ?? it.priceB;
                              const cnt = qtyFor(it.id);
                              return (
                                <button
                                  key={it.id}
                                  type="button"
                                  onClick={() => addOrInc(g, it)}
                                  className={cn(
                                    "flex w-full items-center justify-between gap-2 px-3 py-3 text-left transition-colors active:bg-blue-100",
                                    cnt > 0 && "bg-orange-soft/30",
                                  )}
                                >
                                  <span className="min-w-0 flex-1 text-[14px] text-ink">
                                    {it.name}
                                  </span>
                                  <span className="text-[13px] font-semibold tabular-nums text-ink">
                                    {price == null ? "—" : `${fmt(price)} ₽`}
                                  </span>
                                  {cnt > 0 ? (
                                    <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-orange-500 px-1.5 text-[12px] font-bold text-white">
                                      ×{cnt}
                                    </span>
                                  ) : (
                                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-soft text-blue-600">
                                      <Plus size={16} />
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* ---------- ШАГ 1: расчёт и сохранение ---------- */}
          {step === 1 && (
            <div className="flex flex-col gap-3 pt-1">
              {/* Сначала — что задокументировали: фото/видео + «в ремонт». */}
              <div className="flex flex-col gap-2 rounded-2xl border border-orange-200 bg-orange-soft/40 p-3">
                <div className="flex items-center gap-1.5 text-[13px] font-bold text-orange-ink">
                  <Camera size={14} /> Фото и видео повреждений
                  {uploadedMedia.length + staged.length > 0 && (
                    <span className="ml-auto rounded-full bg-white px-2 text-[12px] font-bold text-orange-ink">
                      {uploadedMedia.length + staged.length}
                    </span>
                  )}
                </div>
                <DamageMediaCapture
                  staged={staged}
                  uploaded={uploadedMedia}
                  onPick={onPickMedia}
                  onRemoveStaged={removeStaged}
                  onRemoveUploaded={removeUploaded}
                  busy={mediaBusy}
                  uploadProgress={uploadProgress}
                  disabled={isPending}
                />
              </div>
              {!isEdit && (
                <button
                  type="button"
                  onClick={() => setSendToRepair((v) => !v)}
                  className="flex items-center gap-3 rounded-2xl border border-border bg-surface-soft p-3 text-left transition-transform active:scale-[0.99]"
                >
                  <span
                    className={cn(
                      "relative h-6 w-11 shrink-0 rounded-full transition-colors",
                      sendToRepair ? "bg-blue-600" : "bg-muted-2/40",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
                        sendToRepair ? "left-[22px]" : "left-0.5",
                      )}
                    />
                  </span>
                  <span className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
                    <Wrench size={14} className="text-muted-2" /> Отправить
                    скутер в ремонт
                  </span>
                </button>
              )}
              {!isEdit && sendToRepair && rental.status === "active" && (
                <div className="flex items-start gap-1.5 rounded-2xl border border-blue-200 bg-blue-50/70 px-3 py-2.5 text-[12px] leading-snug text-blue-900">
                  <Wrench size={14} className="mt-0.5 shrink-0" />
                  <span>
                    Скутер уедет в ремонт — на этой аренде он станет
                    недоступен. Чтобы клиент продолжил, <b>замените скутер</b> в
                    карточке аренды.
                  </span>
                </div>
              )}
              {/* Зачёт из залога */}
              {depositIsItem ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
                  <b>Залог — предмет</b>, не деньги. Удерживайте предмет до
                  полного покрытия долга — деньгами зачитывать нечего.
                </div>
              ) : (
                <div className="rounded-2xl border border-border bg-surface-soft p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] text-muted-2">
                      Зачесть из залога
                    </span>
                    <span className="text-[11px] text-muted-2">
                      макс {fmt(availableSecurity)} ₽
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={depositMax <= 0}
                      onClick={() =>
                        setNumpad({
                          label: "Зачесть из залога",
                          hint: `макс ${fmt(depositMax)} ₽`,
                          initial: depositCovered,
                          max: depositMax,
                          onConfirm: setDepositCovered,
                        })
                      }
                      className="flex h-11 flex-1 items-center justify-between rounded-xl border border-border bg-surface px-3 active:border-blue-400 disabled:opacity-50"
                    >
                      <span className="text-[16px] font-bold tabular-nums text-ink">
                        {fmt(depositCovered)} ₽
                      </span>
                      <Pencil size={14} className="text-muted-2" />
                    </button>
                    <button
                      type="button"
                      disabled={depositMax <= 0}
                      onClick={() => setDepositCovered(depositMax)}
                      className={cn(
                        "h-11 rounded-xl border px-3 text-[13px] font-semibold",
                        depositCovered === depositMax && depositMax > 0
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-border bg-surface text-ink-2",
                      )}
                    >
                      Весь
                    </button>
                  </div>
                </div>
              )}

              {/* Итог / долг */}
              <div className="rounded-2xl border border-border bg-surface-soft p-3 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-muted-2">Итого по акту</span>
                  <span className="font-semibold tabular-nums text-ink">
                    {fmt(total)} ₽
                  </span>
                </div>
                {!depositIsItem && (
                  <div className="mt-1 flex justify-between">
                    <span className="text-muted-2">Зачёт из залога</span>
                    <span className="tabular-nums text-ink-2">
                      −{fmt(depositCovered)} ₽
                    </span>
                  </div>
                )}
                {paymentInfo}
                <div className="mt-1.5 flex justify-between border-t border-border pt-1.5 text-[14px] font-bold">
                  <span className="text-ink">К доплате (долг)</span>
                  <span
                    className={cn(
                      "tabular-nums",
                      debt > 0 ? "text-red-600" : "text-green-600",
                    )}
                  >
                    {fmt(debt)} ₽
                  </span>
                </div>
              </div>
              {debt > 0 && (
                <PayTermPicker
                  days={payDays}
                  onChange={setPayDays}
                  dueYmd={payDueYmd}
                  big
                />
              )}
              {debt > 0 && !depositIsItem && (
                <div className="flex items-start gap-1.5 rounded-2xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-[12px] leading-snug text-amber-900">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  <span>
                    Остаток <b>{fmt(debt)} ₽</b> уйдёт делом в{" "}
                    <b>«Должники»</b> — ждём оплату до{" "}
                    <b>{payDueYmd.split("-").reverse().join(".")}</b>. В расчёт
                    аренды ущерб не входит.
                  </span>
                </div>
              )}
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Комментарий к акту (необязательно)"
                rows={2}
                className="rounded-xl border border-border bg-surface-soft px-3 py-2 text-[14px] outline-none focus:border-blue-600"
              />
            </div>
          )}
        </div>

        {/* FOOTER */}
        <div
          className={cn(
            "border-t border-border bg-surface px-4 py-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]",
            tabletLayout && "px-7 py-4",
          )}
        >
          {step < stepCount - 1 && selected.length > 0 && (
            <div
              key={`sum-${selected.length}-${total}`}
              className="mb-2 flex animate-item-pop items-center justify-between"
            >
              <span className="text-[12px] text-muted-2">
                Выбрано {selected.length} · итог
              </span>
              <span className="text-[15px] font-bold tabular-nums text-ink">
                {fmt(total)} ₽
              </span>
            </div>
          )}
          <div className={cn("flex gap-2", tabletLayout && "justify-end gap-3")}>
            {step > 0 && (
              <button
                type="button"
                onClick={() => goStep(step - 1)}
                className={cn(
                  "h-12 flex-1 rounded-2xl bg-surface-soft text-[15px] font-semibold text-ink-2 transition-transform active:scale-[0.98]",
                  tabletLayout && "h-14 flex-none min-w-[170px]",
                )}
              >
                Назад
              </button>
            )}
            {step < stepCount - 1 ? (
              <button
                type="button"
                onClick={() => goStep(step + 1)}
                disabled={!canNext}
                className={cn(
                  "h-12 flex-[2] rounded-2xl bg-blue-600 text-[15px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-50",
                  tabletLayout && "h-14 flex-none min-w-[300px] text-[16px]",
                )}
              >
                Далее
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubmit}
                disabled={!valid || isPending || mediaBusy}
                className={cn(
                  "h-12 flex-[2] rounded-2xl bg-red-600 text-[15px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-50",
                  tabletLayout && "h-14 flex-none min-w-[300px] text-[16px]",
                )}
              >
                {isPending || mediaBusy
                  ? "Сохраняем…"
                  : isEdit
                    ? "Сохранить"
                    : (submitLabel ?? "Создать акт")}
              </button>
            )}
          </div>
        </div>

        {numpad && (
          <MobileNumPad
            label={numpad.label}
            sublabel={numpad.sublabel}
            hint={numpad.hint}
            initial={numpad.initial}
            max={numpad.max}
            onCancel={() => setNumpad(null)}
            onConfirm={(n) => {
              numpad.onConfirm(n);
              setNumpad(null);
            }}
          />
        )}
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
          "flex h-[100dvh] w-full max-w-[1200px] flex-col overflow-hidden rounded-none bg-surface shadow-card-lg sm:h-auto sm:rounded-2xl",
          "max-h-[100dvh] sm:max-h-[92vh]",
          closing ? "animate-modal-out" : "animate-modal-in",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="flex items-center gap-3 border-b border-border bg-surface-soft px-5 py-3">
          <AlertTriangle size={18} className="text-amber-600" />
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-ink">
              {isEdit ? "Изменить акт" : "Зафиксировать ущерб"} — аренда #
              {String(rental.id).padStart(4, "0")}
            </div>
            <div className="text-[12px] text-muted-2">
              <ScooterName
                name={rental.scooter}
                number={scooter?.rentalSlot ?? undefined}
                size="sm"
              />
              {modelName ? ` · ${modelName}` : ""} · {clientName}
            </div>
          </div>
          <button
            type="button"
            onClick={guardedClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-border hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>

        {/* BODY */}
        <div className="grid flex-1 grid-cols-1 gap-0 overflow-hidden lg:grid-cols-[1.2fr_1fr]">
          {/* === Прейскурант (слева) === */}
          <div className="flex min-h-0 flex-col border-b border-border lg:border-b-0 lg:border-r">
            <div className="border-b border-border p-3">
              <div className="relative">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-2"
                />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Поиск по позициям..."
                  className="h-9 w-full rounded-[10px] border border-border bg-surface pl-9 pr-3 text-[13px] outline-none focus:border-blue-600"
                />
              </div>
              <div className="mt-2 text-[11px] leading-snug text-muted-2">
                Это позиции из прейскуранта (Документы → Прейскурант). Выбери,
                что повреждено — цену и количество можно поправить.
              </div>
              {/* Нет нужной позиции в прейскуранте — добавить свою (имя/цену
                  оператор впишет в «Выбранных»). Десктоп-аналог кнопки с мобилы. */}
              <button
                type="button"
                onClick={addCustomItem}
                className="mt-2 flex h-9 w-full items-center justify-center gap-2 rounded-[10px] border border-dashed border-blue-300 bg-blue-50 text-[13px] font-semibold text-blue-700 transition-colors hover:bg-blue-100"
              >
                <Plus size={15} /> Своя позиция (нет в прейскуранте)
              </button>
              {needsFallback && (
                <div className="mt-2 rounded-[10px] bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                  <div className="font-semibold">
                    По какому прайсу считать «Детали»?
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {Array.from(
                      new Set(
                        otherModelGroups
                          .map((g) => g.scooterModelId)
                          .filter((x): x is number => x != null),
                      ),
                    ).map((mid) => {
                      const m = models.data?.find((x) => x.id === mid);
                      if (!m) return null;
                      return (
                        <button
                          key={mid}
                          type="button"
                          onClick={() => setFallbackModelId(mid)}
                          className={cn(
                            "rounded-[8px] border border-border bg-white px-2 py-1 text-[12px] font-semibold hover:border-amber-400",
                            fallbackModelId === mid &&
                              "border-amber-500 bg-amber-100",
                          )}
                        >
                          {m.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {list.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-muted-2">
                  <Loader2 size={14} className="animate-spin" /> Загружаем…
                </div>
              ) : visibleGroups.length === 0 ? (
                <div className="rounded-[10px] border border-dashed border-border p-6 text-center text-[12px] text-muted-2">
                  Прейскурант пуст. Заполните его в «Документы → Прейскурант».
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {visibleGroups.map((g) => {
                    const isOpen = openGroups.has(g.id);
                    const items = g.items.filter(matchItem);
                    if (searchLower && items.length === 0) return null;
                    const linkedModel =
                      g.scooterModelId != null
                        ? models.data?.find((m) => m.id === g.scooterModelId)
                        : null;
                    return (
                      <div
                        key={g.id}
                        className="overflow-hidden rounded-[12px] border border-border"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenGroups((s) => {
                              const next = new Set(s);
                              if (next.has(g.id)) next.delete(g.id);
                              else next.add(g.id);
                              return next;
                            })
                          }
                          className="flex w-full items-center gap-2 bg-surface-soft px-3 py-2 text-left hover:bg-blue-50"
                        >
                          {isOpen || searchLower ? (
                            <ChevronDown size={14} className="text-muted-2" />
                          ) : (
                            <ChevronRight size={14} className="text-muted-2" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <div className="text-[13px] font-semibold text-ink">
                                {g.name}
                              </div>
                              {linkedModel ? (
                                <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-blue-700">
                                  {linkedModel.name}
                                </span>
                              ) : (
                                <span className="rounded-full bg-surface-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-2">
                                  общая
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[10px] text-muted-2">
                              {g.items.length} поз.
                            </div>
                          </div>
                        </button>
                        {(isOpen || searchLower) && (
                          <div className="divide-y divide-border">
                            {items.map((it) => {
                              const useB =
                                g.hasTwoPrices &&
                                modelName?.toLowerCase().includes("jog");
                              const price = useB
                                ? it.priceB
                                : it.priceA ?? it.priceB;
                              return (
                                <button
                                  key={it.id}
                                  type="button"
                                  onClick={() => addItem(g, it)}
                                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-blue-50"
                                >
                                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink">
                                    {it.name}
                                  </span>
                                  <span className="text-[12px] font-semibold tabular-nums text-ink">
                                    {price == null ? "—" : `${fmt(price)} ₽`}
                                  </span>
                                  <Plus
                                    size={12}
                                    className="text-blue-600"
                                  />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* === Выбранные позиции (справа) === */}
          <div className="flex min-h-0 flex-col">
            <div className="border-b border-border px-4 py-2 text-[13px] font-semibold text-ink">
              Выбранные позиции ({selected.length})
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-2">
              {selected.length === 0 ? (
                <div className="rounded-[10px] border border-dashed border-border p-6 text-center text-[12px] text-muted-2">
                  Выберите позиции из прейскуранта, чтобы добавить их в акт.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {selected.map((s) => {
                    const discounted = s.finalPrice < s.originalPrice;
                    const discountPct =
                      s.originalPrice > 0 && discounted
                        ? Math.round(
                            ((s.originalPrice - s.finalPrice) /
                              s.originalPrice) *
                              100,
                          )
                        : 0;
                    return (
                      <div
                        key={s.uid}
                        className="rounded-[10px] border border-border bg-surface p-2"
                      >
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            {s.priceItemId == null ? (
                              <input
                                value={s.name}
                                onChange={(e) =>
                                  patchSel(s.uid, { name: e.target.value })
                                }
                                placeholder="Название повреждения (напр. Карбюратор)"
                                className="w-full rounded-[6px] border border-border bg-surface-soft px-1.5 py-1 text-[13px] font-semibold text-ink outline-none focus:border-blue-600"
                              />
                            ) : (
                              <div className="text-[13px] font-semibold text-ink">
                                {s.name}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeUid(s.uid)}
                            className="rounded-[6px] p-1 text-muted-2 hover:bg-red-soft hover:text-red-600"
                            title="Убрать"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <div className="mt-1.5 grid grid-cols-[auto_1fr_1fr] items-center gap-1.5">
                          {/* Qty */}
                          <div className="flex items-center gap-1 rounded-[8px] border border-border bg-white px-1">
                            <button
                              type="button"
                              onClick={() =>
                                patchSel(s.uid, {
                                  quantity: Math.max(1, s.quantity - 1),
                                })
                              }
                              className="rounded-[6px] p-0.5 text-muted-2 hover:bg-surface-soft hover:text-ink"
                            >
                              <Minus size={10} />
                            </button>
                            <span className="min-w-[20px] text-center text-[12px] tabular-nums">
                              {s.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                patchSel(s.uid, {
                                  quantity: s.quantity + 1,
                                })
                              }
                              className="rounded-[6px] p-0.5 text-muted-2 hover:bg-surface-soft hover:text-ink"
                            >
                              <Plus size={10} />
                            </button>
                          </div>
                          {/* Price */}
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              value={s.finalPrice}
                              onChange={(e) =>
                                patchSel(s.uid, {
                                  finalPrice: Math.max(
                                    0,
                                    Number(e.target.value) || 0,
                                  ),
                                })
                              }
                              className="w-full rounded-[8px] border border-border bg-white px-2 py-1 text-right text-[12px] tabular-nums"
                            />
                            <span className="text-[10px] text-muted-2">₽</span>
                          </div>
                          {/* Sum */}
                          <div className="text-right text-[13px] font-bold tabular-nums text-ink">
                            {fmt(s.finalPrice * s.quantity)} ₽
                          </div>
                        </div>
                        {discounted && (
                          <div className="mt-1 flex items-center gap-2 text-[11px]">
                            <span className="line-through text-muted-2 tabular-nums">
                              {fmt(s.originalPrice)} ₽
                            </span>
                            <span className="rounded-full bg-green-soft px-1.5 py-0.5 font-bold uppercase tracking-wider text-green-700">
                              −{discountPct}% скидка
                            </span>
                          </div>
                        )}
                        <input
                          value={s.comment ?? ""}
                          onChange={(e) =>
                            patchSel(s.uid, { comment: e.target.value })
                          }
                          placeholder="Где конкретно повреждение (необязательно)"
                          className="mt-1.5 w-full rounded-[8px] border border-border bg-white px-2 py-1 text-[12px] outline-none focus:border-blue-600"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* === Итог + параметры === */}
            <div className="flex flex-col gap-2 border-t border-border bg-surface-soft px-4 py-3">
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-muted-2">Итого по акту</span>
                <span className="font-bold tabular-nums text-ink">
                  {fmt(total)} ₽
                </span>
              </div>
              {depositIsItem ? (
                <div className="rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                  <b>Залог — предмет</b>, не деньги. Удерживайте предмет до
                  полного покрытия долга — деньгами зачитывать нечего.
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <span className="text-muted-2">
                    Зачесть из залога (макс {fmt(availableSecurity)} ₽)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDepositCovered(depositMax)}
                      className={cn(
                        "rounded-[8px] border px-2 py-1 text-[12px] font-semibold",
                        depositCovered === depositMax && depositMax > 0
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-border bg-white text-ink-2 hover:border-blue-400",
                      )}
                      disabled={depositMax <= 0}
                      title="Зачесть весь возможный залог"
                    >
                      Весь залог
                    </button>
                    {/* v0.3.7: контролируем как строку, чтобы можно было
                        стирать и вводить значение в любом порядке. На blur
                        парсим в число и клампим в [0; depositMax]. Раньше
                        Number("")||0 сразу сбрасывал поле в 0 при стирании
                        и не давал нормально ввести сумму. */}
                    <DepositInput
                      value={depositCovered}
                      max={depositMax}
                      onChange={setDepositCovered}
                    />
                  </div>
                </div>
              )}
              {paymentInfo}
              <div className="flex items-center justify-between text-[14px] font-bold">
                <span className="text-ink">К доплате (долг)</span>
                <span
                  className={cn(
                    "tabular-nums",
                    debt > 0 ? "text-red-600" : "text-green-600",
                  )}
                >
                  {fmt(debt)} ₽
                </span>
              </div>
              {debt > 0 && (
                <PayTermPicker
                  days={payDays}
                  onChange={setPayDays}
                  dueYmd={payDueYmd}
                />
              )}
              {/* F2 → 23.10: остаток после зачёта залога — дело в «Должниках»
                  со сроком оплаты; досудебка — отдельно и по желанию. */}
              {debt > 0 && !depositIsItem && (
                <div className="flex items-start gap-1.5 rounded-[10px] border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11.5px] leading-snug text-amber-900">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  <span>
                    Остаток <b>{fmt(debt)} ₽</b> уйдёт делом в <b>«Должники»</b> —
                    ждём оплату до <b>{payDueYmd.split("-").reverse().join(".")}</b>,
                    в этот день CRM спросит, пришли ли деньги. В расчёт аренды
                    ущерб не входит.
                  </span>
                </div>
              )}
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Комментарий к акту (необязательно)"
                rows={2}
                className="rounded-[8px] border border-border bg-white px-2 py-1 text-[12px] outline-none focus:border-blue-600"
              />
              {/* Фото/видео повреждений — приложить прямо при приёмке (с камеры). */}
              <div className="flex flex-col gap-2 rounded-[10px] border border-orange-200 bg-orange-soft/40 p-2.5">
                <div className="flex items-center gap-1.5 text-[12px] font-bold text-orange-ink">
                  <Camera size={13} /> Фото и видео повреждений
                  {uploadedMedia.length + staged.length > 0 && (
                    <span className="ml-auto rounded-full bg-white px-1.5 text-[11px] font-bold text-orange-ink">
                      {uploadedMedia.length + staged.length}
                    </span>
                  )}
                </div>
                <DamageMediaCapture
                  staged={staged}
                  uploaded={uploadedMedia}
                  onPick={onPickMedia}
                  onRemoveStaged={removeStaged}
                  onRemoveUploaded={removeUploaded}
                  busy={mediaBusy}
                  uploadProgress={uploadProgress}
                  disabled={isPending}
                />
              </div>
              {!isEdit && (
                <CheckBox
                  checked={sendToRepair}
                  onChange={setSendToRepair}
                  label={
                    <span className="inline-flex items-center gap-1.5">
                      <Wrench size={13} className="text-muted-2" />
                      Отправить скутер в ремонт после сохранения
                    </span>
                  }
                />
              )}
              {/* F2: если скутер уходит в ремонт, аренда остаётся без скутера —
                  подсказываем заменить его, чтобы клиент продолжил кататься. */}
              {!isEdit && sendToRepair && rental.status === "active" && (
                <div className="flex items-start gap-1.5 rounded-[10px] border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11.5px] leading-snug text-blue-900">
                  <Wrench size={13} className="mt-0.5 shrink-0" />
                  <span>
                    Скутер уедет в ремонт — на этой аренде он станет недоступен.
                    Чтобы клиент продолжил, <b>замените скутер</b>: в карточке аренды
                    нажмите на блок скутера → «Заменить».
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-2">
              <button
                type="button"
                onClick={guardedClose}
                className="rounded-[10px] bg-surface-soft px-4 py-2 text-[13px] font-semibold text-ink-2 hover:bg-surface"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={!valid || isPending || mediaBusy}
                onClick={onSubmit}
                className="rounded-[10px] bg-red-600 px-4 py-2 text-[13px] font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {isPending || mediaBusy
                  ? "Сохраняем…"
                  : isEdit
                    ? "Сохранить изменения"
                    : (submitLabel ?? "Создать акт о повреждениях")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Поле ввода суммы зачёта из залога. Хранит строковое значение —
 * пользователь свободно стирает и вводит цифры. На blur парсит в число
 * и клампит в [0; max]. Если внешний `value` меняется (например при
 * нажатии «Весь залог») — синхронизируется.
 */
function DepositInput({
  value,
  max,
  onChange,
}: {
  value: number;
  max: number;
  onChange: (n: number) => void;
}) {
  const [text, setText] = useState<string>(String(value || 0));
  // Синхронизация при внешнем изменении (кнопка «Весь залог», смена rental)
  useEffect(() => {
    setText(String(value || 0));
  }, [value]);
  const commit = () => {
    const parsed = Number(text.replace(/\s+/g, ""));
    const next = Number.isFinite(parsed)
      ? Math.max(0, Math.min(max, Math.round(parsed)))
      : 0;
    onChange(next);
    setText(String(next));
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      onChange={(e) => {
        // Принимаем только цифры. Пустая строка допускается — пользователь
        // продолжит ввод, парсинг отложим до blur.
        const v = e.target.value.replace(/[^\d]/g, "");
        setText(v);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
      }}
      className="w-[100px] rounded-[8px] border border-border bg-white px-2 py-1 text-right text-[13px] tabular-nums"
    />
  );
}

/**
 * Партия 23.10: «Срок оплаты» ущерба — дней от акта (по умолчанию 7, п. 2.3.15
 * договора). Без нативных полей: чипсы частых сроков.
 */
function PayTermPicker({
  days,
  onChange,
  dueYmd,
  big = false,
}: {
  days: number;
  onChange: (d: number) => void;
  dueYmd: string;
  big?: boolean;
}) {
  const options = [3, 7, 14, 30];
  const custom = !options.includes(days);
  return (
    <div
      data-pay-term
      className={cn(
        "border border-border bg-surface-soft",
        big ? "rounded-2xl p-3" : "rounded-[10px] px-3 py-2.5",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn("font-semibold text-ink", big ? "text-[14px]" : "text-[12.5px]")}>
          Срок оплаты ущерба
        </span>
        <span className={cn("text-muted-2", big ? "text-[12px]" : "text-[11px]")}>
          до <b className="text-ink">{dueYmd.split("-").reverse().join(".")}</b>
        </span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {options.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className={cn(
              "rounded-full border font-semibold transition-colors",
              big ? "h-11 px-4 text-[14px]" : "h-8 px-3 text-[12px]",
              days === n
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-border bg-white text-ink-2 hover:border-blue-400",
            )}
          >
            {n} дн
          </button>
        ))}
        {custom && (
          <span
            className={cn(
              "inline-flex items-center rounded-full border border-blue-600 bg-blue-600 font-semibold text-white",
              big ? "h-11 px-4 text-[14px]" : "h-8 px-3 text-[12px]",
            )}
          >
            {days} дн
          </span>
        )}
      </div>
    </div>
  );
}
