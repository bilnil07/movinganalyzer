import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrency, formatPct, generateForecast } from '../lib/analytics.ts';
import type { ABCClass, ForecastSummary, MergedSKU, XYZClass } from '../lib/types.ts';

interface ForecastTabProps {
  skus: MergedSKU[];
  selectedSKUCode: string;
  onSelectSKUCode: (code: string) => void;
  onForecastChange?: (f: ForecastSummary) => void;
  isDark: boolean;
}

const ABC_CLASSES: ABCClass[] = ['A', 'B', 'C'];
const XYZ_CLASSES: XYZClass[] = ['X', 'Y', 'Z'];

export default function ForecastTab({
  skus,
  selectedSKUCode,
  onSelectSKUCode,
  onForecastChange,
  isDark,
}: ForecastTabProps) {
  const [model, setModel] = useState<'ensemble' | 'linear' | 'holt'>('ensemble');
  const [matrixFilter, setMatrixFilter] = useState<string | null>(null);
  const [targetMode, setTargetMode] = useState<'sku' | 'aggregate'>('aggregate');

  const aggregateTotals = useMemo(() => {
    const jul = skus.reduce((s, i) => s + i.julSales, 0);
    const aug = skus.reduce((s, i) => s + i.augSales, 0);
    const avgVol =
      skus.length > 0 ? skus.reduce((s, i) => s + i.volatility, 0) / skus.length : 0.2;
    return { jul, aug, avgVol };
  }, [skus]);

  const activeSKU = useMemo(
    () => skus.find((s) => s.itemCode === selectedSKUCode) ?? skus[0],
    [skus, selectedSKUCode]
  );

  const forecast = useMemo(() => {
    return targetMode === 'aggregate'
      ? generateForecast(
          'ALL-SKUS',
          'Active Branch Revenue Aggregate',
          aggregateTotals.jul,
          aggregateTotals.aug,
          aggregateTotals.avgVol,
          model
        )
      : generateForecast(
          activeSKU?.itemCode ?? 'N/A',
          activeSKU?.description ?? 'No SKU selected',
          activeSKU?.julSales ?? 0,
          activeSKU?.augSales ?? 0,
          activeSKU?.volatility ?? 0.25,
          model
        );
  }, [targetMode, aggregateTotals, activeSKU, model]);

  useEffect(() => {
    if (onForecastChange) onForecastChange(forecast);
  }, [forecast, onForecastChange]);

  const chartData = useMemo(
    () =>
      forecast.points.map((pt) => ({
        ...pt,
        band:
          pt.lower !== undefined && pt.upper !== undefined
            ? [pt.lower, pt.upper]
            : undefined,
      })),
    [forecast]
  );

  // ABC-XYZ 3x3 matrix counts & revenue
  const matrix = useMemo(() => {
    const counts: Record<string, { count: number; sales: number }> = {};
    for (const a of ABC_CLASSES) {
      for (const x of XYZ_CLASSES) {
        counts[`${a}${x}`] = { count: 0, sales: 0 };
      }
    }
    for (const s of skus) {
      const key = `${s.abcClass}${s.xyzClass}`;
      if (counts[key]) {
        counts[key].count++;
        counts[key].sales += s.augSales;
      }
    }
    return counts;
  }, [skus]);

  const breakoutSKUs = useMemo(() => {
    return skus
      .filter((s) => {
        if (matrixFilter && `${s.abcClass}${s.xyzClass}` !== matrixFilter) return false;
        return s.augSales >= 1500;
      })
      .sort((a, b) => b.momSalesPct - a.momSalesPct)
      .slice(0, 8);
  }, [skus, matrixFilter]);

  const decliningSKUs = useMemo(() => {
    return skus
      .filter((s) => {
        if (matrixFilter && `${s.abcClass}${s.xyzClass}` !== matrixFilter) return false;
        return s.julSales >= 1500;
      })
      .sort((a, b) => a.momSalesPct - b.momSalesPct)
      .slice(0, 8);
  }, [skus, matrixFilter]);

  const axisColor = '#64748B';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const tooltipBg = isDark ? '#0F172A' : '#FFFFFF';
  const tooltipBorder = isDark ? '#334155' : '#CBD5E1';

  return (
    <div className="space-y-6">
      {/* Forecast Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-lg overflow-hidden">
        <div className="p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Sep 2026 Forecast
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-50">
            {formatCurrency(forecast.nextMonthProjected, targetMode === 'aggregate')}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {model.toUpperCase()} model
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
            4-Month Projection
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-50">
            {formatCurrency(forecast.fourMonthTotal, true)}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Sep – Dec 2026 total
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Projected Momentum
          </div>
          <div
            className={`mt-1.5 font-mono tabular-nums text-xl font-semibold ${
              forecast.growthTrajectoryPct >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatPct(forecast.growthTrajectoryPct)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            vs. August actuals
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Stability Fit
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-50">
            {forecast.confidenceScore}%
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            95% interval calibrated
          </div>
        </div>
      </div>

      {/* Main Forecast Chart & ABC-XYZ Matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {forecast.description}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Historical actuals (Jul–Aug) with damped trend projection &amp; 95% confidence band
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setTargetMode('aggregate')}
                  className={`px-2.5 py-1.5 ${
                    targetMode === 'aggregate'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Total Branch
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('sku')}
                  className={`px-2.5 py-1.5 ${
                    targetMode === 'sku'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Single SKU
                </button>
              </div>

              {targetMode === 'sku' && (
                <select
                  value={activeSKU?.itemCode ?? ''}
                  onChange={(e) => onSelectSKUCode(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 max-w-[180px]"
                >
                  {skus.slice(0, 80).map((s) => (
                    <option key={s.itemCode} value={s.itemCode}>
                      {s.itemCode} — {s.description.slice(0, 22)}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={model}
                onChange={(e) => setModel(e.target.value as 'ensemble' | 'linear' | 'holt')}
                aria-label="Forecast model"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              >
                <option value="ensemble">Ensemble (OLS + Holt)</option>
                <option value="holt">Damped Holt Smoothing</option>
                <option value="linear">Linear Trend (OLS)</option>
              </select>
            </div>
          </div>

          <div className="h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 10, right: 12, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="period"
                  tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: gridColor }}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickLine={false}
                  axisLine={false}
                  width={72}
                  tickFormatter={(v) => formatCurrency(Number(v), true)}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono',
                  }}
                  formatter={(value, name) => {
                    if (Array.isArray(value)) {
                      return [
                        `${formatCurrency(Number(value[0]), true)} – ${formatCurrency(Number(value[1]), true)}`,
                        '95% Band',
                      ];
                    }
                    return [formatCurrency(Number(value)), String(name)];
                  }}
                />
                <Area
                  dataKey="band"
                  stroke="none"
                  fill="#0EA5E9"
                  fillOpacity={0.14}
                  name="95% Confidence"
                />
                <Line
                  type="monotone"
                  dataKey="actual"
                  stroke="#10B981"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#10B981' }}
                  name="Actual"
                />
                <Line
                  type="monotone"
                  dataKey={model}
                  stroke="#0EA5E9"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={{ r: 3, fill: '#0EA5E9' }}
                  name="Projected"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* ABC-XYZ Matrix */}
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg p-5">
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ABC-XYZ Clustering
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pareto revenue tier vs. demand volatility
              </p>
            </div>
            {matrixFilter && (
              <button
                type="button"
                onClick={() => setMatrixFilter(null)}
                className="text-xs text-sky-600 dark:text-sky-400 hover:underline"
              >
                Reset
              </button>
            )}
          </div>

          <div className="grid grid-cols-4 gap-1.5 text-center text-[11px] font-mono tabular-nums mt-4">
            <div />
            <div className="text-slate-500 dark:text-slate-400 font-medium py-1">X · Low</div>
            <div className="text-slate-500 dark:text-slate-400 font-medium py-1">Y · Mid</div>
            <div className="text-slate-500 dark:text-slate-400 font-medium py-1">Z · High</div>

            {ABC_CLASSES.map((abc) => (
              <div key={abc} className="contents">
                <div className="flex items-center justify-center font-semibold text-slate-600 dark:text-slate-300">
                  {abc}
                </div>
                {XYZ_CLASSES.map((xyz) => {
                  const key = `${abc}${xyz}`;
                  const cell = matrix[key];
                  const isActive = matrixFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setMatrixFilter(isActive ? null : key)}
                      className={`p-2.5 rounded border text-left transition-colors ${
                        isActive
                          ? 'border-sky-500 bg-sky-500/15'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {cell.count}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {formatCurrency(cell.sales, true)}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-4 leading-relaxed">
            Click any cell to filter the predicted breakout and decline lists below. Class A represents the top 80% of cumulative revenue; X denotes steady demand.
          </p>
        </section>
      </div>

      {/* Breakout vs Decline Watchlists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Projected Breakout Candidates
            </h3>
            <span className="text-xs font-mono text-slate-400">
              {matrixFilter ?? 'All classes'}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {breakoutSKUs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No qualifying SKUs in this segment.
              </div>
            ) : (
              breakoutSKUs.map((s) => (
                <button
                  key={s.itemCode}
                  type="button"
                  onClick={() => {
                    setTargetMode('sku');
                    onSelectSKUCode(s.itemCode);
                  }}
                  className="w-full px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {s.description}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      {s.itemCode} · {s.abcClass}·{s.xyzClass} · Aug {formatCurrency(s.augSales)}
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                    {formatPct(s.momSalesPct)}
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Projected Decline Watchlist
            </h3>
            <span className="text-xs font-mono text-slate-400">
              {matrixFilter ?? 'All classes'}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {decliningSKUs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No qualifying SKUs in this segment.
              </div>
            ) : (
              decliningSKUs.map((s) => (
                <button
                  key={s.itemCode}
                  type="button"
                  onClick={() => {
                    setTargetMode('sku');
                    onSelectSKUCode(s.itemCode);
                  }}
                  className="w-full px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {s.description}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      {s.itemCode} · {s.abcClass}·{s.xyzClass} · Aug {formatCurrency(s.augSales)}
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-xs font-medium text-rose-600 dark:text-rose-400 shrink-0">
                    {formatPct(s.momSalesPct)}
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
