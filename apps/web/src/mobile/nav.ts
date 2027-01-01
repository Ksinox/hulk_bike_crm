import { MessageCircle, Palette } from "lucide-react";
import { Warehouse } from "lucide-react";
import {
  BarChart3,
  Handshake,
  Bike,
  FileText,
  Home,
  Landmark,
  LayoutGrid,
  LogOut,
  Receipt,
  Scale,
  Settings,
  ShoppingBag,
  TrendingUp,
  UserCog,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { RouteId } from "@/app/route";

export type MobileNavItem = {
  id: RouteId;
  label: string;
  icon: LucideIcon;
  /** Реализована ли мобильная версия экрана (иначе — заглушка «скоро»). */
  ready: boolean;
};

/**
 * Нижний таб-бар — максимум 5 слотов (4 раздела + «Ещё»).
 * Остальные разделы живут в шторке «Ещё» (moreItems).
 * Состав повторяет десктоп-сайдбар, но приоритизирован под телефон:
 * самые частые операторские задачи — на виду.
 */
export const tabItems: MobileNavItem[] = [
  { id: "dashboard", label: "Главная", icon: Home, ready: true },
  { id: "rentals", label: "Аренды", icon: Bike, ready: true },
  { id: "clients", label: "Клиенты", icon: Users, ready: true },
  { id: "fleet", label: "Скутеры", icon: ShoppingBag, ready: true },
];

/** Раздел «Ещё» — раскрывается шторкой снизу. */
export function buildMoreItems(
  canManageStaff: boolean,
  canFinance = false,
): MobileNavItem[] {
  const items: MobileNavItem[] = [
    { id: "messages", label: "Сообщения", icon: MessageCircle, ready: true },
    { id: "debtors", label: "Должники", icon: Scale, ready: true },
    { id: "warehouse", label: "Склад", icon: Warehouse, ready: true },
    { id: "service", label: "Ремонты", icon: Wrench, ready: true },
    { id: "docs", label: "Документы", icon: FileText, ready: true },
    // Блок «Продажи» (31.08): сделки, техника в продаже, менеджеры.
    { id: "sales", label: "Продажи", icon: Wallet, ready: true },
    // Блок «Аренда с выкупом» (01.09).
    { id: "rassrochki", label: "Аренда с выкупом", icon: Receipt, ready: true },
    // Пункт 11: выплаты инвестору по партнёрской технике.
    { id: "partners", label: "Партнёрка", icon: Handshake, ready: true },
    // Аналитика (06.09): доска показателей.
    { id: "analytics", label: "Аналитика", icon: BarChart3, ready: true },
  ];
  // Блок «Финансы» (20.09): деньги организации. Нет права — пункта нет.
  if (canFinance) {
    items.push({ id: "finance", label: "Финансы", icon: Landmark, ready: true });
  }
  if (canManageStaff) {
    items.push({ id: "staff", label: "Сотрудники", icon: UserCog, ready: true });
  }
  // 18.09: «Что нового» — вкладка «Развития», «Хранилище» — «Настроек».
  items.push(
    { id: "progress", label: "Развитие", icon: TrendingUp, ready: true },
    { id: "fitting", label: "Примерка", icon: Palette, ready: true },
    { id: "settings", label: "Настройки", icon: Settings, ready: true },
  );
  return items;
}

/** Иконка для кнопки «Ещё» в таб-баре. */
export const moreIcon = LayoutGrid;
export const logoutIcon = LogOut;

/** Человекочитаемый заголовок экрана для верхней панели. */
export function routeTitle(route: RouteId): string {
  const all: Record<string, string> = {
    messages:"Сообщения",
    dashboard: "Главная",
    rentals: "Аренды",
    clients: "Клиенты",
    fleet: "Скутеры",
    fitting: "Примерка",
    warehouse: "Склад",
    applications: "Заявки",
    debtors: "Должники",
    service: "Ремонты",
    docs: "Документы",
    staff: "Сотрудники",
    storage: "Хранилище",
    "whats-new": "Что нового",
    partners: "Партнёрка",
    analytics: "Аналитика",
    settings: "Настройки",
    sales: "Продажи",
    rassrochki: "Аренда с выкупом",
    progress: "Развитие",
    finance: "Финансы",
  };
  return all[route] ?? "Халк Байк";
}
