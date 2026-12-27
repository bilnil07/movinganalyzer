import { useState } from 'react';
import { Check, Copy, Play, Plus, Send, Trash2 } from 'lucide-react';
import type { WebhookConfig } from '../lib/types.ts';

interface BotApiTabProps {
  webhooks: WebhookConfig[];
  onAddWebhook: (name: string, url: string) => void;
  onDeleteWebhook: (id: string) => void;
  onUpdateWebhookStatus: (id: string, status: number, message: string) => void;
}

const ENDPOINTS = [
  {
    id: 'stocks',
    method: 'GET',
    path: '/api/bot/stocks?branch=all&signal=SURGE&limit=10',
    description: 'Returns ranked SKU velocity records with MoM % delta, unit price, ABC/XYZ class, and trading signal.',
  },
  {
    id: 'signals',
    method: 'GET',
    path: '/api/bot/signals?branch=all&limit=10',
    description: 'High-conviction restock surge and decline signals formatted for automated execution bots.',
  },
  {
    id: 'csv',
    method: 'GET',
    path: '/api/bot/export.csv?branch=all',
    description: 'Direct machine-readable CSV feed for spreadsheet pipelines, notebooks, and backtesters.',
  },
];

export default function BotApiTab({
  webhooks,
  onAddWebhook,
  onDeleteWebhook,
  onUpdateWebhookStatus,
}: BotApiTabProps) {
  const [selectedEndpoint, setSelectedEndpoint] = useState(ENDPOINTS[0].path);
  const [responseText, setResponseText] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [hookFeedback, setHookFeedback] = useState<string | null>(null);

  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://your-app-url';

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const handleRunTest = async (endpointPath: string) => {
    setSelectedEndpoint(endpointPath);
    setLoading(true);
    try {
      const res = await fetch(endpointPath);
      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const json = await res.json();
        setResponseText(JSON.stringify(json, null, 2));
      } else {
        const text = await res.text();
        setResponseText(text.split('\n').slice(0, 20).join('\n'));
      }
    } catch {
      setResponseText(JSON.stringify({ error: 'Failed to reach API endpoint.' }, null, 2));
    } finally {
      setLoading(false);
    }
  };

  const handleAddHook = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = hookUrl.trim();
    if (!cleaned) return;
    if (!/^https?:\/\//i.test(cleaned)) {
      setHookFeedback('Webhook URL must start with https:// or http://.');
      return;
    }
    setHookFeedback(null);
    onAddWebhook(hookName.trim() || 'Trading Bot Webhook', cleaned);
    setHookName('');
    setHookUrl('');
  };

  const handleDispatchTest = async (hook: WebhookConfig) => {
    setTestingId(hook.id);
    setHookFeedback(null);
    try {
      const res = await fetch('/api/bot/webhook/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: hook.url,
          event: 'velox.signal.test',
          message: `Test dispatch from Velox to ${hook.name}`,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        onUpdateWebhookStatus(hook.id, data.status ?? 200, data.message ?? 'Delivered');
        setHookFeedback(`${hook.name}: ${data.message}`);
      } else {
        const errMsg = data.error ?? data.message ?? `HTTP ${res.status}`;
        onUpdateWebhookStatus(hook.id, data.status ?? res.status, errMsg);
        setHookFeedback(`${hook.name}: ${errMsg}`);
      }
    } catch {
      onUpdateWebhookStatus(hook.id, 0, 'Network error during dispatch');
      setHookFeedback(`${hook.name}: Could not complete dispatch request.`);
    } finally {
      setTestingId(null);
    }
  };

  const curlSnippet = `curl -s "${baseOrigin}${selectedEndpoint}" | jq '.'`;

  return (
    <div className="space-y-6">
      {/* Endpoint Explorer */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              REST API Endpoints for Automated Bots
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live server endpoints backed directly by your parsed pharmacy stock datasets
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {ENDPOINTS.map((ep) => (
              <div key={ep.id} className="p-4 sm:p-5 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {ep.method}
                      </span>
                      <span className="text-slate-900 dark:text-slate-100 truncate">
                        {ep.path}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {ep.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy(`${baseOrigin}${ep.path}`, ep.id)}
                      className="p-1.5 border border-slate-200 dark:border-slate-700 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                      title="Copy full URL"
                    >
                      {copiedId === ep.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRunTest(ep.path)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded"
                    >
                      <Play className="w-3 h-3" />
                      Test
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Sample cURL Command
              </span>
              <button
                type="button"
                onClick={() => handleCopy(curlSnippet, 'curl')}
                className="text-xs text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
              >
                {copiedId === 'curl' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded p-2.5">
              {curlSnippet}
            </pre>
          </div>
        </section>

        {/* Live API Response Inspector */}
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg flex flex-col overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live Response Inspector
              </h3>
              <p className="text-xs font-mono text-slate-400 truncate max-w-[340px]">
                {selectedEndpoint}
              </p>
            </div>
            {loading && <span className="text-xs font-mono text-sky-500">Fetching...</span>}
          </div>
          <pre className="flex-1 min-h-[300px] max-h-[420px] overflow-auto p-4 text-[11px] font-mono leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-[#0B1120]">
            {responseText || 'Click "Test" on any endpoint to inspect the live response payload.'}
          </pre>
        </section>
      </div>

      {/* Outbound Webhooks */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Outbound Bot Webhooks
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Register public HTTPS bot endpoints to receive JSON surge/decline signal alerts. Local and private network targets are automatically blocked for safety.
          </p>

          <form onSubmit={handleAddHook} className="mt-4 flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={hookName}
              onChange={(e) => setHookName(e.target.value)}
              placeholder="Bot name (e.g. Restock Trigger)"
              className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 w-48"
            />
            <input
              type="url"
              value={hookUrl}
              onChange={(e) => setHookUrl(e.target.value)}
              placeholder="https://example.com/webhooks/velox"
              required
              className="px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 flex-1 min-w-[240px]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Webhook
            </button>
          </form>

          {hookFeedback && (
            <div className="mt-3 text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-3 py-2">
              {hookFeedback}
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
          {webhooks.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No outbound webhooks configured yet. Add a public HTTPS endpoint above to test signal delivery.
            </div>
          ) : (
            webhooks.map((hook) => (
              <div
                key={hook.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    {hook.name}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[440px]">
                    {hook.url}
                  </div>
                  {hook.lastMessage && (
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      Last dispatch: {hook.lastMessage}
                      {hook.lastSentAt ? ` · ${new Date(hook.lastSentAt).toLocaleTimeString()}` : ''}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={testingId === hook.id}
                    onClick={() => handleDispatchTest(hook)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Send className="w-3 h-3" />
                    {testingId === hook.id ? 'Sending...' : 'Send Test'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteWebhook(hook.id)}
                    aria-label={`Delete webhook ${hook.name}`}
                    className="p-1.5 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
