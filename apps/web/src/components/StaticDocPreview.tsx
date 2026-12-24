import { useEffect, useRef, useState } from "react";
import { Download, Loader2, Printer, ScrollText, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";

/**
 * Превью статического документа (без серверных данных) — например инструктаж
 * при передаче скутера. Рендерим готовый HTML в iframe srcDoc (чистая печать),
 * даём «Печать» и «Скачать Word». Текст документа фиксированный.
 */
export function StaticDocPreview({
  title,
  html,
  docFilename,
  toolbar,
  onClose,
}: {
  title: string;
  html: string;
  docFilename: string;
  toolbar?: React.ReactNode;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState<string>();
  const ready = loaded === html;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const handlePrint = () => {
    const ifr = iframeRef.current;
    if (!ifr?.contentWindow) return;
    ifr.contentWindow.focus();
    ifr.contentWindow.print();
    toast.info(
      "Подсказка для чистой печати",
      "В диалоге печати откройте «Ещё параметры» и снимите «Верхние и нижние колонтитулы».",
    );
  };

  const handleDownloadWord = () => {
    // Word открывает HTML с расширением .doc как обычный документ.
    const blob = new Blob([html], { type: "application/msword" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = docFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success("Документ скачан", "Откройте в Word для печати / подписи.");
  };

  return (
    <dialog ref={dialogRef} aria-label={title} onCancel={onClose}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none items-stretch justify-center bg-transparent p-0 open:flex focus:outline-none [&_button:focus-visible]:outline-none [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-blue-500/60 [&_button:focus-visible]:ring-offset-2 backdrop:bg-ink/60 backdrop:backdrop-blur-sm sm:p-4">
      <div
        className="relative flex w-full max-w-[960px] flex-col overflow-hidden rounded-2xl bg-surface shadow-card-lg max-sm:rounded-none max-sm:pt-[env(safe-area-inset-top)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-soft px-3 py-3 sm:px-5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
            <ScrollText size={16} />
          </div>
          <div className="min-w-0 flex-1 sm:pr-[295px]">
            <div className="hidden text-[11px] font-semibold uppercase tracking-wider text-muted-2 sm:block">
              Предпросмотр документа
            </div>
            <div className="truncate text-[17px] font-bold text-ink">
              {title}
            </div>
          </div>
          <div className="flex items-center gap-1 ml-auto">
            <button
              type="button"
              onClick={onClose}
              title="Закрыть (Esc)"
              aria-label="Закрыть" className="flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-white hover:text-ink"
            >
              <X size={20} />
            </button>
          </div>
        </div>
          <div className="flex items-center sm:absolute sm:right-20 sm:top-4 z-10 max-sm:order-last gap-1 max-sm:w-full max-sm:gap-2 max-sm:border-t max-sm:border-border max-sm:p-3 max-sm:pb-[max(12px,env(safe-area-inset-bottom))] max-sm:[&_button]:min-h-11 max-sm:[&_button]:flex-1 max-sm:[&_button]:justify-center max-sm:[&_button]:rounded-xl max-sm:[&_button]:text-sm">
            <button
              type="button"
              onClick={handlePrint}
              disabled={!ready}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2 py-2 sm:px-4 text-[13px] font-bold text-white transition-colors",
                ready ? "bg-blue-600 hover:bg-blue-700" : "cursor-not-allowed bg-surface text-muted-2",
              )}
            >
              <Printer size={14} /> Печать
            </button>
            <button
              type="button"
              onClick={handleDownloadWord}
              className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2 sm:px-4 py-2 text-[13px] font-bold text-blue-700 transition-colors hover:bg-blue-100"
            >
              <Download size={14} /> Скачать Word
            </button>
          </div>
        {toolbar}
        <div className="relative min-h-0 flex-1 overflow-hidden bg-surface-soft">
          {!ready && (
            <div className="absolute inset-0 flex items-center justify-center text-muted">
              <Loader2 size={24} className="animate-spin" />
            </div>
          )}
          <iframe
            key={docFilename}
            ref={iframeRef}
            srcDoc={html}
            title={title}
            onLoad={() => setLoaded(html)}
            className="h-full w-full bg-white"
          />
        </div>
      </div>
    </dialog>
  );
}
