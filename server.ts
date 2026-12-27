import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import {
  buildMergedSKUs,
  DEFAULT_BRANCHES,
  parsePOSReportCSV,
} from './src/lib/csvParser.ts';
import type { BranchId, MergedSKU, RawStockRow, SignalType } from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const PUBLIC_ASSETS_ROOT = path.resolve(__dirname, 'public');

const ALLOWED_BRANCHES = new Set<string>(['all', 'domino', 'knopper', 'medtrust']);
const ALLOWED_SIGNALS = new Set<SignalType>([
  'SURGE',
  'ACCELERATING',
  'STABLE',
  'COOLING',
  'DECLINE',
]);

// Load and cache the 6 bundled CSV reports using path-confined file access
function loadServerDataset(): RawStockRow[] {
  const allRows: RawStockRow[] = [];

  for (const branch of DEFAULT_BRANCHES) {
    const files: Array<{ rel: string | undefined; month: '2026-07' | '2026-08' }> = [
      { rel: branch.julFile, month: '2026-07' },
      { rel: branch.augFile, month: '2026-08' },
    ];

    for (const entry of files) {
      if (!entry.rel) continue;
      const safeRel = entry.rel.replace(/^\/+/, '');
      const fullPath = path.resolve(PUBLIC_ASSETS_ROOT, safeRel);
      if (!fullPath.startsWith(PUBLIC_ASSETS_ROOT + path.sep)) {
        continue;
      }
      if (!fs.existsSync(fullPath)) continue;
      const csvText = fs.readFileSync(fullPath, 'utf8');
      const parsed = parsePOSReportCSV(csvText, branch.id, entry.month);
      allRows.push(...parsed.rows);
    }
  }

  return allRows;
}

const serverRawRows = loadServerDataset();
const mergedCache = new Map<string, MergedSKU[]>();

function getMergedForBranch(branch: string): MergedSKU[] {
  const key = ALLOWED_BRANCHES.has(branch) ? branch : 'all';
  const cached = mergedCache.get(key);
  if (cached) return cached;
  const computed = buildMergedSKUs(serverRawRows, key as BranchId | 'all');
  mergedCache.set(key, computed);
  return computed;
}

function isPrivateOrBlockedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrBlockedIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fe80:')) return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrBlockedIPv4(mapped);
  }
  return false;
}

function isBlockedIP(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateOrBlockedIPv4(ip);
  if (family === 6) return isPrivateOrBlockedIPv6(ip);
  return true;
}

async function validateWebhookTarget(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Only http:// and https:// webhook URLs are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Webhook URLs must not include embedded credentials.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return { ok: false, reason: 'Private or local webhook destinations are blocked.' };
  }

  // Literal IP check
  if (net.isIP(hostname) !== 0) {
    if (isBlockedIP(hostname)) {
      return { ok: false, reason: 'Private, loopback, or metadata IP addresses are blocked.' };
    }
    return { ok: true, url: parsed };
  }

  // Resolve DNS records and reject if any resolved address is private/blocked
  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, reason: 'Could not resolve webhook hostname.' };
    }
    for (const rec of records) {
      if (isBlockedIP(rec.address)) {
        return { ok: false, reason: 'Webhook hostname resolves to a blocked private or local IP.' };
      }
    }
  } catch {
    return { ok: false, reason: 'Could not resolve webhook hostname.' };
  }

  return { ok: true, url: parsed };
}

function escapeCSV(val: string | number): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function sanitizeQueryLimit(raw: unknown, fallback = 50, max = 500): number {
  const parsed = Number.parseInt(String(raw ?? fallback), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Basic security headers for API and HTML responses
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/bot/stocks', (req: Request, res: Response) => {
    const branchParam = String(req.query.branch ?? 'all').toLowerCase();
    const branch = ALLOWED_BRANCHES.has(branchParam) ? branchParam : 'all';
    const deptFilter = String(req.query.dept ?? '').trim().toUpperCase();
    const signalFilter = String(req.query.signal ?? '').trim().toUpperCase();
    const q = String(req.query.q ?? '').trim().toUpperCase();
    const limit = sanitizeQueryLimit(req.query.limit, 50, 500);

    let items = getMergedForBranch(branch);
    if (deptFilter && deptFilter !== 'ALL') {
      items = items.filter((i) => i.department === deptFilter);
    }
    if (signalFilter && ALLOWED_SIGNALS.has(signalFilter as SignalType)) {
      items = items.filter((i) => i.signal === signalFilter);
    }
    if (q) {
      items = items.filter(
        (i) => i.itemCode.includes(q) || i.description.toUpperCase().includes(q)
      );
    }

    res.json({
      source: 'velox-stock-analyzer',
      branch,
      generatedAt: new Date().toISOString(),
      totalMatched: items.length,
      returned: Math.min(items.length, limit),
      data: items.slice(0, limit).map((i) => ({
        rank: i.rank,
        itemCode: i.itemCode,
        description: i.description,
        department: i.department,
        subCategory: i.subCategory,
        julQty: i.julQty,
        augQty: i.augQty,
        julSales: Number(i.julSales.toFixed(2)),
        augSales: Number(i.augSales.toFixed(2)),
        avgUnitPrice: Number(i.avgUnitPrice.toFixed(2)),
        dailyRunRateSales: Number(i.dailyRunRateSales.toFixed(2)),
        momSalesPct: Number(i.momSalesPct.toFixed(2)),
        volatility: Number(i.volatility.toFixed(3)),
        abc: i.abcClass,
        xyz: i.xyzClass,
        signal: i.signal,
      })),
    });
  });

  app.get('/api/bot/signals', (req: Request, res: Response) => {
    const branchParam = String(req.query.branch ?? 'all').toLowerCase();
    const branch = ALLOWED_BRANCHES.has(branchParam) ? branchParam : 'all';
    const limit = sanitizeQueryLimit(req.query.limit, 25, 200);
    const items = getMergedForBranch(branch);

    const surgeCandidates = items
      .filter((i) => (i.signal === 'SURGE' || i.signal === 'ACCELERATING') && i.augSales >= 2000)
      .sort((a, b) => b.momSalesPct - a.momSalesPct)
      .slice(0, limit);

    const declineCandidates = items
      .filter((i) => (i.signal === 'DECLINE' || i.signal === 'COOLING') && i.julSales >= 2000)
      .sort((a, b) => a.momSalesPct - b.momSalesPct)
      .slice(0, limit);

    res.json({
      source: 'velox-stock-analyzer',
      branch,
      generatedAt: new Date().toISOString(),
      surgeSignals: surgeCandidates.map((i) => ({
        itemCode: i.itemCode,
        description: i.description,
        department: i.department,
        action: 'MONITOR_RESTOCK',
        signal: i.signal,
        augSales: Number(i.augSales.toFixed(2)),
        momSalesPct: Number(i.momSalesPct.toFixed(2)),
        abcClass: i.abcClass,
      })),
      declineSignals: declineCandidates.map((i) => ({
        itemCode: i.itemCode,
        description: i.description,
        department: i.department,
        action: 'REDUCE_EXPOSURE',
        signal: i.signal,
        augSales: Number(i.augSales.toFixed(2)),
        momSalesPct: Number(i.momSalesPct.toFixed(2)),
        abcClass: i.abcClass,
      })),
    });
  });

  app.get('/api/bot/export.csv', (req: Request, res: Response) => {
    const branchParam = String(req.query.branch ?? 'all').toLowerCase();
    const branch = ALLOWED_BRANCHES.has(branchParam) ? branchParam : 'all';
    const items = getMergedForBranch(branch).slice(0, 1000);

    const header =
      'Rank,Item Code,Description,Department,Jul Sales,Aug Sales,MoM Sales %,Unit Price,ABC,XYZ,Signal';
    const rows = items.map((i) =>
      [
        i.rank,
        i.itemCode,
        i.description,
        i.department,
        i.julSales.toFixed(2),
        i.augSales.toFixed(2),
        i.momSalesPct.toFixed(2),
        i.avgUnitPrice.toFixed(2),
        i.abcClass,
        i.xyzClass,
        i.signal,
      ]
        .map(escapeCSV)
        .join(',')
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="velox-bot-feed-${branch}.csv"`
    );
    res.send([header, ...rows].join('\r\n'));
  });

  app.post('/api/bot/webhook/test', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ ok: false, error: 'A valid webhook URL is required.' });
      return;
    }

    const validation = await validateWebhookTarget(rawUrl);
    if (!validation.ok) {
      res.status(400).json({ ok: false, error: validation.reason });
      return;
    }

    const eventType =
      typeof req.body?.event === 'string' && req.body.event.length <= 64
        ? req.body.event
        : 'velox.signal.test';

    const topSignals = getMergedForBranch('all')
      .filter((s) => s.signal === 'SURGE' && s.augSales >= 2000)
      .slice(0, 5)
      .map((s) => ({
        itemCode: s.itemCode,
        description: s.description,
        momSalesPct: Number(s.momSalesPct.toFixed(2)),
        augSales: Number(s.augSales.toFixed(2)),
        signal: s.signal,
      }));

    const payload = {
      source: 'velox-stock-analyzer',
      event: eventType,
      timestamp: new Date().toISOString(),
      sampleSignals: topSignals,
      note:
        typeof req.body?.message === 'string'
          ? req.body.message.slice(0, 240)
          : 'Automated bot test dispatch from Velox Stock Analyzer.',
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const upstream = await fetch(validation.url.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'VeloxStockAnalyzer-Webhook/1.0',
        },
        body: JSON.stringify(payload),
        redirect: 'manual',
        signal: controller.signal,
      });

      const isRedirect = upstream.status >= 300 && upstream.status < 400;
      res.json({
        ok: upstream.ok,
        status: upstream.status,
        message: isRedirect
          ? 'Destination responded with a redirect (not followed for safety).'
          : upstream.ok
            ? `Webhook delivered (HTTP ${upstream.status}).`
            : `Destination returned HTTP ${upstream.status}.`,
        dispatchedAt: new Date().toISOString(),
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      res.status(502).json({
        ok: false,
        status: 0,
        error: isAbort
          ? 'Webhook request timed out after 5 seconds.'
          : 'Could not reach webhook destination.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Velox Stock Analyzer server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
