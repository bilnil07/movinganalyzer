import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bell, Check, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { formatCurrency, formatPct } from '../lib/analytics.ts';
import type {
  AlertMetric,
  AlertOperator,
  AlertRule,
  LiveTickPoint,
  MergedSKU,
  TriggeredAlert,
} from '../lib/types.ts';

interface LiveFeedTabProps {
  skus: MergedSKU[];
  selectedSKUCode: string;
  onSelectSKUCode: (code: string) => void;
  skuStream: LiveTickPoint[];
  isLiveRunning: boolean;
  onToggleLive: () => void;
  rules: AlertRule[];
  onAddRule: (rule: Omit<AlertRule, 'id' | 'createdAt'>) => void;
  onToggleRule: (id: string) => void;
  onDeleteRule: (id: string) => void;
  alerts: TriggeredAlert[];
  onAcknowledgeAlert: (id: string) => void;
  onClearAlerts: () => void;
  isDark: boolean;
}

const METRIC_LABELS: Record<AlertMetric, string> = {
  momSalesPct: 'MoM Sales %',
  liveDeltaPct: 'Live Tick Delta %',
  dailyRunRateSales: 'Daily Run Rate (₱)',
  volatility: 'Volatility Index',
};

export default function LiveFeedTab({
  skus,
  selectedSKUCode,
  onSelectSKUCode,
  skuStream,
  isLiveRunning,
  onToggleLive,
  rules,
  onAddRule,
  onToggleRule,
  onDeleteRule,
  alerts,
  onAcknowledgeAlert,
  onClearAlerts,
  isDark,
}: LiveFeedTabProps) {
  const [ruleName, setRuleName] = useState('');
  const [metric, setMetric] = useState<AlertMetric>('momSalesPct');
  const [operator, setOperator] = useState<AlertOperator>('gt');
  const [threshold, setThreshold] = useState('35');
  const [targetCode, setTargetCode] = useState('');

  const topSKUs = useMemo(() => skus.slice(0, 60), [skus]);
  const selectedSKU = useMemo(
    () => skus.find((s) => s.itemCode === selectedSKUCode) ?? skus[0],
    [skus, selectedSKUCode]
  );

  const latest = skuStream[skuStream.length - 1];
  const basePrice = selectedSKU?.avgUnitPrice ?? 0;

  const axisColor = '#64748B';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const tooltipBg = isDark ? '#0F172A' : '#FFFFFF';
  const tooltipBorder = isDark ? '#334155' : '#CBD5E1';

  const handleSubmitRule = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number.parseFloat(threshold);
    if (!Number.isFinite(numeric)) return;
    onAddRule({
      name:
        ruleName.trim() ||
        `${METRIC_LABELS[metric]} ${operator === 'gt' ? '>' : '<'} ${numeric}`,
      metric,
      operator,
      threshold: numeric,
      enabled: true,
      targetCode: targetCode.trim().toUpperCase() || undefined,
    });
    setRuleName('');
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Live 1-Second SKU Telemetry Chart */}
        <section className="xl:col-span-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {selectedSKU?.description ?? 'Select SKU'}
                </h2>
                <span className="text-xs font-mono text-slate-400 dark:text-slate-500">
                  {selectedSKU?.itemCode}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  Base:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    ₱{basePrice.toFixed(2)}
                  </strong>
                </span>
                <span>
                  Tick:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    ₱{(latest?.price ?? basePrice).toFixed(2)}
                  </strong>
                </span>
                <span
                  className={
                    (latest?.deltaPct ?? 0) >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }
                >
                  {formatPct(latest?.deltaPct ?? 0)}
                </span>
                <span>· {(latest?.unitsPerMin ?? 0).toFixed(2)} u/hr est.</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={selectedSKU?.itemCode ?? ''}
                onChange={(e) => onSelectSKUCode(e.target.value)}
                aria-label="Select SKU for live feed"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 max-w-[200px] focus:outline-none focus:ring-1 focus:ring-sky-500"
              >
                {topSKUs.map((s) => (
                  <option key={s.itemCode} value={s.itemCode}>
                    {s.itemCode} — {s.description.slice(0, 26)}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={onToggleLive}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {isLiveRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    Resume
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={skuStream} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="time"
                  tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: gridColor }}
                  minTickGap={24}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickLine={false}
                  axisLine={false}
                  width={62}
                  domain={['auto', 'auto']}
                  tickFormatter={(v) => `₱${Number(v).toFixed(2)}`}
                />
                <ReferenceLine y={basePrice} stroke="#64748B" strokeDasharray="4 4" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono',
                  }}
                  formatter={(v) => [`₱${Number(v).toFixed(2)}`, 'Live Price']}
                />
                <Line
                  type="monotone"
                  dataKey="price"
                  stroke="#10B981"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Live Rolling Tick Tape */}
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg flex flex-col overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                1-Second Tick Tape
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Most recent execution snapshots
              </p>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              {isLiveRunning ? 'LIVE' : 'HALTED'}
            </span>
          </div>
          <div className="overflow-y-auto max-h-[300px] divide-y divide-slate-100 dark:divide-slate-800/70">
            {[...skuStream]
              .reverse()
              .slice(0, 18)
              .map((tick) => (
                <div
                  key={tick.timestamp}
                  className="px-4 py-2 flex items-center justify-between text-xs font-mono tabular-nums"
                >
                  <span className="text-slate-400 dark:text-slate-500">{tick.time}</span>
                  <span className="text-slate-900 dark:text-slate-100">
                    ₱{tick.price.toFixed(2)}
                  </span>
                  <span
                    className={
                      tick.deltaPct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400 w-16 text-right'
                        : 'text-rose-600 dark:text-rose-400 w-16 text-right'
                    }
                  >
                    {formatPct(tick.deltaPct)}
                  </span>
                </div>
              ))}
          </div>
        </section>
      </div>

      {/* Real-Time Alert Rules & Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Alert Rules
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Thresholds evaluated continuously on dataset metrics and 1 Hz ticks
            </p>
          </div>

          <form onSubmit={handleSubmitRule} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-5">
            <input
              type="text"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Rule label (e.g. Breakout watch)"
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500 sm:col-span-2"
            />
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as AlertMetric)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            >
              <option value="momSalesPct">MoM Sales %</option>
              <option value="liveDeltaPct">Live Tick Delta %</option>
              <option value="dailyRunRateSales">Daily Run Rate (₱)</option>
              <option value="volatility">Volatility Index</option>
            </select>
            <div className="flex gap-2">
              <select
                value={operator}
                onChange={(e) => setOperator(e.target.value as AlertOperator)}
                className="px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 w-16"
              >
                <option value="gt">&gt;</option>
                <option value="lt">&lt;</option>
              </select>
              <input
                type="number"
                step="any"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                required
                className="px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 flex-1 min-w-0"
              />
            </div>
            <input
              type="text"
              value={targetCode}
              onChange={(e) => setTargetCode(e.target.value)}
              placeholder="Optional SKU code (blank = all)"
              className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Rule
            </button>
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {rules.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No alert rules configured yet.
              </div>
            ) : (
              rules.map((r) => (
                <div key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {r.name}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {METRIC_LABELS[r.metric]} {r.operator === 'gt' ? '>' : '<'} {r.threshold}
                      {r.targetCode ? ` · ${r.targetCode}` : ' · All SKUs'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleRule(r.id)}
                      className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                        r.enabled
                          ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                          : 'border-slate-300 dark:border-slate-700 text-slate-400'
                      }`}
                    >
                      {r.enabled ? 'On' : 'Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRule(r.id)}
                      aria-label="Delete rule"
                      className="p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg flex flex-col overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Triggered Alerts
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {alerts.filter((a) => !a.acknowledged).length} unread
              </span>
            </div>
            {alerts.length > 0 && (
              <button
                type="button"
                onClick={onClearAlerts}
                className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Clear all
              </button>
            )}
          </div>

          <div className="overflow-y-auto max-h-[380px] divide-y divide-slate-100 dark:divide-slate-800/70">
            {alerts.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No alerts triggered yet. Active rules scan live ticks every second.
              </div>
            ) : (
              alerts.map((a) => (
                <div
                  key={a.id}
                  className={`px-5 py-3 flex items-start justify-between gap-3 ${
                    a.acknowledged ? 'opacity-60' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-semibold uppercase text-[10px] tracking-wider ${
                          a.severity === 'critical'
                            ? 'text-rose-600 dark:text-rose-400'
                            : a.severity === 'warning'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-sky-600 dark:text-sky-400'
                        }`}
                      >
                        {a.severity}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {a.ruleName}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                      {a.itemCode} — {a.description}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                      Value:{' '}
                      {a.metric === 'dailyRunRateSales'
                        ? formatCurrency(a.value)
                        : a.metric === 'volatility'
                          ? a.value.toFixed(2)
                          : `${a.value.toFixed(2)}%`}{' '}
                      (threshold {a.threshold}) · {new Date(a.timestamp).toLocaleTimeString()}
                    </div>
                  </div>
                  {!a.acknowledged && (
                    <button
                      type="button"
                      onClick={() => onAcknowledgeAlert(a.id)}
                      title="Acknowledge alert"
                      className="p-1 text-slate-400 hover:text-emerald-500 shrink-0"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
