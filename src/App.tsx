import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  Download,
  History,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import OverviewTab, { type ScreenerTimeframe } from './components/OverviewTab.tsx';
import BranchAveragesTab from './components/BranchAveragesTab.tsx';
import LiveFeedTab from './components/LiveFeedTab.tsx';
import ForecastTab from './components/ForecastTab.tsx';
import PortfolioTab from './components/PortfolioTab.tsx';
import BotApiTab from './components/BotApiTab.tsx';
import ImportCsvModal, {
  formatIsoDateRangeLabel,
  type ImportCsvSubmitPayload,
} from './components/ImportCsvModal.tsx';
import ImportHistoryModal from './components/ImportHistoryModal.tsx';
import PrintableFormModal from './components/PrintableFormModal.tsx';
import { computePortfolioRisk } from './lib/analytics.ts';
import {
  buildMergedSKUs,
  collectAllBranches,
  computeBranchSummaries,
  detectPeriodDaysFromText,
  loadAllDefaultDatasets,
  parsePOSReportCSV,
  resolveBranchFromText,
} from './lib/csvParser.ts';
import { exportFullExcelWorkbook, exportSKUsToCSV } from './lib/exportUtils.ts';
import type {
  ActiveTab,
  AlertRule,
  BranchId,
  ForecastSummary,
  ImportHistoryEntry,
  LiveTickPoint,
  MergedSKU,
  MonthKey,
  PortfolioPosition,
  RawStockRow,
  TriggeredAlert,
  WebhookConfig,
} from './lib/types.ts';

const STORAGE_KEYS = {
  theme: 'velox_theme_v1',
  rules: 'velox_rules_v1',
  portfolio: 'velox_portfolio_v1',
  webhooks: 'velox_webhooks_v1',
  uploadedRows: 'velox_uploaded_rows_v1',
  importHistory: 'velox_import_history_v1',
  baselineCleared: 'velox_baseline_cleared_v1',
};

const DEFAULT_RULES: AlertRule[] = [
  {
    id: 'rule-surge',
    name: 'High Momentum Breakout',
    metric: 'momSalesPct',
    operator: 'gt',
    threshold: 45,
    enabled: true,
    createdAt: Date.now(),
  },
  {
    id: 'rule-drop',
    name: 'Sharp Live Tick Pullback',
    metric: 'liveDeltaPct',
    operator: 'lt',
    threshold: -1.8,
    enabled: true,
    createdAt: Date.now(),
  },
];

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota or restricted mode
  }
}

function makeTimeLabel(d: Date): string {
  return d.toLocaleTimeString('en-US', { hour12: false });
}

const NAV_TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'averages', label: 'Branch Averages' },
  { id: 'live', label: 'Live Feed' },
  { id: 'forecast', label: 'Forecasts' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'api', label: 'Bot API' },
];

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = readStorage<string>(STORAGE_KEYS.theme, 'dark');
    return saved !== 'light';
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedBranch, setSelectedBranch] = useState<BranchId | 'all'>('all');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [isLiveRunning, setIsLiveRunning] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [printFormOpen, setPrintFormOpen] = useState(false);
  const [screenerTimeframe, setScreenerTimeframe] = useState<ScreenerTimeframe>('monthly');
  const [screenerFromDate, setScreenerFromDate] = useState('');
  const [screenerToDate, setScreenerToDate] = useState('');

  const [baseRows, setBaseRows] = useState<RawStockRow[]>([]);
  const [uploadedRows, setUploadedRows] = useState<RawStockRow[]>(() =>
    readStorage<RawStockRow[]>(STORAGE_KEYS.uploadedRows, [])
  );
  const [importHistory, setImportHistory] = useState<ImportHistoryEntry[]>(() =>
    readStorage<ImportHistoryEntry[]>(STORAGE_KEYS.importHistory, [])
  );
  const [isBaselineCleared, setIsBaselineCleared] = useState<boolean>(() =>
    readStorage<boolean>(STORAGE_KEYS.baselineCleared, false)
  );
  const [loadingData, setLoadingData] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const [selectedSKUCode, setSelectedSKUCode] = useState<string>('');
  const [liveStream, setLiveStream] = useState<LiveTickPoint[]>([]);
  const [skuStream, setSkuStream] = useState<LiveTickPoint[]>([]);

  const [rules, setRules] = useState<AlertRule[]>(() =>
    readStorage<AlertRule[]>(STORAGE_KEYS.rules, DEFAULT_RULES)
  );
  const [alerts, setAlerts] = useState<TriggeredAlert[]>([]);
  const [positions, setPositions] = useState<PortfolioPosition[]>(() =>
    readStorage<PortfolioPosition[]>(STORAGE_KEYS.portfolio, [])
  );
  const [webhooks, setWebhooks] = useState<WebhookConfig[]>(() =>
    readStorage<WebhookConfig[]>(STORAGE_KEYS.webhooks, [])
  );
  const [shockPct, setShockPct] = useState(0);
  const [activeForecast, setActiveForecast] = useState<ForecastSummary | null>(null);

  const lastAlertRef = useRef<Record<string, number>>({});
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  // Sync Tailwind v4 class-based dark mode
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    writeStorage(STORAGE_KEYS.theme, isDark ? 'dark' : 'light');
  }, [isDark]);

  // Persist user state locally
  useEffect(() => writeStorage(STORAGE_KEYS.rules, rules), [rules]);
  useEffect(() => writeStorage(STORAGE_KEYS.portfolio, positions), [positions]);
  useEffect(() => writeStorage(STORAGE_KEYS.webhooks, webhooks), [webhooks]);
  useEffect(() => writeStorage(STORAGE_KEYS.uploadedRows, uploadedRows), [uploadedRows]);
  useEffect(() => writeStorage(STORAGE_KEYS.importHistory, importHistory), [importHistory]);
  useEffect(() => writeStorage(STORAGE_KEYS.baselineCleared, isBaselineCleared), [isBaselineCleared]);

  // Close export menu on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Load the 6 bundled pharmacy CSV datasets
  useEffect(() => {
    let cancelled = false;
    setLoadingData(true);
    loadAllDefaultDatasets()
      .then((rows) => {
        if (cancelled) return;
        setBaseRows(rows);
        setDataError(null);
      })
      .catch(() => {
        if (cancelled) return;
        setDataError('Could not load the bundled CSV datasets. Please refresh or upload a CSV file.');
      })
      .finally(() => {
        if (!cancelled) setLoadingData(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rawRows = useMemo(
    () => (isBaselineCleared ? uploadedRows : [...baseRows, ...uploadedRows]),
    [baseRows, uploadedRows, isBaselineCleared]
  );

  const allBranches = useMemo(
    () => collectAllBranches(rawRows),
    [rawRows]
  );

  const branchSummaries = useMemo(
    () => computeBranchSummaries(rawRows, allBranches),
    [rawRows, allBranches]
  );

  const scopedRawRows = useMemo(
    () => (selectedBranch === 'all' ? rawRows : rawRows.filter((r) => r.branchId === selectedBranch)),
    [rawRows, selectedBranch]
  );

  const availableTimeframes = useMemo<ScreenerTimeframe[]>(() => {
    const list: ScreenerTimeframe[] = [];
    if (scopedRawRows.some((r) => r.month === 'weekly')) list.push('weekly');
    if (
      scopedRawRows.some(
        (r) => r.month === '2026-07' || r.month === '2026-08' || r.month === 'monthly'
      )
    ) {
      list.push('monthly');
    }
    if (scopedRawRows.some((r) => r.month === 'yearly')) list.push('yearly');
    return list;
  }, [scopedRawRows]);

  useEffect(() => {
    if (availableTimeframes.length > 0 && !availableTimeframes.includes(screenerTimeframe)) {
      setScreenerTimeframe(availableTimeframes[0]);
    }
  }, [availableTimeframes, screenerTimeframe]);

  const activeUploadedDateRange = useMemo(() => {
    const matchesTimeframe = (m: MonthKey) => {
      if (screenerTimeframe === 'weekly') return m === 'weekly';
      if (screenerTimeframe === 'yearly') return m === 'yearly';
      return m === 'monthly' || m === '2026-07' || m === '2026-08';
    };
    let minStart: string | undefined;
    let maxEnd: string | undefined;
    let latestLabel: string | undefined;

    for (const r of scopedRawRows) {
      if (!r.isUploaded || !matchesTimeframe(r.month)) continue;
      if (r.dateRange) latestLabel = r.dateRange;
      const start =
        r.startIso ?? (r.dateRange ? detectPeriodDaysFromText(r.dateRange)?.startIso : undefined);
      const end =
        r.endIso ?? (r.dateRange ? detectPeriodDaysFromText(r.dateRange)?.endIso : undefined);
      if (start && (!minStart || start < minStart)) minStart = start;
      if (end && (!maxEnd || end > maxEnd)) maxEnd = end;
    }

    if (!latestLabel && !minStart) return null;
    return {
      label:
        latestLabel ||
        (minStart && maxEnd ? formatIsoDateRangeLabel(minStart, maxEnd) : 'Uploaded Reports'),
      startIso: minStart,
      endIso: maxEnd,
    };
  }, [scopedRawRows, screenerTimeframe]);

  const branchMergedSKUs = useMemo(
    () => buildMergedSKUs(rawRows, selectedBranch),
    [rawRows, selectedBranch]
  );

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const s of branchMergedSKUs) {
      if (s.department) set.add(s.department);
    }
    return ['ALL', ...Array.from(set).sort()];
  }, [branchMergedSKUs]);

  const filteredSKUs = useMemo(() => {
    if (selectedDept === 'ALL') return branchMergedSKUs;
    return branchMergedSKUs.filter((s) => s.department === selectedDept);
  }, [branchMergedSKUs, selectedDept]);

  const skuLookup = useMemo(() => {
    const map = new Map<string, MergedSKU>();
    for (const s of branchMergedSKUs) map.set(s.itemCode, s);
    return map;
  }, [branchMergedSKUs]);

  // Seed default selected SKU & initial portfolio from top real SKUs once data loads
  useEffect(() => {
    if (branchMergedSKUs.length === 0) return;
    if (!selectedSKUCode || !skuLookup.has(selectedSKUCode)) {
      setSelectedSKUCode(branchMergedSKUs[0].itemCode);
    }
    if (positions.length === 0) {
      const seeded = branchMergedSKUs.slice(0, 5).map((s) => ({
        id: `pos-${s.itemCode}`,
        itemCode: s.itemCode,
        description: s.description,
        department: s.department,
        unitsAllocated: Math.max(25, Math.round(s.dailyRunRateQty * 7)),
        entryUnitPrice: Number(s.avgUnitPrice.toFixed(2)),
        addedAt: Date.now(),
      }));
      setPositions(seeded);
    }
  }, [branchMergedSKUs, selectedSKUCode, skuLookup, positions.length]);

  const portfolioRisk = useMemo(
    () => computePortfolioRisk(positions, skuLookup, shockPct),
    [positions, skuLookup, shockPct]
  );

  // Seed initial rolling 24-second buffer when filtered dataset changes
  useEffect(() => {
    if (filteredSKUs.length === 0) {
      setLiveStream([]);
      setSkuStream([]);
      return;
    }
    const baseDaily = filteredSKUs.reduce((s, i) => s + i.dailyRunRateSales, 0);
    const activeSku = skuLookup.get(selectedSKUCode) ?? filteredSKUs[0];
    const basePrice = activeSku?.avgUnitPrice ?? 10;
    const baseUnitsHr = (activeSku?.dailyRunRateQty ?? 1) / 24;
    const now = Date.now();

    const initialGlobal: LiveTickPoint[] = [];
    const initialSku: LiveTickPoint[] = [];
    let driftG = 0;
    let driftS = 0;

    for (let i = 23; i >= 0; i--) {
      const ts = now - i * 1000;
      const t = makeTimeLabel(new Date(ts));
      driftG = Math.max(-0.04, Math.min(0.04, driftG + (Math.random() - 0.49) * 0.012));
      driftS = Math.max(-0.045, Math.min(0.045, driftS + (Math.random() - 0.49) * 0.014));

      initialGlobal.push({
        time: t,
        timestamp: ts,
        velocityIndex: Number((100 * (1 + driftG)).toFixed(2)),
        projectedDailySales: Number((baseDaily * (1 + driftG)).toFixed(2)),
        unitsPerMin: Number(((baseDaily / Math.max(basePrice, 1)) / 24 * (1 + driftG)).toFixed(2)),
        deltaPct: Number((driftG * 100).toFixed(2)),
        price: Number((basePrice * (1 + driftG)).toFixed(2)),
      });

      initialSku.push({
        time: t,
        timestamp: ts,
        velocityIndex: Number((100 * (1 + driftS)).toFixed(2)),
        projectedDailySales: Number((baseDaily * (1 + driftS)).toFixed(2)),
        unitsPerMin: Number((baseUnitsHr * (1 + driftS)).toFixed(2)),
        deltaPct: Number((driftS * 100).toFixed(2)),
        price: Number((basePrice * (1 + driftS)).toFixed(2)),
      });
    }

    setLiveStream(initialGlobal);
    setSkuStream(initialSku);
  }, [filteredSKUs, selectedSKUCode, skuLookup]);

  // 1-second real-time stream tick engine + rule evaluator
  useEffect(() => {
    if (!isLiveRunning || filteredSKUs.length === 0) return;

    const timer = setInterval(() => {
      const now = Date.now();
      const time = makeTimeLabel(new Date(now));
      const baseDaily = filteredSKUs.reduce((s, i) => s + i.dailyRunRateSales, 0);
      const activeSku = skuLookup.get(selectedSKUCode) ?? filteredSKUs[0];
      const basePrice = activeSku?.avgUnitPrice ?? 10;
      const baseUnitsHr = (activeSku?.dailyRunRateQty ?? 1) / 24;
      const skuVolScale = Math.min(0.025, Math.max(0.005, (activeSku?.volatility ?? 0.2) * 0.022));

      let nextSkuDelta = 0;

      setLiveStream((prev) => {
        const lastDelta = (prev[prev.length - 1]?.deltaPct ?? 0) / 100;
        const step = (Math.random() - 0.5) * 0.011 - lastDelta * 0.08;
        const delta = Math.max(-0.06, Math.min(0.06, lastDelta + step));
        const next: LiveTickPoint = {
          time,
          timestamp: now,
          velocityIndex: Number((100 * (1 + delta)).toFixed(2)),
          projectedDailySales: Number((baseDaily * (1 + delta)).toFixed(2)),
          unitsPerMin: Number(((baseDaily / Math.max(basePrice, 1)) / 24 * (1 + delta)).toFixed(2)),
          deltaPct: Number((delta * 100).toFixed(2)),
          price: Number((basePrice * (1 + delta)).toFixed(2)),
        };
        return [...prev.slice(-39), next];
      });

      setSkuStream((prev) => {
        const lastDelta = (prev[prev.length - 1]?.deltaPct ?? 0) / 100;
        const step = (Math.random() - 0.5) * skuVolScale - lastDelta * 0.06;
        const delta = Math.max(-0.08, Math.min(0.08, lastDelta + step));
        nextSkuDelta = delta * 100;
        const next: LiveTickPoint = {
          time,
          timestamp: now,
          velocityIndex: Number((100 * (1 + delta)).toFixed(2)),
          projectedDailySales: Number((baseDaily * (1 + delta)).toFixed(2)),
          unitsPerMin: Number((baseUnitsHr * (1 + delta)).toFixed(2)),
          deltaPct: Number(nextSkuDelta.toFixed(2)),
          price: Number((basePrice * (1 + delta)).toFixed(2)),
        };
        return [...prev.slice(-39), next];
      });

      // Evaluate active alert rules with 20s per-rule cooldown so feed stays crisp
      if (activeSku && rules.length > 0) {
        const newAlerts: TriggeredAlert[] = [];
        for (const r of rules) {
          if (!r.enabled) continue;
          if (r.targetCode && r.targetCode !== activeSku.itemCode) continue;
          const lastFired = lastAlertRef.current[r.id] ?? 0;
          if (now - lastFired < 20000) continue;

          let candidate = activeSku;
          let value = 0;

          if (r.metric === 'liveDeltaPct') {
            value = nextSkuDelta;
          } else {
            const skuMetric = r.metric;
            // Pick highest-value matching SKU on dataset metrics for realistic monitoring
            const match = filteredSKUs.find((s) => {
              if (r.targetCode && s.itemCode !== r.targetCode) return false;
              const v = s[skuMetric];
              return r.operator === 'gt' ? v > r.threshold : v < r.threshold;
            });
            if (!match) continue;
            candidate = match;
            value = match[skuMetric];
          }

          const breached = r.operator === 'gt' ? value > r.threshold : value < r.threshold;
          if (breached) {
            lastAlertRef.current[r.id] = now;
            newAlerts.push({
              id: `al-${now}-${r.id}`,
              ruleId: r.id,
              ruleName: r.name,
              itemCode: candidate.itemCode,
              description: candidate.description,
              metric: r.metric,
              value,
              threshold: r.threshold,
              severity:
                r.metric === 'liveDeltaPct'
                  ? 'critical'
                  : r.operator === 'lt'
                    ? 'warning'
                    : 'info',
              timestamp: now,
              acknowledged: false,
            });
          }
        }
        if (newAlerts.length > 0) {
          setAlerts((prev) => [...newAlerts, ...prev].slice(0, 60));
        }
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [isLiveRunning, filteredSKUs, selectedSKUCode, skuLookup, rules]);

  const handleImportFiles = async ({
    files,
    branchSelection,
    customBranchName,
    periodMode,
    fromDate,
    toDate,
  }: ImportCsvSubmitPayload) => {
    let targetBranchId: BranchId | 'auto' = 'auto';
    let targetBranchLabel: string | undefined;

    if (branchSelection === '__new__') {
      const resolved = resolveBranchFromText(customBranchName);
      targetBranchId = resolved?.id ?? `branch-${Date.now()}`;
      targetBranchLabel = customBranchName;
    } else if (branchSelection !== 'auto') {
      targetBranchId = branchSelection;
      targetBranchLabel = allBranches.find((b) => b.id === branchSelection)?.label;
    }

    let monthArg: MonthKey | 'auto' = 'auto';
    let customPeriodDays: number | undefined;
    let customDateRangeLabel: string | undefined;
    let customStartIso: string | undefined;
    let customEndIso: string | undefined;

    if (periodMode === 'custom_range' && fromDate && toDate) {
      const orderedFrom = fromDate <= toDate ? fromDate : toDate;
      const orderedTo = fromDate <= toDate ? toDate : fromDate;
      const t1 = Date.parse(`${orderedFrom}T00:00:00`);
      const t2 = Date.parse(`${orderedTo}T00:00:00`);
      const diff = Number.isFinite(t1) && Number.isFinite(t2) ? Math.abs(Math.round((t2 - t1) / 86400000)) : 29;
      customPeriodDays = diff === 7 ? 7 : Math.max(1, diff + 1);
      monthArg =
        customPeriodDays <= 10 ? 'weekly' : customPeriodDays >= 300 ? 'yearly' : 'monthly';
      customDateRangeLabel = formatIsoDateRangeLabel(orderedFrom, orderedTo);
      customStartIso = orderedFrom;
      customEndIso = orderedTo;
    } else if (periodMode === 'weekly' || periodMode === 'monthly' || periodMode === 'yearly') {
      monthArg = periodMode;
      customPeriodDays = periodMode === 'weekly' ? 7 : periodMode === 'yearly' ? 365 : 30;
    }

    const imported: RawStockRow[] = [];
    const newHistoryEntries: ImportHistoryEntry[] = [];
    const branchIdsTouched = new Set<string>();
    const branchLabelsTouched = new Set<string>();
    const dateRangesTouched = new Set<string>();
    let sawWeekly = false;
    let sawMonthly = false;
    let sawYearly = false;

    for (const file of files) {
      const text = await file.text();
      const batchId = `imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const parsed = parsePOSReportCSV(text, targetBranchId, monthArg, {
        fileName: file.name,
        isUploaded: true,
        customBranchLabel: targetBranchLabel,
        periodDays: customPeriodDays,
        customDateRangeLabel,
        startIso: customStartIso,
        endIso: customEndIso,
      });

      const batchRows = parsed.rows.map((r) => ({ ...r, importBatchId: batchId }));
      const fileRangeLabel =
        customDateRangeLabel || parsed.detectedDateRange || parsed.periodLabel;
      if (fileRangeLabel) dateRangesTouched.add(fileRangeLabel);

      const fileBranchIds = new Set<string>();
      const fileBranchLabels = new Set<string>();
      let fileQty = 0;
      let fileSales = 0;
      let fileWeekly = false;
      let fileYearly = false;

      for (const r of batchRows) {
        imported.push(r);
        branchIdsTouched.add(r.branchId);
        branchLabelsTouched.add(r.branchLabel || r.branchId);
        fileBranchIds.add(r.branchId);
        fileBranchLabels.add(r.branchLabel || r.branchId);
        fileQty += r.qtySold;
        fileSales += r.grossSales;
        if (r.month === 'weekly') {
          sawWeekly = true;
          fileWeekly = true;
        } else if (r.month === 'yearly') {
          sawYearly = true;
          fileYearly = true;
        } else {
          sawMonthly = true;
        }
      }

      if (batchRows.length > 0) {
        const singleBranchId =
          fileBranchIds.size === 1 ? Array.from(fileBranchIds)[0] : 'all';
        const branchDisplay =
          fileBranchLabels.size > 0
            ? Array.from(fileBranchLabels).join(', ')
            : targetBranchLabel || 'Auto Branch';
        newHistoryEntries.push({
          id: batchId,
          fileName: file.name,
          importedAt: Date.now(),
          branchId: singleBranchId,
          branchLabel: branchDisplay,
          dateRange: fileRangeLabel || 'Uploaded Report',
          startIso: customStartIso ?? parsed.detectedStartIso,
          endIso: customEndIso ?? parsed.detectedEndIso,
          periodKind: fileWeekly ? 'weekly' : fileYearly ? 'yearly' : 'monthly',
          skuCount: batchRows.length,
          totalQty: Number.isInteger(fileQty) ? fileQty : Number(fileQty.toFixed(2)),
          totalSales: Number(fileSales.toFixed(2)),
          status: 'active',
        });
      }
    }

    if (imported.length === 0) {
      throw new Error('No valid SKU rows were found in the selected CSV file(s).');
    }

    setUploadedRows((prev) => [...prev, ...imported]);
    setImportHistory((prev) => [...newHistoryEntries, ...prev]);
    setSelectedDept('ALL');
    setScreenerFromDate('');
    setScreenerToDate('');
    setActiveTab('overview');

    if (sawWeekly) setScreenerTimeframe('weekly');
    else if (sawYearly) setScreenerTimeframe('yearly');
    else if (sawMonthly) setScreenerTimeframe('monthly');

    const touchedList = Array.from(branchIdsTouched);
    if (touchedList.length === 1) {
      setSelectedBranch(touchedList[0]);
    } else if (touchedList.length > 1) {
      setSelectedBranch('all');
    }

    const branchText = Array.from(branchLabelsTouched).join(', ');
    const rangeText = Array.from(dateRangesTouched).join(', ');
    setUploadNotice(
      `Added ${imported.length} fast-moving SKU rows to ${branchText}${rangeText ? ` (${rangeText})` : ''} and updated the Fast-Moving SKU Screener.`
    );
    setTimeout(() => setUploadNotice(null), 6500);
  };

  const handleClearAll = () => {
    setUploadedRows([]);
    setImportHistory((prev) =>
      prev.map((e) => (e.status === 'active' ? { ...e, status: 'cleared' } : e))
    );
    setIsBaselineCleared(true);
    setAlerts([]);
    setSelectedSKUCode('');
    setSelectedDept('ALL');
    setSelectedBranch('all');
    setScreenerFromDate('');
    setScreenerToDate('');
    try {
      localStorage.removeItem(STORAGE_KEYS.uploadedRows);
    } catch {
      // Ignore storage errors
    }
    setUploadNotice('Cleared list and zeroed out all current totals.');
    setTimeout(() => setUploadNotice(null), 4500);
  };

  const handleUnloadHistoryEntry = (batchId: string) => {
    setUploadedRows((prev) => prev.filter((r) => r.importBatchId !== batchId));
    setImportHistory((prev) =>
      prev.map((e) => (e.id === batchId ? { ...e, status: 'cleared' } : e))
    );
    setSelectedBranch('all');
    setUploadNotice('Removed imported file items from the Screener.');
    setTimeout(() => setUploadNotice(null), 4500);
  };

  const handleDeleteHistoryEntry = (batchId: string) => {
    setUploadedRows((prev) => prev.filter((r) => r.importBatchId !== batchId));
    setImportHistory((prev) => prev.filter((e) => e.id !== batchId));
  };

  const handleClearHistoryLog = () => {
    setImportHistory([]);
  };

  const applyHistoryScope = (entry: ImportHistoryEntry) => {
    setSelectedBranch(entry.branchId === 'all' ? 'all' : entry.branchId);
    setSelectedDept('ALL');
    setScreenerTimeframe(entry.periodKind);
    setScreenerFromDate(entry.startIso ?? '');
    setScreenerToDate(entry.endIso ?? '');
  };

  const handleFilterByHistoryEntry = (entry: ImportHistoryEntry) => {
    applyHistoryScope(entry);
    setActiveTab('overview');
    setHistoryOpen(false);
  };

  const handlePrintFromHistoryEntry = (entry: ImportHistoryEntry) => {
    applyHistoryScope(entry);
    setHistoryOpen(false);
    setPrintFormOpen(true);
  };

  const handleRestoreBaseline = () => {
    setIsBaselineCleared(false);
    setSelectedDept('ALL');
    setUploadNotice('Restored baseline July–August pharmacy reports.');
    setTimeout(() => setUploadNotice(null), 4500);
  };

  const handleExportCSV = useCallback(() => {
    const branchLabel = selectedBranch === 'all' ? 'all-branches' : selectedBranch;
    exportSKUsToCSV(filteredSKUs, `velox-${branchLabel}-report.csv`);
    setExportOpen(false);
  }, [filteredSKUs, selectedBranch]);

  const handleExportExcel = useCallback(() => {
    const label =
      selectedBranch === 'all'
        ? 'All Branches'
        : allBranches.find((b) => b.id === selectedBranch)?.label ?? selectedBranch;
    exportFullExcelWorkbook({
      skus: filteredSKUs,
      branches: branchSummaries,
      alerts,
      portfolio: portfolioRisk,
      activeForecast,
      branchLabel: label,
    });
    setExportOpen(false);
  }, [filteredSKUs, branchSummaries, alerts, portfolioRisk, activeForecast, selectedBranch, allBranches]);

  const handleAddPortfolioPosition = (sku: MergedSKU, units: number) => {
    setPositions((prev) => {
      const existing = prev.find((p) => p.itemCode === sku.itemCode);
      if (existing) {
        return prev.map((p) =>
          p.itemCode === sku.itemCode
            ? { ...p, unitsAllocated: p.unitsAllocated + units }
            : p
        );
      }
      return [
        {
          id: `pos-${sku.itemCode}-${Date.now()}`,
          itemCode: sku.itemCode,
          description: sku.description,
          department: sku.department,
          unitsAllocated: units,
          entryUnitPrice: Number(sku.avgUnitPrice.toFixed(2)),
          addedAt: Date.now(),
        },
        ...prev,
      ];
    });
  };

  const unreadAlerts = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="print-app-root min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      {/* Top Bar Contract: 3 zones, single-line, whitespace-nowrap */}
      <header className="no-print sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur">
        <div className="max-w-[1440px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            <Activity className="w-5 h-5 text-sky-500 shrink-0" />
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Velox
            </span>
          </div>

          <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  {tab.label}
                  {tab.id === 'live' && unreadAlerts > 0 ? (
                    <span className="ml-1.5 font-mono text-[11px] text-amber-500">
                      {unreadAlerts}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          <div className="relative shrink-0" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => setExportOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Export Report
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {exportOpen && (
              <div className="absolute right-0 mt-1.5 w-48 border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] rounded-md shadow-lg py-1 z-40">
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Excel Workbook (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Filtered SKUs (.csv)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    setPrintFormOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-t border-slate-200 dark:border-slate-800"
                >
                  Printable Moving Form
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Workspace Control Toolbar */}
      <div className="no-print border-b border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-[#0F172A]/60">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedBranch}
              onChange={(e) => {
                setSelectedBranch(e.target.value as BranchId | 'all');
                setSelectedDept('ALL');
              }}
              aria-label="Select branch"
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Branches ({allBranches.length} Branches)</option>
              {allBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>

            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              aria-label="Filter department"
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 max-w-[190px]"
            >
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d === 'ALL' ? 'All Departments' : d}
                </option>
              ))}
            </select>

            <span className="hidden lg:inline text-xs font-mono text-slate-400 dark:text-slate-500">
              {isBaselineCleared
                ? uploadedRows.length > 0
                  ? activeUploadedDateRange?.label || 'Uploaded Reports'
                  : 'List Cleared'
                : `Jul – Aug 2026${uploadedRows.length > 0 ? ' + Uploads' : ''}`}{' '}
              · {filteredSKUs.length} SKUs
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              title="View history of imported CSV files"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5" />
              Import History{importHistory.length > 0 ? ` (${importHistory.length})` : ''}
            </button>

            <button
              type="button"
              disabled={rawRows.length === 0}
              onClick={handleClearAll}
              title={
                rawRows.length > 0
                  ? 'Empty list and zero out all current totals'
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
                onClick={handleRestoreBaseline}
                title="Restore baseline July–August pharmacy datasets"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Sample
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsLiveRunning((r) => !r)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-md whitespace-nowrap ${
                isLiveRunning
                  ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isLiveRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isLiveRunning ? 'Live 1s' : 'Paused'}
            </button>

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label="Toggle dark mode"
              className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="no-print flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {uploadNotice && (
          <div className="mb-4 px-4 py-2.5 text-xs font-mono border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 rounded-md">
            {uploadNotice}
          </div>
        )}

        {loadingData ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse"
                />
              ))}
            </div>
            <div className="h-[300px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse" />
          </div>
        ) : dataError ? (
          <div className="p-8 border border-rose-500/30 bg-rose-500/5 rounded-lg text-center text-sm text-rose-600 dark:text-rose-400">
            {dataError}
          </div>
        ) : activeTab === 'overview' ? (
          <OverviewTab
            skus={filteredSKUs}
            rawRows={rawRows}
            selectedBranch={selectedBranch}
            allFilteredCount={filteredSKUs.length}
            branches={branchSummaries}
            liveStream={liveStream}
            isLiveRunning={isLiveRunning}
            isDark={isDark}
            timeframe={screenerTimeframe}
            availableTimeframes={availableTimeframes}
            screenerFromDate={screenerFromDate}
            screenerToDate={screenerToDate}
            uploadedRowCount={uploadedRows.length}
            totalRowCount={rawRows.length}
            isBaselineCleared={isBaselineCleared}
            onTimeframeChange={setScreenerTimeframe}
            onScreenerDateRangeChange={(from, to) => {
              setScreenerFromDate(from);
              setScreenerToDate(to);
            }}
            onClearAll={handleClearAll}
            onRestoreBaseline={handleRestoreBaseline}
            onOpenImportCsv={() => setImportOpen(true)}
            onSelectForecastSKU={(code) => {
              setSelectedSKUCode(code);
              setActiveTab('forecast');
            }}
            onSelectLiveSKU={(code) => {
              setSelectedSKUCode(code);
              setActiveTab('live');
            }}
            onQuickAddPortfolio={(sku) => {
              handleAddPortfolioPosition(sku, Math.max(20, Math.round(sku.dailyRunRateQty * 7)));
              setActiveTab('portfolio');
            }}
            onExportCSV={handleExportCSV}
            onExportExcel={handleExportExcel}
            onOpenPrintableForm={() => setPrintFormOpen(true)}
          />
        ) : activeTab === 'averages' ? (
          <BranchAveragesTab
            rawRows={rawRows}
            branches={allBranches}
            selectedBranch={selectedBranch}
            onSelectBranch={(b) => {
              setSelectedBranch(b);
              setSelectedDept('ALL');
            }}
            fromDate={screenerFromDate}
            toDate={screenerToDate}
            onDateRangeChange={(f, t) => {
              setScreenerFromDate(f);
              setScreenerToDate(t);
            }}
          />
        ) : activeTab === 'live' ? (
          <LiveFeedTab
            skus={filteredSKUs}
            selectedSKUCode={selectedSKUCode}
            onSelectSKUCode={setSelectedSKUCode}
            skuStream={skuStream}
            isLiveRunning={isLiveRunning}
            onToggleLive={() => setIsLiveRunning((r) => !r)}
            rules={rules}
            onAddRule={(rule) =>
              setRules((prev) => [
                { ...rule, id: `rule-${Date.now()}`, createdAt: Date.now() },
                ...prev,
              ])
            }
            onToggleRule={(id) =>
              setRules((prev) => prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)))
            }
            onDeleteRule={(id) => setRules((prev) => prev.filter((r) => r.id !== id))}
            alerts={alerts}
            onAcknowledgeAlert={(id) =>
              setAlerts((prev) =>
                prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a))
              )
            }
            onClearAlerts={() => setAlerts([])}
            isDark={isDark}
          />
        ) : activeTab === 'forecast' ? (
          <ForecastTab
            skus={filteredSKUs}
            selectedSKUCode={selectedSKUCode}
            onSelectSKUCode={setSelectedSKUCode}
            onForecastChange={setActiveForecast}
            isDark={isDark}
          />
        ) : activeTab === 'portfolio' ? (
          <PortfolioTab
            skus={filteredSKUs}
            positions={positions}
            risk={portfolioRisk}
            shockPct={shockPct}
            onShockChange={setShockPct}
            onAddPosition={handleAddPortfolioPosition}
            onUpdateUnits={(id, units) =>
              setPositions((prev) =>
                prev.map((p) => (p.id === id ? { ...p, unitsAllocated: units } : p))
              )
            }
            onRemovePosition={(id) =>
              setPositions((prev) => prev.filter((p) => p.id !== id))
            }
            isDark={isDark}
          />
        ) : (
          <BotApiTab
            webhooks={webhooks}
            onAddWebhook={(name, url) =>
              setWebhooks((prev) => [
                { id: `wh-${Date.now()}`, name, url, enabled: true, sendOnAlert: true },
                ...prev,
              ])
            }
            onDeleteWebhook={(id) => setWebhooks((prev) => prev.filter((w) => w.id !== id))}
            onUpdateWebhookStatus={(id, status, message) =>
              setWebhooks((prev) =>
                prev.map((w) =>
                  w.id === id
                    ? { ...w, lastStatus: status, lastMessage: message, lastSentAt: Date.now() }
                    : w
                )
              )
            }
          />
        )}
      </main>

      <ImportCsvModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        branches={allBranches}
        totalRowCount={rawRows.length}
        historyCount={importHistory.length}
        onOpenHistory={() => setHistoryOpen(true)}
        onImportFiles={handleImportFiles}
        onClearAll={handleClearAll}
      />

      <ImportHistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        entries={importHistory}
        onFilterInScreener={handleFilterByHistoryEntry}
        onPrintFromEntry={handlePrintFromHistoryEntry}
        onUnloadEntry={handleUnloadHistoryEntry}
        onDeleteEntry={handleDeleteHistoryEntry}
        onClearHistoryLog={handleClearHistoryLog}
        onOpenImportCsv={() => setImportOpen(true)}
      />

      <PrintableFormModal
        open={printFormOpen}
        onClose={() => setPrintFormOpen(false)}
        rawRows={rawRows}
        branches={allBranches}
        initialBranch={selectedBranch}
        initialTimeframe={screenerTimeframe}
        initialFromDate={screenerFromDate || screenerToDate || activeUploadedDateRange?.startIso}
        initialToDate={screenerToDate || screenerFromDate || activeUploadedDateRange?.endIso}
      />
    </div>
  );
}
