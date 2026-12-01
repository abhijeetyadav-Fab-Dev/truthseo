import React, { useCallback, useEffect, useMemo, useState } from 'react';

const SUB_TABS = [
  { id: 'overview', label: 'Overview & Coverage' },
  { id: 'inventory', label: '27-Col Inventory' },
  { id: 'rewrite', label: 'Rewrite Blueprints' },
  { id: 'keywords', label: 'Keyword & Intent' },
  { id: 'faceted', label: 'Faceted Navigation' },
  { id: 'deep', label: 'Deep Research (9.1–9.5)' },
  { id: 'content', label: 'Ready-to-Publish Content' },
  { id: 'verify', label: 'AI Verification Gate' },
  { id: 'roadmap', label: '30/60/90 Roadmap' },
  { id: 'kpis', label: '12-KPI Tracker' },
  { id: 'deliverables', label: '22 Deliverables' },
  { id: 'master', label: '15-Section Master Audit' }
];

async function api(path, options) {
  const resp = await fetch(path, options);
  const text = await resp.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!resp.ok) throw new Error(data.error || `Request failed (${resp.status})`);
  return data;
}

function Badge({ children, tone = 'slate' }) {
  const tones = {
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    red: 'bg-red-500/15 text-red-300 border-red-500/40',
    slate: 'bg-slate-800 text-slate-300 border-slate-700',
    indigo: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40'
  };
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${tones[tone] || tones.slate}`}>{children}</span>;
}

const verificationTone = (v = '') => v.startsWith('Verified') ? 'emerald' : v.startsWith('Needs') ? 'amber' : 'red';
const priorityTone = (p = '') => p === 'High' || p === 'P0' ? 'red' : p === 'Medium' || p === 'P1' ? 'amber' : 'slate';

export default function EnterpriseSeoSuite({ darkMode }) {
  const [subTab, setSubTab] = useState('overview');
  const [runs, setRuns] = useState([]);
  const [runId, setRunId] = useState(null);
  const [run, setRun] = useState(null);
  const [summary, setSummary] = useState(null);
  const [err, setErr] = useState('');
  const [starting, setStarting] = useState(false);
  const [quickStarting, setQuickStarting] = useState(false);
  const [targetUrl, setTargetUrl] = useState(typeof window !== 'undefined' ? `${window.location.origin}/demo-target/` : 'https://example.com');
  const [batchSize, setBatchSize] = useState(500);
  const [maxPages, setMaxPages] = useState(10000);
  const [cache, setCache] = useState({});
  const [cacheLoading, setCacheLoading] = useState(false);
  // Inventory table state
  const [inv, setInv] = useState({ rows: [], total: 0, page: 1, limit: 30 });
  const [invFilters, setInvFilters] = useState({ pageType: 'All', priority: 'All', q: '' });
  const [pageTypes, setPageTypes] = useState([]);

  const panel = darkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200';
  const sub = darkMode ? 'text-slate-400' : 'text-slate-500';

  const loadRuns = useCallback(async () => {
    try {
      const data = await api('/api/enterprise/runs');
      setRuns(data.runs || []);
      if (!runId && data.latest) setRunId(data.latest.id);
    } catch (e) { setErr(e.message); }
  }, [runId]);

  useEffect(() => { loadRuns(); /* eslint-disable-line */ }, []);

  // Poll the active run while it works
  useEffect(() => {
    if (!runId) return undefined;
    let stop = false;
    const tick = async () => {
      try {
        const data = await api(`/api/enterprise/runs/${runId}`);
        if (stop) return;
        setRun(data.run);
        if (data.summary) setSummary(data.summary);
        if (data.run.status === 'running' || data.run.status === 'classifying') {
          timer = setTimeout(tick, 3000);
        } else {
          const s = await api(`/api/enterprise/runs/${runId}/summary`);
          if (!stop) setSummary(s);
          loadRuns();
        }
      } catch (e) { if (!stop) setErr(e.message); }
    };
    let timer = setTimeout(tick, 0);
    return () => { stop = true; clearTimeout(timer); };
  }, [runId]); // eslint-disable-line

  // Lazy-load sub-tab data
  useEffect(() => {
    if (!runId) return;
    const need = {
      rewrite: ['weakPages', `/api/enterprise/runs/${runId}/weak-pages?limit=40`],
      keywords: ['keywords', `/api/enterprise/runs/${runId}/keywords`],
      faceted: ['faceted', `/api/enterprise/runs/${runId}/faceted`],
      deep: ['deep', `/api/enterprise/runs/${runId}/deep-research`],
      content: ['content', `/api/enterprise/runs/${runId}/ready-content`],
      verify: ['verify', `/api/enterprise/runs/${runId}/verification-checklist`],
      roadmap: ['roadmap', `/api/enterprise/runs/${runId}/roadmap`],
      kpis: ['kpis', `/api/enterprise/runs/${runId}/kpis`],
      deliverables: ['deliverables', `/api/enterprise/runs/${runId}/deliverables`],
      master: ['master', `/api/enterprise/runs/${runId}/master-audit`]
    }[subTab];
    if (!need || cache[need[0]]) return;
    setCacheLoading(true);
    api(need[1]).then(data => setCache(c => ({ ...c, [need[0]]: data }))).catch(e => setErr(e.message)).finally(() => setCacheLoading(false));
  }, [subTab, runId, cache]);

  // Inventory fetch
  useEffect(() => {
    if (!runId || subTab !== 'inventory') return;
    const params = new URLSearchParams({ page: String(inv.page), limit: String(inv.limit), pageType: invFilters.pageType, priority: invFilters.priority, q: invFilters.q });
    api(`/api/enterprise/runs/${runId}/pages?${params}`).then(setInv).catch(e => setErr(e.message));
    if (!pageTypes.length) api(`/api/enterprise/runs/${runId}/page-types`).then(d => setPageTypes(d.pageTypes || [])).catch(() => {});
  }, [subTab, runId, inv.page, invFilters, pageTypes.length]);

  const startCrawl = async () => {
    setStarting(true); setErr('');
    try {
      const data = await api('/api/enterprise/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetUrl, batchSize: Number(batchSize), maxPages: Number(maxPages) }) });
      setCache({});
      setSummary(null);
      setRunId(data.run.id);
      setRun(data.run);
    } catch (e) { setErr(e.message); } finally { setStarting(false); }
  };

  const startQuickScan = async () => {
    setQuickStarting(true); setErr('');
    try {
      const data = await api('/api/enterprise/quick-scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetUrl, maxPages: 20000 }) });
      setCache({});
      setSummary(null);
      setRunId(data.run.id);
      setRun(data.run);
    } catch (e) { setErr(e.message); } finally { setQuickStarting(false); }
  };

  const isRunning = run && (run.status === 'running' || run.status === 'classifying');
  const progress = run && run.total_batches > 0 ? Math.min(100, Math.round(((run.current_batch - 1) * (run.batch_size || 500) + (run.processed_count || 0)) / Math.max(1, run.total_sitemap_urls) * 100)) : (run?.processed_count ? Math.min(100, Math.round(run.processed_count / Math.max(1, run.total_sitemap_urls) * 100)) : 0);

  return (
    <div className="space-y-5">
      {/* Header / control bar */}
      <div className={`rounded-2xl border p-5 ${panel}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black tracking-tight">Enterprise SEO, Content &amp; Deep Research Suite</h2>
              <Badge tone="indigo">YatraDham.org</Badge>
            </div>
            <p className={`text-xs mt-1 max-w-3xl ${sub}`}>Full sitemap-backed crawl (10,000+ pages in 100–1,000 URL batches), 27-column inventory, People-First weak-page rewrites, keyword/intent mapping, faceted-navigation strategy, Google-guidelines-aligned audits, 12-part Deep Research modules, 22 deliverables, 30/60/90-day roadmap &amp; 12-KPI tracker. Every AI insight is tagged Verified / Needs verification / Requires manual review.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input value={targetUrl} onChange={e => setTargetUrl(e.target.value)} className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs w-56 font-mono" placeholder="https://yatradham.org" />
            <select value={batchSize} onChange={e => setBatchSize(Number(e.target.value))} className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs">
              {[250, 500, 750, 1000].map(b => <option key={b} value={b}>Batch {b} URLs</option>)}
            </select>
            <select value={maxPages} onChange={e => setMaxPages(Number(e.target.value))} className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs">
              {[500, 1000, 2500, 6667, 10000, 20000].map(n => <option key={n} value={n}>Up to {n.toLocaleString()} pages</option>)}
            </select>
            <button onClick={startQuickScan} disabled={quickStarting || isRunning} className="rounded-xl border border-indigo-500/60 bg-indigo-500/10 px-4 py-2 text-xs font-black text-indigo-300 disabled:opacity-50 hover:bg-indigo-500/20 transition" title="Parses robots.txt + XML sitemap and classifies every URL in seconds. No page is fetched; nothing is marked verified.">
              {quickStarting ? 'Scanning sitemap…' : '⚡ Instant 10k Census'}
            </button>
            <button onClick={startCrawl} disabled={starting || isRunning} className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 disabled:opacity-50 hover:bg-emerald-400 transition">
              {isRunning ? 'Crawl running…' : starting ? 'Starting…' : 'Run Enterprise Audit'}
            </button>
            {runId && !isRunning && (
              <>
                <a href={`/api/enterprise/runs/${runId}/export.xlsx`} className="rounded-xl border border-emerald-500/50 text-emerald-300 px-3 py-2 text-xs font-bold hover:bg-emerald-500/10">Excel (.xlsx)</a>
                <a href={`/api/enterprise/runs/${runId}/export.csv`} className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold hover:bg-slate-800">Inventory CSV</a>
              </>
            )}
          </div>
        </div>
        {/* Run picker + progress */}
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <label className={`text-[10px] font-bold uppercase ${sub}`}>Run:</label>
          <select value={runId || ''} onChange={e => { setRunId(Number(e.target.value)); setCache({}); setSummary(null); setPageTypes([]); setInv(v => ({ ...v, page: 1 })); }} className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs">
            {runs.map(r => <option key={r.id} value={r.id}>#{r.id} — {r.target_url} — {r.status} — {new Date(r.created_at + 'Z').toLocaleString()}</option>)}
          </select>
          {isRunning && (
            <div className="flex-1 min-w-56">
              <div className="flex justify-between text-[10px] font-bold text-emerald-300 mb-1"><span>{run?.phase_json ? ((() => { try { return JSON.parse(run.phase_json).detail; } catch { return run.status; } })()) : run?.status}</span><span>{run?.processed_count || 0}/{run?.total_sitemap_urls || '?'} pages · batch {run?.current_batch || 0}/{run?.total_batches || 0}</span></div>
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all" style={{ width: `${progress}%` }} /></div>
            </div>
          )}
        </div>
        {err && <div className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{err}</div>}
      </div>

      {/* Sub tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-2">
        {SUB_TABS.map(t => (
          <button key={t.id} onClick={() => setSubTab(t.id)} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${subTab === t.id ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'}`}>{t.label}</button>
        ))}
      </div>

      {cacheLoading && <div className={`text-xs ${sub}`}>Loading {subTab} module…</div>}
      {!runId && <div className={`rounded-2xl border p-8 text-center text-sm ${panel} ${sub}`}>No enterprise run yet. Click “Run Enterprise Audit” — it parses robots.txt + XML sitemap, classifies every URL, then fetches in batches and builds the full 27-column inventory.</div>}

      {runId && subTab === 'overview' && <OverviewPanel summary={summary} run={run} panel={panel} sub={sub} />}
      {runId && subTab === 'inventory' && <InventoryPanel inv={inv} setInv={setInv} filters={invFilters} setFilters={setInvFilters} pageTypes={pageTypes} panel={panel} sub={sub} runId={runId} />}
      {runId && subTab === 'rewrite' && <RewritePanel data={cache.weakPages} panel={panel} sub={sub} />}
      {runId && subTab === 'keywords' && <KeywordsPanel data={cache.keywords} panel={panel} sub={sub} />}
      {runId && subTab === 'faceted' && <FacetedPanel data={cache.faceted} panel={panel} sub={sub} />}
      {runId && subTab === 'deep' && <DeepResearchPanel data={cache.deep} panel={panel} sub={sub} />}
      {runId && subTab === 'content' && <ReadyContentPanel data={cache.content} panel={panel} sub={sub} />}
      {runId && subTab === 'verify' && <VerifyPanel data={cache.verify} panel={panel} sub={sub} />}
      {runId && subTab === 'roadmap' && <RoadmapPanel data={cache.roadmap} panel={panel} sub={sub} />}
      {runId && subTab === 'kpis' && <KpiPanel data={cache.kpis} runId={runId} panel={panel} sub={sub} onRefresh={() => setCache(c => ({ ...c, kpis: undefined }))} />}
      {runId && subTab === 'deliverables' && <DeliverablesPanel data={cache.deliverables} panel={panel} sub={sub} />}
      {runId && subTab === 'master' && <MasterPanel data={cache.master} panel={panel} sub={sub} />}
    </div>
  );
}

/* ---------------- OVERVIEW ---------------- */
function Stat({ label, value, hint, tone = 'slate' }) {
  const toneText = { red: 'text-red-400', amber: 'text-amber-300', emerald: 'text-emerald-400', slate: 'text-slate-100' }[tone] || 'text-slate-100';
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
      <div className={`text-2xl font-black ${toneText}`}>{value}</div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-1">{label}</div>
      {hint && <div className="text-[10px] text-slate-500 mt-0.5">{hint}</div>}
    </div>
  );
}

function OverviewPanel({ summary, run, panel, sub }) {
  let runPhase = {};
  try { runPhase = JSON.parse(run?.phase_json || '{}'); } catch {}
  const isQuick = runPhase?.stage === 'sitemap-only';
  if (!summary) return <div className={`rounded-2xl border p-8 text-center text-sm ${panel} ${sub}`}>{run?.status === 'completed' ? 'Loading summary…' : 'Audit in progress — Summary appears when the crawl completes. Pages are classified instantly from the sitemap, then fetched in batches.'}</div>;
  const s = summary;
  return (
    <div className="space-y-5">
      {isQuick && (
        <div className="rounded-2xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-3 text-[11px] leading-relaxed text-indigo-200">
          <span className="font-black">⚡ Instant sitemap census — NOT a verified audit.</span> {runPhase.detail} Every row is marked “Not fetched”. URL type, depth, robots-block status and priority are real (from sitemap + robots.txt). Status codes, titles, canonicals, word counts, quality scores, duplicates and links stay unverified until you click <b>Run Enterprise Audit</b>. Exports work for inventory planning.
        </div>
      )}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
        <Stat label="Sitemap URLs" value={s.total?.toLocaleString()} hint="discovered & classified" />
        <Stat label="Fetched" value={s.sitemapOnly ? '0' : s.fetched?.toLocaleString()} hint={s.sitemapOnly ? 'census only' : 'robots-respecting GET'} />
        <Stat label="Indexable" value={s.indexable?.toLocaleString()} hint={s.sitemapOnly ? 'robots/path heuristic' : '200 + self-canonical'} tone="emerald" />
        <Stat label="Non-indexable" value={s.nonIndexable?.toLocaleString()} tone="amber" />
        <Stat label="HTTP errors" value={s.sitemapOnly ? 'Unverified' : s.errors?.toLocaleString()} tone={s.sitemapOnly ? 'amber' : s.errors ? 'red' : 'emerald'} hint="0 / 4xx / 5xx" />
        <Stat label="Redirect chains" value={s.sitemapOnly ? 'Unverified' : s.redirects} />
        <Stat label="Thin (<200w)" value={s.sitemapOnly ? 'Unverified' : s.thin?.toLocaleString()} tone={s.sitemapOnly ? 'amber' : s.thin ? 'amber' : 'emerald'} />
        <Stat label="Duplicates" value={s.sitemapOnly ? 'Unverified' : s.duplicates?.toLocaleString()} tone={s.sitemapOnly ? 'amber' : s.duplicates ? 'red' : 'emerald'} hint="exact + title/meta dup" />
        <Stat label="Orphans" value={s.sitemapOnly ? 'Unverified' : s.orphans?.toLocaleString()} tone={s.sitemapOnly ? 'amber' : s.orphans ? 'amber' : 'emerald'} hint="0 inbound internal links" />
        <Stat label="Avg quality" value={s.sitemapOnly ? 'Unverified' : `${s.avgQuality}/100`} tone={s.sitemapOnly ? 'amber' : s.avgQuality >= 75 ? 'emerald' : 'amber'} />
        <Stat label="Avg response" value={s.sitemapOnly ? 'Unverified' : `${s.avgResponseMs} ms`} />
        <Stat label="Missing alt imgs" value={s.sitemapOnly ? 'Unverified' : (s.missingAlt?.toLocaleString() || 0)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className={`rounded-2xl border p-5 ${panel}`}>
          <h3 className="text-sm font-black mb-3">Page-type breakdown ({s.byType?.length || 0} types)</h3>
          <div className="max-h-80 overflow-y-auto">
            <table className="w-full text-[11px]">
              <thead className="text-slate-500 text-left sticky top-0 bg-slate-900"><tr><th className="py-1">Page type</th><th>Count</th><th>Avg quality</th></tr></thead>
              <tbody>{s.byType?.map(t => (
                <tr key={t.page_type} className="border-t border-slate-800"><td className="py-1.5 pr-2">{t.page_type}</td><td className="font-bold">{t.count?.toLocaleString()}</td><td className={t.avg_quality < 60 ? 'text-red-400 font-bold' : t.avg_quality < 78 ? 'text-amber-300' : 'text-emerald-400'}>{t.avg_quality}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>
        <div className={`rounded-2xl border p-5 ${panel}`}>
          <h3 className="text-sm font-black mb-3">Top content gaps detected</h3>
          <div className="space-y-2">{s.topGaps?.map(g => (
            <div key={g.content_gap} className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-3 py-2">
              <span className="text-[11px] text-slate-300">{g.content_gap}</span>
              <Badge tone={/Thin|Duplicate|Unreachable/i.test(g.content_gap) ? 'red' : 'amber'}>{g.count}</Badge>
            </div>
          ))}</div>
          <div className="mt-4 text-[10px] text-slate-500">Priority split — High: {s.byPriority?.find(p => p.priority === 'High')?.count || 0} · Medium: {s.byPriority?.find(p => p.priority === 'Medium')?.count || 0} · Low: {s.byPriority?.find(p => p.priority === 'Low')?.count || 0}</div>
          <div className="mt-3">
            <h4 className="text-[11px] font-bold uppercase text-slate-500 mb-1.5">HTTP status distribution</h4>
            <div className="flex flex-wrap gap-1.5">{s.byStatus?.map(st => <span key={st.http_status} className={`rounded-lg px-2 py-1 text-[10px] font-mono ${st.http_status >= 400 || st.http_status === 0 ? 'bg-red-500/10 text-red-300' : 'bg-slate-800 text-slate-300'}`}>{st.http_status}: {st.count}</span>)}</div>
          </div>
        </div>
      </div>

      <div className={`rounded-2xl border p-4 text-[11px] leading-relaxed ${panel} ${sub}`}>
        <span className="font-black text-slate-200">People-First gate active.</span> No thin, duplicate, doorway or auto-generated page is recommended for indexation. Every rewrite suggestion must pass the AI Verification Gate (see tab) before publishing. Keyword volumes are never fabricated — they are marked “to verify in an SEO tool”. CWV is reported as “Not verified” until CrUX/PageSpeed field data is imported.
      </div>
    </div>
  );
}

/* ---------------- INVENTORY (27 columns) ---------------- */
function InventoryPanel({ inv, setInv, filters, setFilters, pageTypes, panel, sub, runId }) {
  const cols = ['URL','Type','Depth','HTTP','Indexable','Canonical','Meta robots','Title','Meta desc','H1','H2/H3','Words','Quality','Duplicate','In','Out','Ext','Img','Alt?','Schema','CWV','Mobile','Keyword','Intent','Gap','Action','Priority'];
  const totalPages = Math.max(1, Math.ceil(inv.total / inv.limit));
  return (
    <div className="space-y-3">
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center gap-2 ${panel}`}>
        <input value={filters.q} onChange={e => { setFilters(f => ({ ...f, q: e.target.value })); setInv(v => ({ ...v, page: 1 })); }} placeholder="Search URL / title / keyword…" className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs flex-1 min-w-48" />
        <select value={filters.pageType} onChange={e => { setFilters(f => ({ ...f, pageType: e.target.value })); setInv(v => ({ ...v, page: 1 })); }} className="rounded-xl border border-slate-700 bg-slate-950/60 px-2 py-2 text-xs max-w-56">
          <option value="All">All page types</option>{pageTypes.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={filters.priority} onChange={e => { setFilters(f => ({ ...f, priority: e.target.value })); setInv(v => ({ ...v, page: 1 })); }} className="rounded-xl border border-slate-700 bg-slate-950/60 px-2 py-2 text-xs">
          {['All', 'High', 'Medium', 'Low'].map(p => <option key={p} value={p}>{p} priority</option>)}
        </select>
        <span className={`text-[11px] font-bold ${sub}`}>{inv.total.toLocaleString()} URLs</span>
        <a href={`/api/enterprise/runs/${runId}/export.xlsx`} className="rounded-xl bg-emerald-500 px-3 py-2 text-[11px] font-black text-slate-950">Download Excel</a>
      </div>
      <div className={`rounded-2xl border overflow-x-auto ${panel}`}>
        <table className="text-[10px] min-w-[2900px] w-full">
          <thead className="bg-slate-950 text-slate-500 text-left"><tr>{cols.map(c => <th key={c} className="px-2 py-2 whitespace-nowrap">{c}</th>)}</tr></thead>
          <tbody>
            {inv.rows.map(r => (
              <tr key={r.id} className="border-t border-slate-800 align-top hover:bg-slate-900/50">
                <td className="px-2 py-1.5 max-w-64"><a href={r.url} target="_blank" rel="noreferrer" className="text-emerald-300 hover:underline break-all">{r.url}</a></td>
                <td className="px-2 py-1.5 whitespace-nowrap">{r.page_type}</td>
                <td className="px-2 py-1.5">{r.crawl_depth}</td>
                <td className={`px-2 py-1.5 font-mono ${r.http_status >= 400 || r.http_status === 0 ? 'text-red-400' : 'text-emerald-400'}`}>{r.http_status}</td>
                <td className="px-2 py-1.5 whitespace-nowrap">{r.indexable ? 'Indexable' : `No — ${r.indexability_reason}`}</td>
                <td className="px-2 py-1.5 max-w-48 truncate" title={r.canonical_url || ''}>{r.canonical_url || '—'}</td>
                <td className="px-2 py-1.5">{r.robots_directive || '—'}</td>
                <td className="px-2 py-1.5 max-w-52" title={r.title || ''}>{r.title || <span className="text-red-400">MISSING</span>}</td>
                <td className="px-2 py-1.5 max-w-64" title={r.meta_description || ''}>{r.meta_description || <span className="text-red-400">MISSING</span>}</td>
                <td className="px-2 py-1.5 max-w-48">{r.h1_text || <span className="text-red-400">MISSING</span>} ({r.h1_count})</td>
                <td className="px-2 py-1.5 max-w-56 truncate">{safeHeadings(r.headings_json)}</td>
                <td className="px-2 py-1.5">{r.word_count}</td>
                <td className={`px-2 py-1.5 font-black ${r.quality_score < 60 ? 'text-red-400' : r.quality_score < 78 ? 'text-amber-300' : 'text-emerald-400'}`}>{r.quality_score}</td>
                <td className="px-2 py-1.5 max-w-44" title={r.duplicate_status}>{r.duplicate_status}</td>
                <td className="px-2 py-1.5">{r.inbound_links}</td>
                <td className="px-2 py-1.5">{r.outbound_links}</td>
                <td className="px-2 py-1.5">{r.external_links}</td>
                <td className="px-2 py-1.5">{r.images_count}</td>
                <td className="px-2 py-1.5">{r.missing_alt_count}</td>
                <td className="px-2 py-1.5 max-w-40">{safeSchema(r.schema_types_json)}</td>
                <td className="px-2 py-1.5">{r.cwv_status}</td>
                <td className="px-2 py-1.5">{r.mobile_status}</td>
                <td className="px-2 py-1.5 max-w-44">{r.primary_keyword}</td>
                <td className="px-2 py-1.5">{r.search_intent}</td>
                <td className="px-2 py-1.5 max-w-56">{r.content_gap}</td>
                <td className="px-2 py-1.5 max-w-72">{r.action_required}</td>
                <td className="px-2 py-1.5"><Badge tone={priorityTone(r.priority)}>{r.priority}</Badge></td>
              </tr>
            ))}
            {!inv.rows.length && <tr><td colSpan={27} className="px-3 py-6 text-center text-slate-500">No rows match these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between">
        <button className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs disabled:opacity-40" disabled={inv.page <= 1} onClick={() => setInv(v => ({ ...v, page: v.page - 1 }))}>← Prev</button>
        <span className={`text-[11px] ${sub}`}>Page {inv.page} of {totalPages}</span>
        <button className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs disabled:opacity-40" disabled={inv.page >= totalPages} onClick={() => setInv(v => ({ ...v, page: v.page + 1 }))}>Next →</button>
      </div>
    </div>
  );
}
function safeHeadings(j) {
  try { const h = JSON.parse(j || '[]'); return h.slice(0, 4).map(x => `${x.level.toUpperCase()} ${x.text}`).join(' · ') + (h.length > 4 ? '…' : ''); } catch { return '—'; }
}
function safeSchema(j) {
  try { return JSON.parse(j || '[]').join(', ') || '—'; } catch { return '—'; }
}

/* ---------------- REWRITE BLUEPRINTS (12 fields) ---------------- */
function RewritePanel({ data, panel, sub }) {
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Building weak-page blueprints…" />;
  return (
    <div className="space-y-4">
      <div className={`rounded-2xl border p-4 text-[11px] ${panel} ${sub}`}><span className="font-black text-slate-200">{data.blueprints?.length || 0} blueprints shown (worst first).</span> Full rewrite pack exported to Excel Sheet 2 (up to 250). Every suggestion is a human-reviewed draft — titles 50–60 chars, metas 140–160 chars, verified facts only.</div>
      {data.blueprints?.map((b, i) => (
        <details key={i} className={`rounded-2xl border ${panel} group`} open={i < 2}>
          <summary className="cursor-pointer px-5 py-4 flex flex-wrap items-center gap-3">
            <Badge tone={priorityTone(b.priority)}>{b.priority}</Badge>
            <span className="text-xs font-bold text-emerald-300 break-all flex-1">{b.url}</span>
            <span className={`text-[10px] ${sub}`}>quality {b.qualityScore}/100 · {b.pageType}</span>
          </summary>
          <div className="px-5 pb-5 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
            <Field label="1 · Current issue" value={b.currentIssue} tone="red" />
            <Field label="2 · SEO impact" value={b.seoImpact} />
            <Field label="3 · User impact" value={b.userImpact} />
            <Field label="4 · Recommended action" value={b.recommendedAction} tone="amber" />
            <div className="md:col-span-2"><Field label="5 · New / improved content outline" value={b.contentOutline?.map((o, j) => `${j + 1}. ${o}`).join('\n')} pre /></div>
            <Field label="6 · Suggested title (50–60 chars)" value={`${b.suggestedTitle}  — ${b.suggestedTitle?.length} chars`} tone="emerald" />
            <Field label="7 · Suggested meta description (140–160)" value={`${b.suggestedMeta}  — ${b.suggestedMeta?.length} chars`} tone="emerald" />
            <Field label="8 · Suggested H1" value={b.suggestedH1} tone="emerald" />
            <Field label="9 · H2 / H3 structure" value={b.h2h3?.map(h => `${h.level}: ${h.text}`).join('\n')} pre />
            <Field label="10 · Internal links to add" value={b.internalLinksToAdd?.join('\n')} pre />
            <Field label="11 · Schema markup to add" value={b.schemaToAdd?.join('\n')} pre />
            <Field label="12 · Priority" value={b.priority} />
            <div className="md:col-span-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-amber-300 text-[10px]"><span className="font-black">Verification:</span> {b.verification}</div>
          </div>
        </details>
      ))}
    </div>
  );
}
function Field({ label, value, pre, tone }) {
  const c = tone === 'red' ? 'border-red-500/20' : tone === 'amber' ? 'border-amber-500/20' : tone === 'emerald' ? 'border-emerald-500/20' : 'border-slate-800';
  return (
    <div className={`rounded-xl border ${c} bg-slate-950/40 p-3`}>
      <div className="text-[9px] font-black uppercase tracking-widest text-slate-500">{label}</div>
      <div className={`mt-1 text-slate-200 ${pre ? 'whitespace-pre-line' : ''}`}>{value}</div>
    </div>
  );
}
function LoadingBlock({ panel, sub, label }) {
  return <div className={`rounded-2xl border p-10 text-center text-xs ${panel} ${sub}`}>{label || 'Loading…'}</div>;
}

/* ---------------- KEYWORD & INTENT MATRIX ---------------- */
function KeywordsPanel({ data, panel, sub }) {
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Loading keyword & intent matrix…" />;
  return (
    <div className="space-y-3">
      <div className={`rounded-2xl border p-4 text-[11px] ${panel} ${sub}`}><span className="font-black text-amber-300">No fabricated metrics.</span> Every volume/difficulty value is marked “to verify in an SEO tool” — confirm against Google Keyword Planner, Semrush or Ahrefs before committing budget. Keywords are used naturally; no stuffing.</div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        {data.matrix?.map((k, i) => (
          <div key={i} className={`rounded-2xl border p-4 ${panel}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-black text-slate-100">{k.pageType}</h3>
              <Badge tone={k.opportunity === 'High' ? 'emerald' : 'amber'}>{k.opportunity} opportunity</Badge>
            </div>
            <div className="mt-2 text-[11px]"><span className="text-slate-500 font-bold">Primary: </span><span className="text-emerald-300">{k.primaryKeyword}</span> <span className="text-slate-500">· vol {k.volume}</span></div>
            <div className="text-[10px] text-slate-400 mt-1"><span className="font-bold text-slate-500">Secondary: </span>{k.secondary?.join(' · ')}</div>
            <div className="text-[10px] text-slate-400"><span className="font-bold text-slate-500">Long-tail: </span>{k.longTail?.join(' · ')}</div>
            <div className="text-[10px] text-slate-400"><span className="font-bold text-slate-500">Local: </span>{k.local?.join(' · ')}</div>
            <div className="text-[10px] text-slate-400"><span className="font-bold text-slate-500">PAA / Questions: </span>{k.questions?.join(' · ')}</div>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px]">
              <Badge tone="indigo">{k.intent}</Badge>
              <Badge tone={verificationTone(k.confidence)}>{k.confidence}</Badge>
            </div>
            <div className="mt-2 text-[10px] text-slate-400"><span className="font-bold text-slate-500">Winning format: </span>{k.format}</div>
            <div className="text-[10px] text-slate-500"><span className="font-bold text-slate-500">Competitor note: </span>{k.competitorNote}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- FACETED NAVIGATION ---------------- */
function FacetedPanel({ data, panel, sub }) {
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Analysing faceted navigation…" />;
  const verdictTone = (v = '') => v.startsWith('Indexable') ? 'emerald' : v.startsWith('Canonical') || v.startsWith('Noindex') ? 'amber' : 'red';
  return (
    <div className="space-y-4">
      <div className={`rounded-2xl border p-4 text-[11px] leading-relaxed ${panel} ${sub}`}><span className="font-black text-slate-200">Google Faceted Navigation strategy.</span> {data.summary} <a className="text-emerald-400 hover:underline" href={data.googleDoc} target="_blank" rel="noreferrer">Official guide →</a></div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {data.observedPatterns?.map((p, i) => (
          <div key={i} className={`rounded-2xl border p-4 ${panel}`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <code className="text-[11px] font-bold text-amber-300">{p.pattern}</code>
              <Badge tone={verdictTone(p.verdict)}>{p.verdict}</Badge>
            </div>
            <div className="text-[10px] text-slate-500 mt-1 font-mono">e.g. {p.example}</div>
            <div className="text-[10px] mt-2"><span className="font-bold text-slate-500">robots.txt: </span><span className="text-slate-300">{p.robotsState}</span></div>
            <div className="text-[10px]"><span className="font-bold text-slate-500">Sitemap: </span><span className={/violation|in sitemap/i.test(p.sitemapState) && !/not/i.test(p.sitemapState) ? 'text-red-400 font-bold' : 'text-slate-300'}>{p.sitemapState}</span></div>
            <div className="text-[11px] text-slate-300 mt-2">{p.recommendation}</div>
            <div className="mt-2"><Badge tone={verificationTone(p.confidence)}>{p.confidence}</Badge></div>
          </div>
        ))}
      </div>
      <div className={`rounded-2xl border p-4 ${panel}`}>
        <h3 className="text-xs font-black mb-2">Standing faceted-navigation rules applied to this site</h3>
        <ol className="list-decimal ml-5 text-[11px] text-slate-300 space-y-1">{data.rules?.map((r, i) => <li key={i}>{r}</li>)}</ol>
      </div>
    </div>
  );
}

/* ---------------- DEEP RESEARCH (9.1–9.5) ---------------- */
function DeepResearchPanel({ data, panel, sub }) {
  const [open, setOpen] = useState('9.1');
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Assembling Deep Research modules…" />;
  return (
    <div className="space-y-3">
      <div className={`rounded-2xl border p-4 text-[10px] leading-relaxed ${panel} ${sub}`}><span className="font-black text-slate-200">Methodology.</span> {data.methodology}</div>
      {data.sections?.map(sec => (
        <div key={sec.id} className={`rounded-2xl border ${panel}`}>
          <button onClick={() => setOpen(open === sec.id ? '' : sec.id)} className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left">
            <div className="flex items-center gap-3"><Badge tone="indigo">{sec.id}</Badge><span className="text-xs font-black text-slate-100">{sec.title}</span></div>
            <div className="flex items-center gap-2"><Badge tone={sec.priorityScore >= 9 ? 'red' : 'amber'}>Priority {sec.priorityScore}/10</Badge><Badge tone={verificationTone(sec.confidence)}>{sec.confidence}</Badge><span className="text-slate-500 text-xs">{open === sec.id ? '−' : '+'}</span></div>
          </button>
          {open === sec.id && (
            <div className="px-5 pb-5 grid grid-cols-1 lg:grid-cols-2 gap-3 text-[11px] border-t border-slate-800 pt-4">
              <Field label="1 · Research objective" value={sec.objective} />
              <Field label="2 · Sources reviewed" value={sec.sourcesReviewed?.join('\n')} pre />
              {sec.competitors && (
                <div className="lg:col-span-2">
                  <div className="text-[9px] font-black uppercase tracking-widest text-slate-500 mb-1">8 · Competitor benchmark</div>
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-[10px]">
                      <thead className="bg-slate-950 text-slate-500 text-left"><tr>{['Competitor','Focus','Strength','Weakness','Overlap','Verification'].map(h => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
                      <tbody>{sec.competitors.map((c, i) => (
                        <tr key={i} className="border-t border-slate-800 align-top">
                          <td className="px-2 py-1.5 font-bold text-slate-100">{c.name}<div className="text-[9px] text-slate-500 font-normal">{c.metric}</div></td>
                          <td className="px-2 py-1.5">{c.focus}</td>
                          <td className="px-2 py-1.5 text-emerald-300">{c.strength}</td>
                          <td className="px-2 py-1.5 text-amber-300">{c.weakness}</td>
                          <td className="px-2 py-1.5">{c.overlap}</td>
                          <td className="px-2 py-1.5"><Badge tone={verificationTone(c.verification || '')}>{c.verification}</Badge></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </div>
              )}
              <div className="lg:col-span-2"><Field label="3 · Key findings" value={sec.keyFindings?.map((f, i) => `${i + 1}. ${f}`).join('\n')} pre /></div>
              <Field label="4 · Data tables" value={sec.dataTable} />
              <Field label="5 · Content gaps" value={sec.contentGaps?.map(g => `• ${g}`).join('\n')} pre />
              <Field label="6 · Keyword opportunities" value={sec.keywordOpportunities?.map(g => `• ${g}`).join('\n')} pre />
              <Field label="7 · Internal-link opportunities" value={sec.internalLinkOpportunities?.map(g => `• ${g}`).join('\n')} pre />
              <div className="lg:col-span-2"><Field label="9 · Recommended actions" value={sec.actions?.map((a, i) => `${i + 1}. ${a}`).join('\n')} pre /></div>
              <Field label="10 · Priority score" value={`${sec.priorityScore} / 10`} tone={sec.priorityScore >= 9 ? 'red' : 'amber'} />
              <Field label="11 · Confidence level" value={sec.confidence} />
              <div className="lg:col-span-2 rounded-xl border border-red-500/25 bg-red-500/5 px-3 py-2 text-[10px] text-red-300"><span className="font-black">12 · Items requiring manual verification:</span><br />{sec.manualVerification?.map((v, i) => <span key={i}>• {v}<br /></span>)}</div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ---------------- READY-TO-PUBLISH CONTENT ---------------- */
function ReadyContentPanel({ data, panel, sub }) {
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Loading ready-to-publish drafts…" />;
  return (
    <div className="space-y-4">
      <div className={`rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 text-[11px] text-amber-200`}><span className="font-black">Drafts for human review — not auto-published.</span> People-first, original content grounded in the live crawl. Verify every price, timing, distance and phone number with the property/trust before deploy. Comply with YatraDham brand voice; add real photos; never publish unverified claims.</div>
      {data.drafts?.map(d => (
        <details key={d.id} className={`rounded-2xl border ${panel}`} open={d.id === 'ayodhya-hub'}>
          <summary className="cursor-pointer px-5 py-4 flex flex-wrap items-center gap-3">
            <Badge tone="emerald">Ready draft</Badge>
            <span className="text-xs font-black text-slate-100 flex-1">{d.title}</span>
            <span className={`text-[10px] ${sub}`}>{d.wordCount}</span>
          </summary>
          <div className="px-5 pb-5 text-[11px] space-y-3 border-t border-slate-800 pt-4">
            <div className="text-[10px] font-mono text-slate-500">Target: <a className="text-emerald-400 hover:underline" href={d.targetUrl} target="_blank" rel="noreferrer">{d.targetUrl}</a></div>
            <div className="text-[10px] text-amber-300 font-bold">{d.status}</div>
            <pre className="whitespace-pre-wrap font-sans text-slate-200 leading-relaxed bg-slate-950/50 rounded-xl border border-slate-800 p-4 max-h-96 overflow-y-auto">{d.content}</pre>
            <div className="grid md:grid-cols-3 gap-2">
              <Field label="Schema to deploy" value={d.schema} />
              <Field label="Internal links to add" value={d.internalLinks?.join('\n')} pre />
              <Field label="SEO notes" value={d.seoNotes} />
            </div>
          </div>
        </details>
      ))}
    </div>
  );
}

/* ---------------- VERIFICATION GATE ---------------- */
function VerifyPanel({ data, panel, sub }) {
  const [checked, setChecked] = useState({});
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Loading verification checklist…" />;
  const done = Object.values(checked).filter(Boolean).length;
  const total = data.checklist?.length || 0;
  return (
    <div className="space-y-3">
      <div className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${panel}`}>
        <div className="text-[11px] text-slate-300"><span className="font-black text-slate-100">Human-in-the-loop gate.</span> No AI-assisted page may ship until every item below is checked. Progress: <span className={done === total ? 'text-emerald-400 font-black' : 'text-amber-300 font-black'}>{done}/{total}</span></div>
        <div className="h-2 w-40 rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
      </div>
      {data.checklist?.map((c, i) => (
        <label key={i} className={`flex items-start gap-3 rounded-2xl border px-4 py-3 cursor-pointer transition ${checked[i] ? 'border-emerald-500/40 bg-emerald-500/5' : `${panel} hover:border-slate-700`}`}>
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-500" checked={!!checked[i]} onChange={() => setChecked(v => ({ ...v, [i]: !v[i] }))} />
          <span className="flex-1 text-[11px] text-slate-200">{c.item}</span>
          <span className="text-[9px] font-bold uppercase text-slate-500 whitespace-nowrap">{c.owner}<br />{c.gate}</span>
        </label>
      ))}
    </div>
  );
}

/* ---------------- ROADMAP ---------------- */
function RoadmapPanel({ data, panel, sub }) {
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Loading 30/60/90-day roadmap…" />;
  return (
    <div className="space-y-5">
      {data.phases?.map((phase, i) => (
        <div key={i} className={`rounded-2xl border p-5 ${panel}`}>
          <h3 className="text-sm font-black text-emerald-300">{phase.phase}</h3>
          <div className="overflow-x-auto mt-3">
            <table className="w-full text-[11px] min-w-[760px]">
              <thead className="text-slate-500 text-left"><tr><th className="py-1">Task</th><th>Owner</th><th>Effort</th><th>Impact</th><th>Priority</th></tr></thead>
              <tbody>{phase.items?.map((t, j) => (
                <tr key={j} className="border-t border-slate-800 align-top">
                  <td className="py-2 pr-3 text-slate-200">{t.task}</td>
                  <td className="pr-3 whitespace-nowrap text-slate-400">{t.owner}</td>
                  <td className="pr-3 whitespace-nowrap text-slate-400">{t.effort}</td>
                  <td className="pr-3">{t.impact}</td>
                  <td><Badge tone={priorityTone(t.priority)}>{t.priority}</Badge></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      ))}
      <div className={`rounded-2xl border p-5 ${panel}`}>
        <h3 className="text-xs font-black mb-2">Expected user &amp; business outcomes</h3>
        <ul className="list-disc ml-5 text-[11px] text-slate-300 space-y-1">{data.expectedOutcomes?.map((o, i) => <li key={i}>{o}</li>)}</ul>
      </div>
    </div>
  );
}

/* ---------------- KPI TRACKER ---------------- */
function KpiPanel({ data, runId, panel, sub, onRefresh }) {
  const [saving, setSaving] = useState(null);
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Loading KPI tracker…" />;
  const save = async (kpi, value) => {
    setSaving(kpi.id);
    try {
      await fetch(`/api/enterprise/kpis/${kpi.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current_value: value }) });
      onRefresh();
    } finally { setSaving(null); }
  };
  return (
    <div className="space-y-3">
      <div className={`rounded-2xl border p-4 text-[11px] ${panel} ${sub}`}><span className="font-black text-slate-200">12-KPI tracker.</span> Baselines seeded from this crawl where possible; GSC/GA4 exports required for traffic KPIs. Edit “Current value” inline — saves to the run’s KPI table.</div>
      <div className="overflow-x-auto rounded-2xl border border-slate-800">
        <table className="w-full text-[11px] min-w-[880px]">
          <thead className="bg-slate-950 text-slate-500 text-left"><tr>{['KPI','Baseline (this run)','Current value (editable)','Target','Source'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>{data.kpis?.map(k => (
            <tr key={k.id} className="border-t border-slate-800 align-top">
              <td className="px-3 py-2 font-bold text-slate-100">{k.kpi}</td>
              <td className="px-3 py-2 text-slate-400">{k.baseline}</td>
              <td className="px-3 py-2"><input defaultValue={k.current_value} onBlur={e => save(k, e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-[11px]" />{saving === k.id && <span className="text-[9px] text-emerald-400">saved</span>}</td>
              <td className="px-3 py-2 text-slate-300">{k.target}</td>
              <td className="px-3 py-2 text-slate-500">{k.source}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- 22 DELIVERABLES ---------------- */
function DeliverablesPanel({ data, panel, sub }) {
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Loading deliverables index…" />;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {data.deliverables?.map(d => (
        <div key={d.n} className={`rounded-2xl border p-4 flex items-start gap-3 ${panel}`}>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-[11px] font-black text-emerald-400">{d.n}</div>
          <div className="text-[11px] text-slate-300">{d.d}</div>
        </div>
      ))}
    </div>
  );
}

/* ---------------- 15-SECTION MASTER AUDIT ---------------- */
function MasterPanel({ data, panel, sub }) {
  if (!data) return <LoadingBlock panel={panel} sub={sub} label="Assembling the 15-section master audit…" />;
  return (
    <div className="space-y-3">
      {data.sections?.map(s => (
        <div key={s.n} className={`rounded-2xl border p-4 ${panel}`}>
          <h3 className="text-xs font-black text-emerald-300">{s.n}. {s.title}</h3>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">{s.body}</p>
        </div>
      ))}
    </div>
  );
}
