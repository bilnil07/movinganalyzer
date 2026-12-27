import { Fragment, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  Search,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatNumber } from '../lib/analytics.ts';
import {
  inclusiveDayCount,
  resolveRowCalendarRange,
} from '../lib/csvParser.ts';
import type { BranchId, BranchMeta, RawStockRow } from '../lib/types.ts';

interface BranchAveragesTabProps {
  rawRows: RawStockRow[];
  branches: BranchMeta[];
  selectedBranch: BranchId | 'all';
  onSelectBranch: (branch: BranchId | 'all') => void;
  fromDate: string;
  toDate: string;
  onDateRangeChange: (from: string, to: string) => void;
}

type MovementTier = 'FAST' | 'MEDIUM' | 'SLOW';
type ViewMode = 'report' | 'compare';
type SortField = 'totalQty' | 'weeklyAvg' | 'dailyAvg' | 'monthlyAvg' | 'description';

interface BranchItemMetrics {
  branchId: BranchId;
  branchLabel: string;
  totalQty: number;
  totalDays: number;
  dailyAvg: number;
  weeklyAvg: number;
  monthlyAvg: number;
  weekQtys: [number | null, number | null, number | null, number | null];
}

interface MovementReportRow {
  itemCode: string;
  description: string;
  department: string;
  weekQtys: [number | null, number | null, number | null, number | null];
  totalQty: number;
  totalDays: number;
  dailyAvg: number;
  weeklyAvg: number;
  monthlyAvg: number;
  tier: MovementTier;
  perBranch: Record<string, BranchItemMetrics>;
}

function classifyMovementTier(weeklyAvg: number): MovementTier {
  if (weeklyAvg >= 15) return 'FAST';
  if (weeklyAvg >= 5) return 'MEDIUM';
  return 'SLOW';
}

const TIER_META: Record<MovementTier, { label: string; badgeClass: string }> = {
  FAST: {
    label: 'Fast Moving',
    badgeClass: 'text-emerald-600 dark:text-emerald-400',
  },
  MEDIUM: {
    label: 'Medium Moving',
    badgeClass: 'text-amber-600 dark:text-amber-400',
  },
  SLOW: {
    label: 'Slow Moving',
    badgeClass: 'text-slate-500 dark:text-slate-400',
  },
};

interface PeriodSpan {
  key: string;
  startIso: string;
  endIso: string;
  days: number;
}

const SHORT_MONTH_NAMES = [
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

function computeSpanDays(spans: PeriodSpan[]): number {
  if (spans.length === 0) return 30;
  // Merge overlapping spans per branch/dataset so total covered calendar days isn't double-counted
  const sorted = [...spans].sort((a, b) => a.startIso.localeCompare(b.startIso));
  let total = 0;
  let curStart = sorted[0].startIso;
  let curEnd = sorted[0].endIso;

  for (let i = 1; i < sorted.length; i++) {
    const s = sorted[i];
    if (s.startIso <= curEnd) {
      if (s.endIso > curEnd) curEnd = s.endIso;
    } else {
      total += inclusiveDayCount(curStart, curEnd);
      curStart = s.startIso;
      curEnd = s.endIso;
    }
  }
  total += inclusiveDayCount(curStart, curEnd);
  return Math.max(1, total);
}

function detectExplicitWeekSlot(dateRange?: string): number | null {
  if (!dateRange) return null;
  const upper = dateRange.toUpperCase();
  if (/\b(WEEK\s*1|1ST\s*WEEK)\b/.test(upper)) return 0;
  if (/\b(WEEK\s*2|2ND\s*WEEK)\b/.test(upper)) return 1;
  if (/\b(WEEK\s*3|3RD\s*WEEK)\b/.test(upper)) return 2;
  if (/\b(WEEK\s*4|4TH\s*WEEK)\b/.test(upper)) return 3;
  return null;
}

function accumulateRowToWeekSlots(
  target: [number | null, number | null, number | null, number | null],
  qty: number,
  effStart?: string,
  effEnd?: string,
  monthKind?: string,
  dateRange?: string
) {
  if (qty <= 0) return;

  const explicitSlot = detectExplicitWeekSlot(dateRange);
  if (explicitSlot !== null && (!effStart || !effEnd || inclusiveDayCount(effStart, effEnd) <= 10)) {
    target[explicitSlot] = (target[explicitSlot] ?? 0) + qty;
    return;
  }

  if (effStart && effEnd) {
    const p1 = effStart.split('-').map((n) => Number.parseInt(n, 10));
    const p2 = effEnd.split('-').map((n) => Number.parseInt(n, 10));
    if (p1.length === 3 && p2.length === 3 && p1.every(Number.isFinite) && p2.every(Number.isFinite)) {
      const startMs = Date.UTC(p1[0], p1[1] - 1, p1[2]);
      const endMs = Date.UTC(p2[0], p2[1] - 1, p2[2]);
      if (endMs >= startMs) {
        const slotDays = [0, 0, 0, 0];
        const totalDays = Math.round((endMs - startMs) / 86400000) + 1;
        // Guard against absurdly huge spans while still supporting multi-year accurately
        if (totalDays <= 1500) {
          for (let ms = startMs; ms <= endMs; ms += 86400000) {
            const dom = new Date(ms).getUTCDate();
            const slot = dom <= 7 ? 0 : dom <= 14 ? 1 : dom <= 21 ? 2 : 3;
            slotDays[slot]++;
          }
          for (let s = 0; s < 4; s++) {
            if (slotDays[s] > 0) {
              target[s] = (target[s] ?? 0) + (qty * slotDays[s]) / totalDays;
            }
          }
          return;
        }
      }
    }
  }

  // Fallback for undated uploads
  if (monthKind === 'weekly') {
    const slot = explicitSlot ?? 0;
    target[slot] = (target[slot] ?? 0) + qty;
  } else {
    const perWeek = qty / 4;
    for (let s = 0; s < 4; s++) {
      target[s] = (target[s] ?? 0) + perWeek;
    }
  }
}

function buildWeekHeaders(
  spans: PeriodSpan[],
  orderedRange: { from: string; to: string; days: number } | null
): [string, string, string, string] {
  const activeMonths = new Set<string>();
  let maxEndDayInSingleMonth = 31;

  if (orderedRange) {
    const ym1 = orderedRange.from.slice(0, 7);
    const ym2 = orderedRange.to.slice(0, 7);
    activeMonths.add(ym1);
    activeMonths.add(ym2);
    if (ym1 === ym2) {
      const [y, m] = ym1.split('-').map((n) => Number.parseInt(n, 10));
      const monthLast = Number.isFinite(y) && Number.isFinite(m) ? new Date(y, m, 0).getDate() : 30;
      const toDom = Number.parseInt(orderedRange.to.slice(8, 10), 10);
      maxEndDayInSingleMonth = Number.isFinite(toDom) && toDom >= 22 ? toDom : monthLast;
    }
  } else {
    for (const s of spans) {
      activeMonths.add(s.startIso.slice(0, 7));
      activeMonths.add(s.endIso.slice(0, 7));
    }
    if (activeMonths.size === 1) {
      const ym = Array.from(activeMonths)[0];
      const [y, m] = ym.split('-').map((n) => Number.parseInt(n, 10));
      maxEndDayInSingleMonth =
        Number.isFinite(y) && Number.isFinite(m) ? new Date(y, m, 0).getDate() : 30;
    }
  }

  if (activeMonths.size === 1) {
    const ym = Array.from(activeMonths)[0];
    const mIdx = Number.parseInt(ym.slice(5, 7), 10) - 1;
    const mon = SHORT_MONTH_NAMES[mIdx] ?? ym.slice(5, 7);
    return [
      `Week 1 (${mon} 1–7)`,
      `Week 2 (${mon} 8–14)`,
      `Week 3 (${mon} 15–21)`,
      `Week 4 (${mon} 22–${maxEndDayInSingleMonth})`,
    ];
  }

  return [
    'Week 1 (Days 1–7)',
    'Week 2 (Days 8–14)',
    'Week 3 (Days 15–21)',
    'Week 4 (Days 22–31)',
  ];
}

export default function BranchAveragesTab({
  rawRows,
  branches,
  selectedBranch,
  onSelectBranch,
  fromDate,
  toDate,
  onDateRangeChange,
}: BranchAveragesTabProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('report');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState<MovementTier | 'ALL'>('ALL');
  const [sortField, setSortField] = useState<SortField>('totalQty');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const pageSize = 25;

  const orderedRange = useMemo(() => {
    if (!fromDate && !toDate) return null;
    const rawF = fromDate || toDate;
    const rawT = toDate || fromDate;
    const from = rawF <= rawT ? rawF : rawT;
    const to = rawF <= rawT ? rawT : rawF;
    return { from, to, days: inclusiveDayCount(from, to) };
  }, [fromDate, toDate]);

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

  const { reportRows, weekHeaders, activeDaysWindow, activeBranches } = useMemo(() => {
    // Filter rawRows by orderedRange when active (exact/contained first, else overlapping)
    const filterRowsByRange = (rows: RawStockRow[]) => {
      if (!orderedRange) return rows.map((r) => ({ row: r, scale: 1, range: resolveRowCalendarRange(r) }));

      const withRange = rows.map((r) => ({ row: r, range: resolveRowCalendarRange(r) }));
      const contained = withRange.filter(
        ({ range }) =>
          Boolean(range.startIso && range.endIso) &&
          range.startIso! >= orderedRange.from &&
          range.endIso! <= orderedRange.to
      );
      if (contained.length > 0) {
        return contained.map((c) => ({ ...c, scale: 1 }));
      }
      const overlapping = withRange.filter(
        ({ range }) =>
          Boolean(range.startIso && range.endIso) &&
          range.startIso! <= orderedRange.to &&
          range.endIso! >= orderedRange.from
      );
      return overlapping.map((c) => {
        const s = c.range.startIso!;
        const e = c.range.endIso!;
        const ovStart = s > orderedRange.from ? s : orderedRange.from;
        const ovEnd = e < orderedRange.to ? e : orderedRange.to;
        const ovDays = inclusiveDayCount(ovStart, ovEnd);
        const srcDays = c.range.days ?? inclusiveDayCount(s, e);
        const scale = ovDays >= srcDays ? 1 : ovDays / srcDays;
        return { ...c, scale };
      });
    };

    const rangedAll = filterRowsByRange(rawRows);
    const rangedSelected =
      selectedBranch === 'all'
        ? rangedAll
        : rangedAll.filter(({ row }) => row.branchId === selectedBranch);

    // Determine branch day denominators per branch across the active range
    const branchSpans = new Map<string, PeriodSpan[]>();
    const branchUndatedDays = new Map<string, number>();

    for (const { row, range } of rangedAll) {
      if (range.startIso && range.endIso) {
        const effStart = orderedRange && range.startIso < orderedRange.from ? orderedRange.from : range.startIso;
        const effEnd = orderedRange && range.endIso > orderedRange.to ? orderedRange.to : range.endIso;
        const days = inclusiveDayCount(effStart, effEnd);
        const key = `${effStart}::${effEnd}`;
        const list = branchSpans.get(row.branchId) ?? [];
        if (!list.some((x) => x.key === key)) {
          list.push({
            key,
            startIso: effStart,
            endIso: effEnd,
            days,
          });
          branchSpans.set(row.branchId, list);
        }
      } else {
        const fallbackDays =
          row.periodDays ?? (row.month === 'weekly' ? 7 : row.month === 'yearly' ? 365 : 30);
        branchUndatedDays.set(
          row.branchId,
          Math.max(branchUndatedDays.get(row.branchId) ?? 0, fallbackDays)
        );
      }
    }

    const branchDaysMap = new Map<string, number>();
    const activeBranchIds = new Set<string>();
    for (const { row } of rangedAll) activeBranchIds.add(row.branchId);

    for (const bId of activeBranchIds) {
      if (orderedRange) {
        const spans = branchSpans.get(bId) ?? [];
        branchDaysMap.set(bId, spans.length > 0 ? computeSpanDays(spans) : orderedRange.days);
      } else {
        const spans = branchSpans.get(bId) ?? [];
        branchDaysMap.set(
          bId,
          spans.length > 0 ? computeSpanDays(spans) : branchUndatedDays.get(bId) ?? 30
        );
      }
    }

    // Determine overall covered days for the active selection
    const selectedSpans: PeriodSpan[] = [];
    let selectedUndatedDays = 0;
    for (const { row, range } of rangedSelected) {
      if (range.startIso && range.endIso) {
        const effStart = orderedRange && range.startIso < orderedRange.from ? orderedRange.from : range.startIso;
        const effEnd = orderedRange && range.endIso > orderedRange.to ? orderedRange.to : range.endIso;
        const days = inclusiveDayCount(effStart, effEnd);
        const key = `${effStart}::${effEnd}`;
        if (!selectedSpans.some((x) => x.key === key)) {
          selectedSpans.push({
            key,
            startIso: effStart,
            endIso: effEnd,
            days,
          });
        }
      } else {
        const d = row.periodDays ?? (row.month === 'weekly' ? 7 : row.month === 'yearly' ? 365 : 30);
        if (d > selectedUndatedDays) selectedUndatedDays = d;
      }
    }

    const overallDays =
      orderedRange?.days ??
      (selectedSpans.length > 0
        ? computeSpanDays(selectedSpans)
        : selectedUndatedDays > 0
          ? selectedUndatedDays
          : 30);

    const computedWeekHeaders = buildWeekHeaders(selectedSpans, orderedRange);

    // Aggregate per item across all active branches, plus selected-scope totals
    const branchLabelLookup = new Map(branches.map((b) => [b.id, b.label]));
    const itemMap = new Map<
      string,
      {
        itemCode: string;
        description: string;
        department: string;
        totalQty: number;
        weekQtys: [number | null, number | null, number | null, number | null];
        perBranchRaw: Map<
          string,
          {
            qty: number;
            label: string;
            weekQtys: [number | null, number | null, number | null, number | null];
          }
        >;
      }
    >();

    // First ensure item metadata & per-branch numbers exist for all active rows
    for (const { row, scale, range } of rangedAll) {
      const qty = row.qtySold * scale;
      let entry = itemMap.get(row.itemCode);
      if (!entry) {
        entry = {
          itemCode: row.itemCode,
          description: row.description,
          department: row.department || 'UNKNOWN',
          totalQty: 0,
          weekQtys: [null, null, null, null],
          perBranchRaw: new Map(),
        };
        itemMap.set(row.itemCode, entry);
      }
      if (entry.department === 'UNKNOWN' && row.department !== 'UNKNOWN') {
        entry.department = row.department;
      }
      if (row.description.length > entry.description.length && entry.description.length < 10) {
        entry.description = row.description;
      }

      const bLabel = row.branchLabel || branchLabelLookup.get(row.branchId) || row.branchId;
      let bRec = entry.perBranchRaw.get(row.branchId);
      if (!bRec) {
        bRec = { qty: 0, label: bLabel, weekQtys: [null, null, null, null] };
        entry.perBranchRaw.set(row.branchId, bRec);
      }
      bRec.qty += qty;

      const effStart =
        range.startIso && orderedRange && range.startIso < orderedRange.from
          ? orderedRange.from
          : range.startIso;
      const effEnd =
        range.endIso && orderedRange && range.endIso > orderedRange.to
          ? orderedRange.to
          : range.endIso;

      accumulateRowToWeekSlots(
        bRec.weekQtys,
        qty,
        effStart,
        effEnd,
        row.month,
        row.dateRange
      );

      if (selectedBranch === 'all' || row.branchId === selectedBranch) {
        entry.totalQty += qty;
        accumulateRowToWeekSlots(
          entry.weekQtys,
          qty,
          effStart,
          effEnd,
          row.month,
          row.dateRange
        );
      }
    }

    const resultRows: MovementReportRow[] = [];
    for (const entry of itemMap.values()) {
      // In single-branch report mode, skip items that don't belong to that branch unless comparing
      if (selectedBranch !== 'all' && viewMode === 'report' && !entry.perBranchRaw.has(selectedBranch)) {
        continue;
      }

      const perBranch: Record<string, BranchItemMetrics> = {};
      for (const [bId, bRec] of entry.perBranchRaw.entries()) {
        const bDays = branchDaysMap.get(bId) ?? overallDays;
        const bDaily = bRec.qty / bDays;
        perBranch[bId] = {
          branchId: bId,
          branchLabel: bRec.label,
          totalQty: Number(bRec.qty.toFixed(2)),
          totalDays: bDays,
          dailyAvg: bDaily,
          weeklyAvg: bDaily * 7,
          monthlyAvg: bDaily * 30,
          weekQtys: bRec.weekQtys,
        };
      }

      const effectiveTotalQty =
        selectedBranch === 'all'
          ? entry.totalQty
          : entry.perBranchRaw.get(selectedBranch)?.qty ?? 0;
      const effectiveDays =
        selectedBranch === 'all'
          ? overallDays
          : branchDaysMap.get(selectedBranch) ?? overallDays;
      const dailyAvg = effectiveTotalQty / effectiveDays;
      const weeklyAvg = dailyAvg * 7;
      const monthlyAvg = dailyAvg * 30;

      resultRows.push({
        itemCode: entry.itemCode,
        description: entry.description,
        department: entry.department,
        weekQtys: entry.weekQtys,
        totalQty: Number(effectiveTotalQty.toFixed(2)),
        totalDays: effectiveDays,
        dailyAvg,
        weeklyAvg,
        monthlyAvg,
        tier: classifyMovementTier(weeklyAvg),
        perBranch,
      });
    }

    const activeBranchList = branches.filter((b) => activeBranchIds.has(b.id));

    return {
      reportRows: resultRows,
      weekHeaders: computedWeekHeaders,
      activeDaysWindow: overallDays,
      activeBranches: activeBranchList,
    };
  }, [rawRows, branches, selectedBranch, orderedRange, viewMode]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const r of reportRows) {
      if (r.department) set.add(r.department);
    }
    return ['ALL', ...Array.from(set).sort()];
  }, [reportRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = reportRows.filter((r) => {
      if (categoryFilter !== 'ALL' && r.department !== categoryFilter) return false;
      if (tierFilter !== 'ALL' && r.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        r.itemCode.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortField === 'description') {
        const cmp = a.description.localeCompare(b.description);
        return sortDir === 'desc' ? -cmp : cmp;
      }
      const diff = a[sortField] - b[sortField];
      return sortDir === 'desc' ? -diff : diff;
    });

    return list;
  }, [reportRows, search, categoryFilter, tierFilter, sortField, sortDir]);

  const tierStats = useMemo(() => {
    let fast = 0;
    let medium = 0;
    let slow = 0;
    let totalUnits = 0;
    for (const r of filteredRows) {
      totalUnits += r.totalQty;
      if (r.tier === 'FAST') fast++;
      else if (r.tier === 'MEDIUM') medium++;
      else slow++;
    }
    return { fast, medium, slow, totalUnits };
  }, [filteredRows]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filteredRows.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
    setPage(0);
  };

  const selectedBranchLabel =
    selectedBranch === 'all'
      ? 'ALL BRANCHES'
      : (branches.find((b) => b.id === selectedBranch)?.label ?? selectedBranch).toUpperCase();

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const header = [
      'Item Code',
      'Item Name',
      'Category',
      ...weekHeaders,
      `Period Total Qty (${activeDaysWindow}d)`,
      'Avg Daily Sales Qty',
      'Weekly Average Qty',
      'Monthly Average Qty',
      'Movement Tier',
    ];
    const rows = filteredRows.map((r) => [
      r.itemCode,
      r.description,
      r.department,
      r.weekQtys[0] !== null ? Number(r.weekQtys[0].toFixed(2)) : '',
      r.weekQtys[1] !== null ? Number(r.weekQtys[1].toFixed(2)) : '',
      r.weekQtys[2] !== null ? Number(r.weekQtys[2].toFixed(2)) : '',
      r.weekQtys[3] !== null ? Number(r.weekQtys[3].toFixed(2)) : '',
      Number(r.totalQty.toFixed(2)),
      Number(r.dailyAvg.toFixed(2)),
      Number(r.weeklyAvg.toFixed(2)),
      Number(r.monthlyAvg.toFixed(2)),
      TIER_META[r.tier].label,
    ]);
    const sheet = XLSX.utils.aoa_to_sheet([
      [`Daily, Weekly & Monthly Average Movement Report - ${selectedBranchLabel}`],
      orderedRange ? [`Date Range: ${orderedRange.from} to ${orderedRange.to}`] : ['Date Range: All Loaded Dates'],
      [],
      header,
      ...rows,
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, 'Branch Averages');

    // Sheet 2: Per-branch matrix
    const branchHeaders = activeBranches.flatMap((b) => [
      `${b.shortLabel} Total`,
      `${b.shortLabel} Daily Avg`,
      `${b.shortLabel} Weekly Avg`,
      `${b.shortLabel} Monthly Avg`,
    ]);
    const perBranchSheet = XLSX.utils.aoa_to_sheet([
      ['Item Code', 'Item Name', 'Category', ...branchHeaders],
      ...filteredRows.map((r) => [
        r.itemCode,
        r.description,
        r.department,
        ...activeBranches.flatMap((b) => {
          const m = r.perBranch[b.id];
          return m
            ? [
                Number(m.totalQty.toFixed(2)),
                Number(m.dailyAvg.toFixed(2)),
                Number(m.weeklyAvg.toFixed(2)),
                Number(m.monthlyAvg.toFixed(2)),
              ]
            : [0, 0, 0, 0];
        }),
      ]),
    ]);
    XLSX.utils.book_append_sheet(wb, perBranchSheet, 'Per Branch Breakdown');

    const slug = selectedBranch === 'all' ? 'all-branches' : selectedBranch;
    XLSX.writeFile(wb, `velox-branch-averages-${slug}.xlsx`);
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-lg overflow-hidden">
        <div className="p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Active Branch &amp; Window
          </div>
          <div className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-50 truncate">
            {selectedBranchLabel}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {activeDaysWindow} day{activeDaysWindow === 1 ? '' : 's'} baseline ·{' '}
            {formatNumber(filteredRows.length)} items
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Fast Moving (≥ 15/wk)
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-emerald-600 dark:text-emerald-400">
            {formatNumber(tierStats.fast)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            High-velocity replenishment items
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Medium Moving (5–14.9/wk)
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-amber-600 dark:text-amber-400">
            {formatNumber(tierStats.medium)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Steady weekly shelf movers
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Slow Moving (&lt; 5/wk)
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-slate-700 dark:text-slate-300">
            {formatNumber(tierStats.slow)}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Total {formatNumber(Math.round(tierStats.totalUnits))} units moved
          </div>
        </div>
      </div>

      {/* Main Movement Report Card */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Daily, Weekly &amp; Monthly Average Movement Report
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {selectedBranchLabel} · {formatNumber(filteredRows.length)} items · Click any item to expand per-branch Daily / Weekly / Monthly averages
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Average report view mode"
                className="inline-flex border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden text-xs bg-slate-50 dark:bg-slate-900"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('report')}
                  className={`px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                    viewMode === 'report'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Weekly &amp; Avg Report
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('compare')}
                  className={`px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                    viewMode === 'compare'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Compare Per Branch
                </button>
              </div>

              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md disabled:opacity-40 whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel
              </button>
            </div>
          </div>

          {/* Filters */}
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
                placeholder="Search item code, name..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 w-52"
              />
            </div>

            <div className="inline-flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedBranch}
                onChange={(e) => {
                  onSelectBranch(e.target.value as BranchId | 'all');
                  setPage(0);
                }}
                aria-label="Filter report branch"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              >
                <option value="all">All Branches ({activeBranches.length})</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              {detectedDatePresets.length > 0 && (
                <select
                  aria-label="Select movement date preset"
                  value={
                    orderedRange
                      ? detectedDatePresets.find(
                          (p) => p.from === orderedRange.from && p.to === orderedRange.to
                        )?.value ?? 'custom'
                      : ''
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) onDateRangeChange('', '');
                    else if (val !== 'custom') {
                      const found = detectedDatePresets.find((p) => p.value === val);
                      if (found) onDateRangeChange(found.from, found.to);
                    }
                    setPage(0);
                  }}
                  className="px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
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
                value={fromDate}
                onChange={(e) => {
                  onDateRangeChange(e.target.value, toDate);
                  setPage(0);
                }}
                aria-label="Average report from date"
                className="px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  onDateRangeChange(fromDate, e.target.value);
                  setPage(0);
                }}
                aria-label="Average report to date"
                className="px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              />
              {orderedRange && (
                <button
                  type="button"
                  onClick={() => {
                    onDateRangeChange('', '');
                    setPage(0);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-3 h-3" />
                  All
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(0);
                }}
                aria-label="Filter category"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 max-w-[165px]"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c === 'ALL' ? 'All Categories' : c}
                  </option>
                ))}
              </select>

              <select
                value={tierFilter}
                onChange={(e) => {
                  setTierFilter(e.target.value as MovementTier | 'ALL');
                  setPage(0);
                }}
                aria-label="Filter movement tier"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              >
                <option value="ALL">All Tiers</option>
                <option value="FAST">Fast Moving (≥15/wk)</option>
                <option value="MEDIUM">Medium Moving (≥5/wk)</option>
                <option value="SLOW">Slow Moving (&lt;5/wk)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          {viewMode === 'report' ? (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 w-7" />
                  <th className="py-2.5 px-2 text-left font-medium">Item Code</th>
                  <th className="py-2.5 px-3 text-left font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('description')}
                      className="hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Item Name
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-left font-medium hidden lg:table-cell">Category</th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    {weekHeaders[0]}
                  </th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    {weekHeaders[1]}
                  </th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    {weekHeaders[2]}
                  </th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    {weekHeaders[3]}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('totalQty')}
                      className="hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Total Qty ({activeDaysWindow}d)
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('dailyAvg')}
                      className="hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Daily Avg
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('weeklyAvg')}
                      className="hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Weekly Avg
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('monthlyAvg')}
                      className="hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Monthly Avg
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-left font-medium">Tier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {pageRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={13}
                      className="py-12 px-4 text-center text-slate-500 dark:text-slate-400"
                    >
                      No items found for the selected branch, date range, and movement filters.
                    </td>
                  </tr>
                ) : (
                  pageRows.map((row) => {
                    const expanded = expandedCode === row.itemCode;
                    const tierMeta = TIER_META[row.tier];
                    const branchMetrics = Object.values(row.perBranch).sort(
                      (a, b) => b.monthlyAvg - a.monthlyAvg
                    );
                    return (
                      <Fragment key={row.itemCode}>
                        <tr
                          onClick={() => setExpandedCode(expanded ? null : row.itemCode)}
                          className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-3 text-slate-400">
                            {expanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {row.itemCode}
                          </td>
                          <td className="py-2.5 px-3 max-w-[260px]">
                            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {row.description}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 hidden lg:table-cell whitespace-nowrap">
                            {row.department}
                          </td>
                          {[0, 1, 2, 3].map((idx) => (
                            <td
                              key={idx}
                              className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300"
                            >
                              {row.weekQtys[idx] !== null ? row.weekQtys[idx]!.toFixed(2) : '-'}
                            </td>
                          ))}
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                            {row.totalQty.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-600 dark:text-sky-400 font-medium">
                            {row.dailyAvg.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400 font-medium">
                            {row.weeklyAvg.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                            {row.monthlyAvg.toFixed(2)}
                          </td>
                          <td className={`py-2.5 px-3 text-[11px] font-medium whitespace-nowrap ${tierMeta.badgeClass}`}>
                            {tierMeta.label}
                          </td>
                        </tr>

                        {expanded && (
                          <tr className="bg-slate-50/80 dark:bg-slate-900/70">
                            <td colSpan={13} className="px-6 py-3">
                              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                                Per-Branch Daily, Weekly &amp; Monthly Averages · {row.description}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                {branchMetrics.map((m) => (
                                  <div
                                    key={m.branchId}
                                    className="px-3 py-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-col gap-1.5"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                        {m.branchLabel}
                                      </span>
                                      <span className="font-mono text-[11px] text-slate-400">
                                        {m.totalQty.toFixed(0)} qty / {m.totalDays}d
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800">
                                      <div>
                                        <div className="text-slate-400">Daily Avg</div>
                                        <div className="font-semibold text-sky-600 dark:text-sky-400">
                                          {m.dailyAvg.toFixed(2)}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-slate-400">Weekly Avg</div>
                                        <div className="font-semibold text-amber-600 dark:text-amber-400">
                                          {m.weeklyAvg.toFixed(2)}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-slate-400">Monthly Avg</div>
                                        <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                                          {m.monthlyAvg.toFixed(2)}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/70 text-slate-500 dark:text-slate-400">
                                      {(['W1', 'W2', 'W3', 'W4'] as const).map((lbl, idx) => (
                                        <div key={lbl}>
                                          <span className="text-slate-400">{lbl}: </span>
                                          <span className="text-slate-700 dark:text-slate-200">
                                            {m.weekQtys[idx] !== null ? m.weekQtys[idx]!.toFixed(1) : '-'}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            /* Compare Per Branch Matrix */
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 text-left font-medium">Item Code</th>
                  <th className="py-2.5 px-3 text-left font-medium">Item Name</th>
                  {activeBranches.map((b) => (
                    <th key={b.id} className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                      {b.label} (D / W / M)
                    </th>
                  ))}
                  <th className="py-2.5 px-3 text-right font-medium">Combined (D / W / M)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {pageRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeBranches.length + 3}
                      className="py-12 px-4 text-center text-slate-500 dark:text-slate-400"
                    >
                      No items match your filters.
                    </td>
                  </tr>
                ) : (
                  pageRows.map((row) => (
                    <tr
                      key={row.itemCode}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {row.itemCode}
                      </td>
                      <td className="py-2.5 px-3 max-w-[240px]">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {row.description}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">{row.department}</div>
                      </td>
                      {activeBranches.map((b) => {
                        const m = row.perBranch[b.id];
                        if (!m) {
                          return (
                            <td
                              key={b.id}
                              className="py-2.5 px-3 text-right font-mono text-slate-400 dark:text-slate-600 whitespace-nowrap"
                            >
                              —
                            </td>
                          );
                        }
                        return (
                          <td
                            key={b.id}
                            className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap"
                          >
                            <span className="text-sky-600 dark:text-sky-400">
                              {m.dailyAvg.toFixed(1)}
                            </span>
                            <span className="text-slate-400"> / </span>
                            <span className="text-amber-600 dark:text-amber-400">
                              {m.weeklyAvg.toFixed(1)}
                            </span>
                            <span className="text-slate-400"> / </span>
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              {m.monthlyAvg.toFixed(0)}
                            </span>
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                        <span className="text-sky-600 dark:text-sky-400">
                          {row.dailyAvg.toFixed(1)}
                        </span>
                        <span className="text-slate-400"> / </span>
                        <span className="text-amber-600 dark:text-amber-400">
                          {row.weeklyAvg.toFixed(1)}
                        </span>
                        <span className="text-slate-400"> / </span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {row.monthlyAvg.toFixed(0)}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono tabular-nums">
            Page {safePage + 1} of {totalPages} · Showing {pageRows.length} of{' '}
            {formatNumber(filteredRows.length)} items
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
