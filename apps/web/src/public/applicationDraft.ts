/**
 * Локальное сохранение черновика анкеты.
 *
 * Ключевая идея: форма заполняется через несколько экранов и потенциально
 * минут 5-10. Если клиент случайно закроет вкладку или потеряет связь —
 * не хочется терять введённые данные. localStorage хранит снимок до тех
 * пор пока заявка не отправлена (или TTL токена не истёк, тогда чистим).
 */

import type { ApplicationFields, FileKind } from "./applicationApi";

const STORAGE_KEY = /[?&]p=sale(?:&|$)/.test(window.location.hash) ? "hulk-sale-draft" : "hulk-application-draft";

// Паспорт покупателя нужен только в текущей вкладке.
const storage = () => STORAGE_KEY === "hulk-sale-draft" ? sessionStorage : localStorage;

export type DraftSnapshot = {
  applicationId: number | null;
  uploadToken: string | null;
  expiresAt: string | null;
  fields: ApplicationFields;
  step: number;
  /** Какие файлы уже загружены (только метаданные, сами файлы в MinIO). */
  uploadedKinds: FileKind[];
  savedAt: string;
};

export function loadDraft(): DraftSnapshot | null {
  try {
    const raw = storage().getItem(STORAGE_KEY) ?? localStorage.getItem(STORAGE_KEY);
    if (STORAGE_KEY === "hulk-sale-draft" && raw) {
      sessionStorage.setItem(STORAGE_KEY,raw);
      localStorage.removeItem(STORAGE_KEY);
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraftSnapshot;
    // Проверяем срок жизни токена — если истёк, считаем что черновика нет
    if (parsed.expiresAt) {
      const expires = new Date(parsed.expiresAt).getTime();
      if (Number.isFinite(expires) && expires < Date.now()) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveDraft(snapshot: DraftSnapshot): void {
  try {
    storage().setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    /* квота, приватный режим — игнор */
  }
}

export function clearDraft(): void {
  try {
    storage().removeItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* */
  }
}
