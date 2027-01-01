import {MessageCircle} from "lucide-react";
import {useMessageCount} from "@/pages/Messages";
import { Palette } from "lucide-react";
import { Warehouse } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNewSections } from "@/release/ReleaseTour";
import { BrandLogo } from "@/components/BrandLogo";
import {
  BarChart3,
  Bike,
  CircleAlert,
  ClipboardCheck,
  FileText,
  Home,
  Landmark,
  LogOut,
  Receipt,
  Scale,
  Settings,
  ShoppingBag,
  Handshake,
  TrendingUp,
  UserCog,
  Users,
  Wallet,
  Wrench,
  MoreHorizontal,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { UpdateBanner, useDesktopUpdate } from "./UpdateBanner";
import { isElectron } from "@/platform";
import type { RouteId } from "./route";
import { useMe } from "@/lib/api/auth";
import { usePerms } from "@/lib/permissions";
import { useUnreadChangelog } from "@/pages/whats-new/useUnreadChangelog";
import { countFreshProgress } from "@/pages/progress/useFreshProgress";
import { PROGRESS_SEEN_EVENT } from "@/pages/progress/useProgressSeen";
import { useApplications } from "@/lib/api/clientApplications";

type NavItem = {
  id: RouteId | "logout";
  label: string;
  icon: LucideIcon;
  ready?: boolean;
};

function buildMainItems(canManageStaff: boolean, canFinance: boolean): NavItem[] {
  /**
   * Правка 31.08 (заказчик): порядок — по тому, как разделом пользуются.
   *
   * «Заявок» здесь больше нет: пока анкета была одна (на аренду), ей был
   * нужен свой пункт. Теперь их два вида, и каждая лежит там, где с ней
   * работают — арендные в «Арендах», на покупку в «Продажах».
   * Сверху ежедневная работа, ниже — справочное, и в самом конце разделы
   * «скоро»: раньше они стояли вперемешку с рабочими и первыми занимали
   * место на коротком экране, вытесняя нужное в «Ещё».
   */
  const items: NavItem[] = [
    { id: "dashboard", label: "Дашборд", icon: Home, ready: true },
    { id: "clients", label: "Клиенты", icon: Users, ready: true },
    { id: "messages", label: "Сообщения", icon: MessageCircle, ready: true },
    { id: "rentals", label: "Аренды", icon: Bike, ready: true },
    { id: "fleet", label: "Скутеры", icon: ShoppingBag, ready: true },
    { id: "warehouse", label: "Склад", icon: Warehouse, ready: true },
    { id: "sales", label: "Продажи", icon: Wallet, ready: true },
    { id: "partners", label: "Партнёрка", icon: Handshake, ready: true },
    // «Финансы» (20.09) — рядом с денежными разделами, а не в конце списка:
    // это ежедневный экран директора, а не справочник. Нет права — пункта нет.
    ...(canFinance
      ? [{ id: "finance" as const, label: "Финансы", icon: Landmark, ready: true }]
      : []),
    { id: "service", label: "Ремонты", icon: Wrench, ready: true },
    { id: "debtors", label: "Должники", icon: Scale, ready: true },
    { id: "docs", label: "Документы", icon: FileText, ready: true },
  ];
  // «Сотрудники» — только director/creator. 18.09: «Что нового» — вкладка
  // «Развития», «Хранилище» — вкладка «Настроек»: в меню — то, чем
  // пользуются каждый день.
  if (canManageStaff) {
    items.push({ id: "staff", label: "Сотрудники", icon: UserCog, ready: true });
  }
  items.push({ id: "progress", label: "Развитие", icon: TrendingUp, ready: true });
  items.push({ id: "rassrochki", label: "Аренда с выкупом", icon: Receipt, ready: true });
  // Разделы «скоро» — всегда в конце списка.
  // Аналитика открыта с 06.09 — доска показателей и экран на второй монитор.
  items.push({ id: "analytics", label: "Аналитика", icon: BarChart3, ready: true });
  items.push(
    { id: "fitting", label: "Примерка", icon: Palette, ready: true },
    { id: "incidents", label: "Инциденты", icon: CircleAlert },
    { id: "tasks", label: "Задачи", icon: ClipboardCheck },
  );
  return items;
}

const footerItems: NavItem[] = [
  // v0.4.23: ready:true — раньше отсутствовал → пункт показывался с
  // меткой «скоро» и был задизаблен, хотя страница уже работает с v0.4.1.
  { id: "settings", label: "Настройки", icon: Settings, ready: true },
  { id: "logout", label: "Выход", icon: LogOut, ready: true },
];

export function Sidebar({
  activeId,
  onSelect,
}: {
  activeId: RouteId;
  onSelect: (id: RouteId) => void;
}) {
  /**
   * Правка 31.08: сайдбар держится раскрытым, пока курсор на нём ИЛИ на
   * панели «Ещё разделы». Раньше при переходе мыши на панель срабатывал
   * mouseleave сайдбара, он схлопывался, панель прыгала следом — рваная
   * анимация. Теперь сначала закрывается панель, затем задвигается
   * сайдбар, и только когда курсор ушёл с обеих зон.
   */
  const [hoverAside, setHoverAside] = useState(false);
  const [hoverPanel, setHoverPanel] = useState(false);
  const { phase, version } = useDesktopUpdate();
  const { data: me } = useMe();
  const canManageStaff = me?.role === "creator" || me?.role === "director";
  const perms = usePerms();
  const messageCount = useMessageCount();
  const mainItems = buildMainItems(canManageStaff, perms["data.finance"]);
  // 15.09: метка «новое» у новых разделов релиза (7 дней или до первого захода).
  const isNewSection = useNewSections();
  const { unreadCount: changelogUnread } = useUnreadChangelog();
  // Считаем «новые» заявки (status='new'). polling уже включен в хуке.
  // Правка 31.08: счётчик показываем на разделе, где с заявкой работают —
  // арендные на «Арендах», на покупку на «Продажах».
  const newApplicationsQ = useApplications({ status: "new", poll: true });
  const newApps = newApplicationsQ.data ?? [];
  const newRentApplications = newApps.filter(
    (a) => (a.purpose ?? "rent") === "rent",
  ).length;
  const newSaleApplications = newApps.filter((a) => a.purpose === "sale").length;
  /**
   * Правка 31.08: точка у «Развития», пока есть пункты с изменениями,
   * которые заказчик ещё не открывал. Пересчитываем при возврате на
   * вкладку и при смене раздела — отметки живут в localStorage.
   */
  const [freshProgress, setFreshProgress] = useState(countFreshProgress);
  useEffect(() => {
    const recount = () => setFreshProgress(countFreshProgress());
    recount();
    window.addEventListener("focus", recount);
    // зашли в «Развитие» — всё прочитано, значок гаснет сразу
    window.addEventListener(PROGRESS_SEEN_EVENT, recount);
    return () => {
      window.removeEventListener("focus", recount);
      window.removeEventListener(PROGRESS_SEEN_EVENT, recount);
    };
  }, [activeId]);
  const [tooltip, setTooltip] = useState<{
    label: string;
    top: number;
    left: number;
  } | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  /**
   * Правка 28.08: на низких экранах пункты меню не помещались. Скрытая
   * прокрутка колёсиком была так себе решением — заказчик прав. Теперь
   * показываем СТОЛЬКО, сколько реально влезает, а остальные прячем за
   * кнопкой «Ещё»: наведение (или клик) открывает панель сбоку со всеми
   * оставшимися разделами.
   */
  const listRef = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(mainItems.length);
  const [moreOpen, setMoreOpen] = useState(false);
  /** Рейка раскрыта, пока курсор на ней, на панели «Ещё» или панель открыта. */
  const expanded = hoverAside || hoverPanel || moreOpen;
  const [moreTop, setMoreTop] = useState(0);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<number | null>(null);

  /** Сколько пунктов помещается по высоте: меряем реальную высоту строки. */
  useLayoutEffect(() => {
    const measure = () => {
      const list = listRef.current;
      const aside = asideRef.current;
      if (!list || !aside) return;
      const rowH = list.firstElementChild
        ? (list.firstElementChild as HTMLElement).offsetHeight + 4
        : 48;
      const available = list.clientHeight;
      if (available <= 0 || rowH <= 0) return;
      // Место под кнопку «Ещё», если поместились не все.
      const fitsAll = Math.floor(available / rowH) >= mainItems.length;
      const n = fitsAll
        ? mainItems.length
        : Math.max(1, Math.floor(available / rowH) - 1);
      setVisibleCount(n);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (listRef.current) ro.observe(listRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [mainItems.length]);

  const shownItems = mainItems.slice(0, visibleCount);
  const hiddenItems = mainItems.slice(visibleCount);

  const openMore = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    const r = moreBtnRef.current?.getBoundingClientRect();
    if (r) {
      // Панель выравниваем по кнопке, но не даём уехать за низ экрана.
      const height = Math.min(hiddenItems.length * 44 + 16, 420);
      setMoreTop(Math.min(r.top, window.innerHeight - height - 16));
    }
    setMoreOpen(true);
  };
  const scheduleCloseMore = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    // 220 мс — успеть перевести курсор с рейки на панель и обратно.
    closeTimer.current = window.setTimeout(() => setMoreOpen(false), 220);
  };

  useEffect(() => {
    if (expanded) setTooltip(null);
  }, [expanded]);

  const handleEnter = (
    e: React.MouseEvent<HTMLButtonElement>,
    label: string,
  ) => {
    if (expanded) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTooltip({ label, top: r.top + r.height / 2 - 14, left: r.right + 12 });
  };
  const handleLeave = () => setTooltip(null);

  return (
    <>
      <aside
        ref={asideRef}
        onMouseEnter={() => {
          if (closeTimer.current) window.clearTimeout(closeTimer.current);
          setHoverAside(true);
        }}
        onMouseLeave={() => {
          setHoverAside(false);
          scheduleCloseMore();
        }}
        className={cn(
          "sticky z-50 flex flex-shrink-0 flex-col overflow-hidden rounded-2xl bg-surface py-4 shadow-card transition-[width,padding,box-shadow]",
          expanded ? "w-[232px] px-3 shadow-card-lg" : "w-[68px] px-[10px]",
          isElectron
            ? "top-[54px] h-[calc(100vh-72px)]"
            : "top-[18px] h-[calc(100vh-36px)]",
        )}
        style={{
          transitionDuration: "360ms",
          transitionTimingFunction: "cubic-bezier(0.22,1,0.36,1)",
        }}
      >
        {/* 15.09: настоящий логотип «Халк Байк» вместо заглушки «H в круге». */}
        <BrandLogo className="mb-[10px] ml-1 h-10 w-10 rounded-[12px] shadow-[0_2px_8px_rgba(60,110,20,0.28)]" />

        {/* Фикс 27.08: на низких экранах пунктов больше, чем помещается по
            высоте, а overflow-hidden их просто обрезал — нижние разделы
            (Документы, Должники, Аналитика…) было НЕ НАЖАТЬ. Теперь середина
            скроллится (колёсиком/тачпадом), а «Настройки»/«Выход» всегда
            прижаты снизу. На высоких экранах ничего не меняется — скролла
            нет. Плюс компакт-режим строк на низких экранах (index.css). */}
        <div
          ref={listRef}
          className="-mx-1 flex min-h-0 flex-1 flex-col gap-1 overflow-hidden px-1"
        >
          {shownItems.map((item) => (
            <NavRow
              key={item.id}
              item={item}
              active={item.id === activeId}
              expanded={expanded}
              onEnter={handleEnter}
              onLeave={handleLeave}
              onSelect={onSelect}
              isNew={isNewSection(item.id)}
              badgeCount={
                item.id === "messages" ? messageCount : item.id === "rentals"
                  ? newRentApplications
                  : item.id === "sales"
                    ? newSaleApplications
                    : item.id === "progress"
                      ? freshProgress + changelogUnread
                      : 0
              }
            />
          ))}

          {/* Не поместившиеся разделы — за кнопкой «Ещё» */}
          {hiddenItems.length > 0 && (
            /* Закрытие не вешаем на саму кнопку: при наведении сайдбар
               расширяется, кнопка смещается под курсором и ловит ложный
               mouseleave — панель схлопывалась сразу после открытия. */
            <button
              ref={moreBtnRef}
              type="button"
              data-tour="nav-more"
              onMouseEnter={openMore}
              onFocus={openMore}
              onClick={() => (moreOpen ? setMoreOpen(false) : openMore())}
              className={cn(
                "sidebar-row relative flex h-11 shrink-0 items-center gap-3 overflow-hidden whitespace-nowrap rounded-[14px] px-3 text-left transition-colors",
                moreOpen
                  ? "bg-blue-50 text-blue-600"
                  : "text-muted hover:bg-blue-50 hover:text-blue-600",
              )}
            >
              <span className="relative flex-shrink-0">
                <MoreHorizontal size={20} />
                {/* Красная точка, если в скрытых есть непрочитанное */}
                {!expanded &&
                  hiddenItems.some(
                    (i) => i.id === "progress" && changelogUnread > 0,
                  ) && (
                    item.id==="messages" ? <span className="absolute -right-2 -top-2 min-w-4 rounded-full bg-red px-1 text-center text-[10px] font-bold text-white">{badgeCount>99?"99+":badgeCount}</span> : <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red ring-2 ring-surface" />
                  )}
                {!expanded && hiddenItems.some((i) => isNewSection(i.id)) && (
                  <span className="absolute -bottom-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-surface" />
                )}
              </span>
              <span
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-2 text-[13px] font-semibold transition-[opacity,transform]",
                  expanded
                    ? "pointer-events-auto translate-x-0 opacity-100 [transition-delay:80ms]"
                    : "pointer-events-none -translate-x-1.5 opacity-0",
                )}
                style={{
                  transitionDuration: "320ms",
                  transitionTimingFunction: "cubic-bezier(0.22,1,0.36,1)",
                }}
              >
                <span className="truncate">Ещё</span>
                <span className="ml-auto rounded-full bg-surface-soft px-1.5 py-0.5 text-[10px] font-bold text-muted-2">
                  {hiddenItems.length}
                </span>
              </span>
            </button>
          )}
        </div>

        <UpdateBanner phase={phase} version={version} expanded={expanded} />

        <div className="flex flex-col gap-1">
          {footerItems.map((item) => (
            <NavRow
              key={item.id}
              item={item}
              active={item.id === activeId}
              expanded={expanded}
              onEnter={handleEnter}
              onLeave={handleLeave}
              onSelect={onSelect}
            />
          ))}
        </div>
      </aside>

      {/* Панель со скрытыми разделами — выезжает сбоку от кнопки «Ещё».
          Держится, пока курсор на кнопке или на самой панели. */}
      {moreOpen && hiddenItems.length > 0 && (
        <div
          onMouseEnter={() => {
            if (closeTimer.current) window.clearTimeout(closeTimer.current);
            setHoverPanel(true);
          }}
          onMouseLeave={() => {
            setHoverPanel(false);
            scheduleCloseMore();
          }}
          // pl-3 + отрицательный сдвиг — прозрачный «мостик» между рейкой и
          // панелью: курсор проходит по нему, не проваливаясь в пустоту.
          className="fixed z-[9998] w-[240px] rounded-2xl border border-border bg-surface p-1.5 pl-3 shadow-card-lg animate-slide-in-right"
          style={{ left: expanded ? 236 : 72, top: moreTop }}
        >
          <div className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-2">
            Ещё разделы
          </div>
          {hiddenItems.map((item) => {
            const Icon = item.icon;
            const disabled = item.ready !== true;
            const badge =
              item.id === "messages" ? messageCount : item.id === "rentals"
                ? newRentApplications
                : item.id === "sales"
                  ? newSaleApplications
                  : item.id === "progress"
                    ? freshProgress + changelogUnread
                    : 0;
            return (
              <button
                key={item.id}
                type="button"
                data-tour={`nav-${item.id}`}
                disabled={disabled}
                onClick={() => {
                  if (disabled) return;
                  onSelect(item.id as RouteId);
                  setMoreOpen(false);
                }}
                className={cn(
                  "flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-semibold transition-colors",
                  item.id === activeId
                    ? "bg-ink text-white"
                    : disabled
                      ? "cursor-not-allowed text-muted-2 opacity-60"
                      : "text-ink-2 hover:bg-blue-50 hover:text-blue-600",
                )}
              >
                <Icon size={17} className="shrink-0" />
                <span className="truncate">{item.label}</span>
                {disabled && (
                  <span className="ml-auto rounded-full bg-surface-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-2">
                    скоро
                  </span>
                )}
                {!disabled && badge > 0 && (
                  <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red px-1.5 text-[10px] font-bold text-white">
                    {badge}
                  </span>
                )}
                {!disabled && badge === 0 && isNewSection(item.id) && (
                  <span className="rt-new-dot ml-auto">новое</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {tooltip && (
        <div
          className="pointer-events-none fixed z-[9999] rounded-lg bg-ink px-2.5 py-1.5 text-xs font-semibold text-white shadow-card"
          style={{ top: tooltip.top, left: tooltip.left }}
        >
          {tooltip.label}
          <span
            className="absolute top-1/2 -translate-y-1/2"
            style={{
              left: -5,
              borderTop: "5px solid transparent",
              borderBottom: "5px solid transparent",
              borderRight: "5px solid hsl(var(--ink))",
            }}
          />
        </div>
      )}
    </>
  );
}

function NavRow({
  item,
  active,
  expanded,
  onEnter,
  onLeave,
  onSelect,
  badgeCount = 0,
  isNew = false,
}: {
  item: NavItem;
  active: boolean;
  expanded: boolean;
  onEnter: (e: React.MouseEvent<HTMLButtonElement>, label: string) => void;
  onLeave: () => void;
  onSelect: (id: RouteId) => void;
  badgeCount?: number;
  /** 15.09: новый раздел релиза — метка «новое». */
  isNew?: boolean;
}) {
  const Icon = item.icon;
  const isLogout = item.id === "logout";
  const disabled = !isLogout && item.ready !== true;
  const showBadge = (!active || item.id==="messages") && badgeCount > 0;

  const tooltipLabel = disabled ? `${item.label} · скоро` : item.label;

  return (
    <button
      type="button"
      data-tour={`nav-${item.id}`}
      disabled={disabled}
      onMouseEnter={(e) => onEnter(e, tooltipLabel)}
      onMouseLeave={onLeave}
      onClick={() => {
        if (disabled || isLogout) return;
        onSelect(item.id as RouteId);
      }}
      title={disabled ? "Раздел в разработке" : undefined}
      className={cn(
        "sidebar-row relative flex h-11 shrink-0 items-center gap-3 overflow-hidden whitespace-nowrap rounded-[14px] px-3 text-left transition-colors",
        active && "bg-ink text-white",
        !active && !disabled && "text-muted hover:bg-blue-50 hover:text-blue-600",
        !active && disabled && "cursor-not-allowed text-muted-2 opacity-50",
      )}
    >
      <span className="relative flex-shrink-0">
        <Icon size={20} />
        {showBadge && !expanded && (
          item.id==="messages" ? <span className="absolute -right-2 -top-2 min-w-4 rounded-full bg-red px-1 text-center text-[10px] font-bold text-white">{badgeCount>99?"99+":badgeCount}</span> : <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red ring-2 ring-surface" />
        )}
        {isNew && !active && !showBadge && !expanded && (
          <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-surface" />
        )}
      </span>
      <span
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 text-[13px] font-semibold transition-[opacity,transform]",
          expanded
            ? "pointer-events-auto translate-x-0 opacity-100 [transition-delay:80ms]"
            : "pointer-events-none -translate-x-1.5 opacity-0",
        )}
        style={{
          transitionDuration: "320ms",
          transitionTimingFunction: "cubic-bezier(0.22,1,0.36,1)",
        }}
      >
        <span className="truncate">{item.label}</span>
        {disabled && (
          <span className="ml-auto rounded-full bg-surface-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-2">
            скоро
          </span>
        )}
        {isNew && !showBadge && !disabled && (
          <span className="rt-new-dot ml-auto">новое</span>
        )}
        {showBadge && !disabled && (
          <span
            className={cn(
              "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold",
              active ? "bg-white/20 text-white" : "bg-red text-white",
            )}
          >
            {badgeCount}
          </span>
        )}
      </span>
    </button>
  );
}
