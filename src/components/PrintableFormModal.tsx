import { useEffect, useMemo, useState } from 'react';
import { Download, Printer, RotateCcw, Trash2, X } from 'lucide-react';
import {
  buildMergedSKUs,
  consolidateStockRowsByDateRange,
  type ConsolidatedStockItem,
} from '../lib/csvParser.ts';
import { exportPrintableFormJPEG, type PrintableFormRow } from '../lib/exportUtils.ts';
import type { BranchId, BranchMeta, RawStockRow } from '../lib/types.ts';
import type { ScreenerTimeframe } from './OverviewTab.tsx';

type FormPreset = 'meds_amount' | 'meds_qty' | 'groceries' | 'all_qty' | 'all_amount';

interface PrintableFormModalProps {
  open: boolean;
  onClose: () => void;
  rawRows: RawStockRow[];
  branches: BranchMeta[];
  initialBranch: BranchId | 'all';
  initialTimeframe: ScreenerTimeframe;
  initialFromDate?: string;
  initialToDate?: string;
}

const MONTH_SHORT = [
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

function parseDateParts(iso: string): { y: number; m: number; d: number } | null {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return {
    y: Number.parseInt(match[1], 10),
    m: Number.parseInt(match[2], 10),
    d: Number.parseInt(match[3], 10),
  };
}

function formatDateRangeHeader(fromIso: string, toIso: string): string {
  const f = parseDateParts(fromIso);
  const t = parseDateParts(toIso);
  if (!f || !t) return `${fromIso} – ${toIso}`;
  const fMon = MONTH_SHORT[f.m - 1] ?? '';
  const tMon = MONTH_SHORT[t.m - 1] ?? '';

  if (f.y === t.y && f.m === t.m) {
    if (f.d === t.d) return `${fMon} ${f.d}, ${f.y}`;
    return `${fMon} ${f.d}-${t.d}, ${f.y}`;
  }
  if (f.y === t.y) {
    return `${fMon} ${f.d} - ${tMon} ${t.d}, ${f.y}`;
  }
  return `${fMon} ${f.d}, ${f.y} - ${tMon} ${t.d}, ${t.y}`;
}

function getDefaultDates(tf: ScreenerTimeframe): { from: string; to: string } {
  if (tf === 'weekly') {
    return { from: '2026-12-14', to: '2026-12-21' };
  }
  if (tf === 'yearly') {
    return { from: '2026-01-01', to: '2026-12-31' };
  }
  return { from: '2026-08-01', to: '2026-08-31' };
}

function computeRangeDays(fromIso: string, toIso: string): number {
  const t1 = Date.parse(`${fromIso}T00:00:00`);
  const t2 = Date.parse(`${toIso}T00:00:00`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 7;
  const diff = Math.abs(Math.round((t2 - t1) / 86400000));
  if (diff === 7) return 7;
  return Math.max(1, diff + 1);
}

function isGroceryItem(department: string, subCategory: string): boolean {
  const dept = department.toUpperCase();
  const sub = subCategory.toUpperCase();
  return dept.includes('GROCER') || sub.includes('GROCER');
}

function consolidateFormItems(
  rawRows: RawStockRow[],
  formBranch: BranchId | 'all',
  orderedFrom: string,
  orderedTo: string,
  rangeDays: number
): ConsolidatedStockItem[] {
  const result = consolidateStockRowsByDateRange(rawRows, formBranch, orderedFrom, orderedTo, {
    allowUndatedCadenceFallback: true,
    rangeDaysOverride: rangeDays,
  });
  if (result.items.length > 0) return result.items;

  // Fallback projection when user picks a calendar window with no matching rows
  return buildMergedSKUs(rawRows, formBranch).map((sku) => ({
    itemCode: sku.itemCode,
    description: sku.description,
    department: sku.department,
    subCategory: sku.subCategory,
    qty: Math.max(1, Math.round(sku.dailyRunRateQty * rangeDays)),
    amount: sku.dailyRunRateSales * rangeDays,
    minRank: sku.rank,
    hasUploadedData: Boolean(sku.hasUploadedData),
  }));
}

export default function PrintableFormModal({
  open,
  onClose,
  rawRows,
  branches,
  initialBranch,
  initialTimeframe,
  initialFromDate,
  initialToDate,
}: PrintableFormModalProps) {
  const [formBranch, setFormBranch] = useState<BranchId | 'all'>(initialBranch);
  const [fromDate, setFromDate] = useState(
    () => initialFromDate || getDefaultDates(initialTimeframe).from
  );
  const [toDate, setToDate] = useState(
    () => initialToDate || getDefaultDates(initialTimeframe).to
  );
  const [preset, setPreset] = useState<FormPreset>('meds_amount');
  const [topLimit, setTopLimit] = useState<number>(65);
  const [excludedCodes, setExcludedCodes] = useState<string[]>([]);
  const [downloadingJpeg, setDownloadingJpeg] = useState(false);
  const [printStatus, setPrintStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormBranch(initialBranch);
    const defaults = getDefaultDates(initialTimeframe);
    setFromDate(initialFromDate || defaults.from);
    setToDate(initialToDate || defaults.to);
    setExcludedCodes([]);
    setPrintStatus(null);
  }, [open, initialBranch, initialTimeframe, initialFromDate, initialToDate]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        e.stopPropagation();
        try {
          window.focus();
          window.print();
        } catch {
          setPrintStatus(
            'Direct print was blocked in this preview frame. Click "Download JPEG (.jpg)" above and print that image file.'
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  const excludedSet = useMemo(() => new Set(excludedCodes), [excludedCodes]);

  const orderedFrom = fromDate <= toDate ? fromDate : toDate;
  const orderedTo = fromDate <= toDate ? toDate : fromDate;
  const rangeDays = computeRangeDays(orderedFrom, orderedTo);
  const dateRangeLabel = formatDateRangeHeader(orderedFrom, orderedTo);

  const cadencePrefix =
    rangeDays <= 10
      ? 'WEEKLY MOVING ITEM'
      : rangeDays <= 62
        ? 'MONTHLY MOVING ITEM'
        : 'YEARLY MOVING ITEM';

  const presetLabelMap: Record<FormPreset, string> = {
    meds_amount: 'Medicines&Medical By Amount',
    meds_qty: 'Medicines&Medical By Qty',
    groceries: 'Groceries',
    all_qty: 'All Categories By Qty',
    all_amount: 'All Categories By Amount',
  };

  const formTitle = `${cadencePrefix} - ${presetLabelMap[preset]}`;

  const branchLabel =
    formBranch === 'all'
      ? 'ALL BRANCHES'
      : (branches.find((b) => b.id === formBranch)?.label ?? formBranch).toUpperCase();

  const consolidatedItems = useMemo(
    () => consolidateFormItems(rawRows, formBranch, orderedFrom, orderedTo, rangeDays),
    [rawRows, formBranch, orderedFrom, orderedTo, rangeDays]
  );

  const formRows = useMemo<PrintableFormRow[]>(() => {
    const filtered = consolidatedItems.filter((item) => {
      if (excludedSet.has(item.itemCode)) return false;
      const grocery = isGroceryItem(item.department, item.subCategory);
      if (preset === 'groceries') return grocery;
      if (preset === 'meds_amount' || preset === 'meds_qty') return !grocery;
      return true;
    });

    const sortByAmount = preset === 'meds_amount' || preset === 'all_amount';
    const sorted = [...filtered].sort((a, b) => {
      if (sortByAmount) {
        if (b.amount !== a.amount) return b.amount - a.amount;
        if (b.qty !== a.qty) return b.qty - a.qty;
      } else {
        if (b.qty !== a.qty) return b.qty - a.qty;
        if (b.amount !== a.amount) return b.amount - a.amount;
      }
      return a.minRank - b.minRank;
    });

    const sliced = topLimit > 0 ? sorted.slice(0, topLimit) : sorted;

    return sliced.map((entry, idx) => ({
      barcode: entry.itemCode,
      description: entry.description.toUpperCase(),
      posSalesQty: entry.qty,
      department: entry.department || 'UNKNOWN',
      rankLabel: `Top ${idx + 1}`,
    }));
  }, [consolidatedItems, excludedSet, preset, topLimit]);

  if (!open) return null;

  const handleDeleteRow = (barcode: string) => {
    setExcludedCodes((prev) => (prev.includes(barcode) ? prev : [...prev, barcode]));
  };

  const handleRestoreAll = () => {
    setExcludedCodes([]);
  };

  const handleDownloadJPEG = async () => {
    setDownloadingJpeg(true);
    setPrintStatus(null);
    try {
      const pageCount = await exportPrintableFormJPEG({
        title: formTitle,
        branchLabel,
        dateRangeLabel,
        rows: formRows,
      });
      setPrintStatus(
        pageCount === 1
          ? 'Downloaded JPEG image (8.5 × 11 in Letter size, ready to print).'
          : `Downloaded ${pageCount} Letter-sized JPEG pages (65 items per page).`
      );
    } catch {
      setPrintStatus('Could not generate the JPEG image. Please try again.');
    } finally {
      setDownloadingJpeg(false);
    }
  };

  const handlePrint = () => {
    setPrintStatus(null);
    try {
      window.focus();
      window.print();
    } catch {
      setPrintStatus(
        'Direct print was blocked in this preview frame. Click "Download JPEG (.jpg)" and print the image file.'
      );
    }
  };

  return (
    <div
      className="print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="printable-form-modal-title"
    >

      <div className="print-modal-panel w-full max-w-5xl max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg shadow-2xl overflow-hidden">
        {/* Controls Header */}
        <div className="no-print px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900/70">
          <div>
            <h2
              id="printable-form-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Printable Moving Item Form
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click Print Form to print directly, or Download JPEG (.jpg) for a clean 8.5 × 11 in image
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloadingJpeg}
              onClick={handleDownloadJPEG}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingJpeg ? 'Generating JPEG...' : 'Download JPEG (.jpg)'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Form
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close printable form"
              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter Bar (hidden during printing) */}
        <div className="no-print px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-3 bg-white dark:bg-[#0F172A]">
          <div>
            <label
              htmlFor="print-from-date"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              From
            </label>
            <input
              id="print-from-date"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>

          <div>
            <label
              htmlFor="print-to-date"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              To
            </label>
            <input
              id="print-to-date"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>

          <div>
            <label
              htmlFor="print-branch"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              Branch
            </label>
            <select
              id="print-branch"
              value={formBranch}
              onChange={(e) => {
                setFormBranch(e.target.value);
                setExcludedCodes([]);
              }}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="print-preset"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              Form Type
            </label>
            <select
              id="print-preset"
              value={preset}
              onChange={(e) => setPreset(e.target.value as FormPreset)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            >
              <option value="meds_amount">Medicines &amp; Medical By Amount</option>
              <option value="meds_qty">Medicines &amp; Medical By Qty</option>
              <option value="groceries">Groceries</option>
              <option value="all_qty">All Categories By Qty</option>
              <option value="all_amount">All Categories By Amount</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="print-limit"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              Rows
            </label>
            <select
              id="print-limit"
              value={topLimit}
              onChange={(e) => setTopLimit(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            >
              <option value={65}>Top 65</option>
              <option value={50}>Top 50</option>
              <option value={100}>Top 100</option>
              <option value={0}>All ({consolidatedItems.length})</option>
            </select>
          </div>

          {excludedCodes.length > 0 && (
            <button
              type="button"
              onClick={handleRestoreAll}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-amber-500/40 text-amber-600 dark:text-amber-400 rounded-md hover:bg-amber-500/10"
            >
              <RotateCcw className="w-3 h-3" />
              Restore {excludedCodes.length} removed
            </button>
          )}

          <div className="ml-auto text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 pb-1.5">
            {rangeDays} day{rangeDays === 1 ? '' : 's'} · {formRows.length} rows ·{' '}
            {formRows.length <= 65
              ? 'Letter 8.5×11" (1 page)'
              : `Letter 8.5×11" (${Math.ceil(formRows.length / 65)} pages)`}
          </div>
        </div>

        {printStatus && (
          <div
            className={`no-print px-5 py-2 text-xs font-mono border-b ${
              printStatus.startsWith('Downloaded')
                ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                : 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30'
            }`}
          >
            {printStatus}
          </div>
        )}

        {/* Printable Paper Preview — Sized for Letter / Short Coupon Bond (8.5 x 11 in) */}
        <div className="print-scroll-body flex-1 overflow-auto p-4 sm:p-6 bg-slate-100 dark:bg-slate-950">
          <div id="printable-moving-form" className="mx-auto bg-white text-black shadow-sm max-w-[820px]">
            <table className="w-full border-collapse table-fixed text-[10px] leading-tight text-black bg-white">
              <colgroup>
                <col className="w-[13%]" />
                <col className="w-[28%]" />
                <col className="w-[9%]" />
                <col className="w-[11%]" />
                <col className="w-[10%]" />
                <col className="w-[15%]" />
                <col className="w-[14%]" />
                <col className="no-print w-8" />
              </colgroup>
              <thead>
                {/* Row 1: Title centered across the 7 form columns */}
                <tr className="bg-white text-black">
                  <td
                    colSpan={7}
                    className="print-title-cell text-center font-bold text-sm py-1 px-2 bg-white text-black"
                  >
                    {formTitle}
                  </td>
                  <td className="no-print bg-white" />
                </tr>

                {/* Row 2: Blue-gray metadata bar aligned directly to table columns */}
                <tr className="bg-[#B4C6E7] text-black font-bold text-[10px]">
                  <td className="print-meta-cell px-1.5 py-0.5 border-t border-b border-l border-black text-left uppercase whitespace-nowrap">
                    BRANCH:
                  </td>
                  <td
                    colSpan={3}
                    className="print-meta-cell px-1.5 py-0.5 border-t border-b border-black text-left uppercase truncate"
                  >
                    {branchLabel}
                  </td>
                  <td className="print-meta-cell px-1.5 py-0.5 border-t border-b border-black text-left uppercase whitespace-nowrap">
                    DATE RANGE
                  </td>
                  <td
                    colSpan={2}
                    className="print-meta-cell px-1.5 py-0.5 border-t border-b border-r border-black text-left whitespace-nowrap truncate"
                  >
                    {dateRangeLabel}
                  </td>
                  <td className="no-print bg-white" />
                </tr>

                {/* Row 3: Peach column headers */}
                <tr className="bg-[#F8CBAD] text-black font-bold text-center">
                  <th className="border border-black px-1.5 py-1.5 align-middle">
                    Barcode
                  </th>
                  <th className="border border-black px-1.5 py-1.5 align-middle">
                    Description
                  </th>
                  <th className="border border-black px-1 py-1.5 align-middle">
                    POS Sales
                    <br />
                    QTY
                  </th>
                  <th className="border border-black px-1 py-1.5 align-middle">
                    Actual Qty
                    <br />
                    Inventory
                  </th>
                  <th className="border border-black px-1 py-1.5 align-middle">
                    EXP. DATE
                  </th>
                  <th className="border border-black px-1.5 py-1.5 align-middle">
                    Department
                  </th>
                  <th className="border border-black px-1 py-1.5 align-middle">
                    Ranking of item from
                    <br />
                    {dateRangeLabel}
                  </th>
                  <th
                    className="no-print bg-slate-100 text-slate-500 font-normal text-[10px] text-center align-middle"
                    title="Remove item from printable form"
                  >
                    Del
                  </th>
                </tr>
              </thead>
              <tbody>
                {formRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-8 text-center text-xs text-slate-600 border border-black bg-white"
                    >
                      No matching items found for this branch and category filter.
                    </td>
                    <td className="no-print" />
                  </tr>
                ) : (
                  formRows.map((row) => (
                    <tr
                      key={`${row.barcode}-${row.rankLabel}`}
                      className="group bg-white text-black hover:bg-slate-50"
                    >
                      <td className="border border-black px-1.5 py-[2px] text-left tabular-nums truncate">
                        {row.barcode}
                      </td>
                      <td className="border border-black px-1.5 py-[2px] text-left truncate">
                        {row.description}
                      </td>
                      <td className="border border-black px-1 py-[2px] tabular-nums text-center">
                        {row.posSalesQty}
                      </td>
                      <td className="border border-black px-1 py-[2px] text-center" />
                      <td className="border border-black px-1 py-[2px] text-center" />
                      <td className="border border-black px-1.5 py-[2px] text-left truncate">
                        {row.department}
                      </td>
                      <td className="border border-black px-1.5 py-[2px] text-center whitespace-nowrap">
                        {row.rankLabel}
                      </td>
                      <td className="no-print px-1 py-[2px] text-center bg-white align-middle">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(row.barcode)}
                          title={`Remove ${row.description} from form`}
                          aria-label={`Remove ${row.description}`}
                          className="p-0.5 text-slate-400 hover:text-rose-600 rounded transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
