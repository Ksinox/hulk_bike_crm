import { detailedApproval } from "@/lib/directorGate";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  KeyRound,
  Loader2,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { api, ApiError } from "@/lib/api";
import {
  ACTION_META,
  setDirectorGateHandler,
  type ApprovalBrief,
  type ApprovalContext,
} from "@/lib/directorGate";
import { ParkingFacts } from "./ParkingFacts";
import { OperationBrief } from "./OperationBrief";
import { useApprovalsStatus } from "@/lib/api/approvals";

/**
 * Пункт 1 — окно «Ключ директора».
 *
 * Появляется автоматически, когда защищённое действие вернуло 428.
 * Показывает краткий отчёт операции (что произойдёт, на что повлияет) и два
 * пути: ввести ключ на месте ИЛИ отправить запрос директору — тот увидит его
 * с телефона в «Подтверждениях», ознакомится и подтвердит своим ключом.
 * Пока запрос висит — окно ждёт (поллинг), оператор может отменить.
 *
 * 22.10: три вида окна —
 *  · директор в своём аккаунте — одна кнопка «Подтвердить», без ключа;
 *  · включён меняющийся код — 6 цифр, которые продиктует директор;
 *  · иначе — постоянный ключ, как раньше.
 */

type GateState = {
  action: string;
  context: ApprovalContext | null;
  brief: ApprovalBrief | null;
  ticket: string | null;
  resolve: (v: string | null) => void;
};

export function DirectorKeyGateProvider() {
  const [gate, setGate] = useState<GateState | null>(null);

  useEffect(() => {
    setDirectorGateHandler(
      ({ action, context, brief, ticket }) =>
        new Promise<string | null>((resolve) => {
          setGate({ action, context, brief, ticket, resolve });
        }),
    );
    return () => setDirectorGateHandler(null);
  }, []);

  if (!gate) return null;
  return (
    <DirectorKeyDialog
      action={gate.action}
      context={gate.context}
      brief={gate.brief}
      ticket={gate.ticket}
      onDone={(v) => {
        gate.resolve(v);
        setGate(null);
      }}
    />
  );
}

function DirectorKeyDialog({
  action,
  context,
  brief,
  ticket,
  onDone,
}: {
  action: string;
  context: ApprovalContext | null;
  brief: ApprovalBrief | null;
  ticket: string | null;
  onDone: (v: string | null) => void;
}) {
  const meta = ACTION_META[action] ?? {
    title: "Защищённое действие",
    generic: "Действие требует подтверждения ключом директора.",
  };
  const parking = detailedApproval(action);
  // Нативный dialog блокирует клики по порталам в body, независимо от z-index.
  const layer = action === "urgent_investment_remove"
    ? document.querySelector<HTMLDialogElement>("dialog[open] [data-director-layer]") : null;
  useEffect(() => {
    if (!layer) return;
    layer.showModal();
    return () => layer.close();
  }, [layer]);
  const { data: status } = useApprovalsStatus();
  const isDirector = !!status?.isDirector;
  const codeMode = status?.mode === "code";
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Режим ожидания подтверждения директором (запрос отправлен).
  const [waitingId, setWaitingId] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), [codeMode, isDirector, waitingId]);
  useEffect(() => {
    if (!parking) return;
    const previous = document.activeElement;
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [parking]);

  // Поллинг статуса отправленного запроса (3 с).
  useEffect(() => {
    if (waitingId == null) return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await api.get<{ status: string }>(
          `/api/approvals/${waitingId}`,
        );
        if (stop) return;
        if (r.status === "approved") onDone(`req:${waitingId}`);
        else if (r.status === "rejected") {
          setWaitingId(null);
          setError("Директор отклонил запрос.");
        }
      } catch {
        /* сеть мигнула — следующий тик */
      }
    };
    const t = window.setInterval(tick, 3000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [waitingId, onDone]);

  const submitKey = async (value = key) => {
    if (!value.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ ok: boolean; pass: string; requestId?: number }>(
        "/api/approvals/verify",
        { ...(codeMode ? { code: value.trim() } : { key: value.trim() }), action,
          ...(detailedApproval(action) && ticket ? { ticket } : {}) },
      );
      onDone(r.requestId ? `req:${r.requestId}` : `pass:${r.pass}`);
    } catch (e) {
      setError(
        e instanceof ApiError && (e.status === 403 || e.status === 429)
          ? e.message
          : codeMode
            ? "Не удалось проверить код."
            : "Не удалось проверить ключ.",
      );
      if (codeMode) setKey("");
      setBusy(false);
    }
  };

  const sendToDirector = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ id: number }>("/api/approvals", {
        action,
        summary: context?.summary ?? meta.generic,
        details: context?.details,
        // подписанный сервером билет: описание операции + привязка к ней
        ...(ticket ? { ticket } : {}),
      });
      setWaitingId(r.id);
    } catch {
      setError("Не удалось отправить запрос.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (waitingId != null) {
      try {
        await api.post(`/api/approvals/${waitingId}/cancel`, {});
      } catch {
        /* уже обработан — не мешаем закрыть */
      }
    }
    onDone(null);
  };

  useEffect(() => {
    if (!layer) return;
    const dismiss = (e: Event) => { e.preventDefault(); void cancel(); };
    layer.addEventListener("cancel", dismiss);
    return () => layer.removeEventListener("cancel", dismiss);
  });

  return createPortal(
    <div
      className="fixed inset-0 z-[190] flex items-end justify-center bg-ink/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={cancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="Подтверждение директора"
        onKeyDown={e => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); void cancel(); }
          if (e.key !== "Tab") return;
          const nodes = e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), textarea:not(:disabled)");
          if (!nodes.length) return;
          if (e.shiftKey && document.activeElement === nodes[0]) { e.preventDefault(); nodes[nodes.length - 1].focus(); }
          else if (!e.shiftKey && document.activeElement === nodes[nodes.length - 1]) { e.preventDefault(); nodes[0].focus(); }
        }}
        className="max-h-[95dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl bg-surface shadow-card-lg sm:rounded-3xl"
      >
        {parking ? (
          <header className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-5 sm:py-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-yellow-100 text-yellow-900">
              <KeyRound size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg leading-tight">{meta.title}</h2>
              <p className="mt-0.5 text-xs text-muted">Подтверждение директора</p>
            </div>
            <button type="button" onClick={cancel} aria-label="Отмена"
              className="-mr-2 grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface-soft hover:text-ink">
              <X size={20} />
            </button>
          </header>
        ) : <div className="relative overflow-hidden bg-ink px-5 py-4 text-white">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-blue-600/40 blur-[50px]" />
          <div className="relative flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10">
              <KeyRound size={19} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/55">
                {isDirector
                  ? "Подтверждение директора"
                  : codeMode
                    ? "Код директора"
                    : "Ключ директора"}
              </div>
              <div className="font-display text-[16px] font-bold leading-tight">
                {meta.title}
              </div>
            </div>
            <button
              type="button"
              onClick={cancel}
              aria-label="Отмена"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 transition-colors hover:bg-white/20"
            >
              <X size={17} />
            </button>
          </div>
        </div>}

        <div className={cn("flex flex-col gap-4 px-5 py-4", parking && "px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5")}>
          {parking && brief ? <div>
            <h3 className="mb-1 text-sm font-bold text-ink">{brief.summary}</h3>
            <ParkingFacts facts={brief.facts} />
          </div> : <div className="rounded-2xl bg-surface-soft p-3.5">
            <OperationBrief
              summary={brief?.summary ?? context?.summary ?? meta.generic}
              facts={brief?.facts ?? []}
              notes={brief ? undefined : context?.details}
              warn={meta.warn}
            />
          </div>}

          {!status ? (
            <div className="flex justify-center py-6 text-muted">
              <Loader2 size={20} className="animate-spin" />
            </div>
          ) : isDirector ? (
            <>
              {/* Директор в своём аккаунте — одно нажатие, без ключа. */}
              <button
                type="button"
                onClick={() => onDone("self")}
                autoFocus
                className={parking
                  ? "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-bold text-white hover:bg-blue-700"
                  : "flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-green-ink text-[16px] font-bold text-white shadow-[0_6px_20px_rgba(22,163,74,0.28)] transition-transform hover:brightness-110 active:scale-[0.98]"}
              >
                <ShieldCheck size={19} />
                Подтвердить
              </button>
              {!parking && <p className="-mt-1 text-center text-[12px] leading-snug text-muted-2">
                Вы вошли как директор — ключ не нужен.
              </p>}
            </>
          ) : waitingId == null ? (
            <>
              {/* Ввод кода / ключа на месте */}
              <div>
                {codeMode && (
                  <div className="mb-2 text-center text-[12.5px] font-semibold leading-snug text-muted">
                    Код директора — 6 цифр. Директор видит его в своём
                    аккаунте, код меняется каждые 30 секунд.
                  </div>
                )}
                <input
                  ref={inputRef}
                  aria-label={codeMode ? "Код директора" : "Ключ директора"}
                  type={codeMode ? "text" : "password"}
                  inputMode={codeMode ? "numeric" : undefined}
                  maxLength={codeMode ? 7 : undefined}
                  value={key}
                  onChange={(e) => {
                    if (codeMode) {
                      const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                      setKey(digits);
                      setError(null);
                      if (digits.length === 6) submitKey(digits);
                      return;
                    }
                    setKey(e.target.value);
                    setError(null);
                  }}
                  onKeyDown={(e) => e.key === "Enter" && submitKey()}
                  placeholder={codeMode ? "••• •••" : "Ключ директора"}
                  autoComplete="off"
                  className={cn(
                    "h-13 w-full rounded-2xl border-2 bg-surface px-4 py-3.5 text-center font-bold text-ink outline-none transition-colors placeholder:font-normal placeholder:tracking-normal",
                    codeMode
                      ? "font-display text-[30px] tabular-nums tracking-[0.35em] placeholder:text-[24px] placeholder:tracking-[0.3em] placeholder:text-muted-2"
                      : "text-[18px] tracking-[0.25em] placeholder:text-[14px]",
                    error
                      ? "border-red-300 bg-red-50/40"
                      : "border-border focus:border-blue-500",
                  )}
                />
                {error && (
                  <div className="mt-1.5 text-center text-[12.5px] font-semibold text-red-ink">
                    {error}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => submitKey()}
                disabled={!key.trim() || busy || (codeMode && key.length !== 6)}
                className={cn("flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-ink text-[14px] font-bold text-white transition-colors hover:bg-blue-600 disabled:opacity-40", parking && "rounded-xl bg-blue-600 hover:bg-blue-700")}
              >
                {busy ? (
                  <Loader2 size={17} className="animate-spin" />
                ) : (
                  <ShieldCheck size={17} />
                )}
                Подтвердить
              </button>

              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-border" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-2">
                  или
                </span>
                <span className="h-px flex-1 bg-border" />
              </div>

              {/* Путь без ключа: запрос директору на телефон */}
              <button
                type="button"
                onClick={sendToDirector}
                disabled={busy}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-blue-100 bg-blue-50 text-[14px] font-bold text-blue-700 transition-colors hover:border-blue-200 hover:bg-blue-100 disabled:opacity-40"
              >
                <Smartphone size={17} />
                Отправить директору на подтверждение
              </button>
              <p className="-mt-1 text-center text-[11.5px] leading-snug text-muted-2">
                Директор увидит запрос в CRM (в том числе с телефона),
                ознакомится с операцией и подтвердит одним нажатием.
              </p>
            </>
          ) : (
            <>
              {/* Ожидание подтверждения */}
              <div className="flex flex-col items-center gap-3 py-4">
                <span className="relative flex h-14 w-14 items-center justify-center">
                  <span className="absolute inset-0 animate-ping rounded-full bg-blue-200/70" />
                  <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                    <Smartphone size={22} />
                  </span>
                </span>
                <div className="text-center">
                  <div className="text-[14px] font-bold text-ink">
                    Запрос отправлен директору
                  </div>
                  <div className="mt-1 text-[12.5px] leading-snug text-muted">
                    Ждём подтверждения… Окно закроется само, как только
                    директор подтвердит операцию.
                  </div>
                </div>
                {error && (
                  <div className="text-[12.5px] font-semibold text-red-ink">
                    {error}
                  </div>
                )}
              </div>
              <button
                type="button"
                autoFocus={parking}
                onClick={cancel}
                className="flex h-11 w-full items-center justify-center rounded-2xl bg-surface-soft text-[13.5px] font-bold text-muted transition-colors hover:bg-border/60"
              >
                Отменить запрос
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    layer ?? document.body,
  );
}
