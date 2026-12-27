import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Plus, Trash2 } from 'lucide-react';
import { formatCurrency, formatNumber, formatPct } from '../lib/analytics.ts';
import type { MergedSKU, PortfolioPosition, PortfolioRiskMetrics } from '../lib/types.ts';

interface PortfolioTabProps {
  skus: MergedSKU[];
  positions: PortfolioPosition[];
  risk: PortfolioRiskMetrics;
  shockPct: number;
  onShockChange: (val: number) => void;
  onAddPosition: (sku: MergedSKU, units: number) => void;
  onUpdateUnits: (id: string, units: number) => void;
  onRemovePosition: (id: string) => void;
  isDark: boolean;
}

const RISK_COLOR: Record<PortfolioRiskMetrics['riskTier'], string> = {
  Low: 'text-emerald-600 dark:text-emerald-400',
  Moderate: 'text-sky-600 dark:text-sky-400',
  Elevated: 'text-amber-600 dark:text-amber-400',
  High: 'text-rose-600 dark:text-rose-400',
};

export default function PortfolioTab({
  skus,
  positions,
  risk,
  shockPct,
  onShockChange,
  onAddPosition,
  onUpdateUnits,
  onRemovePosition,
  isDark,
}: PortfolioTabProps) {
  const [selectedCode, setSelectedCode] = useState(skus[0]?.itemCode ?? '');
  const [unitsInput, setUnitsInput] = useState('150');

  const topSKUs = useMemo(() => skus.slice(0, 120), [skus]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const sku = skus.find((s) => s.itemCode === selectedCode) ?? skus[0];
    const units = Math.max(1, Math.round(Number.parseFloat(unitsInput) || 0));
    if (!sku || units <= 0) return;
    onAddPosition(sku, units);
  };

  const axisColor = '#64748B';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const tooltipBg = isDark ? '#0F172A' : '#FFFFFF';
  const tooltipBorder = isDark ? '#334155' : '#CBD5E1';

  const totalValue = risk.positionDetails.reduce((s, d) => s + d.marketValue, 0);
  const hhiPct = Math.min(100, (risk.hhiIndex / 10000) * 100);

  return (
    <div className="space-y-6">
      {/* Risk KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-lg overflow-hidden">
        <div className="p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Allocation Value
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-50">
            {formatCurrency(totalValue, true)}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {positions.length} positions
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Projected Return
          </div>
          <div
            className={`mt-1.5 font-mono tabular-nums text-xl font-semibold ${
              risk.expectedReturnPct >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatPct(risk.expectedReturnPct)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Weighted MoM est.
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
            95% Value at Risk
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-semibold text-rose-600 dark:text-rose-400">
            -{formatCurrency(risk.var95Amount, true)}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {risk.var95Pct.toFixed(1)}% monthly downside
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Velocity Sharpe
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-50">
            {risk.velocitySharpe.toFixed(2)}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Vol: {risk.portfolioVolatilityPct.toFixed(1)}%
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Risk Profile
          </div>
          <div className={`mt-1.5 text-xl font-semibold ${RISK_COLOR[risk.riskTier]}`}>
            {risk.riskTier}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            HHI {risk.hhiIndex} · {risk.concentrationTier}
          </div>
        </div>
      </div>

      {/* Stress Test & Sector Exposure */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Department Exposure
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Capital allocation by product category after demand shock adjustment
            </p>
          </div>
          {risk.sectorBreakdown.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Add positions below to visualize department exposure.
            </div>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={risk.sectorBreakdown}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 10, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={{ stroke: gridColor }}
                    tickFormatter={(v) => formatCurrency(Number(v), true)}
                  />
                  <YAxis
                    type="category"
                    dataKey="department"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    width={110}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      borderColor: tooltipBorder,
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(v) => formatCurrency(Number(v))}
                  />
                  <Bar dataKey="value" fill="#0EA5E9" radius={[0, 2, 2, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg p-5 flex flex-col justify-between gap-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Demand Shock Stress Test
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Simulate sudden market demand or price repricing
            </p>

            <div className="mt-5">
              <div className="flex items-baseline justify-between text-xs font-mono tabular-nums mb-2">
                <span className="text-slate-500 dark:text-slate-400">-30% Shock</span>
                <span
                  className={`text-sm font-semibold ${
                    shockPct > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : shockPct < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {formatPct(shockPct)}
                </span>
                <span className="text-slate-500 dark:text-slate-400">+30% Surge</span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={1}
                value={shockPct}
                onChange={(e) => onShockChange(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
              {shockPct !== 0 && (
                <button
                  type="button"
                  onClick={() => onShockChange(0)}
                  className="mt-2 text-xs text-sky-600 dark:text-sky-400 hover:underline"
                >
                  Reset shock to 0%
                </button>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Concentration (HHI)</span>
              <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                {risk.hhiIndex} / 10000
              </span>
            </div>
            <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
              <div
                className={`h-full transition-all ${
                  risk.hhiIndex >= 2500
                    ? 'bg-rose-500'
                    : risk.hhiIndex >= 1500
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                }`}
                style={{ width: `${hhiPct}%` }}
              />
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Below 1,500 is diversified. Above 2,500 indicates heavy single-SKU exposure.
            </div>
          </div>
        </section>
      </div>

      {/* Position Builder & Table */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tracked Portfolio Positions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Restock allocations persisted locally for continuous risk evaluation
            </p>
          </div>

          <form onSubmit={handleAdd} className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 max-w-[220px]"
            >
              {topSKUs.map((s) => (
                <option key={s.itemCode} value={s.itemCode}>
                  {s.itemCode} — {s.description.slice(0, 26)}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={unitsInput}
              onChange={(e) => setUnitsInput(e.target.value)}
              placeholder="Units"
              className="px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 w-24"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Position
            </button>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 text-left font-medium">SKU</th>
                <th className="py-2.5 px-3 text-left font-medium hidden md:table-cell">Department</th>
                <th className="py-2.5 px-3 text-right font-medium">Units</th>
                <th className="py-2.5 px-3 text-right font-medium">Price</th>
                <th className="py-2.5 px-3 text-right font-medium">Market Value</th>
                <th className="py-2.5 px-3 text-right font-medium">Weight</th>
                <th className="py-2.5 px-3 text-right font-medium">Shock P&amp;L</th>
                <th className="py-2.5 px-3 text-right font-medium">95% VaR</th>
                <th className="py-2.5 px-4 text-right font-medium w-14" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {risk.positionDetails.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Your portfolio is empty. Select a SKU above or click + on any row in Overview.
                  </td>
                </tr>
              ) : (
                risk.positionDetails.map((d) => (
                  <tr key={d.position.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[240px]">
                        {d.position.description}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {d.position.itemCode} · {d.signal}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 hidden md:table-cell">
                      {d.position.department}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min={1}
                        value={d.position.unitsAllocated}
                        onChange={(e) => {
                          const next = Math.max(1, Math.round(Number(e.target.value) || 1));
                          onUpdateUnits(d.position.id, next);
                        }}
                        aria-label={`Units for ${d.position.itemCode}`}
                        className="w-20 px-1.5 py-0.5 text-right font-mono tabular-nums bg-transparent border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      ₱{d.currentUnitPrice.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {formatCurrency(d.marketValue)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {d.weightPct.toFixed(1)}%
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                        d.pnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {d.pnl >= 0 ? '+' : ''}
                      {formatCurrency(d.pnl)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                      -{formatNumber(d.var95)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onRemovePosition(d.position.id)}
                        aria-label={`Remove ${d.position.itemCode}`}
                        className="p-1 text-slate-400 hover:text-rose-500"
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
      </section>
    </div>
  );
}
