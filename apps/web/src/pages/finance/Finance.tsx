import { useMemo, useState } from "react";
import { FinanceDesk } from "./FinanceDesk";
import { Topbar } from "@/pages/dashboard/Topbar";
import { useIsMobile } from "@/lib/useIsMobile";
import {
  currentBillingPeriod,
  listRecentBillingPeriods,
  type BillingPeriod,
} from "@/lib/billingPeriod";
import {
  useFinanceCategories,
  useFinanceEntriesRange,
  useFinancePayrollRange,
  type FinanceEntry,
} from "@/lib/api/finance";
import { FinanceOverview } from "./FinanceOverview";
import { FinancePayroll } from "./FinancePayroll";
import { FinanceRecurringList } from "./FinanceRecurring";
import { FinanceCategories } from "./FinanceCategories";
import { PeriodBar, type RangeMode } from "./PeriodBar";


export type FinanceTab = "overview" | "income" | "expense" | "recurring" | "payroll" | "categories" | "operations" | "budgets" | "analysis" | "team";

export const fmtMoney = (n: number): string => `${Math.round(n).toLocaleString("ru-RU")} ₽`;

const isoOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const dayMonth = (iso: string): string => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1)
    .toLocaleDateString("ru-RU", { day: "numeric", month: "short" })
    .replace(".", "");
};

/** Короткая подпись периода: «15 сен — 14 окт». */
export function periodLabel(p: BillingPeriod): string {
  const last = new Date(p.end.getTime() - 86_400_000);
  return `${dayMonth(isoOf(p.start))} — ${dayMonth(isoOf(last))}`;
}

export function keyOfPeriod(p: BillingPeriod): string {
  return isoOf(p.start);
}

/** Сколько расчётных периодов охватывает быстрый вариант. */
const SPAN: Record<RangeMode, number> = {
  period: 1,
  quarter: 3,
  half: 6,
  year: 12,
  custom: 1,
};

export function Finance({ embedded = false }: { embedded?: boolean } = {}) {
  const [tab, setTab] = useState<FinanceTab>("overview");
  const [back, setBack] = useState(0);
  const [mode, setMode] = useState<RangeMode>("period");
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  /** На телефоне динамику показываем короче: 13 столбиков в 390px не читаются. */
  const compact = useIsMobile();

  /** Видимый диапазон: свой или набранный из расчётных периодов. */
  const range = useMemo(() => {
    if (mode === "custom" && custom) {
      return {
        from: custom.from,
        to: custom.to,
        label: `${dayMonth(custom.from)} — ${dayMonth(custom.to)}`,
        sub: "свой период",
      };
    }
    const span = SPAN[mode];
    const list = listRecentBillingPeriods(back + span);
    const newest = list[back] ?? currentBillingPeriod();
    const oldest = list[back + span - 1] ?? newest;
    const lastDay = new Date(newest.end.getTime() - 86_400_000);
    const sub =
      span > 1
        ? `${span} периода подряд`
        : back === 0
          ? "текущий период"
          : back === 1
            ? "прошлый период"
            : `${back} периода назад`;
    return {
      from: isoOf(oldest.start),
      to: isoOf(lastDay),
      label: `${dayMonth(isoOf(oldest.start))} — ${dayMonth(isoOf(lastDay))}`,
      sub,
    };
  }, [mode, custom, back]);

  /** Такой же по длине отрезок перед выбранным — с ним и сравниваем. */
  const prev = useMemo(() => {
    const from = new Date(range.from);
    const to = new Date(range.to);
    const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1);
    const prevTo = new Date(from.getTime() - 86_400_000);
    const prevFrom = new Date(prevTo.getTime() - (days - 1) * 86_400_000);
    return { from: isoOf(prevFrom), to: isoOf(prevTo) };
  }, [range.from, range.to]);

  const catsQuery = useFinanceCategories();
  const { data: categories = [] } = catsQuery;
  const flowsQuery = useFinanceEntriesRange(range.from, range.to);
  const { data: entriesData } = flowsQuery;
  const payrollQuery = useFinancePayrollRange(range.from, range.to);
  const { data: payroll = [] } = payrollQuery;
  const { data: prevData } = useFinanceEntriesRange(prev.from, prev.to);
  const entries: FinanceEntry[] = entriesData?.items ?? [];
  const prevEntries: FinanceEntry[] = prevData?.items ?? [];

  const payrollTotal = payroll.reduce((s, r) => s + r.salary + r.salesBonus, 0);
  const payrollByPeriod = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of payroll) m[r.periodKey] = (m[r.periodKey] ?? 0) + r.salary + r.salesBonus;
    return m;
  }, [payroll]);
  const { data: previousPayroll = [] } = useFinancePayrollRange(prev.from, prev.to);
  const prevPayroll = previousPayroll.reduce((s, r) => s + r.salary + r.salesBonus, 0);
  return (
    <main className="flex min-w-0 flex-1 flex-col gap-4">
      {!embedded && <Topbar />}
      <FinanceDesk
        range={range} tab={tab} setTab={setTab} embedded={embedded}
        entries={entries} categories={categories} payroll={payroll}
        payrollTotal={payrollTotal} payrollByPeriod={payrollByPeriod}
        loading={flowsQuery.isPending || payrollQuery.isPending || catsQuery.isPending}
        failed={flowsQuery.isError || payrollQuery.isError || catsQuery.isError}
        period={(
          <PeriodBar
            label={range.label}
            sublabel={range.sub}
            mode={mode}
            back={back}
            custom={custom}
            onBack={() => setBack((b) => b + 1)}
            onForward={() => setBack((b) => Math.max(0, b - 1))}
            onMode={(m) => {
              setMode(m);
              setBack(0);
            }}
            onCustom={setCustom}
          />
        )}
      >
        {tab === "analysis" && (
          <FinanceOverview
            entries={entries} prevEntries={prevEntries} categories={categories}
            periods={(entriesData?.periods ?? []).slice(0, compact ? 6 : 13)}
            payrollTotal={payrollTotal} prevPayroll={prevPayroll} payrollByPeriod={payrollByPeriod}
            onOpenTab={setTab}
          />
        )}
        {tab === "recurring" && <FinanceRecurringList categories={categories} periodKey={entriesData?.periodKey ?? range.from} entries={entries} />}
        {tab === "team" && <FinancePayroll rows={payroll} rangeLabel={range.label} />}
        {tab === "categories" && <FinanceCategories categories={categories} entries={entries} />}
      </FinanceDesk>
    </main>
  );
}
