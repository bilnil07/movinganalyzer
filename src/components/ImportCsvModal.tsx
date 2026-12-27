import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Calendar, CheckCircle2, History, Trash2, Upload, X } from 'lucide-react';
import { parsePOSReportCSV } from '../lib/csvParser.ts';
import type { BranchId, BranchMeta } from '../lib/types.ts';

export type ImportPeriodMode = 'auto' | 'custom_range' | 'weekly' | 'monthly' | 'yearly';

export interface ImportCsvSubmitPayload {
  files: File[];
  branchSelection: BranchId | 'auto' | '__new__';
  customBranchName: string;
  periodMode: ImportPeriodMode;
  fromDate?: string;
  toDate?: string;
}

interface FilePreviewMeta {
  name: string;
  sizeKb: number;
  rowCount: number;
  detectedBranches: string[];
  detectedDateRange?: string;
  detectedStartIso?: string;
  detectedEndIso?: string;
  detectedPeriodKind: string;
}

interface ImportCsvModalProps {
  open: boolean;
  onClose: () => void;
  branches: BranchMeta[];
  totalRowCount: number;
  historyCount?: number;
  onOpenHistory?: () => void;
  onImportFiles: (payload: ImportCsvSubmitPayload) => Promise<void>;
  onClearAll: () => void;
}

const MONTH_NAMES_SHORT = [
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

function computeInclusiveDays(fromIso: string, toIso: string): number {
  const t1 = Date.parse(`${fromIso}T00:00:00`);
  const t2 = Date.parse(`${toIso}T00:00:00`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 30;
  const diff = Math.abs(Math.round((t2 - t1) / 86400000));
  if (diff === 7) return 7;
  return Math.max(1, diff + 1);
}

export function formatIsoDateRangeLabel(fromIso: string, toIso: string): string {
  const a = fromIso <= toIso ? fromIso : toIso;
  const b = fromIso <= toIso ? toIso : fromIso;
  const p1 = a.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const p2 = b.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!p1 || !p2) return `${a} - ${b}`;
  const y1 = Number.parseInt(p1[1], 10);
  const m1 = MONTH_NAMES_SHORT[Number.parseInt(p1[2], 10) - 1] ?? '';
  const d1 = Number.parseInt(p1[3], 10);
  const y2 = Number.parseInt(p2[1], 10);
  const m2 = MONTH_NAMES_SHORT[Number.parseInt(p2[2], 10) - 1] ?? '';
  const d2 = Number.parseInt(p2[3], 10);
  if (y1 === y2 && m1 === m2) {
    return d1 === d2 ? `${m1} ${d1}, ${y1}` : `${m1} ${d1} - ${d2}, ${y1}`;
  }
  if (y1 === y2) {
    return `${m1} ${d1} - ${m2} ${d2}, ${y1}`;
  }
  return `${m1} ${d1}, ${y1} - ${m2} ${d2}, ${y2}`;
}

export default function ImportCsvModal({
  open,
  onClose,
  branches,
  totalRowCount,
  historyCount = 0,
  onOpenHistory,
  onImportFiles,
  onClearAll,
}: ImportCsvModalProps) {
  const [branchSelection, setBranchSelection] = useState<string>('auto');
  const [customBranchName, setCustomBranchName] = useState('');
  const [periodMode, setPeriodMode] = useState<ImportPeriodMode>('auto');
  const [fromDate, setFromDate] = useState('2026-01-01');
  const [toDate, setToDate] = useState('2026-01-30');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<FilePreviewMeta[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setError(null);
    }
  }, [open]);

  const customRangeSummary = useMemo(() => {
    const orderedFrom = fromDate <= toDate ? fromDate : toDate;
    const orderedTo = fromDate <= toDate ? toDate : fromDate;
    const days = computeInclusiveDays(orderedFrom, orderedTo);
    const cadence = days <= 10 ? 'Weekly' : days >= 300 ? 'Yearly' : 'Monthly';
    return {
      orderedFrom,
      orderedTo,
      days,
      cadence,
      label: formatIsoDateRangeLabel(orderedFrom, orderedTo),
    };
  }, [fromDate, toDate]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (list.length === 0) return;

    setSelectedFiles(list);
    setError(null);

    const previews: FilePreviewMeta[] = [];
    for (const file of list) {
      try {
        const text = await file.text();
        const parsed = parsePOSReportCSV(text, 'auto', 'auto', { fileName: file.name });
        const periodKind =
          parsed.detectedMonth === 'weekly'
            ? 'Weekly'
            : parsed.detectedMonth === 'yearly'
              ? 'Yearly'
              : 'Monthly';
        previews.push({
          name: file.name,
          sizeKb: Math.max(1, Math.round(file.size / 1024)),
          rowCount: parsed.rows.length,
          detectedBranches: parsed.detectedBranches.map((b) => b.label),
          detectedDateRange: parsed.detectedDateRange || parsed.periodLabel,
          detectedStartIso: parsed.detectedStartIso,
          detectedEndIso: parsed.detectedEndIso,
          detectedPeriodKind: periodKind,
        });
      } catch {
        previews.push({
          name: file.name,
          sizeKb: Math.max(1, Math.round(file.size / 1024)),
          rowCount: 0,
          detectedBranches: [],
          detectedPeriodKind: 'Unknown',
        });
      }
    }

    setFilePreviews(previews);
    const firstWithDates = previews.find((p) => p.detectedStartIso && p.detectedEndIso);
    if (firstWithDates?.detectedStartIso && firstWithDates?.detectedEndIso) {
      setFromDate(firstWithDates.detectedStartIso);
      setToDate(firstWithDates.detectedEndIso);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0) {
      setError('Select at least one CSV file to import.');
      return;
    }
    if (branchSelection === '__new__' && !customBranchName.trim()) {
      setError('Enter a name for the new branch.');
      return;
    }
    if (periodMode === 'custom_range' && (!fromDate || !toDate)) {
      setError('Select both From and To dates for the custom date range.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onImportFiles({
        files: selectedFiles,
        branchSelection,
        customBranchName: customBranchName.trim(),
        periodMode,
        fromDate: periodMode === 'custom_range' ? customRangeSummary.orderedFrom : undefined,
        toDate: periodMode === 'custom_range' ? customRangeSummary.orderedTo : undefined,
      });
      setSelectedFiles([]);
      setFilePreviews([]);
      setCustomBranchName('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse CSV file.');
    } finally {
      setSubmitting(false);
    }
  };

  const totalDetectedRows = filePreviews.reduce((sum, p) => sum + p.rowCount, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-csv-title"
    >
      <div className="w-full max-w-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2
              id="import-csv-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Import Branch Stock CSV
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Import CSV files with Branch &amp; Date Range columns or assign a branch and date range manually
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onOpenHistory && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenHistory();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <History className="w-3.5 h-3.5" />
                History{historyCount > 0 ? ` (${historyCount})` : ''}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close import modal"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Branch + Date Range Mode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="import-branch"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                Branch
              </label>
              <select
                id="import-branch"
                value={branchSelection}
                onChange={(e) => setBranchSelection(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              >
                <option value="auto">Auto-detect from CSV / filename</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
                <option value="__new__">+ New Branch...</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="import-period"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                Date Range
              </label>
              <select
                id="import-period"
                value={periodMode}
                onChange={(e) => setPeriodMode(e.target.value as ImportPeriodMode)}
                className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              >
                <option value="auto">Auto-detect from CSV</option>
                <option value="custom_range">Custom Date Range (From – To)</option>
                <option value="weekly">Weekly (7 days)</option>
                <option value="monthly">Monthly (30 days)</option>
                <option value="yearly">Yearly (365 days)</option>
              </select>
            </div>
          </div>

          {branchSelection === '__new__' && (
            <div>
              <label
                htmlFor="custom-branch-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                New Branch Name
              </label>
              <input
                id="custom-branch-name"
                type="text"
                value={customBranchName}
                onChange={(e) => setCustomBranchName(e.target.value)}
                placeholder="e.g. Domino Pharma North"
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
          )}

          {periodMode === 'custom_range' && (
            <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="import-from-date"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    From Date
                  </label>
                  <input
                    id="import-from-date"
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="import-to-date"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    To Date
                  </label>
                  <input
                    id="import-to-date"
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-0.5">
                <span>Range: {customRangeSummary.label}</span>
                <span>
                  {customRangeSummary.cadence} · {customRangeSummary.days} day
                  {customRangeSummary.days === 1 ? '' : 's'}
                </span>
              </div>
            </div>
          )}

          {/* File Picker */}
          <div>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="w-full border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-5 text-center hover:border-sky-500 dark:hover:border-sky-400 hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors"
            >
              <Upload className="w-5 h-5 mx-auto text-slate-400 mb-2" />
              <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                {selectedFiles.length > 0
                  ? `${selectedFiles.length} CSV file${selectedFiles.length > 1 ? 's' : ''} ready (${totalDetectedRows.toLocaleString()} SKU rows)`
                  : 'Choose one or more CSV files'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Supports Branch header + Date Range, ITEM CODE, DESCRIPTION, SELL UNIT, QTY SOLD, GROSS SALES, DEPARTMENT, RANK
              </div>
            </button>

            {filePreviews.length > 0 && (
              <div className="mt-2.5 space-y-1.5 max-h-36 overflow-y-auto">
                {filePreviews.map((p) => {
                  const displayBranch =
                    branchSelection === '__new__'
                      ? customBranchName.trim() || 'New Branch'
                      : branchSelection !== 'auto'
                        ? branches.find((b) => b.id === branchSelection)?.label ?? branchSelection
                        : p.detectedBranches.length > 0
                          ? p.detectedBranches.join(', ')
                          : 'Auto Branch';
                  const displayRange =
                    periodMode === 'custom_range'
                      ? `${customRangeSummary.label} (${customRangeSummary.cadence})`
                      : periodMode === 'weekly'
                        ? 'Weekly (7 days)'
                        : periodMode === 'monthly'
                          ? 'Monthly (30 days)'
                          : periodMode === 'yearly'
                            ? 'Yearly (365 days)'
                            : `${p.detectedDateRange || p.detectedPeriodKind} (${p.detectedPeriodKind})`;

                  return (
                    <div
                      key={`${p.name}-${p.sizeKb}`}
                      className="px-3 py-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-xs flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-mono text-slate-800 dark:text-slate-200 truncate">
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 ${
                              p.rowCount > 0 ? 'text-emerald-500' : 'text-amber-500'
                            }`}
                          />
                          <span className="truncate">{p.name}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 pl-5">
                          Branch: <span className="text-slate-700 dark:text-slate-300">{displayBranch}</span> · Date Range:{' '}
                          <span className="text-slate-700 dark:text-slate-300">{displayRange}</span>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {p.rowCount.toLocaleString()} rows
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {error && (
            <div className="px-3 py-2 text-xs font-mono text-rose-600 dark:text-rose-400 border border-rose-500/30 bg-rose-500/5 rounded">
              {error}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800">
            {totalRowCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 hover:underline"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear list &amp; zero totals
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">
                Items merge immediately into the SKU Screener
              </span>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || selectedFiles.length === 0}
                className="px-3.5 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md disabled:opacity-40 transition-colors"
              >
                {submitting ? 'Importing...' : 'Add to Screener'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
