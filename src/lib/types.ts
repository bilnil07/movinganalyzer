export type BranchId = 'domino' | 'knopper' | 'medtrust' | string;

export type MonthKey = '2026-07' | '2026-08' | 'weekly' | 'monthly' | 'yearly';

export type PeriodKind = '2026-07' | '2026-08' | 'weekly' | 'monthly' | 'yearly';

export type ABCClass = 'A' | 'B' | 'C';
export type XYZClass = 'X' | 'Y' | 'Z';
export type SignalType = 'SURGE' | 'ACCELERATING' | 'STABLE' | 'COOLING' | 'DECLINE';

export interface BranchMeta {
  id: BranchId;
  label: string;
  shortLabel: string;
  sourceLabel: string;
  julFile?: string;
  augFile?: string;
  isCustom?: boolean;
}

export interface RawStockRow {
  branchId: BranchId;
  branchLabel?: string;
  month: MonthKey;
  periodDays?: number;
  dateRange?: string;
  startIso?: string;
  endIso?: string;
  isUploaded?: boolean;
  uploadedAt?: number;
  importBatchId?: string;
  itemCode: string;
  description: string;
  qtySold: number;
  grossSales: number;
  department: string;
  subCategory: string;
  rank: number;
}

export interface BranchDatasetSummary {
  branchId: BranchId;
  label: string;
  julQty: number;
  augQty: number;
  weeklyQty: number;
  julSales: number;
  augSales: number;
  weeklySales: number;
  skuCount: number;
  momSalesPct: number;
  momQtyPct: number;
  periodLabel: string;
}

export interface MergedSKU {
  id: string;
  itemCode: string;
  description: string;
  department: string;
  subCategory: string;
  branches: Record<string, {
    julQty: number;
    augQty: number;
    weeklyQty: number;
    julSales: number;
    augSales: number;
    weeklySales: number;
  }>;
  julQty: number;
  augQty: number;
  weeklyQty: number;
  yearlyQty: number;
  totalQty: number;
  julSales: number;
  augSales: number;
  weeklySales: number;
  yearlySales: number;
  totalSales: number;
  avgUnitPrice: number;
  dailyRunRateQty: number;
  dailyRunRateSales: number;
  momQtyPct: number;
  momSalesPct: number;
  volatility: number; // Coefficient of variation surrogate from MoM dispersion & cross-branch variance
  revenueSharePct: number;
  abcClass: ABCClass;
  xyzClass: XYZClass;
  signal: SignalType;
  rank: number;
  hasUploadedData?: boolean;
}

export interface LiveTickPoint {
  time: string;
  timestamp: number;
  velocityIndex: number;
  projectedDailySales: number;
  unitsPerMin: number;
  deltaPct: number;
  price: number;
}

export type AlertMetric = 'momSalesPct' | 'liveDeltaPct' | 'dailyRunRateSales' | 'volatility';
export type AlertOperator = 'gt' | 'lt';

export interface AlertRule {
  id: string;
  name: string;
  metric: AlertMetric;
  operator: AlertOperator;
  threshold: number;
  enabled: boolean;
  targetCode?: string; // optional SKU itemCode or empty for all
  createdAt: number;
}

export interface TriggeredAlert {
  id: string;
  ruleId: string;
  ruleName: string;
  itemCode: string;
  description: string;
  metric: AlertMetric;
  value: number;
  threshold: number;
  severity: 'info' | 'warning' | 'critical';
  timestamp: number;
  acknowledged: boolean;
}

export interface ForecastPoint {
  period: string;
  actual?: number;
  linear?: number;
  holt?: number;
  ensemble?: number;
  lower?: number;
  upper?: number;
}

export interface ForecastSummary {
  itemCode: string;
  description: string;
  model: 'ensemble' | 'linear' | 'holt';
  points: ForecastPoint[];
  nextMonthProjected: number;
  fourMonthTotal: number;
  growthTrajectoryPct: number;
  confidenceScore: number; // R² / stability-based deterministic fit metric (0-99)
  trendSlope: number;
}

export interface PortfolioPosition {
  id: string;
  itemCode: string;
  description: string;
  department: string;
  unitsAllocated: number;
  entryUnitPrice: number;
  addedAt: number;
}

export interface PortfolioRiskMetrics {
  totalCostBasis: number;
  projectedMonthlyRevenue: number;
  expectedReturnPct: number;
  portfolioVolatilityPct: number;
  var95Amount: number;
  var95Pct: number;
  hhiIndex: number; // 0-10000
  concentrationTier: 'Diversified' | 'Moderate' | 'Concentrated';
  velocitySharpe: number;
  riskTier: 'Low' | 'Moderate' | 'Elevated' | 'High';
  sectorBreakdown: { department: string; value: number; sharePct: number }[];
  positionDetails: {
    position: PortfolioPosition;
    currentUnitPrice: number;
    marketValue: number;
    weightPct: number;
    momPct: number;
    volatilityPct: number;
    var95: number;
    pnl: number;
    signal: SignalType;
  }[];
}

export interface WebhookConfig {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  sendOnAlert: boolean;
  lastStatus?: number;
  lastMessage?: string;
  lastSentAt?: number;
}

export type ActiveTab = 'overview' | 'averages' | 'live' | 'forecast' | 'portfolio' | 'api';

export interface ImportHistoryEntry {
  id: string;
  fileName: string;
  importedAt: number;
  branchId: BranchId;
  branchLabel: string;
  dateRange: string;
  startIso?: string;
  endIso?: string;
  periodKind: 'weekly' | 'monthly' | 'yearly';
  skuCount: number;
  totalQty: number;
  totalSales: number;
  status: 'active' | 'cleared';
}

