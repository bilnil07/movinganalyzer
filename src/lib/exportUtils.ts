import * as XLSX from 'xlsx';
import type {
  BranchDatasetSummary,
  ForecastSummary,
  MergedSKU,
  PortfolioRiskMetrics,
  TriggeredAlert,
} from './types.ts';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCSVCell(val: string | number | boolean): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSKUsToCSV(skus: MergedSKU[], filename = 'velox-stock-report.csv') {
  const headers = [
    'Rank',
    'Item Code',
    'Description',
    'Department',
    'Sub-Category',
    'Jul Qty',
    'Aug Qty',
    'Weekly Qty',
    'Total Qty',
    'Jul Sales (PHP)',
    'Aug Sales (PHP)',
    'Weekly Sales (PHP)',
    'Total Sales (PHP)',
    'Avg Unit Price (PHP)',
    'Daily Run Rate (PHP)',
    'MoM Sales %',
    'MoM Qty %',
    'Volatility',
    'ABC',
    'XYZ',
    'Signal',
  ];

  const rows = skus.map((s) =>
    [
      s.rank,
      s.itemCode,
      s.description,
      s.department,
      s.subCategory,
      s.julQty,
      s.augQty,
      s.weeklyQty,
      s.totalQty,
      s.julSales.toFixed(2),
      s.augSales.toFixed(2),
      s.weeklySales.toFixed(2),
      s.totalSales.toFixed(2),
      s.avgUnitPrice.toFixed(2),
      s.dailyRunRateSales.toFixed(2),
      s.momSalesPct.toFixed(2),
      s.momQtyPct.toFixed(2),
      s.volatility.toFixed(3),
      s.abcClass,
      s.xyzClass,
      s.signal,
    ]
      .map(escapeCSVCell)
      .join(',')
  );

  const csvContent = [headers.join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename);
}

export function exportFullExcelWorkbook(params: {
  skus: MergedSKU[];
  branches: BranchDatasetSummary[];
  alerts: TriggeredAlert[];
  portfolio: PortfolioRiskMetrics;
  activeForecast?: ForecastSummary | null;
  branchLabel: string;
}) {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Executive Summary
  const totalJul = params.skus.reduce((s, i) => s + i.julSales, 0);
  const totalAug = params.skus.reduce((s, i) => s + i.augSales, 0);
  const totalQty = params.skus.reduce((s, i) => s + i.totalQty, 0);
  const summaryRows = [
    ['Velox Stock Analyzer Report', params.branchLabel],
    ['Generated At', new Date().toISOString()],
    ['Period Covered', 'Jul 1, 2026 - Aug 31, 2026'],
    [],
    ['Metric', 'Value'],
    ['Active SKUs', params.skus.length],
    ['July Gross Sales (PHP)', Number(totalJul.toFixed(2))],
    ['August Gross Sales (PHP)', Number(totalAug.toFixed(2))],
    ['Combined Gross Sales (PHP)', Number((totalJul + totalAug).toFixed(2))],
    ['MoM Sales Velocity (%)', totalJul > 0 ? Number((((totalAug - totalJul) / totalJul) * 100).toFixed(2)) : 0],
    ['Combined Units Sold', totalQty],
    ['Portfolio 95% VaR (PHP)', Number(params.portfolio.var95Amount.toFixed(2))],
    ['Portfolio HHI Index', params.portfolio.hhiIndex],
    ['Active Alerts Logged', params.alerts.length],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // Sheet 2: Merged SKUs (capped at top 2500 rows for crisp file size)
  const skuSheetData = params.skus.slice(0, 2500).map((s) => ({
    Rank: s.rank,
    'Item Code': s.itemCode,
    Description: s.description,
    Department: s.department,
    'Sub-Category': s.subCategory,
    'Jul Qty': s.julQty,
    'Aug Qty': s.augQty,
    'Weekly Qty': s.weeklyQty,
    'Total Qty': s.totalQty,
    'Jul Sales (PHP)': Number(s.julSales.toFixed(2)),
    'Aug Sales (PHP)': Number(s.augSales.toFixed(2)),
    'Weekly Sales (PHP)': Number(s.weeklySales.toFixed(2)),
    'Total Sales (PHP)': Number(s.totalSales.toFixed(2)),
    'Unit Price (PHP)': Number(s.avgUnitPrice.toFixed(2)),
    'Daily Run Rate (PHP)': Number(s.dailyRunRateSales.toFixed(2)),
    'MoM Sales %': Number(s.momSalesPct.toFixed(2)),
    'MoM Qty %': Number(s.momQtyPct.toFixed(2)),
    Volatility: Number(s.volatility.toFixed(3)),
    ABC: s.abcClass,
    XYZ: s.xyzClass,
    Signal: s.signal,
  }));
  const wsSkus = XLSX.utils.json_to_sheet(skuSheetData);
  XLSX.utils.book_append_sheet(wb, wsSkus, 'Merged SKUs');

  // Sheet 3: Branch Breakdown
  const branchRows = params.branches.map((b) => ({
    Branch: b.label,
    'SKU Count': b.skuCount,
    'Jul Qty': b.julQty,
    'Aug Qty': b.augQty,
    'Weekly Qty': b.weeklyQty,
    'Jul Sales (PHP)': Number(b.julSales.toFixed(2)),
    'Aug Sales (PHP)': Number(b.augSales.toFixed(2)),
    'Weekly Sales (PHP)': Number(b.weeklySales.toFixed(2)),
    'MoM Sales %': Number(b.momSalesPct.toFixed(2)),
    'MoM Qty %': Number(b.momQtyPct.toFixed(2)),
  }));
  const wsBranches = XLSX.utils.json_to_sheet(branchRows);
  XLSX.utils.book_append_sheet(wb, wsBranches, 'Branches');

  // Sheet 4: Alerts
  const alertRows = params.alerts.map((a) => ({
    Timestamp: new Date(a.timestamp).toISOString(),
    Rule: a.ruleName,
    'Item Code': a.itemCode,
    Description: a.description,
    Severity: a.severity.toUpperCase(),
    Metric: a.metric,
    Value: Number(a.value.toFixed(2)),
    Threshold: a.threshold,
    Acknowledged: a.acknowledged ? 'Yes' : 'No',
  }));
  const wsAlerts = XLSX.utils.json_to_sheet(
    alertRows.length > 0 ? alertRows : [{ Status: 'No triggered alerts recorded in this session.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsAlerts, 'Alerts');

  // Sheet 5: Portfolio & Risk
  const portRows = params.portfolio.positionDetails.map((p) => ({
    'Item Code': p.position.itemCode,
    Description: p.position.description,
    Department: p.position.department,
    Units: p.position.unitsAllocated,
    'Unit Price (PHP)': Number(p.currentUnitPrice.toFixed(2)),
    'Position Value (PHP)': Number(p.marketValue.toFixed(2)),
    'Weight %': Number(p.weightPct.toFixed(2)),
    'MoM Velocity %': Number(p.momPct.toFixed(2)),
    'Volatility %': Number(p.volatilityPct.toFixed(2)),
    '95% VaR (PHP)': Number(p.var95.toFixed(2)),
    Signal: p.signal,
  }));
  const wsPort = XLSX.utils.json_to_sheet(
    portRows.length > 0 ? portRows : [{ Status: 'No portfolio positions added yet.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsPort, 'Portfolio Risk');

  // Sheet 6: Forecast (if provided)
  if (params.activeForecast) {
    const fRows = params.activeForecast.points.map((pt) => ({
      Target: params.activeForecast?.description,
      Period: pt.period,
      Actual: pt.actual ?? '',
      'Linear Trend': pt.linear ?? '',
      'Holt Smoothing': pt.holt ?? '',
      Ensemble: pt.ensemble ?? '',
      'Lower 95%': pt.lower ?? '',
      'Upper 95%': pt.upper ?? '',
    }));
    const wsForecast = XLSX.utils.json_to_sheet(fRows);
    XLSX.utils.book_append_sheet(wb, wsForecast, 'ML Forecast');
  }

  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `velox-stock-report-${stamp}.xlsx`);
}

export interface PrintableFormRow {
  barcode: string;
  description: string;
  posSalesQty: number;
  department: string;
  rankLabel: string;
}

export function exportPrintableFormExcel(params: {
  title: string;
  branchLabel: string;
  dateRangeLabel: string;
  rows: PrintableFormRow[];
}) {
  const wb = XLSX.utils.book_new();
  const sheetRows: Array<Array<string | number>> = [
    [params.title],
    ['BRANCH:', params.branchLabel.toUpperCase(), '', '', 'DATE RANGE:', params.dateRangeLabel],
    [
      'Barcode',
      'Description',
      'POS Sales QTY',
      'Actual Qty Inventory',
      'EXP. DATE',
      'Department',
      `Ranking of item from ${params.dateRangeLabel}`,
    ],
    ...params.rows.map((r) => [
      r.barcode,
      r.description,
      r.posSalesQty,
      '',
      '',
      r.department,
      r.rankLabel,
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 18 },
    { wch: 36 },
    { wch: 14 },
    { wch: 18 },
    { wch: 14 },
    { wch: 24 },
    { wch: 28 },
  ];
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }];
  ws['!margins'] = { left: 0.25, right: 0.25, top: 0.25, bottom: 0.25, header: 0.1, footer: 0.1 };
  ws['!rows'] = [
    { hpt: 18 },
    { hpt: 15 },
    { hpt: 24 },
    ...params.rows.map(() => ({ hpt: 11 })),
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Moving Item Form');

  const safeSlug = params.branchLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  XLSX.writeFile(wb, `moving-item-form-${safeSlug || 'branch'}.xlsx`);
}

function fitCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (maxWidth <= 4) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = text.slice(0, mid) + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? text.slice(0, lo) + ellipsis : '';
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality = 0.96): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode JPEG image.'));
      },
      'image/jpeg',
      quality
    );
  });
}

export async function exportPrintableFormJPEG(params: {
  title: string;
  branchLabel: string;
  dateRangeLabel: string;
  rows: PrintableFormRow[];
}): Promise<number> {
  // 200 DPI Letter / Short Coupon Bond (8.5 x 11 in)
  const PAGE_W = 1700;
  const PAGE_H = 2200;
  const MARGIN_X = 48;
  const MARGIN_Y = 40;
  const TABLE_W = PAGE_W - MARGIN_X * 2; // 1604
  const COL_W = [208, 449, 144, 176, 160, 241, 226]; // sums to 1604
  const ROWS_PER_PAGE = 65;

  const TITLE_H = 44;
  const META_H = 34;
  const HEAD_H = 52;
  const ROW_H = 30;
  const FONT_FAMILY = 'Calibri, "Segoe UI", Arial, sans-serif';

  const pages: PrintableFormRow[][] = [];
  if (params.rows.length === 0) {
    pages.push([]);
  } else {
    for (let i = 0; i < params.rows.length; i += ROWS_PER_PAGE) {
      pages.push(params.rows.slice(i, i + ROWS_PER_PAGE));
    }
  }

  const safeSlug =
    params.branchLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'branch';

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const pageRows = pages[pIdx];
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is unavailable.');

    // Crisp white bond paper background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    let y = MARGIN_Y;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.5;

    // Row 1: Centered Form Title
    ctx.fillStyle = '#000000';
    ctx.font = `700 24px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const titleText =
      pages.length > 1 ? `${params.title} (Page ${pIdx + 1}/${pages.length})` : params.title;
    ctx.fillText(fitCanvasText(ctx, titleText, TABLE_W - 16), MARGIN_X + TABLE_W / 2, y + TITLE_H / 2);
    y += TITLE_H;

    // Row 2: Blue-Gray Metadata Bar aligned directly to table columns
    ctx.fillStyle = '#B4C6E7';
    ctx.fillRect(MARGIN_X, y, TABLE_W, META_H);
    ctx.strokeRect(MARGIN_X + 0.5, y + 0.5, TABLE_W - 1, META_H - 1);

    ctx.fillStyle = '#000000';
    ctx.font = `700 17px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const metaY = y + META_H / 2;
    const xCol0 = MARGIN_X;
    const xCol1 = MARGIN_X + COL_W[0];
    const branchTextW = COL_W[1] + COL_W[2] + COL_W[3] - 16;
    const xCol4 = MARGIN_X + COL_W[0] + COL_W[1] + COL_W[2] + COL_W[3];
    const xCol5 = xCol4 + COL_W[4];
    const rangeTextW = COL_W[5] + COL_W[6] - 16;

    ctx.fillText('BRANCH:', xCol0 + 8, metaY);
    ctx.fillText(fitCanvasText(ctx, params.branchLabel.toUpperCase(), branchTextW), xCol1 + 8, metaY);
    ctx.fillText('DATE RANGE', xCol4 + 8, metaY);
    ctx.fillText(fitCanvasText(ctx, params.dateRangeLabel, rangeTextW), xCol5 + 8, metaY);
    y += META_H;

    // Row 3: Peach Column Headers
    const headerDefs: Array<{ lines: string[] }> = [
      { lines: ['Barcode'] },
      { lines: ['Description'] },
      { lines: ['POS Sales', 'QTY'] },
      { lines: ['Actual Qty', 'Inventory'] },
      { lines: ['EXP. DATE'] },
      { lines: ['Department'] },
      { lines: ['Ranking of item from', params.dateRangeLabel] },
    ];

    let x = MARGIN_X;
    ctx.font = `700 17px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let c = 0; c < COL_W.length; c++) {
      const w = COL_W[c];
      ctx.fillStyle = '#F8CBAD';
      ctx.fillRect(x, y, w, HEAD_H);
      ctx.strokeRect(x + 0.5, y + 0.5, w, HEAD_H);

      ctx.fillStyle = '#000000';
      const lines = headerDefs[c].lines;
      if (lines.length === 1) {
        ctx.fillText(fitCanvasText(ctx, lines[0], w - 10), x + w / 2, y + HEAD_H / 2);
      } else {
        ctx.fillText(fitCanvasText(ctx, lines[0], w - 10), x + w / 2, y + HEAD_H / 2 - 10);
        ctx.fillText(fitCanvasText(ctx, lines[1], w - 10), x + w / 2, y + HEAD_H / 2 + 10);
      }
      x += w;
    }
    y += HEAD_H;

    // Body Rows
    ctx.font = `400 16px ${FONT_FAMILY}`;
    if (pageRows.length === 0) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(MARGIN_X, y, TABLE_W, ROW_H * 2);
      ctx.strokeRect(MARGIN_X + 0.5, y + 0.5, TABLE_W - 1, ROW_H * 2);
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        'No matching items found for this branch and category filter.',
        MARGIN_X + TABLE_W / 2,
        y + ROW_H
      );
    } else {
      for (const row of pageRows) {
        x = MARGIN_X;
        const values = [
          row.barcode,
          row.description,
          String(row.posSalesQty),
          '',
          '',
          row.department,
          row.rankLabel,
        ];
        const aligns: Array<'left' | 'center'> = [
          'left',
          'left',
          'center',
          'center',
          'center',
          'left',
          'center',
        ];

        for (let c = 0; c < COL_W.length; c++) {
          const w = COL_W[c];
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(x, y, w, ROW_H);
          ctx.strokeRect(x + 0.5, y + 0.5, w, ROW_H);

          const text = values[c];
          if (text) {
            ctx.fillStyle = '#000000';
            ctx.textAlign = aligns[c];
            ctx.textBaseline = 'middle';
            const fitted = fitCanvasText(ctx, text, w - 14);
            const textX = aligns[c] === 'left' ? x + 7 : x + w / 2;
            ctx.fillText(fitted, textX, y + ROW_H / 2 + 0.5);
          }
          x += w;
        }
        y += ROW_H;
      }
    }

    const blob = await canvasToJpegBlob(canvas, 0.96);
    const filename =
      pages.length === 1
        ? `moving-item-form-${safeSlug}.jpg`
        : `moving-item-form-${safeSlug}-page-${pIdx + 1}.jpg`;
    downloadBlob(blob, filename);

    if (pIdx < pages.length - 1) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  return pages.length;
}
