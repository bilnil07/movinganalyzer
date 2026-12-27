import type {
  ABCClass,
  BranchDatasetSummary,
  BranchId,
  BranchMeta,
  MergedSKU,
  MonthKey,
  RawStockRow,
  SignalType,
  XYZClass,
} from './types.ts';

export const DEFAULT_BRANCHES: BranchMeta[] = [
  {
    id: 'domino',
    label: 'Domino Pharma',
    shortLabel: 'Domino',
    sourceLabel: 'DOMINO PHARMA',
    julFile: '/assets/aistudio/domino_pharma_07_july_2026_280e8665.csv',
    augFile: '/assets/aistudio/domino_pharma_08_aug_2026_60bad433.csv',
  },
  {
    id: 'knopper',
    label: 'Knopper Main',
    shortLabel: 'Knopper',
    sourceLabel: 'KNOPPER TRADING',
    julFile: '/assets/aistudio/knopper_main_07_JUL_2026_b0ce8d69.csv',
    augFile: '/assets/aistudio/knopper_main_08_aug_2026_0a55ff83.csv',
  },
  {
    id: 'medtrust',
    label: 'Medtrust Pharmacy (NSB)',
    shortLabel: 'Medtrust',
    sourceLabel: 'KNOPPER TRADING-NSB PHARMACY',
    julFile: '/assets/aistudio/Medtrust_Pharmacy_07_july_2026_ce521d80.csv',
    augFile: '/assets/aistudio/Medtrust_Pharmacy_08_Aug_2026_3ad0658c.csv',
  },
];

export function resolveBranchFromText(raw: string | undefined): { id: BranchId; label: string } | null {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) return null;
  const upper = cleaned.toUpperCase();

  if (upper.includes('DOMINO')) {
    return { id: 'domino', label: 'Domino Pharma' };
  }
  if (upper.includes('MEDTRUST') || upper.includes('NSB')) {
    return { id: 'medtrust', label: 'Medtrust Pharmacy (NSB)' };
  }
  if (upper.includes('KNOPPER')) {
    return { id: 'knopper', label: 'Knopper Main' };
  }

  const slug = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) return null;
  return { id: slug, label: cleaned };
}

/**
 * RFC-4180 compliant CSV line tokenizer that properly handles quoted commas
 * and escaped double quotes (e.g., `"MICROPORE 1""(3M)"`).
 */
export function parseCSVRecords(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function cleanNumber(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = val.replace(/[,\s₱$]/g, '');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeDepartment(raw: string | undefined): string {
  const cleaned = (raw ?? '').trim().toUpperCase();
  if (!cleaned) return 'UNKNOWN';
  if (cleaned === 'DEAFULT MEDS' || cleaned === 'DEFAULT MED') return 'DEFAULT MEDS';
  return cleaned;
}

function normalizeSubCategory(raw: string | undefined): string {
  const cleaned = (raw ?? '').trim().toUpperCase();
  if (!cleaned) return 'UNASSIGNED';
  return cleaned;
}

function normalizeItemCode(raw: string | undefined): string {
  return (raw ?? '').trim().toUpperCase();
}

function toIsoDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function detectPeriodDaysFromText(periodText: string): {
  month: MonthKey;
  days: number;
  startIso?: string;
  endIso?: string;
} | null {
  const trimmed = periodText.trim();
  const upper = trimmed.toUpperCase();

  // Match same-month range e.g. "January 1 - 30, 2026" or "Dec 14-21, 2026" or "Jan 1 - 7"
  const sameMonthMatch = trimmed.match(
    /^([A-Za-z]+)\s+(\d{1,2})\s*[-–]\s*(\d{1,2})(?:,?\s*(\d{4}))?$/
  );
  if (sameMonthMatch) {
    const mon = sameMonthMatch[1];
    const d1Num = sameMonthMatch[2];
    const d2Num = sameMonthMatch[3];
    const yr = sameMonthMatch[4] ?? '2026';
    const ms1 = Date.parse(`${mon} ${d1Num}, ${yr}`);
    const ms2 = Date.parse(`${mon} ${d2Num}, ${yr}`);
    if (Number.isFinite(ms1) && Number.isFinite(ms2) && ms2 >= ms1) {
      const diffDays = Math.round((ms2 - ms1) / (1000 * 60 * 60 * 24)) + 1;
      const monthKind: MonthKey =
        diffDays <= 10
          ? 'weekly'
          : diffDays >= 300
            ? 'yearly'
            : mon.toUpperCase().startsWith('JUL') && yr === '2026'
              ? '2026-07'
              : mon.toUpperCase().startsWith('AUG') && yr === '2026'
                ? '2026-08'
                : 'monthly';
      return {
        month: monthKind,
        days: Math.max(1, diffDays),
        startIso: toIsoDate(ms1),
        endIso: toIsoDate(ms2),
      };
    }
  }

  // Match cross-month same-year range e.g. "Jan 1 - Feb 5, 2026"
  const crossMonthSameYear = trimmed.match(
    /^([A-Za-z]+\s+\d{1,2})\s*[-–]\s*([A-Za-z]+\s+\d{1,2}),\s*(\d{4})$/
  );
  if (crossMonthSameYear) {
    const ms1 = Date.parse(`${crossMonthSameYear[1]}, ${crossMonthSameYear[3]}`);
    const ms2 = Date.parse(`${crossMonthSameYear[2]}, ${crossMonthSameYear[3]}`);
    if (Number.isFinite(ms1) && Number.isFinite(ms2) && ms2 >= ms1) {
      const diffDays = Math.round((ms2 - ms1) / (1000 * 60 * 60 * 24)) + 1;
      const monthKind: MonthKey =
        diffDays <= 10 ? 'weekly' : diffDays >= 300 ? 'yearly' : 'monthly';
      return {
        month: monthKind,
        days: Math.max(1, diffDays),
        startIso: toIsoDate(ms1),
        endIso: toIsoDate(ms2),
      };
    }
  }

  // Match ISO or slash date pairs e.g. "2026-01-01 - 2026-01-30" or "2026-01-01 to 2026-01-30"
  const isoPairMatch = trimmed.match(
    /^(\d{4}-\d{2}-\d{2})\s*(?:[-–]|to)\s*(\d{4}-\d{2}-\d{2})$/i
  );
  if (isoPairMatch) {
    const d1 = Date.parse(`${isoPairMatch[1]}T00:00:00`);
    const d2 = Date.parse(`${isoPairMatch[2]}T00:00:00`);
    if (Number.isFinite(d1) && Number.isFinite(d2) && d2 >= d1) {
      const diffDays = Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1;
      const monthKind: MonthKey =
        diffDays <= 10 ? 'weekly' : diffDays >= 300 ? 'yearly' : 'monthly';
      return {
        month: monthKind,
        days: Math.max(1, diffDays),
        startIso: isoPairMatch[1],
        endIso: isoPairMatch[2],
      };
    }
  }

  // Match full date pairs e.g. "AUG 1,2026 - AUG 7,2026" or "01/01/2026 - 01/30/2026"
  const parts = trimmed.split(/\s*(?:[-–]|\bto\b)\s*/i);
  if (parts.length === 2) {
    const d1 = Date.parse(parts[0].trim());
    const d2 = Date.parse(parts[1].trim());
    if (Number.isFinite(d1) && Number.isFinite(d2) && d2 >= d1) {
      const diffDays = Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1;
      if (diffDays <= 10) {
        return { month: 'weekly', days: Math.max(1, diffDays), startIso: toIsoDate(d1), endIso: toIsoDate(d2) };
      }
      if (diffDays >= 300) {
        return { month: 'yearly', days: diffDays, startIso: toIsoDate(d1), endIso: toIsoDate(d2) };
      }
      if (diffDays >= 11) {
        return { month: 'monthly', days: diffDays, startIso: toIsoDate(d1), endIso: toIsoDate(d2) };
      }
    }
  }

  if (upper.includes('WEEK')) return { month: 'weekly', days: 7 };
  if (upper.includes('YEAR') || upper.includes('ANNUAL')) return { month: 'yearly', days: 365 };

  const singleMonth = detectSingleMonthFromText(trimmed);
  if (singleMonth) {
    return {
      month:
        singleMonth.ym === '2026-07'
          ? '2026-07'
          : singleMonth.ym === '2026-08'
            ? '2026-08'
            : 'monthly',
      days: singleMonth.days,
      startIso: singleMonth.startIso,
      endIso: singleMonth.endIso,
    };
  }

  if (upper.includes('MONTH')) {
    return { month: 'monthly', days: 30 };
  }
  return null;
}

const MONTH_TOKEN_MAP: Record<string, { num: number; short: string }> = {
  JAN: { num: 1, short: 'Jan' },
  JANUARY: { num: 1, short: 'Jan' },
  FEB: { num: 2, short: 'Feb' },
  FEBRUARY: { num: 2, short: 'Feb' },
  MAR: { num: 3, short: 'Mar' },
  MARCH: { num: 3, short: 'Mar' },
  APR: { num: 4, short: 'Apr' },
  APRIL: { num: 4, short: 'Apr' },
  MAY: { num: 5, short: 'May' },
  JUN: { num: 6, short: 'Jun' },
  JUNE: { num: 6, short: 'Jun' },
  JUL: { num: 7, short: 'Jul' },
  JULY: { num: 7, short: 'Jul' },
  AUG: { num: 8, short: 'Aug' },
  AUGUST: { num: 8, short: 'Aug' },
  SEP: { num: 9, short: 'Sep' },
  SEPT: { num: 9, short: 'Sep' },
  SEPTEMBER: { num: 9, short: 'Sep' },
  OCT: { num: 10, short: 'Oct' },
  OCTOBER: { num: 10, short: 'Oct' },
  NOV: { num: 11, short: 'Nov' },
  NOVEMBER: { num: 11, short: 'Nov' },
  DEC: { num: 12, short: 'Dec' },
  DECEMBER: { num: 12, short: 'Dec' },
};

export function detectSingleMonthFromText(text: string | undefined): {
  ym: string;
  label: string;
  startIso: string;
  endIso: string;
  days: number;
} | null {
  if (!text) return null;
  const upper = text.toUpperCase();
  const matches = Array.from(
    upper.matchAll(
      /(?:^|[^A-Z])(JANUARY|JAN|FEBRUARY|FEB|MARCH|MAR|APRIL|APR|MAY|JUNE|JUN|JULY|JUL|AUGUST|AUG|SEPTEMBER|SEPT|SEP|OCTOBER|OCT|NOVEMBER|NOV|DECEMBER|DEC)(?:[^A-Z]|$)/g
    )
  );
  if (matches.length === 0) return null;

  const uniqueMonths = new Set<number>();
  let matchedShort = 'Jan';
  for (const m of matches) {
    const token = m[1];
    const info = MONTH_TOKEN_MAP[token];
    if (info) {
      uniqueMonths.add(info.num);
      matchedShort = info.short;
    }
  }
  if (uniqueMonths.size !== 1) return null;

  const monthNum = Array.from(uniqueMonths)[0];
  const yearMatch = upper.match(/\b(20\d{2})\b/);
  const yearNum = yearMatch ? Number.parseInt(yearMatch[1], 10) : 2026;
  const days = new Date(yearNum, monthNum, 0).getDate();
  const mm = String(monthNum).padStart(2, '0');
  const dd = String(days).padStart(2, '0');
  const ym = `${yearNum}-${mm}`;
  return {
    ym,
    label: `${matchedShort} ${yearNum}`,
    startIso: `${ym}-01`,
    endIso: `${ym}-${dd}`,
    days,
  };
}

export interface ParseCSVOptions {
  fileName?: string;
  isUploaded?: boolean;
  customBranchLabel?: string;
  periodDays?: number;
  customDateRangeLabel?: string;
  startIso?: string;
  endIso?: string;
}

export function parsePOSReportCSV(
  csvText: string,
  branchId: BranchId | 'auto',
  month: MonthKey | 'auto',
  options?: ParseCSVOptions
): {
  rows: RawStockRow[];
  periodLabel: string;
  detectedDateRange?: string;
  detectedStartIso?: string;
  detectedEndIso?: string;
  detectedBranches: Array<{ id: BranchId; label: string }>;
  detectedMonth: MonthKey;
} {
  const records = parseCSVRecords(csvText);
  let headerIdx = -1;
  let periodLabel =
    options?.customDateRangeLabel?.trim() ||
    (month === '2026-07' ? 'Jul 2026' : month === 'weekly' ? 'Weekly' : month === 'yearly' ? 'Yearly' : 'Aug 2026');

  let colDateRange = -1;
  let colCode = -1;
  let colDesc = -1;
  let colQty = -1;
  let colSales = -1;
  let colPrice = -1;
  let colDept = -1;
  let colSub = -1;
  let colBranch = -1;
  let colRank = -1;

  let headerBranch: { id: BranchId; label: string } | null = null;
  let detectedPeriod: { month: MonthKey; days: number; startIso?: string; endIso?: string } | null =
    null;

  for (let i = 0; i < Math.min(records.length, 20); i++) {
    const rawCells = records[i];
    const rec = rawCells.map((c) => c.trim().toUpperCase());
    const joined = rec.join(' ');

    if (!headerBranch && i < 6) {
      const firstCellUpper = (rawCells[0] ?? '').trim().toUpperCase();
      if (firstCellUpper === 'BRANCH:' || firstCellUpper === 'BRANCH') {
        const branchVal = rawCells
          .slice(1)
          .map((c) => c.trim())
          .find(Boolean);
        if (branchVal) {
          const resolved = resolveBranchFromText(branchVal);
          if (resolved) headerBranch = resolved;
        }
      } else {
        const nonEmpty = rawCells.map((c) => c.trim()).filter(Boolean);
        const lineText = nonEmpty.join(' ');
        if (
          lineText &&
          !lineText.toUpperCase().includes('TOP ') &&
          !lineText.toUpperCase().includes('FOR THE PERIOD') &&
          !lineText.toUpperCase().includes('ITEM CODE') &&
          !lineText.toUpperCase().includes('DATE RANGE')
        ) {
          const resolved = resolveBranchFromText(lineText);
          if (resolved) headerBranch = resolved;
        }
      }
    }

    if (joined.includes('FOR THE PERIOD:')) {
      const match = rawCells.join(' ').match(/FOR THE PERIOD:\s*(.+)/i);
      if (match?.[1]) {
        periodLabel = match[1].replace(/\s+/g, ' ').trim();
        detectedPeriod = detectPeriodDaysFromText(periodLabel);
      }
    }

    const foundCode = rec.findIndex(
      (c) => c === 'ITEM CODE' || c === 'SKU' || c === 'CODE' || c === 'SYMBOL' || c === 'PRODUCT CODE'
    );
    const foundDesc = rec.findIndex(
      (c) =>
        c.includes('DESC') ||
        c === 'ITEM' ||
        c === 'ITEM NAME' ||
        c === 'PRODUCT' ||
        c === 'PRODUCT NAME' ||
        c === 'NAME'
    );
    const foundQty = rec.findIndex(
      (c) => c.includes('QTY') || c.includes('VOLUME') || c.includes('QUANTITY') || c === 'UNITS'
    );
    const foundSales = rec.findIndex(
      (c) =>
        c.includes('GROSS') ||
        c.includes('SALES') ||
        c.includes('REVENUE') ||
        c.includes('AMOUNT') ||
        c === 'VALUE' ||
        c === 'TOTAL'
    );

    if ((foundCode !== -1 || foundDesc !== -1) && (foundQty !== -1 || foundSales !== -1)) {
      headerIdx = i;
      colDateRange = rec.findIndex(
        (c) => c === 'DATE RANGE' || c === 'DATERANGE' || c === 'PERIOD' || c === 'DATE'
      );
      colCode = foundCode;
      colDesc = foundDesc !== -1 ? foundDesc : foundCode + 1;
      colQty = foundQty !== -1 ? foundQty : (foundCode !== -1 ? foundCode : foundDesc) + 1;
      colSales = foundSales;
      colPrice = rec.findIndex((c) => c === 'PRICE' || c.includes('UNIT PRICE'));
      colDept = rec.findIndex(
        (c) => c.includes('DEPT') || c.includes('DEPARTMENT') || c.includes('SECTOR') || c === 'CATEGORY'
      );
      colSub = rec.findIndex((c) => c.includes('SUB') || c === 'SUB-CATEGORY' || c === 'SUBCATEGORY');
      colBranch = rec.findIndex(
        (c) => c === 'BRANCH' || c.includes('BRANCH') || c === 'STORE' || c === 'LOCATION' || c === 'OUTLET'
      );
      colRank = rec.findIndex((c) => c === 'RANK');
      break;
    }
  }

  // Fallback to standard POS layout if no header detected
  if (headerIdx === -1) {
    colCode = 1;
    colDesc = 2;
    colQty = 3;
    colSales = 4;
    colDept = 5;
    colSub = 6;
    colRank = 7;
  }

  const startIdx = headerIdx === -1 ? 8 : headerIdx + 1;

  // Peek at Date Range column on first valid data row when header had no FOR THE PERIOD
  let detectedDateRange = options?.customDateRangeLabel?.trim() || undefined;
  if (colDateRange >= 0) {
    for (let i = startIdx; i < Math.min(records.length, startIdx + 5); i++) {
      const cell = (records[i]?.[colDateRange] ?? '').trim();
      if (cell) {
        if (!detectedDateRange) detectedDateRange = cell;
        if (!detectedPeriod) detectedPeriod = detectPeriodDaysFromText(cell);
        if (!options?.customDateRangeLabel) periodLabel = cell;
        break;
      }
    }
  }

  // Also inspect filename for branch/period hints
  const fileBranchHint = options?.fileName
    ? resolveBranchFromText(options.fileName.replace(/[_.-]+/g, ' '))
    : null;
  const fileHintIsKnown =
    fileBranchHint &&
    (fileBranchHint.id === 'domino' || fileBranchHint.id === 'knopper' || fileBranchHint.id === 'medtrust');

  const lowerName = (options?.fileName ?? '').toLowerCase();
  const cleanedFileName = options?.fileName ? options.fileName.replace(/[_.-]+/g, ' ') : '';
  const fileMonthHint =
    !detectedPeriod && cleanedFileName ? detectSingleMonthFromText(cleanedFileName) : null;
  const isFileWeeklyOrYearly =
    lowerName.includes('week') ||
    /\bwk\b/.test(lowerName) ||
    lowerName.includes('year') ||
    lowerName.includes('annual') ||
    /\byr\b/.test(lowerName);

  if (!detectedPeriod && fileMonthHint && !isFileWeeklyOrYearly) {
    detectedPeriod = {
      month:
        fileMonthHint.ym === '2026-07'
          ? '2026-07'
          : fileMonthHint.ym === '2026-08'
            ? '2026-08'
            : 'monthly',
      days: fileMonthHint.days,
      startIso: fileMonthHint.startIso,
      endIso: fileMonthHint.endIso,
    };
    if (!detectedDateRange) detectedDateRange = fileMonthHint.label;
    if (!options?.customDateRangeLabel && month === 'auto') periodLabel = fileMonthHint.label;
  } else if (!detectedDateRange && fileMonthHint && !options?.customDateRangeLabel) {
    detectedDateRange = fileMonthHint.label;
  }

  const resolvedMonth: MonthKey =
    month === 'auto'
      ? detectedPeriod?.month ??
        (lowerName.includes('week') || /\bwk\b/.test(lowerName)
          ? 'weekly'
          : lowerName.includes('year') || lowerName.includes('annual') || /\byr\b/.test(lowerName)
            ? 'yearly'
            : lowerName.includes('month') || fileMonthHint !== null
              ? 'monthly'
              : 'weekly')
      : month;

  const periodDays =
    options?.periodDays ??
    detectedPeriod?.days ??
    (resolvedMonth === 'weekly' ? 7 : resolvedMonth === 'yearly' ? 365 : 31);

  const fallbackBranch: { id: BranchId; label: string } =
    branchId !== 'auto'
      ? {
          id: branchId,
          label:
            options?.customBranchLabel?.trim() ||
            DEFAULT_BRANCHES.find((b) => b.id === branchId)?.label ||
            branchId,
        }
      : headerBranch ??
        (fileHintIsKnown ? fileBranchHint : null) ?? {
          id: 'custom',
          label: options?.customBranchLabel?.trim() || 'Uploaded Branch',
        };

  const aggregated = new Map<string, RawStockRow>();
  const detectedBranchesMap = new Map<BranchId, string>();
  const uploadedAt = options?.isUploaded ? Date.now() : undefined;

  for (let i = startIdx; i < records.length; i++) {
    const rec = records[i];
    if (!rec || rec.length < 2) continue;

    // Skip summary TOTAL footer rows regardless of which leading column says TOTAL
    if (rec.slice(0, 5).some((c) => c.trim().toUpperCase() === 'TOTAL')) continue;

    const rawDesc = colDesc >= 0 ? (rec[colDesc] ?? '').trim() : '';
    const rawCode = colCode >= 0 ? normalizeItemCode(rec[colCode]) : '';
    const description = rawDesc || rawCode;
    const itemCode =
      rawCode ||
      description
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .slice(0, 18);

    if (!itemCode || !description) continue;
    if (itemCode === 'TOTAL' || description.toUpperCase() === 'TOTAL') continue;

    const qtySold = colQty >= 0 ? cleanNumber(rec[colQty]) : 0;
    const unitPrice = colPrice >= 0 ? cleanNumber(rec[colPrice]) : 0;
    let grossSales = colSales >= 0 ? cleanNumber(rec[colSales]) : 0;
    if (grossSales <= 0 && qtySold > 0 && unitPrice > 0) {
      grossSales = qtySold * unitPrice;
    }

    if (qtySold <= 0 && grossSales <= 0) continue;

    let rowBranch = fallbackBranch;
    if (colBranch >= 0) {
      const cellBranch = resolveBranchFromText(rec[colBranch]);
      if (cellBranch) rowBranch = cellBranch;
    }
    detectedBranchesMap.set(rowBranch.id, rowBranch.label);

    const rowDateRangeRaw = colDateRange >= 0 ? (rec[colDateRange] ?? '').trim() : '';
    const rowDateRange = options?.customDateRangeLabel?.trim() || rowDateRangeRaw || detectedDateRange;
    const rowPeriodInfo =
      month === 'auto' && rowDateRangeRaw ? detectPeriodDaysFromText(rowDateRangeRaw) : null;
    const rowMonth = rowPeriodInfo?.month ?? resolvedMonth;
    const rowPeriodDays = options?.periodDays ?? rowPeriodInfo?.days ?? periodDays;
    const rowStartIso =
      options?.startIso ??
      rowPeriodInfo?.startIso ??
      detectedPeriod?.startIso ??
      (rowMonth === '2026-07' ? '2026-07-01' : rowMonth === '2026-08' ? '2026-08-01' : undefined);
    const rowEndIso =
      options?.endIso ??
      rowPeriodInfo?.endIso ??
      detectedPeriod?.endIso ??
      (rowMonth === '2026-07' ? '2026-07-31' : rowMonth === '2026-08' ? '2026-08-31' : undefined);

    const department = colDept >= 0 ? normalizeDepartment(rec[colDept]) : 'UNKNOWN';
    const subCategory = colSub >= 0 ? normalizeSubCategory(rec[colSub]) : 'UNASSIGNED';
    const rank = colRank >= 0 ? Math.max(0, Math.round(cleanNumber(rec[colRank]))) : i - startIdx + 1;

    const aggKey = `${rowBranch.id}::${rowMonth}::${rowStartIso ?? rowDateRange ?? ''}::${rowEndIso ?? ''}::${itemCode}`;
    const existing = aggregated.get(aggKey);
    if (existing) {
      existing.qtySold += qtySold;
      existing.grossSales += grossSales;
      if (existing.department === 'UNKNOWN' && department !== 'UNKNOWN') existing.department = department;
      if (existing.subCategory === 'UNASSIGNED' && subCategory !== 'UNASSIGNED') existing.subCategory = subCategory;
      if (rank > 0 && (existing.rank === 0 || rank < existing.rank)) existing.rank = rank;
    } else {
      aggregated.set(aggKey, {
        branchId: rowBranch.id,
        branchLabel: rowBranch.label,
        month: rowMonth,
        periodDays: rowPeriodDays,
        dateRange: rowDateRange,
        startIso: rowStartIso,
        endIso: rowEndIso,
        isUploaded: options?.isUploaded,
        uploadedAt,
        itemCode,
        description,
        qtySold,
        grossSales,
        department,
        subCategory,
        rank,
      });
    }
  }

  return {
    rows: Array.from(aggregated.values()),
    periodLabel,
    detectedDateRange,
    detectedStartIso: options?.startIso ?? detectedPeriod?.startIso,
    detectedEndIso: options?.endIso ?? detectedPeriod?.endIso,
    detectedBranches: Array.from(detectedBranchesMap.entries()).map(([id, label]) => ({ id, label })),
    detectedMonth: resolvedMonth,
  };
}

export interface ConsolidatedStockItem {
  itemCode: string;
  description: string;
  department: string;
  subCategory: string;
  qty: number;
  amount: number;
  minRank: number;
  hasUploadedData: boolean;
}

export function inclusiveDayCount(fromIso: string, toIso: string): number {
  const t1 = Date.parse(`${fromIso}T00:00:00`);
  const t2 = Date.parse(`${toIso}T00:00:00`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 1;
  return Math.max(1, Math.abs(Math.round((t2 - t1) / 86400000)) + 1);
}

export function resolveRowCalendarRange(r: RawStockRow): {
  startIso?: string;
  endIso?: string;
  days?: number;
} {
  let startIso = r.startIso;
  let endIso = r.endIso;
  let days = r.periodDays;

  if ((!startIso || !endIso) && r.dateRange) {
    const parsed = detectPeriodDaysFromText(r.dateRange);
    if (parsed) {
      startIso = startIso ?? parsed.startIso;
      endIso = endIso ?? parsed.endIso;
      days = days ?? parsed.days;
    }
  }
  if (!startIso || !endIso) {
    if (r.month === '2026-07') {
      startIso = '2026-07-01';
      endIso = '2026-07-31';
      days = days ?? 31;
    } else if (r.month === '2026-08') {
      startIso = '2026-08-01';
      endIso = '2026-08-31';
      days = days ?? 31;
    }
  }
  return { startIso, endIso, days };
}

export function consolidateStockRowsByDateRange(
  rawRows: RawStockRow[],
  selectedBranch: BranchId | 'all',
  fromIso: string,
  toIso: string,
  options?: { allowUndatedCadenceFallback?: boolean; rangeDaysOverride?: number }
): { items: ConsolidatedStockItem[]; windowDays: number; matchedCalendar: boolean } {
  const orderedFrom = fromIso <= toIso ? fromIso : toIso;
  const orderedTo = fromIso <= toIso ? toIso : fromIso;
  const windowDays = options?.rangeDaysOverride ?? inclusiveDayCount(orderedFrom, orderedTo);

  const scoped =
    selectedBranch === 'all' ? rawRows : rawRows.filter((r) => r.branchId === selectedBranch);
  if (scoped.length === 0) {
    return { items: [], windowDays, matchedCalendar: false };
  }

  const withDates = scoped.map((row) => ({
    row,
    range: resolveRowCalendarRange(row),
  }));

  const aggregate = (
    entries: Array<{ row: RawStockRow; scale: number }>,
    roundScaled: boolean
  ): ConsolidatedStockItem[] => {
    const map = new Map<string, ConsolidatedStockItem>();
    for (const { row, scale } of entries) {
      const existing = map.get(row.itemCode);
      const scaledQty = row.qtySold * scale;
      const scaledSales = row.grossSales * scale;
      if (existing) {
        existing.qty += scaledQty;
        existing.amount += scaledSales;
        if (row.isUploaded) existing.hasUploadedData = true;
        if (existing.department === 'UNKNOWN' && row.department !== 'UNKNOWN') {
          existing.department = row.department;
        }
        if (existing.subCategory === 'UNASSIGNED' && row.subCategory !== 'UNASSIGNED') {
          existing.subCategory = row.subCategory;
        }
        if (row.description.length > existing.description.length && existing.description.length < 10) {
          existing.description = row.description;
        }
        if (row.rank > 0 && (existing.minRank === 0 || row.rank < existing.minRank)) {
          existing.minRank = row.rank;
        }
      } else {
        map.set(row.itemCode, {
          itemCode: row.itemCode,
          description: row.description,
          department: row.department,
          subCategory: row.subCategory,
          qty: scaledQty,
          amount: scaledSales,
          minRank: row.rank,
          hasUploadedData: Boolean(row.isUploaded),
        });
      }
    }

    const items = Array.from(map.values());
    for (const item of items) {
      if (roundScaled) {
        item.qty = item.qty > 0 ? Math.max(1, Math.round(item.qty)) : 0;
      } else {
        item.qty = Number.isInteger(item.qty) ? item.qty : Number(item.qty.toFixed(2));
      }
    }
    return items;
  };

  // Priority 1: Rows whose calendar range falls completely inside [orderedFrom, orderedTo]
  const exactContained = withDates
    .filter(
      ({ range }) =>
        Boolean(range.startIso && range.endIso) &&
        range.startIso! >= orderedFrom &&
        range.endIso! <= orderedTo
    )
    .map(({ row }) => ({ row, scale: 1 }));

  if (exactContained.length > 0) {
    return {
      items: aggregate(exactContained, false),
      windowDays,
      matchedCalendar: true,
    };
  }

  // Priority 2: Overlapping calendar rows (proportional scaling only for partial sub-ranges)
  const overlapping = withDates
    .filter(
      ({ range }) =>
        Boolean(range.startIso && range.endIso) &&
        range.startIso! <= orderedTo &&
        range.endIso! >= orderedFrom
    )
    .map(({ row, range }) => {
      const s = range.startIso!;
      const e = range.endIso!;
      const overlapStart = s > orderedFrom ? s : orderedFrom;
      const overlapEnd = e < orderedTo ? e : orderedTo;
      const overlapDays = inclusiveDayCount(overlapStart, overlapEnd);
      const sourceDays = range.days ?? inclusiveDayCount(s, e);
      const scale = overlapDays >= sourceDays ? 1 : overlapDays / sourceDays;
      return { row, scale };
    });

  if (overlapping.length > 0) {
    const allExact = overlapping.every((o) => o.scale === 1);
    return {
      items: aggregate(overlapping, !allExact),
      windowDays,
      matchedCalendar: true,
    };
  }

  // Priority 3: Uploaded rows without explicit calendar dates matching the requested cadence
  if (options?.allowUndatedCadenceFallback !== false) {
    const targetCadence = windowDays <= 10 ? 'weekly' : windowDays >= 300 ? 'yearly' : 'monthly';
    const undatedMatching = withDates
      .filter(({ row, range }) => {
        if (range.startIso && range.endIso) return false;
        const rowCadence =
          row.month === 'weekly' ? 'weekly' : row.month === 'yearly' ? 'yearly' : 'monthly';
        return rowCadence === targetCadence;
      })
      .map(({ row, range }) => {
        const srcDays =
          range.days ?? (targetCadence === 'weekly' ? 7 : targetCadence === 'yearly' ? 365 : 30);
        const sameStandardWindow =
          srcDays === windowDays ||
          (targetCadence === 'weekly' && windowDays <= 8 && srcDays <= 8) ||
          (targetCadence === 'monthly' &&
            windowDays >= 28 &&
            windowDays <= 31 &&
            srcDays >= 28 &&
            srcDays <= 31) ||
          (targetCadence === 'yearly' && windowDays >= 365 && srcDays >= 365);
        return { row, scale: sameStandardWindow ? 1 : windowDays / srcDays };
      });

    if (undatedMatching.length > 0) {
      const allExact = undatedMatching.every((o) => o.scale === 1);
      return {
        items: aggregate(undatedMatching, !allExact),
        windowDays,
        matchedCalendar: true,
      };
    }
  }

  return { items: [], windowDays, matchedCalendar: false };
}

function classifySignal(
  momSalesPct: number,
  julSales: number,
  augSales: number,
  weeklySales: number
): SignalType {
  if (julSales === 0 && (augSales > 0 || weeklySales > 0)) return 'SURGE';
  if (momSalesPct >= 30) return 'SURGE';
  if (momSalesPct >= 10) return 'ACCELERATING';
  if (momSalesPct >= -10) return 'STABLE';
  if (momSalesPct >= -25) return 'COOLING';
  return 'DECLINE';
}

function classifyXYZ(volatility: number): XYZClass {
  if (volatility <= 0.22) return 'X';
  if (volatility <= 0.55) return 'Y';
  return 'Z';
}

/**
 * Merges July, August, and uploaded weekly/monthly/yearly rows across all or a selected branch
 * into unified SKU records with ABC-XYZ inventory classification, MoM velocity, volatility, and signals.
 */
export function buildMergedSKUs(
  allRows: RawStockRow[],
  selectedBranch: BranchId | 'all'
): MergedSKU[] {
  const filtered =
    selectedBranch === 'all' ? allRows : allRows.filter((r) => r.branchId === selectedBranch);

  const map = new Map<string, MergedSKU>();

  for (const row of filtered) {
    let entry = map.get(row.itemCode);
    if (!entry) {
      entry = {
        id: row.itemCode,
        itemCode: row.itemCode,
        description: row.description,
        department: row.department,
        subCategory: row.subCategory,
        branches: {},
        julQty: 0,
        augQty: 0,
        weeklyQty: 0,
        yearlyQty: 0,
        totalQty: 0,
        julSales: 0,
        augSales: 0,
        weeklySales: 0,
        yearlySales: 0,
        totalSales: 0,
        avgUnitPrice: 0,
        dailyRunRateQty: 0,
        dailyRunRateSales: 0,
        momQtyPct: 0,
        momSalesPct: 0,
        volatility: 0.15,
        revenueSharePct: 0,
        abcClass: 'C',
        xyzClass: 'X',
        signal: 'STABLE',
        rank: 0,
        hasUploadedData: false,
      };
      map.set(row.itemCode, entry);
    }

    if (row.isUploaded) {
      entry.hasUploadedData = true;
    }
    if (entry.department === 'UNKNOWN' && row.department !== 'UNKNOWN') {
      entry.department = row.department;
    }
    if (entry.subCategory === 'UNASSIGNED' && row.subCategory !== 'UNASSIGNED') {
      entry.subCategory = row.subCategory;
    }
    if (row.description.length > entry.description.length && entry.description.length < 10) {
      entry.description = row.description;
    }

    if (!entry.branches[row.branchId]) {
      entry.branches[row.branchId] = {
        julQty: 0,
        augQty: 0,
        weeklyQty: 0,
        julSales: 0,
        augSales: 0,
        weeklySales: 0,
      };
    }

    if (row.month === '2026-07') {
      entry.julQty += row.qtySold;
      entry.julSales += row.grossSales;
      entry.branches[row.branchId].julQty += row.qtySold;
      entry.branches[row.branchId].julSales += row.grossSales;
    } else if (row.month === 'weekly') {
      entry.weeklyQty += row.qtySold;
      entry.weeklySales += row.grossSales;
      entry.branches[row.branchId].weeklyQty += row.qtySold;
      entry.branches[row.branchId].weeklySales += row.grossSales;
    } else if (row.month === 'yearly') {
      entry.yearlyQty += row.qtySold;
      entry.yearlySales += row.grossSales;
      // Also estimate monthly contribution if no monthly rows exist
    } else {
      // '2026-08' or 'monthly'
      entry.augQty += row.qtySold;
      entry.augSales += row.grossSales;
      entry.branches[row.branchId].augQty += row.qtySold;
      entry.branches[row.branchId].augSales += row.grossSales;
    }
  }

  const list = Array.from(map.values());
  let grandTotalSales = 0;

  for (const item of list) {
    const baseMonthlyQty = item.julQty + item.augQty;
    const baseMonthlySales = item.julSales + item.augSales;

    item.totalQty =
      baseMonthlyQty > 0 ? baseMonthlyQty : item.weeklyQty > 0 ? item.weeklyQty : item.yearlyQty;
    item.totalSales =
      baseMonthlySales > 0
        ? baseMonthlySales
        : item.weeklySales > 0
          ? item.weeklySales
          : item.yearlySales;

    // Daily run rate prefers uploaded weekly velocity when present, else August pace, else yearly/total
    if (item.weeklySales > 0 || item.weeklyQty > 0) {
      item.dailyRunRateQty = item.weeklyQty / 7;
      item.dailyRunRateSales = item.weeklySales / 7;
    } else if (item.augSales > 0 || item.augQty > 0) {
      item.dailyRunRateQty = item.augQty / 31;
      item.dailyRunRateSales = item.augSales / 31;
    } else if (item.yearlySales > 0 || item.yearlyQty > 0) {
      item.dailyRunRateQty = item.yearlyQty / 365;
      item.dailyRunRateSales = item.yearlySales / 365;
    } else {
      item.dailyRunRateQty = item.totalQty / 31;
      item.dailyRunRateSales = item.totalSales / 31;
    }

    const totalForPriceQty = item.julQty + item.augQty + item.weeklyQty + item.yearlyQty;
    const totalForPriceSales = item.julSales + item.augSales + item.weeklySales + item.yearlySales;
    item.avgUnitPrice = totalForPriceQty > 0 ? totalForPriceSales / totalForPriceQty : 0;

    // Monthly comparison or weekly-vs-baseline comparison
    const augEquivalentSales = item.augSales > 0 ? item.augSales : item.weeklySales * (30 / 7);
    const augEquivalentQty = item.augQty > 0 ? item.augQty : item.weeklyQty * (30 / 7);

    if (item.julQty > 0) {
      item.momQtyPct = ((augEquivalentQty - item.julQty) / item.julQty) * 100;
    } else if (augEquivalentQty > 0) {
      item.momQtyPct = 100;
    }

    if (item.julSales > 0) {
      item.momSalesPct = ((augEquivalentSales - item.julSales) / item.julSales) * 100;
    } else if (augEquivalentSales > 0) {
      item.momSalesPct = 100;
    }

    // Ranking sales normalized to monthly equivalent so weekly-only uploads sort fairly alongside monthly SKUs
    const rankingSales =
      baseMonthlySales > 0 ? baseMonthlySales : item.dailyRunRateSales * 30;
    grandTotalSales += rankingSales;

    const clampedMom = Math.abs(item.momSalesPct);
    const twoPointMean = (item.julSales + augEquivalentSales) / 2;
    const twoPointStd = Math.sqrt(
      (Math.pow(item.julSales - twoPointMean, 2) +
        Math.pow(augEquivalentSales - twoPointMean, 2)) /
        2
    );
    const cv = twoPointMean > 0 ? twoPointStd / twoPointMean : 0.4;

    const branchVals = Object.values(item.branches).map(
      (b) => b.julSales + b.augSales + b.weeklySales
    );
    let branchCv = 0;
    if (branchVals.length > 1) {
      const bMean = branchVals.reduce((s, v) => s + v, 0) / branchVals.length;
      const bVar =
        branchVals.reduce((s, v) => s + Math.pow(v - bMean, 2), 0) / branchVals.length;
      branchCv = bMean > 0 ? Math.min(0.8, Math.sqrt(bVar) / bMean) * 0.25 : 0;
    }

    item.volatility = Math.min(
      1.5,
      Math.max(0.06, cv * 0.85 + Math.min(clampedMom / 250, 0.35) + branchCv)
    );
    item.xyzClass = classifyXYZ(item.volatility);
    item.signal = classifySignal(item.momSalesPct, item.julSales, item.augSales, item.weeklySales);
  }

  // Sort by monthly-normalized revenue descending for Pareto ABC assignment & ranking
  list.sort((a, b) => {
    const aNorm = a.julSales + a.augSales > 0 ? a.julSales + a.augSales : a.dailyRunRateSales * 30;
    const bNorm = b.julSales + b.augSales > 0 ? b.julSales + b.augSales : b.dailyRunRateSales * 30;
    return bNorm - aNorm;
  });

  let cumulative = 0;
  list.forEach((item, idx) => {
    item.rank = idx + 1;
    const itemNorm =
      item.julSales + item.augSales > 0 ? item.julSales + item.augSales : item.dailyRunRateSales * 30;
    item.revenueSharePct = grandTotalSales > 0 ? (itemNorm / grandTotalSales) * 100 : 0;
    cumulative += item.revenueSharePct;
    let abc: ABCClass = 'C';
    if (cumulative <= 80) abc = 'A';
    else if (cumulative <= 95) abc = 'B';
    item.abcClass = abc;
  });

  return list;
}

export function collectAllBranches(allRows: RawStockRow[]): BranchMeta[] {
  const map = new Map<BranchId, BranchMeta>();
  for (const b of DEFAULT_BRANCHES) {
    map.set(b.id, b);
  }
  for (const row of allRows) {
    if (!map.has(row.branchId)) {
      const label = row.branchLabel || row.branchId;
      map.set(row.branchId, {
        id: row.branchId,
        label,
        shortLabel: label.slice(0, 14),
        sourceLabel: label.toUpperCase(),
        isCustom: true,
      });
    }
  }
  return Array.from(map.values());
}

export function computeBranchSummaries(
  allRows: RawStockRow[],
  branches: BranchMeta[]
): BranchDatasetSummary[] {
  return branches.map((b) => {
    const rows = allRows.filter((r) => r.branchId === b.id);
    const skuSet = new Set<string>();
    let julQty = 0;
    let augQty = 0;
    let weeklyQty = 0;
    let julSales = 0;
    let augSales = 0;
    let weeklySales = 0;

    for (const r of rows) {
      skuSet.add(r.itemCode);
      if (r.month === '2026-07') {
        julQty += r.qtySold;
        julSales += r.grossSales;
      } else if (r.month === 'weekly') {
        weeklyQty += r.qtySold;
        weeklySales += r.grossSales;
      } else {
        augQty += r.qtySold;
        augSales += r.grossSales;
      }
    }

    return {
      branchId: b.id,
      label: b.label,
      julQty,
      augQty,
      weeklyQty,
      julSales,
      augSales,
      weeklySales,
      skuCount: skuSet.size,
      momSalesPct: julSales > 0 ? ((augSales - julSales) / julSales) * 100 : 0,
      momQtyPct: julQty > 0 ? ((augQty - julQty) / julQty) * 100 : 0,
      periodLabel: weeklySales > 0 ? 'Jul – Aug + Weekly' : 'Jul – Aug 2026',
    };
  });
}

function resolveClientAssetUrl(assetPath: string): string {
  const clean = assetPath.replace(/^\/+/, '');
  return `./${clean}`;
}

export async function loadAllDefaultDatasets(): Promise<RawStockRow[]> {
  const fetches: Promise<RawStockRow[]>[] = [];

  for (const branch of DEFAULT_BRANCHES) {
    if (branch.julFile) {
      const julUrl = resolveClientAssetUrl(branch.julFile);
      fetches.push(
        fetch(julUrl)
          .then((res) => {
            if (!res.ok) throw new Error(`Failed to load ${julUrl}`);
            return res.text();
          })
          .then((txt) => parsePOSReportCSV(txt, branch.id, '2026-07').rows)
      );
    }
    if (branch.augFile) {
      const augUrl = resolveClientAssetUrl(branch.augFile);
      fetches.push(
        fetch(augUrl)
          .then((res) => {
            if (!res.ok) throw new Error(`Failed to load ${augUrl}`);
            return res.text();
          })
          .then((txt) => parsePOSReportCSV(txt, branch.id, '2026-08').rows)
      );
    }
  }

  const results = await Promise.all(fetches);
  return results.flat();
}
