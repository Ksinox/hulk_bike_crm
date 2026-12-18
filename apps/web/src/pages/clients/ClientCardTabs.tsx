import { useChainDamageReports } from "@/lib/api/damage-reports";
import { useClientRentalHistory } from "@/lib/api/rentals";
import { TYPE_LABEL, ruDate } from "@/lib/debtors/types";
import { SectionLoader } from "@/components/SectionLoader";
import { useMemo, useRef, useState } from "react";
import {
  FileText,
  FileImage,
  CheckCircle2,
  Pencil,
  UploadCloud,
  Plus,
  ChevronDown,
  ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Client, ClientDetails } from "@/lib/mock/clients";
import type { UploadedFile } from "./DocUpload";
import { FilePreviewModal } from "./FilePreviewModal";
import { clientStore, useClientExtraDocs } from "./clientStore";
import { SequentialNamingModal } from "./SequentialNamingModal";
import {
  fileUrl,
  useApiClientDocs,
  useUploadClientDoc,
  useDeleteClientDoc,
  type ApiClientDoc,
} from "@/lib/api/documents";
import { toast } from "@/lib/toast";
import {
  rentalPaymentLabel,
  STATUS_LABEL as RENTAL_STATUS_LABEL,
  type Rental,
} from "@/lib/mock/rentals";
import { effectiveRentalStatus } from "@/lib/rentalStatus";
import { useClientRentalList } from "@/pages/rentals/rentalsStore";
import { useScooterNaming } from "@/lib/scooterNaming";
import { useBuyoutDeals, BUYOUT_STATUS_LABEL } from "@/lib/api/buyout";
import { navigate } from "@/app/navigationStore";

function fmt(n: number): string {
  return n.toLocaleString("ru-RU");
}

/* =================== Аренды =================== */

function matchesRental(r: Rental, filter: string): boolean {
  if (filter === "all") return true;
  if (filter === "completed") return r.status === "completed" || r.status === "completed_damage";
  if (filter === "current") return ["active", "overdue", "returning"].includes(r.status);
  return !matchesRental(r,"current") && !matchesRental(r,"completed");
}

function kitItems(items: string[]) {
  const count = new Map<string, number>();
  for (const name of items) count.set(name, (count.get(name) ?? 0) + 1);
  return Array.from(count, ([name,n]) => n > 1 ? name + " × " + n : name).join(", ");
}

function parseDate(s: string): Date | null {
  const m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  return new Date(+m[3], +m[2] - 1, +m[1]);
}

function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function daysWord(n: number): string {
  const abs = Math.abs(n);
  const n10 = abs % 10;
  const n100 = abs % 100;
  if (n10 === 1 && n100 !== 11) return "день";
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return "дня";
  return "дней";
}

const RENTAL_STATUS_TONE: Record<string, string> = {
  active: "bg-green-soft text-green-ink",
  overdue: "bg-red-soft text-red-ink",
  returning: "bg-orange-soft text-orange-ink",
  completed: "bg-surface-soft text-muted",
  completed_damage: "bg-red-soft text-red-ink",
  new_request: "bg-blue-50 text-blue-700",
  meeting: "bg-blue-50 text-blue-700",
  police: "bg-red-soft text-red-ink",
  court: "bg-purple-soft text-purple-ink",
  cancelled: "bg-surface-soft text-muted",
};

function periodText(r: Rental): { main: string; hint: string | null } {
  const main = `с ${r.start} до ${r.endPlanned}`;
  const end = parseDate(r.endPlanned);
  if (!end) return { main, hint: null };
  if (r.status === "active") {
    const left = daysBetween(new Date(), end);
    if (left > 0)
      return { main, hint: `осталось ${left} ${daysWord(left)}` };
    if (left === 0) return { main, hint: "возврат сегодня" };
    return { main, hint: `просрочка ${Math.abs(left)} ${daysWord(left)}` };
  }
  if (r.status === "overdue" && end) {
    const over = daysBetween(end, new Date());
    return { main, hint: `просрочка ${over} ${daysWord(over)}` };
  }
  if (r.endActual) {
    return { main: `с ${r.start} до ${r.endActual}`, hint: "фактически" };
  }
  return { main, hint: null };
}

export function RentalsTab({ client }: { client: Client }) {
  const { rentals, ready, failed } = useClientRentalList(client.id);
  // Модель + круглый бейдж арендного номера вместо «Jog #03».
  const [filter,setFilter]=useState("all");
  if (rentals.length === 0) {
    if (failed) return <Empty text="Не удалось загрузить историю аренды" />;
    if (!ready) return <SectionLoader compact label="Загружаем историю аренды…"/>;
    return <Empty text="У клиента ещё не было аренд" />;
  }

  // сначала активные/просроченные/возврат, затем историю по убыванию id
  const STATUS_WEIGHT: Record<string, number> = {
    active: 0,
    overdue: 0,
    returning: 1,
    meeting: 2,
    new_request: 2,
    completed_damage: 3,
    police: 3,
    court: 3,
    completed: 9,
    cancelled: 10,
  };
  const sorted = [...rentals].sort((a, b) => {
    const w = (STATUS_WEIGHT[a.status] ?? 5) - (STATUS_WEIGHT[b.status] ?? 5);
    if (w !== 0) return w;
    return b.id - a.id;
  });

  const visible=sorted.filter(r=>matchesRental(r,filter));
  return <div className="cp-periods">
    {rentals.length>1&&<div className="cp-status" role="group" aria-label="Статус аренды">
      {(["all","current","completed","other"] as const).map(kind=>{
        const count=sorted.filter(r=>matchesRental(r,kind)).length;
        if(!count || (kind!=="all"&&count===sorted.length))return null;
        return <button key={kind} aria-pressed={kind===filter} onClick={()=>setFilter(kind)}>
          {{all:"Все",current:"Активные",completed:"Завершены",other:"Другие"}[kind]} {count}
        </button>
      })}
    </div>}
    {visible.map(r=><RentalRow key={r.id} r={r}/>)}
    {!visible.length&&<button className="py-3 text-blue-600" onClick={()=>setFilter("all")}>Показать все аренды</button>}
  </div>;
}

function RentalRow({ r }: { r: Rental }) {
  const [open, setOpen] = useState(false);
  const naming = useScooterNaming();
  const p = periodText(r);
  const eff = effectiveRentalStatus(r.status, r.endPlanned);
  return (
    <div className="cp-period min-w-0 overflow-hidden rounded-2xl border border-border bg-surface">
      <button
        type="button"
        aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start gap-2 p-3 text-left focus-visible:outline-blue-600 focus-visible:-outline-offset-2 active:bg-surface-soft/60"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-muted">№{String(r.id).padStart(4,"0")}</span>
            {naming.render(r.scooter, { className: "font-bold text-ink" })}
            <span
              className={cn(
                "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
                RENTAL_STATUS_TONE[eff] ?? "bg-surface-soft text-muted",
              )}
            >
              {RENTAL_STATUS_LABEL[eff] ?? RENTAL_STATUS_LABEL[r.status]}
            </span>
          </div>
          <div className="mt-1 text-[12px] text-muted">
            {p.main}
            {p.hint && <span className="text-muted-2"> · {p.hint}</span>}
          </div>
        </div>
        <div className="cp-row-total shrink-0 items-center">
          <small className="text-muted">По договору</small>
          <span className="font-bold tabular-nums text-ink">
            {r.sum > 0 ? `${fmt(r.sum)} ₽` : "—"}
          </span>
          <ChevronDown
            size={16}
            className={cn(
              "text-muted-2 transition-transform",
              open && "rotate-180",
            )}
          />
        </div>
      </button>
      {open && (
        <div className="cp-rent-detail space-y-2 border-t border-border bg-surface-soft px-3 py-2.5">
          <DetailLine label={r.rateUnit==="week"?"За неделю":"За сутки"} value={fmt(r.rate) + " ₽"} />
          {r.equipment.length>0&&<DetailLine label="Экипировка" value={kitItems(r.equipment)}/>}
          <DetailLine label="Залог" value={r.depositItem || (r.deposit > 0 ? `${fmt(r.deposit)} ₽` : "—")} />
          <DetailLine label="Оплата" value={rentalPaymentLabel(r)} />
          {r.note && <DetailLine label="Заметка" value={r.note} />}
          <button
            type="button"
            onClick={() => navigate({ route: "rentals", rentalId: r.id })}
            className="mt-1 inline-flex min-h-11 items-center gap-1 text-[14px] font-semibold text-blue-600 active:opacity-70"
          >
            Открыть аренду <ArrowRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function DetailLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 text-[13px]">
      <span className="min-w-0 text-muted [overflow-wrap:anywhere]">{label}</span>
      <span className="min-w-0 text-right font-semibold text-ink">{value}</span>
    </div>
  );
}

/* =================== Рассрочки =================== */

export function InstalmentsTab({clientId}: {clientId:number}) {
  const deals=useBuyoutDeals();
  const rows=deals.data?.items.filter(row=>row.clientId===clientId)??[];
  if(deals.isPending)return <SectionLoader compact label="Загружаем договоры…"/>;
  if(deals.isError)return <button onClick={()=>void deals.refetch()}>Договоры не загрузились. Повторить</button>;
  if (!rows.length) return <Empty text="Договоров аренды с выкупом пока нет" />;
  return (
    <div className="flex flex-col gap-2">
      {rows.map(row=>{
        const draft=["draft","contract"].includes(row.status);
        const late=row.status==="active"&&row.progress.overdueAmount>0;
        return <button key={"buyout"+row.id} type="button" className="rounded-2xl border border-border p-4 text-left text-sm hover:bg-surface-soft"
          onClick={()=>navigate({route:"rassrochki",buyoutDealId:row.id})}>
          <div className="flex flex-wrap items-center justify-between gap-2"><b className="min-w-0 [overflow-wrap:anywhere]">№{String(row.id).padStart(4,"0")} · {row.scooterName||"Договор"}</b>
            <span className={late?"text-red-ink font-semibold":"text-muted"}>{late?"Просрочено "+fmt(row.progress.overdueAmount)+" ₽":BUYOUT_STATUS_LABEL[row.status]}</span></div>
          {!draft&&<><div className="mt-3 flex items-center gap-3"><div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-soft"><div className={cn("h-full rounded-full",late?"bg-red":"bg-blue-600")} style={{width:row.progress.percent+"%"}}/></div><b>{Math.round(row.progress.percent)}%</b></div>
          <div className="mt-2 flex flex-wrap justify-between text-xs"><span>Внесено {fmt(row.downPayment+row.progress.paid)} ₽</span><b>Остаток {fmt(row.progress.left)} ₽</b></div></>}
          <div className="mt-3 font-semibold text-blue-600">Открыть договор →</div>
        </button>
      })}
    </div>
  );
}

/* =================== Инциденты =================== */

export function IncidentsTab({client}: {client: Client}) {
  const history=useClientRentalHistory(client.id);
  const reports=useChainDamageReports(history.rows.map(r=>r.id));
  const cases=client.debtorCases??[];
  const items=reports.data.slice().sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const separate=cases.filter(c=>!c.damageReportId && ["damage","theft","dtp_guilty","dtp_victim"].includes(c.type));
  if(history.failed||reports.isError)return <Empty text="Не удалось загрузить акты по арендам"/>;
  if(!history.ready||reports.isLoading)return <SectionLoader compact label="Проверяем акты ущерба"/>;
  if (!items.length&&!separate.length)return <Empty text="Инцидентов не зафиксировано" />;
  return <div className="space-y-3 text-sm" data-incidents="">
    {items.map(report=>{
      const linked=cases.find(c=>c.damageReportId===report.id);
      const left=linked ? linked.active ? Math.max(0,linked.totalAmount-linked.paid) : 0 : report.debt;
      return <article key={report.id} className="rounded-2xl border border-border bg-surface px-4 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-bold">Акт ущерба №{report.id}</h3>
          <span className="text-[13px] text-muted">{ruDate(report.createdAt)}</span>
        </div>
        <div className="my-3 space-y-1">
          {report.items.map(item=><DetailLine key={item.id} label={item.name+(item.quantity>1?" × "+item.quantity:"")} value={fmt(item.finalPrice*item.quantity)+" ₽"}/>)}
          {!!report.depositCovered&&<DetailLine label="Из залога" value={fmt(report.depositCovered)+" ₽"}/>}
          {!!report.paidSum&&<DetailLine label="Оплачено" value={fmt(report.paidSum)+" ₽"}/>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <span>Ущерб {fmt(report.total)} ₽</span>
          <b className={left?"text-red-ink":"text-green-ink"}>{left?"Осталось "+fmt(left)+" ₽":linked&&!linked.active?"Дело закрыто":"Погашено"}</b>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 font-semibold text-blue-600">
          <button type="button" className="min-h-11" onClick={()=>navigate({route:"rentals",rentalId:report.rentalId})}>Аренда №{String(report.rentalId).padStart(4,"0")} →</button>
          {linked&&<button type="button" className="min-h-11" onClick={()=>navigate({route:"debtors",debtorId:linked.id})}>Дело {linked.caseNumber} →</button>}
        </div>
      </article>
    })}
    {separate.map(c=><button type="button" key={c.id} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-4 text-left"
      onClick={()=>navigate({route:"debtors",debtorId:c.id})}>
      <span className="min-w-0"><b>{TYPE_LABEL[c.type]} · {c.caseNumber}</b>
        <span className="block text-xs text-muted">По делу {fmt(c.totalAmount)} ₽</span></span>
      <span className="font-semibold text-blue-600">{c.active?"Осталось "+fmt(Math.max(0,c.totalAmount-c.paid))+" ₽":"Дело закрыто"} →</span>
    </button>)}
  </div>;
}

/* =================== Документы =================== */

type DocSlot = {
  key: string;
  label: string;
  /** UploadedFile из API (с fileKey для preview/download) или null
   *  если файл ещё не загружен. */
  file: UploadedFile | null;
  required: boolean;
  comment?: string;
  /** Тип API-документа для загрузки — passport / license / etc. */
  kind?: "passport" | "license" | "extra";
};


/** Превращаем ApiClientDoc → UploadedFile для FilePreviewModal/слотов. */
function apiDocToUploaded(doc: ApiClientDoc): UploadedFile {
  // Для изображений пробрасываем URL стрима как thumbUrl, чтобы карточка
  // в слоте паспорта/ВУ показывала превью самой картинки, а не общий
  // значок-иконку. PDF превью inline не получится — для них останется
  // иконка, открытие через FilePreviewModal по клику.
  const isImage =
    doc.mimeType?.startsWith("image/") ||
    /\.(jpe?g|png|webp|gif)$/i.test(doc.fileName);
  return {
    name: doc.fileName,
    size: doc.size,
    title: doc.title ?? undefined,
    comment: doc.comment ?? undefined,
    fileKey: doc.fileKey,
    mimeType: doc.mimeType,
    docId: doc.id,
    existing: true,
    // v0.4.61: для миниатюр в слотах паспорта/прописки/ВУ просим у
    // сервера thumb-вариант (≤400px, ~30 КБ). Раньше тут стоял URL на
    // оригинал паспорта 4-8 МБ — браузер тянул полный JPEG ради иконки
    // 9×9 rem. Открыл клиента с 3 сканами → 25 МБ загрузки. Теперь
    // загрузка миниатюр — мгновенная.
    thumbUrl: isImage
      ? fileUrl(doc.fileKey, { filename: doc.fileName, variant: "thumb" })
      : undefined,
  };
}

export function DocsTab({ client, d }: { client: Client; d: ClientDetails }) {
  // API-документы клиента (паспорт, права, прочие) — подгружаем из БД.
  // Группируем по kind для отображения в трёх «обязательных» слотах +
  // секции «Прочие документы».
  const docsQ = useApiClientDocs(client.id);
  const apiDocs = docsQ.data ?? [];
  const passportDocs = apiDocs.filter((d) => d.kind === "passport");
  const licenseDocs = apiDocs.filter((d) => d.kind === "license");
  const extraApiDocs = apiDocs.filter((d) => d.kind === "extra");

  const uploadDoc = useUploadClientDoc(client.id);
  const deleteDoc = useDeleteClientDoc(client.id);

  // Legacy: локальные доп. документы (через clientStore). Оставляем
  // для совместимости — но новые документы идут через API.
  const localExtraDocs = useClientExtraDocs(client.id);

  const slots: DocSlot[] = [
    {
      key: "passport_main",
      label: "Паспорт (основной разворот)",
      // Берём первый из API. Legacy mock фоллбэк удалён — он создавал
      // фантомные «загруженные на сервере» файлы, по клику на которые
      // модалка писала «нет ключа в хранилище», что путало пользователя.
      file: passportDocs[0] ? apiDocToUploaded(passportDocs[0]) : null,
      required: true,
      kind: "passport",
    },
    {
      key: "passport_reg",
      label: "Паспорт (прописка)",
      file: passportDocs[1] ? apiDocToUploaded(passportDocs[1]) : null,
      required: true,
      kind: "passport",
    },
    {
      key: "license",
      label: "Водительское",
      file: licenseDocs[0] ? apiDocToUploaded(licenseDocs[0]) : null,
      required: false,
      kind: "license",
    },
  ];

  const onSlotUpload = async (
    kind: "passport" | "license",
    file: File,
    title: string,
  ) => {
    try {
      await uploadDoc.mutateAsync({ kind, file, title });
      toast.success("Документ загружен", title);
    } catch (e) {
      toast.error("Не удалось загрузить", (e as Error).message ?? "");
    }
  };

  const onSlotDelete = async (docId: number) => {
    try {
      await deleteDoc.mutateAsync(docId);
      toast.success("Документ удалён", "");
    } catch (e) {
      toast.error("Не удалось удалить", (e as Error).message ?? "");
    }
  };

  const [preview, setPreview] = useState<UploadedFile | null>(null);
  const [pending, setPending] = useState<UploadedFile[] | null>(null);
  const addInputRef = useRef<HTMLInputElement>(null);

  const addUploaded = (list: FileList) => {
    const next: UploadedFile[] = [];
    for (const f of Array.from(list)) {
      const uf: UploadedFile = { name: f.name, size: f.size, file: f };
      if (f.type.startsWith("image/") || f.type === "application/pdf") {
        uf.thumbUrl = URL.createObjectURL(f);
      }
      next.push(uf);
    }
    if (next.length > 0) setPending(next);
  };

  const onUploadExtra = async (named: UploadedFile[]) => {
    setPending(null);
    let okCount = 0;
    let failCount = 0;
    for (const uf of named) {
      if (!uf.file) continue;
      try {
        await uploadDoc.mutateAsync({
          kind: "extra",
          file: uf.file,
          title: uf.title,
          comment: uf.comment,
        });
        okCount++;
      } catch {
        failCount++;
      }
    }
    if (okCount > 0) {
      toast.success(
        "Документы загружены",
        `${okCount} ${okCount === 1 ? "файл" : "файлов"} сохранено на сервере.`,
      );
    }
    if (failCount > 0) {
      toast.error(
        "Не удалось загрузить",
        `${failCount} ${failCount === 1 ? "файл" : "файлов"}.`,
      );
    }
  };

  const onDeleteApiDoc = async (docId: number) => {
    try {
      await deleteDoc.mutateAsync(docId);
      toast.success("Документ удалён", "");
    } catch (e) {
      toast.error("Не удалось удалить", (e as Error).message ?? "");
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {d.origVerified && (
        <div className="flex items-center gap-2 rounded-[14px] bg-green-soft/60 px-3 py-2 text-[12px] text-green-ink">
          <CheckCircle2 size={14} />
          <span>
            Оригиналы сверены {d.origVerified.date} ·{" "}
            {d.origVerified.by}
          </span>
        </div>
      )}

      <details className="rounded-2xl border border-border px-4">
        <summary className="cursor-pointer py-3.5 text-sm font-bold text-ink">Паспортные данные и адрес</summary>
        <PassportBlock d={d} client={client} />
      </details>
      <div className="flex items-center justify-between gap-2">
        <strong className="text-sm">Документы клиента</strong>
        <button type="button" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-blue-600" onClick={()=>addInputRef.current?.click()}><Plus size={16}/>Добавить файл</button>
      </div>
      <div className="cp-docs grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr))]">
        {slots.map((slot) => (
          <DocMiniCard
            key={slot.key}
            slot={slot}
            onOpen={(uf) => setPreview(uf)}
            onUpload={
              slot.kind && slot.kind !== "extra"
                ? (file) =>
                    onSlotUpload(
                      slot.kind as "passport" | "license",
                      file,
                      slot.label,
                    )
                : undefined
            }
            onDelete={
              slot.file?.docId
                ? () => onSlotDelete(slot.file!.docId!)
                : undefined
            }
          />
        ))}
        {/* API-документы типа extra: новые, с fileKey, поддерживают
            preview/download/delete через сервер. */}
        {extraApiDocs.map((doc) => {
          const uf = apiDocToUploaded(doc);
          return (
            <ExtraDocMiniCard
              key={`api-${doc.id}`}
              file={uf}
              onOpen={() => setPreview(uf)}
              onTitleChange={(_v: string) => {
                /* TODO: PATCH title через API если потребуется */
              }}
              onCommentChange={(_v: string) => {
                /* TODO: PATCH comment через API если потребуется */
              }}
              onRemove={() => onDeleteApiDoc(doc.id)}
            />
          );
        })}
        {/* Legacy локальные доп. документы — оставляем для совместимости
            пока в БД не мигрированы. */}
        {localExtraDocs.map((f, i) => (
          <ExtraDocMiniCard
            key={`extra-${i}`}
            file={f}
            onOpen={() => setPreview(f)}
            onTitleChange={(v) =>
              clientStore.setExtraDocs(
                client.id,
                localExtraDocs.map((x, j) => (j === i ? { ...x, title: v } : x)),
              )
            }
            onCommentChange={(v) =>
              clientStore.setExtraDocs(
                client.id,
                localExtraDocs.map((x, j) =>
                  j === i ? { ...x, comment: v } : x,
                ),
              )
            }
            onRemove={() =>
              clientStore.setExtraDocs(
                client.id,
                localExtraDocs.filter((_, j) => j !== i),
              )
            }
          />
        ))}
        <AddDocCard
          onPick={() => addInputRef.current?.click()}
          inputRef={addInputRef}
          onFiles={addUploaded}
        />
      </div>



      {preview && (
        <FilePreviewModal file={preview} onClose={() => setPreview(null)} />
      )}

      {pending && pending.length > 0 && (
        <SequentialNamingModal
          files={pending}
          onComplete={onUploadExtra}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}

function DocMiniCard({
  slot,
  onOpen,
  onUpload,
  onDelete,
}: {
  slot: DocSlot;
  onOpen: (uf: UploadedFile) => void;
  /** Если задан — при выборе файла отправляем его на сервер через
   *  useUploadClientDoc. Если нет — слот не интерактивный (только
   *  показ существующего файла). */
  onUpload?: (file: File) => void | Promise<void>;
  /** Удаление с сервера через useDeleteClientDoc. */
  onDelete?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const uploaded = slot.file;

  const handleFiles = async (list: FileList) => {
    const f = list[0];
    if (!f) return;
    if (onUpload) {
      await onUpload(f);
    }
  };

  if (!uploaded) {
    return (
      <label tabIndex={0} role="button" onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();inputRef.current?.click()}}} className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-border py-5 text-center transition-colors hover:border-blue-600 hover:bg-blue-50/40">
        <input
          ref={inputRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-soft text-muted-2">
          <UploadCloud size={16} />
        </div>
        <div className="px-3 text-[11px] font-semibold text-muted">
          {slot.label}
        </div>
        <div className="text-[10px] text-muted-2">
          {slot.required ? "Обязательно" : "По желанию"}
        </div>
      </label>
    );
  }

  return (
    <MiniCardBody
      file={uploaded}
      onOpen={() => onOpen(uploaded)}
      onRemove={onDelete}
      editable={!!onDelete}
    />
  );
}

function ExtraDocMiniCard({
  file,
  onOpen,
  onTitleChange,
  onCommentChange,
  onRemove,
}: {
  file: UploadedFile;
  onOpen: () => void;
  onTitleChange: (v: string) => void;
  onCommentChange: (v: string) => void;
  onRemove: () => void;
}) {
  return (
    <MiniCardBody
      file={file}
      onOpen={onOpen}
      onTitleChange={onTitleChange}
      onCommentChange={onCommentChange}
      onRemove={onRemove}
      editable
    />
  );
}

function MiniCardBody({
  file,
  onOpen,
  onTitleChange,
  onCommentChange,
  onRemove,
  editable,
}: {
  file: UploadedFile;
  onOpen: () => void;
  onTitleChange?: (v: string) => void;
  onCommentChange?: (v: string) => void;
  onRemove?: () => void;
  editable?: boolean;
}) {
  const isImg = useMemo(
    () => !!file.thumbUrl && /\.(jpe?g|png|webp|gif)$/i.test(file.name),
    [file],
  );
  const Icon = isImg ? FileImage : FileText;
  return (
    <div className="flex flex-col overflow-hidden rounded-[14px] border border-border bg-surface transition-shadow hover:shadow-card">
      <button
        type="button"
        onClick={onOpen}
        className="relative flex h-24 items-center justify-center overflow-hidden bg-blue-50 text-blue-700"
        title="Открыть"
      >
        {file.thumbUrl && isImg ? (
          <img
            src={file.thumbUrl}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : (
          <Icon size={28} />
        )}
        <span className="absolute bottom-1.5 right-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-ink shadow-card-sm">
          открыть →
        </span>
      </button>
      <div className="flex-1 space-y-1 p-2.5">
        {editable ? (
          <input
            type="text"
            value={file.title ?? ""}
            placeholder="Название документа"
            onChange={(e) => onTitleChange?.(e.target.value)}
            className="h-7 w-full rounded-[6px] border border-transparent bg-transparent px-1 text-[12px] font-semibold text-ink outline-none placeholder:text-muted-2 focus:border-border focus:bg-surface-soft"
          />
        ) : (
          <div className="truncate px-1 text-[12px] font-semibold text-ink">
            {file.title || file.name}
          </div>
        )}

        {editable ? (
          <textarea
            value={file.comment ?? ""}
            placeholder="Комментарий — для чего документ"
            onChange={(e) => onCommentChange?.(e.target.value)}
            rows={2}
            className="w-full resize-none rounded-[6px] border border-transparent bg-transparent px-1 text-[11px] text-muted outline-none placeholder:text-muted-2 focus:border-border focus:bg-surface-soft"
          />
        ) : file.comment ? (
          <div className="px-1 text-[11px] text-muted">{file.comment}</div>
        ) : null}

        <div className="flex items-center justify-between px-1 text-[10px] text-muted-2">
          <span className="truncate">{file.name}</span>
          {file.existing && (
            <span className="ml-2 shrink-0 rounded-full bg-green-soft px-1.5 text-[9px] font-semibold text-green-ink">
              сервер
            </span>
          )}
        </div>

        {onRemove && (
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onRemove}
              className="text-[10px] font-semibold text-muted-2 hover:text-red-ink"
            >
              удалить
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function AddDocCard({
  onPick,
  inputRef,
  onFiles,
}: {
  onPick: () => void;
  inputRef: React.RefObject<HTMLInputElement>;
  onFiles: (list: FileList) => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex min-h-[180px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed border-border bg-surface text-center transition-colors hover:border-blue-600 hover:bg-blue-50/40"
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-700">
        <Plus size={18} />
      </div>
      <div className="text-[12px] font-semibold text-ink">
        Добавить документ
      </div>
      <div className="max-w-[180px] px-3 text-[11px] text-muted-2">
        Сканы, чеки, акты — с названием и комментарием
      </div>
    </button>
  );
}

function PassportBlock({ d, client }: { d: ClientDetails; client: Client }) {
  // Для иностранного гражданина РФ-поля (серия/номер/кем выдан/дата
  // выдачи/код подразделения) не имеют смысла — паспорт хранится одной
  // строкой в client.passportRaw. Раньше блок показывал эти поля с
  // прочерками, что выглядело как «данные не заполнены», хотя на самом
  // деле клиент — иностранец и эти поля и не должны быть.
  const isForeigner = !!client.isForeigner;
  const fields: { label: string; value: string }[] = isForeigner
    ? [
        { label: "Дата рождения", value: d.birth },
        {
          label: "Документ",
          value: client.passportRaw?.trim() || "—",
        },
        { label: "Регистрация", value: d.regAddr },
        { label: "Фактический адрес", value: d.liveAddr },
      ]
    : [
        { label: "Дата рождения", value: d.birth },
        { label: "Серия и номер", value: `${d.passport.ser} ${d.passport.num}` },
        { label: "Кем выдан", value: d.passport.issuer },
        { label: "Дата выдачи", value: d.passport.date },
        { label: "Код подразделения", value: d.passport.code },
        { label: "Регистрация", value: d.regAddr },
        { label: "Фактический адрес", value: d.liveAddr },
      ];
  return (
    <div className="rounded-[14px] border border-border p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-muted-2">
            Паспортные данные
          </div>
          {isForeigner && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-700">
              Иностранный гражданин
            </span>
          )}
        </div>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
        >
          <Pencil size={11} /> изменить
        </button>
      </div>
      <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-[12px] sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.label} className="flex gap-2">
            <span className="w-[140px] shrink-0 text-muted-2">{f.label}</span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap text-ink">
              {f.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* =================== Helpers =================== */

function Empty({ text }: { text: string }) {
  return (
    <div className="flex min-h-[120px] items-center justify-center rounded-[14px] border border-dashed border-border text-[13px] text-muted">
      {text}
    </div>
  );
}
