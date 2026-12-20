import { rememberReceipt } from "./rentalReceipt";
/**
 * Базовый API-клиент. Один адрес сервера — VITE_API_URL из .env.
 *
 * Почему не axios/ky: fetch-а нам пока хватает. Если обрастём перехватчиками
 * (auth-токен, retry, мониторинг) — переедем. Сейчас цель: минимум слоёв.
 */

const BASE =
  import.meta.env.VITE_API_URL?.replace(/\/$/, "") ??
  "http://localhost:4000";

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, body: unknown) {
    // Если сервер вернул { message: "..." } — используем его текстом
    // ошибки, чтобы тосты показывали человеческое сообщение, а не «API 400».
    const b = body as { message?: string; error?: string } | null;
    const msg =
      (b && typeof b.message === "string" && b.message) ||
      (b && typeof b.error === "string" && b.error) ||
      `API ${status}`;
    super(msg);
    this.status = status;
    this.body = body;
  }
}

async function request<T>(
  path: string,
  init?: RequestInit,
  dkRetried = false,
): Promise<T> {
  // Content-Type ставим только когда реально шлём тело. Иначе Fastify
  // ругается FST_ERR_CTP_EMPTY_JSON_BODY на DELETE без body, и мы
  // получаем 400 вместо нормального ответа.
  const hasBody = init?.body != null;
  const headers: Record<string, string> = {
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (hasBody && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* ignore */
    }
    // Пункт 1: защищённое действие требует ключ директора (428).
    // Открываем гейт (окно ключа / запрос директору) и повторяем запрос
    // с полученным подтверждением. Один повтор, чтобы не зациклиться.
    const b = body as { error?: string; action?: string } | null;
    // 15.09: вход сброшен (обновление, «Выйти на всех устройствах», новый
    // пароль, отключённый аккаунт) — сообщаем приложению, оно покажет вход.
    // Для самого /me не шлём: его ошибку приложение и так видит, иначе цикл.
    if (
      res.status === 401 &&
      (b?.error === "session_revoked" || b?.error === "user_deactivated") &&
      !path.startsWith("/api/auth/me") &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new CustomEvent("hulk:session-ended"));
    }
    if (
      res.status === 428 &&
      b?.error === "director_key_required" &&
      !dkRetried
    ) {
      const { acquireDirectorApproval } = await import("./directorGate");
      const extra = body as { brief?: unknown; ticket?: string } | null;
      const approval = await acquireDirectorApproval(b.action ?? "", {
        brief: (extra?.brief ?? null) as import("./directorGate").ApprovalBrief | null,
        ticket: extra?.ticket ?? null,
      });
      if (approval) {
        return request<T>(
          path,
          {
            ...init,
            headers: { ...headers, "x-director-approval": approval },
          },
          true,
        );
      }
    }
    throw new ApiError(res.status, body);
  }
  rememberReceipt(res.headers.get("X-Rental-Action"));
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  /** Запрашиваем согласование до проведения остальных операций приёмки.
   * Отправляем в конце тот же сериализованный запрос. */
  async prepareCompletion(path: string, value: unknown) {
    const body = JSON.stringify(value);
    try {
      await request(path + "/approval", { method: "POST", body }, true);
      return () => request<void>(path, {method:"POST",body});
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 428) throw e;
      const data = e.body as { action: string; ticket: string; brief: import("./directorGate").ApprovalBrief };
      const { acquireDirectorApproval } = await import("./directorGate");
      const approval = await acquireDirectorApproval(data.action, { ticket: data.ticket, brief: data.brief });
      if (!approval) throw e;
      return () => request<void>(path, { method: "POST", body, headers: { "x-director-approval": approval } }, true);
    }
  },
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(body) }),
  delete: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: "DELETE",
      body: body != null ? JSON.stringify(body) : undefined,
    }),
};
