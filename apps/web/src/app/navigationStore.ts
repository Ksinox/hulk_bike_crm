import type { RouteId } from "./route";

type NavRequest = {
  route: RouteId;
  clientId?: number;
  rentalId?: number;
  scooterId?: number;
  /** v0.6: открыть конкретное дело-должника в модуле «Должники». */
  debtorId?: number;
  /** Правка 31.08: открыть мастер продажи сразу после перехода в «Продажи». */
  newSale?: boolean;
  /** 01.09: открыть карточку сделки выкупа (переход из напоминаний). */
  buyoutDealId?: number;
  saleDealId?: number;
  /**
   * Открыть превью договора+акта по аренде сразу после перехода.
   * Используется при продлении: оператор продлил → видим новую карточку
   * + сразу всплывает документ с новыми датами для печати.
   */
  openContract?: boolean;
  /**
   * v0.3.8: открыть конкретный таб карточки аренды сразу после перехода.
   * Сейчас используется значение `"debt"` — клик по строке должника на
   * дашборде открывает аренду с активированным табом «История долгов».
   */
  openTab?: "terms" | "history" | "debt" | "tasks" | "docs";
  /** Откуда пришли — для breadcrumb «← назад» */
  from?: {
    route: RouteId;
    rentalId?: number;
    clientId?: number;
    scooterId?: number;
  };
};

export type BackTarget = {
  route: RouteId;
  rentalId?: number;
  clientId?: number;
  scooterId?: number;
};

const EVENT = "hulk:navigate";

let pending: NavRequest | null = null;

/** Запросить переход на страницу с предустановленным выбором */
export function navigate(req: NavRequest): void {
  pending = req;
  window.dispatchEvent(new CustomEvent<NavRequest>(EVENT, { detail: req }));
}

/** Прочитать pending-выбор для маршрута; после чтения сбрасывается */
export function consumePending(route: RouteId):
  | {
      clientId?: number;
      rentalId?: number;
      scooterId?: number;
      debtorId?: number;
      from?: BackTarget;
      openTab?: NavRequest["openTab"];
      newSale?: boolean;
      buyoutDealId?: number;
      saleDealId?: number;
    }
  | null {
  if (!pending || pending.route !== route) return null;
  const {
    clientId,
    rentalId,
    scooterId,
    debtorId,
    from,
    openTab,
    newSale,
    buyoutDealId,
    saleDealId,
  } = pending;
  pending = null;
  return {
    clientId,
    rentalId,
    scooterId,
    debtorId,
    from,
    openTab,
    newSale,
    buyoutDealId,
    saleDealId,
  };
}

/** Подписаться на события навигации (для App) */
export function onNavigate(cb: (req: NavRequest) => void): () => void {
  const handler = (e: Event) => {
    cb((e as CustomEvent<NavRequest>).detail);
  };
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
