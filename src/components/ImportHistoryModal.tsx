import { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Filter,
  History,
  Printer,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatCurrency, formatNumber } from '../lib/analytics.ts';
import type { ImportHistoryEntry } from '../lib/types.ts';

interface ImportHistoryModalProps {
  open: boolean;
  onClose: () => void;
  entries: ImportHistoryEntry[];
  onFilterInScreener: (entry: ImportHistoryEntry) => void;
  onPrintFromEntry: (entry: ImportHistoryEntry) => void;
  onUnloadEntry: (batchId: string) => void;
  onDeleteEntry: (batchId: string) => void;
  onClearHistoryLog: () => void;
  onOpenImportCsv: () => void;
}

const PERIOD_LABELS: Record<ImportHistoryEntry['periodKind'], string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

function formatImportTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function ImportHistoryModal({
  open,
  onClose,
  entries,
  onFilterInScreener,
  onPrintFromEntry,
  onUnloadEntry,
  onDeleteEntry,
  onClearHistoryLog,
  onOpenImportCsv,
}: ImportHistoryModalProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'cleared'>('all');

  const summary = useMemo(() => {
    let activeCount = 0;
    let activeQty = 0;
    let activeSales = 0;
    for (const e of entries) {
      if (e.status === 'active') {
        activeCount++;
        activeQty += e.totalQty;
        activeSales += e.totalSales;
      }
    }
    return {
      total: entries.length,
      activeCount,
      activeQty,
      activeSales,
    };
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.fileName.toLowerCase().includes(q) ||
        e.branchLabel.toLowerCase().includes(q) ||
        e.dateRange.toLowerCase().includes(q)
      );
    });
  }, [entries, search, statusFilter]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-history-title"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="w-4 h-4 text-sky-500 shrink-0" />
            <div>
              <h2
                id="import-history-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Imported Files History
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {summary.total} logged file{summary.total === 1 ? '' : 's'} · {summary.activeCount}{' '}
                active in screener
                {summary.activeCount > 0
                  ? ` · ${formatNumber(summary.activeQty)} units · ${formatCurrency(summary.activeSales)}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenImportCsv();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close import history"
              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search filename, branch, date range..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 w-64"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'cleared')}
              aria-label="Filter import history status"
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value="all">All Files ({entries.length})</option>
              <option value="active">Active in Screener ({summary.activeCount})</option>
              <option value="cleared">
                Cleared ({entries.length - summary.activeCount})
              </option>
            </select>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto">
          {filtered.length === 0 ? (
            <div className="py-14 px-6 text-center space-y-3">
              <FileSpreadsheet className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {entries.length === 0
                  ? 'No CSV files imported yet'
                  : 'No imported files match your filter'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {entries.length === 0
                  ? 'Every CSV uploaded through Import CSV is logged here with its branch, date range, SKU count, and consolidated totals.'
                  : 'Try clearing your search or status filter.'}
              </p>
              {entries.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenImportCsv();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import First CSV
                </button>
              )}
            </div>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 text-left font-medium">File &amp; Imported At</th>
                  <th className="py-2.5 px-3 text-left font-medium">Branch</th>
                  <th className="py-2.5 px-3 text-left font-medium">Date Range</th>
                  <th className="py-2.5 px-3 text-right font-medium">SKUs</th>
                  <th className="py-2.5 px-3 text-right font-medium">Total Qty</th>
                  <th className="py-2.5 px-3 text-right font-medium">Gross Sales</th>
                  <th className="py-2.5 px-3 text-left font-medium">Status</th>
                  <th className="py-2.5 px-4 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filtered.map((entry) => {
                  const isActive = entry.status === 'active';
                  return (
                    <tr
                      key={entry.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 max-w-[230px]">
                        <div
                          className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate"
                          title={entry.fileName}
                        >
                          {entry.fileName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-0.5">
                          {formatImportTimestamp(entry.importedAt)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {entry.branchLabel}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="text-slate-800 dark:text-slate-200">{entry.dateRange}</div>
                        <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                          {PERIOD_LABELS[entry.periodKind]}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatNumber(entry.skuCount)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatNumber(entry.totalQty)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {formatCurrency(entry.totalSales)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-medium ${
                            isActive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {isActive ? 'Active' : 'Cleared'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isActive && (
                            <>
                              <button
                                type="button"
                                onClick={() => onFilterInScreener(entry)}
                                title="Filter Screener to this file's branch and date range"
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Filter className="w-3 h-3" />
                                View
                              </button>
                              <button
                                type="button"
                                onClick={() => onPrintFromEntry(entry)}
                                title="Open Printable Moving Form for this file"
                                className="p-1 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onUnloadEntry(entry.id)}
                                title="Remove this file's items from Screener"
                                className="p-1 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteEntry(entry.id)}
                            title={
                              isActive
                                ? 'Delete from history and remove its items'
                                : 'Remove log entry'
                            }
                            aria-label={`Remove ${entry.fileName} from history`}
                            className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900/40">
          {entries.length > 0 ? (
            <button
              type="button"
              onClick={onClearHistoryLog}
              className="inline-flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 hover:underline"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear history log
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">
              Import logs are saved locally across browser refreshes
            </span>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 ml-auto"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
