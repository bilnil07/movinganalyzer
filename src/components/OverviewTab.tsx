import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  Calendar,
  Download,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatCurrency, formatNumber, formatPct } from '../lib/analytics.ts';
import {
  consolidateStockRowsByDateRange,
  detectSingleMonthFromText,
  inclusiveDayCount,
  resolveRowCalendarRange,
} from '../lib/csvParser.ts';
import type {
  BranchDatasetSummary,
  BranchId,
  LiveTickPoint,
  MergedSKU,
  RawStockRow,
} from '../lib/types.ts';

export type ScreenerTimeframe = 'weekly' | 'monthly' | 'yearly';
export type MovabilityStatus = 'FAST_MOVING' | 'MOVABLE' | 'SLOW_MOVING' | 'NON_MOVING';

interface OverviewTabProps {
  skus: MergedSKU[];
  rawRows: RawStockRow[];
  selectedBranch: BranchId | 'all';
  allFilteredCount: number;
  branches: BranchDatasetSummary[];
  liveStream: LiveTickPoint[];
  isLiveRunning: boolean;
  isDark: boolean;
  timeframe: ScreenerTimeframe;
  availableTimeframes: ScreenerTimeframe[];
  screenerFromDate: string;
  screenerToDate: string;
  uploadedRowCount: number;
  totalRowCount: number;
  isBaselineCleared: boolean;
  onTimeframeChange: (tf: ScreenerTimeframe) => void;
  onScreenerDateRangeChange: (from: string, to: string) => void;
  onClearAll: () => void;
  onRestoreBaseline: () => void;
  onOpenImportCsv: () => void;
  onSelectForecastSKU: (itemCode: string) => void;
  onSelectLiveSKU: (itemCode: string) => void;
  onQuickAddPortfolio: (sku: MergedSKU) => void;
  onExportCSV: () => void;
  onExportExcel: () => void;
  onOpenPrintableForm: () => void;
}

type SortKey = 'rank' | 'periodSales' | 'periodQty' | 'momSalesPct' | 'dailyRunRateSales';

const TIMEFRAME_META: Record<
  ScreenerTimeframe,
  { label: string; qtyHeader: string; salesHeader: string; note: string; multiplier: number }
> = {
  weekly: {
    label: 'Weekly',
    qtyHeader: 'Wk Qty',
    salesHeader: 'Weekly Sales',
    note: 'Uploaded weekly + 7-day pace',
    multiplier: 7,
  },
  monthly: {
    label: 'Monthly',
    qtyHeader: 'Mo Qty',
    salesHeader: 'Monthly Sales',
    note: 'Aug 2026 + monthly pace',
    multiplier: 30,
  },
  yearly: {
    label: 'Yearly',
    qtyHeader: 'Yr Qty',
    salesHeader: 'Yearly Sales',
    note: 'Annualized 365-day pace',
    multiplier: 365,
  },
};

function getPeriodQty(sku: MergedSKU, timeframe: ScreenerTimeframe): number {
  if (timeframe === 'weekly') {
    return sku.weeklyQty > 0 ? sku.weeklyQty : sku.dailyRunRateQty * 7;
  }
  if (timeframe === 'monthly') {
    if (sku.augQty > 0) return sku.augQty;
    if (sku.julQty > 0) return sku.julQty;
    return sku.dailyRunRateQty * 30;
  }
  return sku.yearlyQty > 0 ? sku.yearlyQty : sku.dailyRunRateQty * 365;
}

function getPeriodSales(sku: MergedSKU, timeframe: ScreenerTimeframe): number {
  if (timeframe === 'weekly') {
    return sku.weeklySales > 0 ? sku.weeklySales : sku.dailyRunRateSales * 7;
  }
  if (timeframe === 'monthly') {
    if (sku.augSales > 0) return sku.augSales;
    if (sku.julSales > 0) return sku.julSales;
    return sku.dailyRunRateSales * 30;
  }
  return sku.yearlySales > 0 ? sku.yearlySales : sku.dailyRunRateSales * 365;
}

function classifyMovability(qty: number, windowDays: number): MovabilityStatus {
  if (qty <= 0) return 'NON_MOVING';
  const perDay = windowDays > 0 ? qty / windowDays : qty;
  if (perDay >= 2) return 'FAST_MOVING';
  if (perDay >= 0.2 || qty >= 5) return 'MOVABLE';
  return 'SLOW_MOVING';
}

const MOVABILITY_META: Record<MovabilityStatus, { label: string; colorClass: string }> = {
  FAST_MOVING: {
    label: 'Fast-Moving',
    colorClass: 'text-emerald-600 dark:text-emerald-400',
  },
  MOVABLE: {
    label: 'Movable',
    colorClass: 'text-sky-600 dark:text-sky-400',
  },
  SLOW_MOVING: {
    label: 'Slow-Moving',
    colorClass: 'text-amber-600 dark:text-amber-400',
  },
  NON_MOVING: {
    label: 'Non-Moving',
    colorClass: 'text-rose-600 dark:text-rose-400',
  },
};

const MONTH_SHORT_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_BAR_PALETTE = [
  '#0EA5E9', // sky
  '#10B981', // emerald
  '#F59E0B', // amber
  '#8B5CF6', // violet
  '#EC4899', // pink
  '#14B8A6', // teal
  '#6366F1', // indigo
  '#F97316', // orange
  '#06B6D4', // cyan
  '#84CC16', // lime
  '#EF4444', // rose
  '#64748B', // slate
];

function formatCalendarMonthLabel(ym: string): string {
  if (ym === 'other') return 'Uploaded Period';
  const match = ym.match(/^(\d{4})-(\d{2})$/);
  if (!match) return ym;
  const year = match[1];
  const idx = Number.parseInt(match[2], 10) - 1;
  const mon = MONTH_SHORT_LABELS[idx] ?? match[2];
  return `${mon} ${year}`;
}

function splitRowSalesByMonth(row: RawStockRow): Array<{ monthKey: string; sales: number }> {
  if (row.grossSales <= 0) return [];
  const range = resolveRowCalendarRange(row);

  if (range.startIso && range.endIso) {
    const startYm = range.startIso.slice(0, 7);
    const endYm = range.endIso.slice(0, 7);
    if (startYm === endYm) {
      return [{ monthKey: startYm, sales: row.grossSales }];
    }

    const totalDays = inclusiveDayCount(range.startIso, range.endIso);
    const [sy, sm] = startYm.split('-').map((n) => Number.parseInt(n, 10));
    const [ey, em] = endYm.split('-').map((n) => Number.parseInt(n, 10));
    if (
      Number.isFinite(sy) &&
      Number.isFinite(sm) &&
      Number.isFinite(ey) &&
      Number.isFinite(em)
    ) {
      const slices: Array<{ monthKey: string; sales: number }> = [];
      let curY = sy;
      let curM = sm;
      let guard = 0;
      while ((curY < ey || (curY === ey && curM <= em)) && guard < 48) {
        guard++;
        const mm = String(curM).padStart(2, '0');
        const ym = `${curY}-${mm}`;
        const lastDay = new Date(curY, curM, 0).getDate();
        const mStart = `${ym}-01`;
        const mEnd = `${ym}-${String(lastDay).padStart(2, '0')}`;
        const overlapStart = range.startIso > mStart ? range.startIso : mStart;
        const overlapEnd = range.endIso < mEnd ? range.endIso : mEnd;
        if (overlapStart <= overlapEnd) {
          const overlapDays = inclusiveDayCount(overlapStart, overlapEnd);
          slices.push({
            monthKey: ym,
            sales: (row.grossSales * overlapDays) / totalDays,
          });
        }
        curM++;
        if (curM > 12) {
          curM = 1;
          curY++;
        }
      }
      if (slices.length > 0) return slices;
    }
  }

  const textMonth = detectSingleMonthFromText(row.dateRange);
  if (textMonth) {
    return [{ monthKey: textMonth.ym, sales: row.grossSales }];
  }

  if (row.month === '2026-07' || row.month === '2026-08') {
    return [{ monthKey: row.month, sales: row.grossSales }];
  }

  return [{ monthKey: 'other', sales: row.grossSales }];
}

export default function OverviewTab({
  skus,
  rawRows,
  selectedBranch,
  branches,
  liveStream,
  isLiveRunning,
  isDark,
  timeframe,
  availableTimeframes,
  screenerFromDate,
  screenerToDate,
  uploadedRowCount,
  totalRowCount,
  isBaselineCleared,
  onTimeframeChange,
  onScreenerDateRangeChange,
  onClearAll,
  onRestoreBaseline,
  onOpenImportCsv,
  onSelectForecastSKU,
  onSelectLiveSKU,
  onQuickAddPortfolio,
  onExportCSV,
  onExportExcel,
  onOpenPrintableForm,
}: OverviewTabProps) {
  const [search, setSearch] = useState('');
  const [movabilityFilter, setMovabilityFilter] = useState<MovabilityStatus | 'ALL'>('ALL');
  const [uploadedOnly, setUploadedOnly] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('periodSales');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const pageSize = 18;

  const kpis = useMemo(() => {
    let julSales = 0;
    let augSales = 0;
    let julQty = 0;
    let augQty = 0;
    let surgeCount = 0;

    for (const s of skus) {
      julSales += s.julSales;
      augSales += s.augSales;
      julQty += s.julQty;
      augQty += s.augQty;
      if (s.signal === 'SURGE' || s.signal === 'ACCELERATING') surgeCount++;
    }

    const totalSales = julSales + augSales;
    const totalQty = julQty + augQty;
    const momSalesPct = julSales > 0 ? ((augSales - julSales) / julSales) * 100 : 0;
    const momQtyPct = julQty > 0 ? ((augQty - julQty) / julQty) * 100 : 0;
    const latestTick = liveStream[liveStream.length - 1];

    return {
      totalSales,
      julSales,
      augSales,
      totalQty,
      momSalesPct,
      momQtyPct,
      skuCount: skus.length,
      surgeCount,
      liveDailySales: latestTick?.projectedDailySales ?? augSales / 31,
      liveDeltaPct: latestTick?.deltaPct ?? 0,
    };
  }, [skus, liveStream]);

  const deptMonthlyChart = useMemo(() => {
    const allowedCodes = new Set(skus.map((s) => s.itemCode));
    const scopedRows = rawRows.filter(
      (r) =>
        (selectedBranch === 'all' || r.branchId === selectedBranch) &&
        allowedCodes.has(r.itemCode)
    );

    const monthKeysSet = new Set<string>();
    const deptMap = new Map<
      string,
      { name: string; total: number; byMonth: Record<string, number> }
    >();

    for (const r of scopedRows) {
      const dept = r.department || 'UNKNOWN';
      const slices = splitRowSalesByMonth(r);
      if (slices.length === 0) continue;

      let deptEntry = deptMap.get(dept);
      if (!deptEntry) {
        deptEntry = { name: dept, total: 0, byMonth: {} };
        deptMap.set(dept, deptEntry);
      }

      for (const slice of slices) {
        monthKeysSet.add(slice.monthKey);
        deptEntry.total += slice.sales;
        deptEntry.byMonth[slice.monthKey] = (deptEntry.byMonth[slice.monthKey] ?? 0) + slice.sales;
      }
    }

    const sortedMonthKeys = Array.from(monthKeysSet).sort((a, b) => {
      if (a === 'other') return 1;
      if (b === 'other') return -1;
      return a.localeCompare(b);
    });

    const monthSeries = sortedMonthKeys.map((key, idx) => ({
      key,
      label: formatCalendarMonthLabel(key),
      color: MONTH_BAR_PALETTE[idx % MONTH_BAR_PALETTE.length],
    }));

    const data = Array.from(deptMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 7)
      .map((d) => {
        const entry: Record<string, string | number> = {
          name: d.name.length > 14 ? `${d.name.slice(0, 13)}…` : d.name,
          fullName: d.name,
        };
        for (const m of monthSeries) {
          entry[m.key] = Math.round(d.byMonth[m.key] ?? 0);
        }
        return entry;
      });

    return { monthSeries, data };
  }, [rawRows, selectedBranch, skus]);

  const hasAnyUploaded = useMemo(() => skus.some((s) => s.hasUploadedData), [skus]);

  const detectedDatePresets = useMemo(() => {
    const scoped =
      selectedBranch === 'all' ? rawRows : rawRows.filter((r) => r.branchId === selectedBranch);
    const map = new Map<string, { value: string; from: string; to: string; label: string }>();
    for (const r of scoped) {
      const range = resolveRowCalendarRange(r);
      if (!range.startIso || !range.endIso) continue;
      const key = `${range.startIso}::${range.endIso}`;
      if (!map.has(key)) {
        const label =
          r.dateRange ||
          (r.month === '2026-07'
            ? 'Jul 1 - 31, 2026'
            : r.month === '2026-08'
              ? 'Aug 1 - 31, 2026'
              : `${range.startIso} – ${range.endIso}`);
        map.set(key, { value: key, from: range.startIso, to: range.endIso, label });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.from.localeCompare(b.from));
  }, [rawRows, selectedBranch]);

  const isDateRangeActive = Boolean(screenerFromDate || screenerToDate);

  const orderedRange = useMemo(() => {
    if (!isDateRangeActive) return null;
    const rawFrom = screenerFromDate || screenerToDate;
    const rawTo = screenerToDate || screenerFromDate;
    const from = rawFrom <= rawTo ? rawFrom : rawTo;
    const to = rawFrom <= rawTo ? rawTo : rawFrom;
    return { from, to, days: inclusiveDayCount(from, to) };
  }, [isDateRangeActive, screenerFromDate, screenerToDate]);

  const dateRangeConsolidation = useMemo(() => {
    if (!orderedRange) return null;
    const scoped =
      selectedBranch === 'all' ? rawRows : rawRows.filter((r) => r.branchId === selectedBranch);
    const hasCalendarRows = scoped.some((r) => Boolean(resolveRowCalendarRange(r).startIso));
    const res = consolidateStockRowsByDateRange(
      rawRows,
      selectedBranch,
      orderedRange.from,
      orderedRange.to,
      { allowUndatedCadenceFallback: !hasCalendarRows }
    );
    const byCode = new Map(res.items.map((it) => [it.itemCode, it]));
    return { ...res, byCode };
  }, [rawRows, selectedBranch, orderedRange]);

  interface ScreenerRow {
    sku: MergedSKU;
    periodQty: number;
    periodSales: number;
    dailyQty: number;
    dailySales: number;
    movability: MovabilityStatus;
  }

  const screenerRows = useMemo<ScreenerRow[]>(() => {
    const windowDays = orderedRange
      ? orderedRange.days
      : TIMEFRAME_META[timeframe].multiplier;

    return skus.map((sku) => {
      if (dateRangeConsolidation && orderedRange) {
        const hit = dateRangeConsolidation.byCode.get(sku.itemCode);
        const qty = hit ? hit.qty : 0;
        const sales = hit ? hit.amount : 0;
        return {
          sku,
          periodQty: qty,
          periodSales: sales,
          dailyQty: qty / windowDays,
          dailySales: sales / windowDays,
          movability: classifyMovability(qty, windowDays),
        };
      }
      const qty = getPeriodQty(sku, timeframe);
      const sales = getPeriodSales(sku, timeframe);
      return {
        sku,
        periodQty: qty,
        periodSales: sales,
        dailyQty: sku.dailyRunRateQty,
        dailySales: sku.dailyRunRateSales,
        movability: classifyMovability(qty, windowDays),
      };
    });
  }, [skus, orderedRange, dateRangeConsolidation, timeframe]);

  const filteredTable = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = screenerRows.filter((row) => {
      const { sku, periodQty, movability } = row;
      if (hasAnyUploaded && uploadedOnly && !sku.hasUploadedData) return false;
      if (movabilityFilter !== 'ALL' && movability !== movabilityFilter) return false;

      // When filtering by date range with no text search and 'All Movability', keep active items in view
      // unless user explicitly searches an item or selects 'Non-Moving' to inspect 0-moved catalog items.
      if (
        isDateRangeActive &&
        !q &&
        movabilityFilter === 'ALL' &&
        (dateRangeConsolidation?.items.length ?? 0) > 0 &&
        periodQty <= 0
      ) {
        return false;
      }

      if (!q) return true;
      return (
        sku.itemCode.toLowerCase().includes(q) ||
        sku.description.toLowerCase().includes(q) ||
        sku.department.toLowerCase().includes(q) ||
        sku.subCategory.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      let av = 0;
      let bv = 0;
      if (sortKey === 'periodSales') {
        av = a.periodSales;
        bv = b.periodSales;
      } else if (sortKey === 'periodQty') {
        av = a.periodQty;
        bv = b.periodQty;
      } else if (sortKey === 'dailyRunRateSales') {
        av = a.dailySales;
        bv = b.dailySales;
      } else {
        av = a.sku[sortKey];
        bv = b.sku[sortKey];
      }
      return sortDir === 'desc' ? bv - av : av - bv;
    });

    return list;
  }, [
    screenerRows,
    search,
    movabilityFilter,
    hasAnyUploaded,
    uploadedOnly,
    isDateRangeActive,
    dateRangeConsolidation,
    sortKey,
    sortDir,
  ]);

  const movabilitySearchSummary = useMemo(() => {
    if (!isDateRangeActive || !orderedRange || !search.trim()) return null;
    let fast = 0;
    let movable = 0;
    let slow = 0;
    let nonMoving = 0;
    for (const row of filteredTable) {
      if (row.movability === 'FAST_MOVING') fast++;
      else if (row.movability === 'MOVABLE') movable++;
      else if (row.movability === 'SLOW_MOVING') slow++;
      else nonMoving++;
    }
    return {
      total: filteredTable.length,
      fast,
      movable,
      slow,
      nonMoving,
      topMatch: filteredTable[0] ?? null,
    };
  }, [isDateRangeActive, orderedRange, search, filteredTable]);

  const totalPages = Math.max(1, Math.ceil(filteredTable.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filteredTable.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
    setPage(0);
  };

  const axisColor = isDark ? '#64748B' : '#64748B';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const tooltipBg = isDark ? '#0F172A' : '#FFFFFF';
  const tooltipBorder = isDark ? '#334155' : '#CBD5E1';

  return (
    <div className="space-y-6">
      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Combined Gross Sales
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {formatCurrency(kpis.totalSales, true)}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-mono tabular-nums">
            {kpis.momSalesPct >= 0 ? (
              <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            )}
            <span
              className={
                kpis.momSalesPct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {formatPct(kpis.momSalesPct)} MoM
            </span>
            <span className="text-slate-400 dark:text-slate-500">· Jul→Aug</span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Units Moved
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {formatNumber(kpis.totalQty)}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-mono tabular-nums">
            {kpis.momQtyPct >= 0 ? (
              <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            )}
            <span
              className={
                kpis.momQtyPct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {formatPct(kpis.momQtyPct)} qty
            </span>
            <span className="text-slate-400 dark:text-slate-500">· 62-day window</span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Live Daily Run Rate
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {formatCurrency(kpis.liveDailySales)}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-mono tabular-nums">
            <span
              className={
                kpis.liveDeltaPct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {formatPct(kpis.liveDeltaPct)} tick
            </span>
            <span className="text-slate-400 dark:text-slate-50">
              · {isLiveRunning ? '1 Hz streaming' : 'paused'}
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Active SKUs &amp; Momentum
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {formatNumber(kpis.skuCount)}
          </div>
          <div className="mt-1.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
              {formatNumber(kpis.surgeCount)}
            </span>{' '}
            accelerating / surge
          </div>
        </div>
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Real-Time Sales Velocity Stream
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                1-second projected daily gross sales anchored on August run rate
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
              {isLiveRunning && (
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
              )}
              <span className="text-slate-600 dark:text-slate-300">
                {liveStream.length} ticks · {isLiveRunning ? 'Live 1s' : 'Paused'}
              </span>
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={liveStream} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="veloxStreamGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="time"
                  tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: gridColor }}
                  minTickGap={28}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickLine={false}
                  axisLine={false}
                  width={68}
                  domain={['auto', 'auto']}
                  tickFormatter={(v) => `₱${(Number(v) / 1000).toFixed(0)}k`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono',
                  }}
                  formatter={(value) => [formatCurrency(Number(value)), 'Daily Run Rate']}
                />
                <Area
                  type="monotone"
                  dataKey="projectedDailySales"
                  stroke="#0EA5E9"
                  strokeWidth={2}
                  fill="url(#veloxStreamGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Branch Performance (Jul vs Aug)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Aggregated pharmacy POS totals
            </p>
          </div>

          <div className="space-y-4 flex-1">
            {branches.map((b) => {
              const baseTotal = b.julSales + b.augSales;
              const total = baseTotal > 0 ? baseTotal : b.weeklySales;
              const maxTotal = Math.max(
                ...branches.map((x) => {
                  const t = x.julSales + x.augSales;
                  return t > 0 ? t : x.weeklySales;
                }),
                1
              );
              const pctWidth = total > 0 ? Math.max(4, (total / maxTotal) * 100) : 0;
              return (
                <div key={b.branchId} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {b.label}
                    </span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                      {formatCurrency(total, true)}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-sky-500 dark:bg-sky-400 transition-all duration-300"
                      style={{ width: `${pctWidth}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <span>
                      {formatNumber(b.skuCount)} SKUs ·{' '}
                      {formatNumber(b.julQty + b.augQty + b.weeklyQty)} units
                      {b.weeklySales > 0 ? ` · Wk ${formatCurrency(b.weeklySales, true)}` : ''}
                    </span>
                    <span
                      className={
                        total === 0
                          ? 'text-slate-400 dark:text-slate-500'
                          : b.momSalesPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {baseTotal > 0 ? `${formatPct(b.momSalesPct)} MoM` : total > 0 ? 'Uploaded' : 'Cleared'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Department Revenue Comparison */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Top Departments · Monthly Revenue
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {deptMonthlyChart.monthSeries.length === 0
                ? 'Import CSV files to compare monthly revenue across departments'
                : deptMonthlyChart.monthSeries.length === 1
                  ? `${deptMonthlyChart.monthSeries[0].label} gross sales across leading categories`
                  : deptMonthlyChart.monthSeries.length <= 4
                    ? `${deptMonthlyChart.monthSeries.map((m) => m.label).join(' vs ')} gross sales across leading categories`
                    : `${deptMonthlyChart.monthSeries.length} imported months (${deptMonthlyChart.monthSeries[0].label} – ${deptMonthlyChart.monthSeries[deptMonthlyChart.monthSeries.length - 1].label}) gross sales across leading categories`}
            </p>
          </div>
          {deptMonthlyChart.monthSeries.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
              {deptMonthlyChart.monthSeries.map((m) => (
                <span key={m.key} className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                    style={{ backgroundColor: m.color }}
                  />
                  {m.label}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="h-[220px] w-full">
          {deptMonthlyChart.data.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-400 dark:text-slate-500">
              No monthly department revenue data loaded.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={deptMonthlyChart.data}
                margin={{ top: 4, right: 8, left: 4, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: gridColor }}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickLine={false}
                  axisLine={false}
                  width={64}
                  tickFormatter={(v) => {
                    const num = Number(v);
                    if (num >= 1_000_000) return `₱${(num / 1_000_000).toFixed(1)}M`;
                    if (num >= 1000) return `₱${(num / 1000).toFixed(0)}k`;
                    return `₱${num}`;
                  }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono',
                  }}
                  labelFormatter={(_label, payload) =>
                    String(payload?.[0]?.payload?.fullName ?? _label ?? '')
                  }
                  formatter={(value) => formatCurrency(Number(value))}
                />
                {deptMonthlyChart.monthSeries.map((m) => (
                  <Bar
                    key={m.key}
                    dataKey={m.key}
                    name={m.label}
                    fill={m.color}
                    radius={[2, 2, 0, 0]}
                    maxBarSize={28}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Dense Stock Velocity Table */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Fast-Moving SKU Screener
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {formatNumber(filteredTable.length)} matching rows ·{' '}
                {orderedRange
                  ? `${orderedRange.from} to ${orderedRange.to} (${orderedRange.days}d window)`
                  : availableTimeframes.length > 0
                    ? TIMEFRAME_META[timeframe].note
                    : 'Import weekly, monthly, or yearly CSV files'}
                {uploadedRowCount > 0 ? ` · ${formatNumber(uploadedRowCount)} uploaded` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {availableTimeframes.length > 0 && !isDateRangeActive && (
                <div
                  role="group"
                  aria-label="Screener timeframe"
                  className="inline-flex border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden text-xs bg-slate-50 dark:bg-slate-900"
                >
                  {availableTimeframes.map((tf) => {
                    const active = timeframe === tf;
                    return (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => {
                          onTimeframeChange(tf);
                          setPage(0);
                        }}
                        className={`px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-sky-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {TIMEFRAME_META[tf].label}
                      </button>
                    );
                  })}
                </div>
              )}

              {hasAnyUploaded && (
                <button
                  type="button"
                  onClick={() => {
                    setUploadedOnly((v) => !v);
                    setPage(0);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium border rounded-md whitespace-nowrap transition-colors ${
                    uploadedOnly
                      ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Uploaded Only
                </button>
              )}

              <button
                type="button"
                disabled={totalRowCount === 0}
                onClick={() => {
                  setUploadedOnly(false);
                  setSearch('');
                  setMovabilityFilter('ALL');
                  setPage(0);
                  onClearAll();
                }}
                title={
                  totalRowCount > 0
                    ? 'Clear entire list and zero out all current totals'
                    : 'List and totals are already cleared'
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-rose-500/40 text-rose-600 dark:text-rose-400 rounded-md hover:bg-rose-500/10 disabled:opacity-40 disabled:border-slate-200 dark:disabled:border-slate-700 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:hover:bg-transparent whitespace-nowrap transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>

              {isBaselineCleared && (
                <button
                  type="button"
                  onClick={() => {
                    setPage(0);
                    onRestoreBaseline();
                  }}
                  title="Restore baseline July–August pharmacy datasets"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore Sample
                </button>
              )}

              <button
                type="button"
                onClick={onExportCSV}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={onExportExcel}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Excel
              </button>
              <button
                type="button"
                onClick={onOpenPrintableForm}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md whitespace-nowrap transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Printable Form
              </button>
            </div>
          </div>

          {/* Search + Date Range + Movability Check Bar */}
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="Search item, barcode, dept..."
                aria-label="Search SKU to check movability"
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 w-52 sm:w-60"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 pl-1">
                <Calendar className="w-3.5 h-3.5" />
                Date Range:
              </span>

              {detectedDatePresets.length > 0 && (
                <select
                  aria-label="Select imported date range"
                  value={
                    orderedRange
                      ? detectedDatePresets.find(
                          (p) => p.from === orderedRange.from && p.to === orderedRange.to
                        )?.value ?? 'custom'
                      : ''
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      onScreenerDateRangeChange('', '');
                    } else if (val !== 'custom') {
                      const found = detectedDatePresets.find((p) => p.value === val);
                      if (found) onScreenerDateRangeChange(found.from, found.to);
                    }
                    setPage(0);
                  }}
                  className="px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                >
                  <option value="">All Loaded Dates</option>
                  {detectedDatePresets.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                  {orderedRange &&
                    !detectedDatePresets.some(
                      (p) => p.from === orderedRange.from && p.to === orderedRange.to
                    ) && <option value="custom">Custom Range</option>}
                </select>
              )}

              <input
                type="date"
                value={screenerFromDate}
                onChange={(e) => {
                  onScreenerDateRangeChange(e.target.value, screenerToDate);
                  setPage(0);
                }}
                aria-label="Screener from date"
                className="px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="date"
                value={screenerToDate}
                onChange={(e) => {
                  onScreenerDateRangeChange(screenerFromDate, e.target.value);
                  setPage(0);
                }}
                aria-label="Screener to date"
                className="px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />

              {isDateRangeActive && (
                <button
                  type="button"
                  onClick={() => {
                    onScreenerDateRangeChange('', '');
                    setPage(0);
                  }}
                  title="Clear date range filter"
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-3 h-3" />
                  All Dates
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <select
                value={movabilityFilter}
                onChange={(e) => {
                  setMovabilityFilter(e.target.value as MovabilityStatus | 'ALL');
                  setPage(0);
                }}
                aria-label="Filter by movability"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              >
                <option value="ALL">All Movability</option>
                <option value="FAST_MOVING">Fast-Moving</option>
                <option value="MOVABLE">Movable</option>
                <option value="SLOW_MOVING">Slow-Moving</option>
                <option value="NON_MOVING">Non-Moving</option>
              </select>
            </div>
          </div>

          {movabilitySearchSummary && orderedRange && (
            <div className="px-3 py-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-xs flex flex-wrap items-center justify-between gap-2">
              {movabilitySearchSummary.topMatch ? (
                <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">
                    {movabilitySearchSummary.topMatch.sku.description}
                  </span>{' '}
                  <span className="text-slate-400">
                    ({movabilitySearchSummary.topMatch.sku.itemCode})
                  </span>{' '}
                  ·{' '}
                  <span
                    className={`font-semibold ${MOVABILITY_META[movabilitySearchSummary.topMatch.movability].colorClass}`}
                  >
                    {MOVABILITY_META[movabilitySearchSummary.topMatch.movability].label}
                  </span>{' '}
                  · {formatNumber(movabilitySearchSummary.topMatch.periodQty)} units moved (
                  {movabilitySearchSummary.topMatch.dailyQty.toFixed(1)}/d) ·{' '}
                  {formatCurrency(movabilitySearchSummary.topMatch.periodSales)} in{' '}
                  {orderedRange.from} – {orderedRange.to}
                </div>
              ) : (
                <div className="font-mono text-rose-600 dark:text-rose-400">
                  No SKU matching &ldquo;{search.trim()}&rdquo; moved or matched in{' '}
                  {orderedRange.from} – {orderedRange.to} (Non-Moving).
                </div>
              )}

              {movabilitySearchSummary.total > 1 && (
                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {movabilitySearchSummary.fast} Fast · {movabilitySearchSummary.movable} Movable ·{' '}
                  {movabilitySearchSummary.slow} Slow · {movabilitySearchSummary.nonMoving}{' '}
                  Non-Moving
                </div>
              )}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 text-left font-medium w-12">#</th>
                <th className="py-2.5 px-3 text-left font-medium">SKU / Description</th>
                <th className="py-2.5 px-3 text-left font-medium hidden md:table-cell">Department</th>
                <th className="py-2.5 px-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('periodQty')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    {isDateRangeActive ? 'Range Qty' : TIMEFRAME_META[timeframe].qtyHeader}
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('periodSales')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    {isDateRangeActive ? 'Range Sales' : TIMEFRAME_META[timeframe].salesHeader}
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right font-medium hidden lg:table-cell">
                  <button
                    type="button"
                    onClick={() => handleSort('dailyRunRateSales')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Run Rate/d
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('momSalesPct')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    MoM %
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-left font-medium">Movability / D·W·M Avg</th>
                <th className="py-2.5 px-3 text-right font-medium w-24">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 px-4 text-center text-slate-500 dark:text-slate-400">
                    {totalRowCount === 0 ? (
                      <div className="space-y-3">
                        <p>
                          The screener list is cleared and all totals are zeroed out.
                        </p>
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={onOpenImportCsv}
                            className="px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md transition-colors"
                          >
                            Import CSV
                          </button>
                          {isBaselineCleared && (
                            <button
                              type="button"
                              onClick={onRestoreBaseline}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Restore Sample Data
                            </button>
                          )}
                        </div>
                      </div>
                    ) : isDateRangeActive && orderedRange ? (
                      <div className="space-y-2">
                        <p>
                          No moved SKUs recorded between{' '}
                          <span className="font-mono text-slate-700 dark:text-slate-200">
                            {orderedRange.from}
                          </span>{' '}
                          and{' '}
                          <span className="font-mono text-slate-700 dark:text-slate-200">
                            {orderedRange.to}
                          </span>{' '}
                          matching your filters.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            onScreenerDateRangeChange('', '');
                            setMovabilityFilter('ALL');
                            setSearch('');
                          }}
                          className="px-3 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Show All Loaded Dates
                        </button>
                      </div>
                    ) : (
                      'No SKUs match your current search or movability filter.'
                    )}
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => {
                  const { sku, periodQty, periodSales, dailyQty, dailySales, movability } = row;
                  const movMeta = MOVABILITY_META[movability];
                  return (
                    <tr
                      key={sku.itemCode}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        {sku.rank}
                      </td>
                      <td className="py-2.5 px-3 max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => onSelectLiveSKU(sku.itemCode)}
                          className="text-left group block w-full truncate"
                        >
                          <div className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 truncate">
                            {sku.description}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                            {sku.itemCode} · ₱{sku.avgUnitPrice.toFixed(2)}/u
                            {sku.weeklySales > 0 ? ' · Weekly upload' : sku.hasUploadedData ? ' · Uploaded' : ''}
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 hidden md:table-cell whitespace-nowrap">
                        {sku.department}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatNumber(periodQty)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {formatCurrency(periodSales, !isDateRangeActive && timeframe === 'yearly')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 hidden lg:table-cell">
                        {formatCurrency(dailySales)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                          sku.momSalesPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatPct(sku.momSalesPct)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className={`text-[11px] font-semibold tracking-wide ${movMeta.colorClass}`}>
                          {movMeta.label}
                        </div>
                        <div
                          className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400"
                          title="Daily / Weekly / Monthly average movement rate"
                        >
                          {dailyQty.toFixed(1)}/d · {(dailyQty * 7).toFixed(1)}/wk · {(dailyQty * 30).toFixed(0)}/mo
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onSelectForecastSKU(sku.itemCode)}
                            title="Open ML Forecast"
                            className="p-1 text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <TrendingUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onQuickAddPortfolio(sku)}
                            title="Add to Portfolio"
                            className="p-1 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono tabular-nums">
            Page {safePage + 1} of {totalPages} · Showing {pageRows.length} of{' '}
            {formatNumber(filteredTable.length)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
