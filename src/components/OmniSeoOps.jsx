import React, { useEffect, useState } from 'react';

const SUB_TABS = [
  { id: 'inspect', label: 'Unified Inspect' },
  { id: 'scrape', label: 'Scraper Studio' },
  { id: 'tech', label: 'Tech & TLS Radar' },
  { id: 'domain', label: 'Domain & DNS' },
  { id: 'citations', label: 'Citation Verifier' },
  { id: 'apiscan', label: 'API Endpoint Scan' },
  { id: 'cwv', label: 'PageSpeed & CrUX' },
  { id: 'cannibal', label: 'Cannibalization Radar' },
  { id: 'patches', label: 'CWV Patch Studio' },
  { id: 'schema', label: 'Schema Studio' },
  { id: 'questions', label: 'Question Matrix' },
  { id: 'diagrams', label: 'Diagram Studio' },
  { id: 'services', label: 'Service Registry' },
  { id: 'copilot', label: 'AI Copilot' },
  { id: 'disavow', label: 'Disavow Generator' },
  { id: 'builders', label: 'Tool Builders' },
  { id: 'settings', label: 'Settings & Provenance' }
];

async function api(path, options) {
  const resp = await fetch(path, options);
  const text = await resp.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!resp.ok && !data.error) throw new Error(`Request failed (${resp.status})`);
  return data;
}

const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const get = (path) => api(path);

function Pill({ tone = 'slate', children }) {
  const tones = {
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    red: 'bg-red-500/15 text-red-300 border-red-500/40',
    slate: 'bg-slate-800 text-slate-300 border-slate-700',
    indigo: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40'
  };
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${tones[tone] || tones.slate}`}>{children}</span>;
}
function integrityTone(text) {
  const t = String(text || '');
  if (/NOT CONNECTED|not configured|no key|unavailable|unreachable/i.test(t)) return 'red';
  if (/HEURISTIC|template|simulated/i.test(t)) return 'amber';
  if (/LIVE|MEASURED/i.test(t)) return 'emerald';
  return 'slate';
}
function IntegrityPill({ text }) {
  if (!text) return null;
  return <div className="my-2"><Pill tone={integrityTone(text)}>{text}</Pill></div>;
}
function Err({ children }) { return children ? <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{children}</div> : null; }
function useRun() {
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const run = async (fn) => { setLoading(true); setErr(''); try { const r = await fn(); setResult(r); } catch (e) { setErr(e.message || String(e)); } finally { setLoading(false); } };
  return { loading, err, result, run, setResult };
}
const Card = ({ darkMode, children, className = '' }) => (
  <div className={`rounded-xl border p-4 ${darkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'} ${className}`}>{children}</div>
);
const inputCls = (darkMode) => `w-full rounded-lg border px-3 py-2 text-xs font-mono ${darkMode ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500' : 'bg-slate-50 border-slate-300 text-slate-900'} focus:outline-none focus:ring-2 focus:ring-emerald-500/50`;
const Btn = ({ onClick, loading, children, variant = 'primary' }) => (
  <button type="button" onClick={onClick} disabled={loading}
    className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${variant === 'primary' ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400' : 'border border-slate-700 text-slate-300 hover:bg-slate-800'}`}>
    {loading ? 'Working…' : children}
  </button>
);
const h3 = 'text-[11px] font-extrabold uppercase tracking-widest text-slate-400 mb-2';
const th = 'px-2 py-1.5 text-left text-[10px] uppercase text-slate-500';
const td = 'px-2 py-1.5 text-[11px]';

function Table({ head, rows }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-800">
      <table className="w-full text-left">
        <thead className="bg-slate-950/60"><tr>{head.map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
        <tbody>{rows.length ? rows.map((r, i) => <tr key={i} className="border-t border-slate-800/70">{r.map((c, j) => <td key={j} className={td}>{c}</td>)}</tr>) : <tr><td className={td} colSpan={head.length}>No rows.</td></tr>}</tbody>
      </table>
    </div>
  );
}

function download(filename, content, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  URL.revokeObjectURL(a.href);
}
function toCsv(rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return rows.map(r => r.map(esc).join(',')).join('\n');
}
const statusPill = (s) => s === 'pass' ? 'emerald' : s === 'fail' ? 'red' : s === 'warn' ? 'amber' : 'slate';

/* ---------------- Unified Inspect panel ---------------- */
function InspectPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [url, setUrl] = useState('http://127.0.0.1:4000/demo-target/');
  const [allowPrivate, setAllowPrivate] = useState(false);
  const r = result;
  const exportMd = () => {
    if (!r || r.error) return;
    const md = [
      `# OmniSEO Inspect — ${r.finalUrl}`,
      `Status ${r.status} · ${r.latencyMs} ms · Overall ${r.overallHealthScore}/100 · Head ${r.head?.score}/100 · E-E-A-T ${r.eeat?.total}/100 · Helpful ${r.helpfulContent?.score}/100`,
      '',
      '## <head> Linter',
      ...(r.head?.rows || []).map(x => `- **${x.status.toUpperCase()}** ${x.factor} (${x.element}): ${x.detectedValue} — ${x.guidance}`),
      '',
      '## E-E-A-T Breakdown',
      ...['who', 'how', 'why', 'trust'].flatMap(k => [`### ${k.toUpperCase()} ${r.eeat[k].score}/25`, ...r.eeat[k].evidence.map(e => `- ${e}`)]),
      '',
      '## Security Headers (MITRE-mapped)',
      ...(r.security?.headers || []).map(h => `- ${h.present ? 'PASS' : 'MISSING'} ${h.name} → ${h.mitre}`),
      '',
      `Integrity: ${r.integrity?.detail || ''}`
    ].join('\n');
    download('omniseo-inspect.md', md, 'text/markdown');
  };
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="flex flex-col md:flex-row gap-2 md:items-center">
          <input className={inputCls(darkMode)} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.com/page" aria-label="Target URL" />
          <Btn onClick={() => run(() => post('/api/omni/inspect', { url, allowPrivatePermission: allowPrivate }))} loading={loading}>⚡ Run Unified Inspect</Btn>
        </div>
        <label className="mt-2 flex items-center gap-2 text-[10px] text-slate-400"><input type="checkbox" checked={allowPrivate} onChange={e => setAllowPrivate(e.target.checked)} /> Allow private/loopback targets (explicit SSRF permission)</label>
        <p className="mt-1 text-[10px] text-slate-500">Live: HTTP fetch, TLS-relevant headers, robots.txt AI-bot matrix, XML sitemap, DOM line-number provenance. Heuristic: E-E-A-T & helpful content. No data is simulated silently.</p>
      </Card>
      <Err>{err}</Err>
      {r && !r.error && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-center">
          {[['Overall', r.overallHealthScore], ['<head>', r.head?.score], ['E-E-A-T', r.eeat?.total], ['Helpful', r.helpfulContent?.score], ['Security', r.security?.score], ['Words', r.wordCount]].map(([k, v]) => (
            <Card key={k} darkMode={darkMode} className="!p-2"><div className="text-lg font-extrabold text-emerald-400">{v ?? '—'}</div><div className="text-[9px] uppercase text-slate-500">{k}</div></Card>
          ))}
        </div>
      )}
      {r?.error && <Err>{r.error}</Err>}
      {r && !r.error && (
        <>
          <IntegrityPill text={r.integrity?.detail} />
          <div className="flex gap-2">
            <Btn variant="ghost" onClick={exportMd}>⬇ Export Markdown</Btn>
            <Btn variant="ghost" onClick={() => download('omniseo-inspect.json', JSON.stringify(r, null, 2), 'application/json')}>⬇ Export JSON</Btn>
          </div>
          <Card darkMode={darkMode}><div className={h3}>2.1 · SERP Snippet Preview</div>
            <div className="rounded-lg bg-white text-slate-900 p-3 max-w-xl">
              <div className="text-[11px] text-emerald-800">{r.serp?.displayUrl}</div>
              <div className="text-[16px] text-[#1a0dab] leading-snug">{r.serp?.title || 'Untitled'}</div>
              <div className="text-[12px] text-slate-600">{r.serp?.description || 'No description — Google will extract body text.'}</div>
            </div>
            <div className="mt-2 flex gap-3 text-[10px] text-slate-400"><span>Title {r.serp?.titleChars}/60 chars</span><span>Desc {r.serp?.descChars}/160 chars</span></div>
          </Card>
          <Card darkMode={darkMode}><div className={h3}>2.2 · HTML &lt;head&gt; Linter ({r.head?.score}/100)</div>
            <Table head={['Element', 'Factor', 'Detected', 'Status', 'Guidance']} rows={(r.head?.rows || []).map(x => [<code key="e" className="text-emerald-300">{x.element}</code>, x.factor, <span key="d" className="font-mono text-[10px] break-all">{x.detectedValue}</span>, <Pill key="s" tone={statusPill(x.status)}>{x.status}</Pill>, <span key="g" className="text-slate-400">{x.guidance}</span>])} />
          </Card>
          <div className="grid lg:grid-cols-2 gap-4">
            <Card darkMode={darkMode}><div className={h3}>2.3 · E-E-A-T 4-Pillars ({r.eeat?.total}/100)</div>
              {['who', 'how', 'why', 'trust'].map(k => (
                <div key={k} className="mb-3">
                  <div className="flex items-center justify-between"><span className="text-[11px] font-bold uppercase text-slate-300">{k === 'who' ? 'Who (Authorship)' : k === 'how' ? 'How (Methodology)' : k === 'why' ? 'Why (People-First)' : 'Trust & Safety'}</span><span className="text-[11px] font-mono text-emerald-400">{r.eeat[k].score}/25</span></div>
                  <ul className="mt-1 space-y-0.5 text-[10px] text-slate-400 list-disc list-inside">{r.eeat[k].evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </div>
              ))}
              <div className="mt-2 text-[11px] font-semibold text-amber-300">{r.eeat?.verdict}</div>
            </Card>
            <Card darkMode={darkMode}><div className={h3}>2.4 · Google Helpful Content Self-Assessment ({r.helpfulContent?.score}%)</div>
              <Table head={['Dimension', 'Verdict', 'Evidence']} rows={(r.helpfulContent?.items || []).map(i => [i.dimension, <Pill key="s" tone={i.status === 'pass' ? 'emerald' : i.status === 'fail' ? 'red' : 'amber'}>{i.status}</Pill>, <span key="e" className="text-slate-400">{i.evidence}</span>])} />
              <p className="mt-2 text-[9px] text-slate-500">{r.helpfulContent?.note}</p>
            </Card>
          </div>
          <div className="grid lg:grid-cols-2 gap-4">
            <Card darkMode={darkMode}><div className={h3}>2.5 · Image Alt Inspector (line-numbered)</div>
              <Table head={['Line', 'Source', 'Alt', 'Health']} rows={(r.images || []).slice(0, 30).map(im => [im.line, <span key="s" className="font-mono text-[10px] break-all">{im.src}</span>, im.alt ?? '∅ (attribute absent)', <Pill key="h" tone={im.altStatus === 'ok' ? 'emerald' : im.altStatus === 'weak' ? 'amber' : 'red'}>{im.altStatus}</Pill>])} />
            </Card>
            <Card darkMode={darkMode}><div className={h3}>2.6 · Heading Hierarchy (H1–H6)</div>
              <Table head={['Line', 'Tag', 'Text', 'Health']} rows={(r.headings || []).slice(0, 40).map(h => [h.line, `H${h.level}`, <span key="t" className="text-[10px]">{h.text || '∅ empty'}</span>, h.issues.length ? <Pill key="i" tone="amber">{h.issues.join(', ')}</Pill> : <Pill key="i" tone="emerald">ok</Pill>])} />
              <div className="mt-2 text-[10px] text-slate-400">H1 count: <b className={r.h1Count === 1 ? 'text-emerald-400' : 'text-red-400'}>{r.h1Count}</b> (exactly 1 required)</div>
            </Card>
          </div>
          <Card darkMode={darkMode}><div className={h3}>2.7 · Schema Dumper (JSON-LD, line-numbered)</div>
            <Table head={['Block', 'Line', '@type', 'Valid', 'Preview']} rows={(r.schemas || []).map(s => [s.block, s.line, s.types, <Pill key="v" tone={s.valid ? 'emerald' : 'red'}>{s.valid ? 'valid' : 'INVALID'}</Pill>, <span key="p" className="font-mono text-[9px] break-all text-slate-400">{s.preview}{s.error ? ` — ${s.error}` : ''}</span>])} />
            {r.microdataItems > 0 && <p className="mt-1 text-[10px] text-slate-500">+ {r.microdataItems} microdata itemscope block(s) detected.</p>}
          </Card>
          <div className="grid lg:grid-cols-2 gap-4">
            <Card darkMode={darkMode}><div className={h3}>2.8 · AI Bot Firewall (robots.txt)</div>
              <Table head={['Bot', 'Status', 'Basis']} rows={(r.aiFirewall || []).map(b => [b.bot, <Pill key="s" tone={b.status === 'allowed' ? 'emerald' : b.status === 'blocked' ? 'red' : 'amber'}>{b.status}</Pill>, <span key="b2" className="text-[10px] text-slate-400">{b.basis}</span>])} />
            </Card>
            <Card darkMode={darkMode}><div className={h3}>2.9 · Security Headers → MITRE ATT&CK</div>
              <Table head={['Header', 'Present', 'MITRE', 'Fix']} rows={(r.security?.headers || []).map(h2 => [<code key="n" className="text-emerald-300">{h2.name}</code>, <Pill key="p" tone={h2.present ? 'emerald' : 'red'}>{h2.present ? 'yes' : 'missing'}</Pill>, h2.mitre, <span key="f" className="text-[9px] text-slate-400 break-all">{h2.fix}</span>])} />
            </Card>
          </div>
          <Card darkMode={darkMode}><div className={h3}>2.10 · XML Sitemap Explorer {r.sitemap?.source ? <span className="normal-case text-slate-500">— {r.sitemap.source}</span> : null}</div>
            {r.sitemap?.found ? (<>
              <div className="text-[11px] text-slate-300 mb-1">{r.sitemap.urlCount} URLs{r.sitemap.truncated ? ' (showing first 40)' : ''} · {r.sitemap.note}</div>
              <Table head={['#', 'Discovered URL', 'Priority', 'Lastmod']} rows={(r.sitemap?.urls || []).map((u, i) => [i + 1, <span key="l" className="font-mono text-[10px] break-all">{u.loc}</span>, u.priority ?? '—', u.lastmod ?? '—'])} />
            </>) : <p className="text-[11px] text-amber-300">{r.sitemap?.note || 'No sitemap detected.'}</p>}
          </Card>
          <Card darkMode={darkMode}><div className={h3}>2.11 · Readability & Keyword Density</div>
            <div className="flex flex-wrap gap-4 text-[11px] text-slate-300"><span>Flesch {r.readability?.flesch}/100</span><span>{r.readability?.wordCount} words</span><span>~{r.readability?.readingTimeMinutes} min read</span><span>{r.readability?.sentenceCount} sentences</span></div>
            <div className="mt-2"><Table head={['Top keyword', 'Freq', 'Density %', 'Stuffing risk']} rows={(r.readability?.topKeywords || []).map(k => [k.keyword, k.count, k.density, <Pill key="s" tone={k.density >= 4 ? 'red' : k.density >= 2.5 ? 'amber' : 'emerald'}>{k.density >= 4 ? 'stuffing' : k.density >= 2.5 ? 'watch' : 'ok'}</Pill>])} /></div>
          </Card>
          <Card darkMode={darkMode}><div className={h3}>2.12 · Tech Stack Detected</div>
            <div className="flex flex-wrap gap-1.5">{(r.techStack || []).length ? r.techStack.map((s, i) => <Pill key={i} tone="indigo">{s}</Pill>) : <span className="text-[11px] text-slate-500">No framework/server signatures detected (good — minimal surface exposure).</span>}</div>
          </Card>
        </>
      )}
    </div>
  );
}

/* ---------------- Scraper Studio ---------------- */
function ScrapePanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [url, setUrl] = useState('http://127.0.0.1:4000/demo-target/');
  const [mode, setMode] = useState('markdown');
  const [selector, setSelector] = useState('');
  const [allowPrivate, setAllowPrivate] = useState(false);
  const r = result;
  const md = typeof r?.output === 'string' ? r.output : null;
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="grid md:grid-cols-12 gap-2">
          <input className={`${inputCls(darkMode)} md:col-span-6`} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.com" />
          <select className={`${inputCls(darkMode)} md:col-span-3`} value={mode} onChange={e => setMode(e.target.value)} aria-label="Scrape mode">
            <option value="markdown">LLM Markdown (clean)</option>
            <option value="metadata">Structured Metadata (JSON)</option>
            <option value="headings">Extract All Headings</option>
            <option value="images">Extract Image Elements</option>
            <option value="links">Extract All Links</option>
            <option value="cleanHtml">Sanitized Clean HTML</option>
            <option value="selector">Targeted CSS Selector</option>
          </select>
          <Btn onClick={() => run(() => post('/api/omni/scrape', { url, mode, selector, allowPrivatePermission: allowPrivate }))} loading={loading}>🚀 Scrape Now</Btn>
        </div>
        {mode === 'selector' && <input className={`${inputCls(darkMode)} mt-2`} value={selector} onChange={e => setSelector(e.target.value)} placeholder="h2, .price, [data-sku] — up to 100 matches" />}
        <label className="mt-2 flex items-center gap-2 text-[10px] text-slate-400"><input type="checkbox" checked={allowPrivate} onChange={e => setAllowPrivate(e.target.checked)} /> Allow private/loopback targets</label>
        <p className="mt-1 text-[10px] text-slate-500">Cheerio stream scrape — strips nav/footer/ads/scripts. No headless browser required. Live fetch, zero synthesis.</p>
      </Card>
      <Err>{err}</Err>
      {r?.error && <Err>{r.error}</Err>}
      {r?.ok && (<>
        <div className="flex items-center gap-2 text-[10px] text-slate-400"><span>{r.finalUrl} · HTTP {r.status} · {r.latencyMs} ms{r.bytes ? ` · ${(r.bytes / 1024).toFixed(1)} KB out` : ''}{typeof r.count === 'number' ? ` · ${r.count} items` : ''}</span>
          <Btn variant="ghost" onClick={() => download(`scrape-${mode}.${mode === 'markdown' ? 'md' : 'json'}`, typeof r.output === 'string' ? r.output : JSON.stringify(r.output, null, 2), mode === 'markdown' ? 'text/markdown' : 'application/json')}>⬇ Download Output</Btn>
          <Btn variant="ghost" onClick={() => navigator.clipboard?.writeText(typeof r.output === 'string' ? r.output : JSON.stringify(r.output, null, 2))}>📋 Copy</Btn>
        </div>
        <pre className="max-h-[480px] overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3 text-[10px] text-emerald-200 whitespace-pre-wrap">{typeof r.output === 'string' ? r.output : JSON.stringify(r.output, null, 2)}</pre>
      </>)}
    </div>
  );
}

/* ---------------- Tech & TLS Radar ---------------- */
function TechPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [url, setUrl] = useState('https://yatradham.org/');
  const [allowPrivate, setAllowPrivate] = useState(false);
  const r = result;
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="flex flex-col md:flex-row gap-2">
          <input className={inputCls(darkMode)} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.com" />
          <Btn onClick={() => run(() => post('/api/omni/tech', { url, allowPrivatePermission: allowPrivate }))} loading={loading}>🛡️ Probe TLS & Headers</Btn>
        </div>
        <label className="mt-2 flex items-center gap-2 text-[10px] text-slate-400"><input type="checkbox" checked={allowPrivate} onChange={e => setAllowPrivate(e.target.checked)} /> Allow private/loopback targets</label>
      </Card>
      <Err>{err}</Err>
      {r?.ok && (<>
        <IntegrityPill text={r.integrity} />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-center">
          {[['HTTP', r.status ?? '—'], ['Latency', r.latencyMs ? `${r.latencyMs} ms` : '—'], ['HTTPS redirect', r.httpsRedirect], ['Sec. score', `${r.securityScore}/100`]].map(([k, v]) => (
            <Card key={k} darkMode={darkMode} className="!p-2"><div className="text-base font-extrabold text-emerald-400">{v}</div><div className="text-[9px] uppercase text-slate-500">{k}</div></Card>
          ))}
        </div>
        <Card darkMode={darkMode}><div className={h3}>TLS Certificate</div>
          {r.tls?.ok ? (
            <Table head={['Field', 'Value']} rows={[['Authorized', r.tls.authorized ? 'yes' : 'NO — chain invalid'], ['Protocol', r.tls.protocol], ['Cipher', r.tls.cipher], ['Subject CN', r.tls.subjectCN], ['Issuer', [r.tls.issuerO, r.tls.issuerCN].filter(Boolean).join(' / ')], ['Valid', `${r.tls.validFrom} → ${r.tls.validTo}`], ['Days remaining', r.tls.daysRemaining], ['SAN entries', r.tls.sanCount]]} />
          ) : <p className="text-[11px] text-amber-300">{r.tls?.error || 'No TLS (plain HTTP).'}</p>}
          {r.fetchError && <p className="mt-1 text-[10px] text-red-400">Fetch error: {r.fetchError}</p>}
        </Card>
        <Card darkMode={darkMode}><div className={h3}>Response Headers</div>
          <Table head={['Header', 'Value']} rows={[['server', r.server ?? '—'], ['content-encoding', r.contentEncoding ?? '— (no compression!)'], ['cache-control', r.cacheControl ?? '—'], ['content-type', r.contentType ?? '—']]} />
        </Card>
        <Card darkMode={darkMode}><div className={h3}>Security Headers → MITRE ATT&CK</div>
          <Table head={['Header', 'Present', 'Value', 'MITRE']} rows={(r.securityHeaders || []).map(h => [<code key="n" className="text-emerald-300">{h.name}</code>, <Pill key="p" tone={h.present ? 'emerald' : 'red'}>{h.present ? 'yes' : 'missing'}</Pill>, <span key="v" className="font-mono text-[9px] break-all">{h.value ?? '—'}</span>, h.mitre])} />
        </Card>
      </>)}
    </div>
  );
}

/* ---------------- Domain & DNS ---------------- */
function DomainPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [domain, setDomain] = useState('yatradham.org');
  const r = result;
  const dnsRows = (rec) => (rec || []).map(x => x.error ? `error: ${x.error}` : x.data);
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="flex flex-col md:flex-row gap-2">
          <input className={inputCls(darkMode)} value={domain} onChange={e => setDomain(e.target.value)} placeholder="example.com (no https://)" />
          <Btn onClick={() => run(() => post('/api/omni/domain', { domain }))} loading={loading}>🌐 Look Up Domain</Btn>
        </div>
        <p className="mt-1 text-[10px] text-slate-500">Live RDAP (rdap.org) for registration + Google DoH (dns.google) for DNS + TLS probe. No WHOIS scraping, no invented ages.</p>
      </Card>
      <Err>{err}</Err>
      {r?.ok && (<>
        <IntegrityPill text={r.integrity} />
        <div className="grid md:grid-cols-2 gap-4">
          <Card darkMode={darkMode}><div className={h3}>Registration (RDAP)</div>
            {r.rdap && !r.rdap.error ? (
              <Table head={['Field', 'Value']} rows={[['Created', r.rdap.created ?? '—'], ['Age (days)', r.rdap.ageDays ?? '—'], ['Expires', r.rdap.expires ?? '—'], ['Registrar', r.rdap.registrar ?? '—'], ['DNSSEC', r.rdap.dnssec === null ? '—' : String(r.rdap.dnssec)], ['Status', (r.rdap.status || []).join(', ') || '—']]} />
            ) : <p className="text-[11px] text-amber-300">{r.rdap?.error || 'RDAP unavailable.'}</p>}
          </Card>
          <Card darkMode={darkMode}><div className={h3}>SSL/TLS (port 443)</div>
            {r.ssl?.ok ? <Table head={['Field', 'Value']} rows={[['Issuer', [r.ssl.issuerO, r.ssl.issuerCN].filter(Boolean).join(' / ')], ['Expires', r.ssl.validTo], ['Days remaining', r.ssl.daysRemaining], ['Protocol', r.ssl.protocol]]} /> : <p className="text-[11px] text-amber-300">{r.ssl?.error || 'TLS probe failed.'}</p>}
            <div className="mt-2 text-[10px]"><span className="text-slate-400">SPF: </span><span className="text-slate-200 font-mono break-all">{r.spf || 'NOT FOUND — mail spoofing risk'}</span></div>
            <div className="mt-1 text-[10px]"><span className="text-slate-400">DMARC: </span><span className="text-slate-200 font-mono break-all">{r.dmarc || 'NOT FOUND — add _dmarc record'}</span></div>
          </Card>
        </div>
        <Card darkMode={darkMode}><div className={h3}>DNS Records (Google DoH)</div>
          <Table head={['Type', 'Records']} rows={[['A', dnsRows(r.dns?.A).join('\n') || '—'], ['AAAA', dnsRows(r.dns?.AAAA).join('\n') || '—'], ['MX', dnsRows(r.dns?.MX).join('\n') || '—'], ['NS', dnsRows(r.dns?.NS).join('\n') || '—'], ['TXT', dnsRows(r.dns?.TXT).join('\n').slice(0, 800) || '—']]} />
        </Card>
      </>)}
    </div>
  );
}

/* ---------------- CrossRef citations ---------------- */
function CitationsPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [query, setQuery] = useState('core web vitals page experience google search ranking');
  const r = result;
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="flex flex-col md:flex-row gap-2">
          <input className={inputCls(darkMode)} value={query} onChange={e => setQuery(e.target.value)} placeholder="Research claim / bibliographic query" />
          <Btn onClick={() => run(() => post('/api/omni/citations', { query }))} loading={loading}>🔬 Verify Citations</Btn>
        </div>
        <p className="mt-1 text-[10px] text-slate-500">Live CrossRef REST API. Use results to ground E-E-A-T "How" pillar with real peer-reviewed sources. Never fabricate a DOI.</p>
      </Card>
      <Err>{err}</Err>
      {r?.ok && (<>
        <IntegrityPill text={r.integrity} />
        <Table head={['Title', 'Year', 'Container', 'Cited by', 'Authors', 'DOI']} rows={(r.items || []).map(it => [<span key="t" className="text-[10px]">{it.title}</span>, it.year ?? '—', <span key="c" className="text-[10px]">{it.container}</span>, it.citedBy ?? '—', <span key="a" className="text-[10px]">{it.authors}</span>, it.doi ? <a key="d" className="text-emerald-400 underline" href={it.doi} target="_blank" rel="noreferrer">doi</a> : '—'])} />
        <p className="text-[9px] text-slate-500">{r.note}</p>
      </>)}
    </div>
  );
}

/* ---------------- API Endpoint Discovery & RFC 8594 ---------------- */
function ApiScanPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [url, setUrl] = useState('https://yatradham.org/');
  const [allowPrivate, setAllowPrivate] = useState(false);
  const r = result;
  const exportCsv = () => {
    const rows = [['method', 'path', 'status', 'latency_ms', 'content_type', 'sunset_header', 'class']];
    for (const x of r?.results || []) rows.push([x.method, x.path, x.status, x.latencyMs, x.contentType, x.sunset ?? '', x.class]);
    download('api-endpoint-scan.csv', toCsv(rows), 'text/csv');
  };
  const clsPill = (c) => c === 'real-api' ? 'emerald' : c === 'deprecated' ? 'red' : c === 'auth-required' ? 'amber' : c === 'spa-fallback' ? 'amber' : 'slate';
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="flex flex-col md:flex-row gap-2">
          <input className={inputCls(darkMode)} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.com" />
          <Btn onClick={() => run(() => post('/api/omni/api-scan', { url, allowPrivatePermission: allowPrivate }))} loading={loading}>🔍 Scan & Audit Endpoints</Btn>
          {r?.results && <Btn variant="ghost" onClick={exportCsv}>⬇ CSV</Btn>}
        </div>
        <p className="mt-1 text-[10px] text-slate-500">Probes 16 conventional paths (openapi/swagger/health/graphql…). Flags RFC 8594 <code>Sunset</code>/<code>Deprecation</code> headers, HTTP 410, 401/403, and SPA catch-all false positives.</p>
      </Card>
      <Err>{err}</Err>
      {r?.ok && (<>
        <IntegrityPill text={r.integrity} />
        <div className="grid grid-cols-3 md:grid-cols-9 gap-2 text-center">
          {[['Probed', r.probed], ['Real APIs', r.summary?.realApi], ['Healthy', r.summary?.healthy], ['Deprecated', r.summary?.deprecated], ['Auth 401/3', r.summary?.authRequired], ['SPA fallback', r.summary?.spaFallback], ['Specs', r.summary?.specs], ['Misses', r.summary?.misses], ['Avg ms', r.avgLatencyMs]].map(([k, v]) => (
            <Card key={k} darkMode={darkMode} className="!p-2"><div className="text-base font-extrabold text-emerald-400">{v}</div><div className="text-[8px] uppercase text-slate-500">{k}</div></Card>
          ))}
        </div>
        <Table head={['Method', 'Path', 'Status', 'ms', 'Format', 'Sunset', 'Verdict']} rows={(r.results || []).map(x => [x.method, <code key="p" className="text-emerald-300">{x.path}</code>, x.status, x.latencyMs, <span key="c" className="text-[9px]">{(x.contentType || '—').split(';')[0]}</span>, x.sunset ?? '—', <Pill key="v" tone={clsPill(x.class)}>{x.class}</Pill>])} />
        {r.rfc8594?.sunsetHeaderSupported && <p className="text-[10px] text-red-400">⚠ RFC 8594 Sunset header detected — deprecated endpoint(s) must be documented or removed before removal date.</p>}
      </>)}
    </div>
  );
}

/* ---------------- PageSpeed & CrUX ---------------- */
function CwvPanel({ darkMode }) {
  const psi = useRun(); const crux = useRun();
  const [psiUrl, setPsiUrl] = useState('https://yatradham.org/');
  const [strategy, setStrategy] = useState('mobile');
  const [formFactor, setFormFactor] = useState('PHONE');
  const p = psi.result, c = crux.result;
  return (
    <div className="space-y-6">
      <Card darkMode={darkMode}>
        <div className={h3}>Google PageSpeed Insights (v5) — field + lab, per page</div>
        <div className="flex flex-col md:flex-row gap-2">
          <input className={inputCls(darkMode)} value={psiUrl} onChange={e => setPsiUrl(e.target.value)} placeholder="https://example.com/money-page" />
          <select className={inputCls(darkMode)} value={strategy} onChange={e => setStrategy(e.target.value)}><option value="mobile">Mobile</option><option value="desktop">Desktop</option></select>
          <Btn onClick={() => psi.run(() => post('/api/omni/psi', { url: psiUrl, strategy }))} loading={psi.loading}>⚡ Inspect CWV</Btn>
        </div>
        <p className="mt-1 text-[9px] text-slate-500">Free key: enable "PageSpeed Insights API" in Google Cloud Console → paste in Settings. Real CrUX field data included when the page has enough traffic.</p>
      </Card>
      <Err>{psi.err}</Err>
      {p && !p.ok && <Err>{p.message || p.error}</Err>}
      {p?.ok && (<>
        <IntegrityPill text={p.integrity} />
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-center">
          {[['Field LCP', p.field?.lcp ? `${p.field.lcp.percentile} ms` : '—'], ['Field INP', p.field?.inp ? `${p.field.inp.percentile} ms` : '—'], ['Field CLS', p.field?.cls ? (p.field.cls.percentile / 100).toFixed(2) : '—'], ['Lab score', p.lab?.performanceScore ?? '—'], ['Lab LCP', p.lab?.lcp ?? '—'], ['Lab CLS', p.lab?.cls ?? '—']].map(([k, v]) => (
            <Card key={k} darkMode={darkMode} className="!p-2"><div className="text-base font-extrabold text-emerald-400">{v}</div><div className="text-[8px] uppercase text-slate-500">{k}</div></Card>
          ))}
        </div>
        <div className="text-[10px] text-slate-400">Field overall: <b className="text-slate-200">{p.field?.overallCategory ?? 'not enough field data (honest absence)'}</b></div>
        <div className={h3}>Failing / opportunity audits</div>
        <Table head={['Audit', 'Score', 'Display']} rows={(p.failingAudits || []).map(a => [a.title, a.score === null ? '—' : String(a.score), a.displayValue ?? '—'])} />
      </>)}
      <Card darkMode={darkMode}>
        <div className={h3}>Chrome UX Report — 40-week real-user history</div>
        <div className="flex flex-col md:flex-row gap-2">
          <input className={inputCls(darkMode)} value={psiUrl} onChange={e => setPsiUrl(e.target.value)} placeholder="https://example.com/ or page URL" />
          <select className={inputCls(darkMode)} value={formFactor} onChange={e => setFormFactor(e.target.value)}><option value="PHONE">Phone</option><option value="DESKTOP">Desktop</option><option value="TABLET">Tablet</option></select>
          <Btn onClick={() => crux.run(() => post('/api/omni/crux', { url: psiUrl, formFactor }))} loading={crux.loading}>📊 Query CrUX History</Btn>
        </div>
        <p className="mt-1 text-[9px] text-slate-500">Official CrUX History API — 25 weekly 28-day periods. Low-traffic URLs legitimately return no data; that is truth, not a failure to hide.</p>
      </Card>
      <Err>{crux.err}</Err>
      {c && !c.ok && <Err>{c.message || c.error}</Err>}
      {c?.ok && (<>
        <IntegrityPill text={c.integrity} />
        <div className="text-[10px] text-slate-400">{c.periods?.length} periods · latest {c.latestPeriod ? `${c.latestPeriod.firstDate?.year}-${String(c.latestPeriod.firstDate?.month).padStart(2, '0')}-${String(c.latestPeriod.firstDate?.day).padStart(2, '0')} → ${c.latestPeriod.lastDate?.year}-${String(c.latestPeriod.lastDate?.month).padStart(2, '0')}-${String(c.latestPeriod.lastDate?.day).padStart(2, '0')}` : '—'}</div>
        <Table head={['Metric', 'Latest p75s (weekly history)']} rows={Object.entries(c.metrics || {}).map(([k, m]) => [k, <span key="p" className="font-mono text-[9px]">{(m.p75s || []).join(', ') || 'no histogram data'}</span>])} />
        <Btn variant="ghost" onClick={() => download('crux-history.json', JSON.stringify(c, null, 2), 'application/json')}>⬇ Export CrUX JSON</Btn>
      </>)}
    </div>
  );
}

/* ---------------- Cannibalization ---------------- */
function CannibalPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [urls, setUrls] = useState('https://yatradham.org/\nhttps://yatradham.org/kedarnath-yatra\nhttps://yatradham.org/char-dham-yatra');
  const [allowPrivate, setAllowPrivate] = useState(false);
  const r = result;
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <textarea className={`${inputCls(darkMode)} h-28`} value={urls} onChange={e => setUrls(e.target.value)} placeholder="One URL per line (2–12)" />
        <div className="mt-2 flex items-center gap-3">
          <Btn onClick={() => run(() => post('/api/omni/cannibalization', { urls: urls.split('\n').map(s => s.trim()).filter(Boolean), allowPrivatePermission: allowPrivate }))} loading={loading}>⚔️ Detect Keyword Collisions</Btn>
          <label className="flex items-center gap-2 text-[10px] text-slate-400"><input type="checkbox" checked={allowPrivate} onChange={e => setAllowPrivate(e.target.checked)} /> Allow private targets</label>
        </div>
      </Card>
      <Err>{err}</Err>
      {r?.ok && (<>
        <IntegrityPill text={r.integrity} />
        <div className="text-[10px] text-slate-400">Fetched {r.fetched?.length} pages; {r.collisions?.length} collision pair(s) ≥30% token overlap.</div>
        <Table head={['Page A', 'Page B', 'Similarity', 'Shared terms', 'Action']} rows={(r.collisions || []).map(c => [<span key="a" className="font-mono text-[9px] break-all">{c.urlA}</span>, <span key="b" className="font-mono text-[9px] break-all">{c.urlB}</span>, <b key="s" className="text-amber-300">{c.similarity}</b>, <span key="t" className="text-[9px]">{c.sharedTerms.join(', ')}</span>, <span key="ac" className="text-[10px]">{c.action}</span>])} />
        {!r.collisions?.length && <p className="text-[11px] text-emerald-400">No collisions above threshold among fetched pages.</p>}
      </>)}
    </div>
  );
}

/* ---------------- CWV Patch Studio ---------------- */
function PatchesPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [url, setUrl] = useState('https://yatradham.org/');
  const [allowPrivate, setAllowPrivate] = useState(false);
  const r = result;
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="flex flex-col md:flex-row gap-2">
          <input className={inputCls(darkMode)} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.com/slow-page" />
          <Btn onClick={() => run(() => post('/api/omni/cwv-patches', { url, allowPrivatePermission: allowPrivate }))} loading={loading}>🔧 Generate Code Patches</Btn>
        </div>
        <label className="mt-2 flex items-center gap-2 text-[10px] text-slate-400"><input type="checkbox" checked={allowPrivate} onChange={e => setAllowPrivate(e.target.checked)} /> Allow private/loopback targets</label>
        <p className="mt-1 text-[10px] text-slate-500">Deterministic patches from your real HTML — before/after code, line hints, impact. Apply one batch, re-measure with PSI, never shotgun.</p>
      </Card>
      <Err>{err}</Err>
      {r?.ok && (<>
        <IntegrityPill text={r.integrity} />
        <div className="text-[11px] text-slate-300">{r.patchCount} patch(es) detected.</div>
        {(r.patches || []).map((p, i) => (
          <Card key={i} darkMode={darkMode}>
            <div className="flex flex-wrap items-center gap-2"><Pill tone={p.impact === 'High' ? 'red' : p.impact === 'Medium' ? 'amber' : 'slate'}>{p.impact} impact</Pill><Pill tone="indigo">{p.effort}</Pill>{p.line ? <span className="text-[10px] text-slate-500">line ~{p.line}</span> : null}<span className="text-[10px] font-mono text-slate-500">{p.id}</span></div>
            <p className="mt-1 text-[10px] text-slate-400"><b className="text-slate-300">Why:</b> {p.instruction} <i>({p.source})</i></p>
            <div className="mt-2 grid md:grid-cols-2 gap-2">
              <div><div className="text-[9px] uppercase text-red-400 mb-1">Before</div><pre className="rounded bg-red-950/30 border border-red-900/40 p-2 text-[9px] overflow-x-auto text-red-200">{p.problemCode}</pre></div>
              <div><div className="text-[9px] uppercase text-emerald-400 mb-1">After</div><pre className="rounded bg-emerald-950/30 border border-emerald-900/40 p-2 text-[9px] overflow-x-auto text-emerald-200">{p.fixedCode}</pre></div>
            </div>
          </Card>
        ))}
        {!r.patches?.length && <p className="text-[11px] text-emerald-400">No high-confidence CWV patch candidates detected in raw HTML.</p>}
        <p className="text-[9px] text-slate-500">{r.labHint}</p>
      </>)}
    </div>
  );
}

/* ---------------- Schema Studio ---------------- */
function SchemaPanel({ darkMode }) {
  const [kind, setKind] = useState('faq');
  const [faqText, setFaqText] = useState('What is Kedarnath Yatra?|A pilgrimage to Kedarnath temple in Uttarakhand, part of Char Dham.\nHow much does Kedarnath Yatra cost?|Package prices vary by mode of travel; helicopter packages start higher than trek packages.');
  const [bcText, setBcText] = useState('Home|https://yatradham.org/\nChar Dham|https://yatradham.org/char-dham-yatra\nKedarnath|https://yatradham.org/kedarnath');
  const [orgName, setOrgName] = useState('YatraDham');
  const [orgUrl, setOrgUrl] = useState('https://yatradham.org/');
  const [orgLogo, setOrgLogo] = useState('https://yatradham.org/logo.png');
  const [orgSameAs, setOrgSameAs] = useState('https://www.wikidata.org/wiki/Q…\nhttps://www.linkedin.com/company/…');
  const [output, setOutput] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const generate = async () => {
    setErr(''); setOutput(null); setLoading(true);
    try {
      let res;
      if (kind === 'faq') {
        const items = faqText.split('\n').map(l => l.split('|')).filter(p => p.length >= 2).map(([question, ...a]) => ({ question: question.trim(), answer: a.join('|').trim() }));
        res = await post('/api/omni/schema/faq', { items });
      } else if (kind === 'breadcrumb') {
        const items = bcText.split('\n').map(l => l.split('|')).filter(p => p.length >= 2).map(([name, ...u]) => ({ name: name.trim(), url: u.join('|').trim() }));
        res = await post('/api/omni/schema/breadcrumb', { items });
      } else {
        res = await post('/api/omni/schema/organization', { name: orgName, url: orgUrl, logo: orgLogo, sameAs: orgSameAs.split('\n') });
      }
      if (res.error) setErr(res.error); else setOutput(res);
    } catch (e) { setErr(e.message); } finally { setLoading(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex gap-2">{[['faq', 'FAQPage'], ['breadcrumb', 'BreadcrumbList'], ['organization', 'Organization + sameAs']].map(([id, label]) => (
        <button key={id} type="button" onClick={() => { setKind(id); setOutput(null); setErr(''); }} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold border ${kind === id ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300' : 'border-slate-700 text-slate-400'}`}>{label}</button>
      ))}</div>
      <Card darkMode={darkMode}>
        {kind === 'faq' && <><div className={h3}>FAQ pairs — one per line as <code>Question|Answer</code></div><textarea className={`${inputCls(darkMode)} h-36`} value={faqText} onChange={e => setFaqText(e.target.value)} /></>}
        {kind === 'breadcrumb' && <><div className={h3}>Breadcrumb items — <code>Name|Absolute URL</code> per line</div><textarea className={`${inputCls(darkMode)} h-28`} value={bcText} onChange={e => setBcText(e.target.value)} /></>}
        {kind === 'organization' && (<div className="grid md:grid-cols-2 gap-2">
          <div><div className={h3}>Organization name</div><input className={inputCls(darkMode)} value={orgName} onChange={e => setOrgName(e.target.value)} /></div>
          <div><div className={h3}>URL</div><input className={inputCls(darkMode)} value={orgUrl} onChange={e => setOrgUrl(e.target.value)} /></div>
          <div><div className={h3}>Logo URL (optional)</div><input className={inputCls(darkMode)} value={orgLogo} onChange={e => setOrgLogo(e.target.value)} /></div>
          <div><div className={h3}>sameAs (one per line — Wikidata, LinkedIn, Crunchbase, socials)</div><textarea className={`${inputCls(darkMode)} h-20`} value={orgSameAs} onChange={e => setOrgSameAs(e.target.value)} /></div>
        </div>)}
        <div className="mt-2"><Btn onClick={generate} loading={loading}>⚙️ Generate JSON-LD</Btn></div>
      </Card>
      <Err>{err}</Err>
      {output?.jsonLd && (<>
        <IntegrityPill text="Deterministic generator — validate at Rich Results Test before publishing" />
        {output.note && <p className="text-[9px] text-amber-300">{output.note}</p>}
        <pre className="max-h-96 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3 text-[10px] text-emerald-200">{output.jsonLd}</pre>
        <div className="flex gap-2"><Btn variant="ghost" onClick={() => download(`${kind}-schema.jsonld`, output.jsonLd, 'application/ld+json')}>⬇ Download .jsonld</Btn><Btn variant="ghost" onClick={() => navigator.clipboard?.writeText(output.embed || output.jsonLd)}>📋 Copy embed snippet</Btn></div>
      </>)}
    </div>
  );
}

/* ---------------- Question matrix ---------------- */
function QuestionsPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [topic, setTopic] = useState('Kedarnath Yatra');
  const r = result;
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="flex flex-col md:flex-row gap-2">
          <input className={inputCls(darkMode)} value={topic} onChange={e => setTopic(e.target.value)} placeholder="Topic, e.g. Char Dham Yatra" />
          <Btn onClick={() => run(() => post('/api/omni/questions', { topic }))} loading={loading}>❓ Generate Question Matrix</Btn>
        </div>
      </Card>
      <Err>{err}</Err>
      {r?.ok && (<>
        <IntegrityPill text={r.integrity} />
        <div className="grid lg:grid-cols-2 gap-4">
          <Card darkMode={darkMode}><div className={h3}>High-Intent Questions (AnswerThePublic-style)</div>
            <Table head={['Type', 'Search question']} rows={(r.questions || []).map(q => [<Pill key="t" tone="indigo">{q.type}</Pill>, q.question])} />
          </Card>
          <div className="space-y-4">
            <Card darkMode={darkMode}><div className={h3}>Comparisons & Modifiers (Vs / Near / For / Best)</div>
              <Table head={['Modifier', 'Query', 'Intent']} rows={(r.comparisons || []).map(c => [c.modifier, c.query, c.kind])} />
            </Card>
            <p className="text-[9px] text-slate-500">{r.paaHint}</p>
          </div>
        </div>
      </>)}
    </div>
  );
}

/* ---------------- Diagram Studio ---------------- */
function DiagramsPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [url, setUrl] = useState('http://127.0.0.1:4000/demo-target/');
  const [type, setType] = useState('architecture');
  const [allowPrivate, setAllowPrivate] = useState(false);
  const r = result;
  const needsUrl = type !== 'crawler-state' && type !== 'cwv-waterfall';
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="flex flex-col md:flex-row gap-2">
          {needsUrl && <input className={inputCls(darkMode)} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.com" />}
          <select className={inputCls(darkMode)} value={type} onChange={e => setType(e.target.value)}>
            <option value="architecture">Site Architecture Flowchart</option>
            <option value="redirect-chain">301 Redirect Chain Sequence</option>
            <option value="eeat">E-E-A-T Entity Graph (JSON-LD sameAs)</option>
            <option value="crawler-state">Crawler State Diagram</option>
            <option value="cwv-waterfall">CWV / LCP Waterfall (gantt template)</option>
          </select>
          <Btn onClick={() => run(() => post('/api/omni/diagram', { url, type, allowPrivatePermission: allowPrivate }))} loading={loading}>📐 Generate Mermaid</Btn>
        </div>
        <label className="mt-2 flex items-center gap-2 text-[10px] text-slate-400"><input type="checkbox" checked={allowPrivate} onChange={e => setAllowPrivate(e.target.checked)} /> Allow private/loopback targets</label>
        <p className="mt-1 text-[10px] text-slate-500">Deterministic Mermaid output — paste into mermaid.live or a docs repo. No fake diagrams invented from thin air.</p>
      </Card>
      <Err>{err}</Err>
      {(r?.ok || r?.mermaid) && (<>
        <IntegrityPill text={type.includes('waterfall') || type === 'crawler-state' ? 'Static template (deterministic)' : 'Deterministic from live HTML/redirect trace'} />
        {r.notes && <p className="text-[10px] text-slate-400">{r.notes}</p>}
        <pre className="max-h-96 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3 text-[10px] text-emerald-200 whitespace-pre-wrap">{r.mermaid}</pre>
        <Btn variant="ghost" onClick={() => navigator.clipboard?.writeText(r.mermaid || '')}>📋 Copy Mermaid</Btn>
      </>)}
    </div>
  );
}

/* ---------------- Disavow generator (client-side) ---------------- */
function DisavowPanel({ darkMode }) {
  const [raw, setRaw] = useState('spammy-links-example.com\nauctions-example.net');
  const [mode, setMode] = useState('domains');
  const [comment, setComment] = useState('# Toxic domains found in manual review — verified in backlink tool export');
  const lines = raw.split('\n').map(s => s.trim()).filter(Boolean);
  const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
  const entries = lines.map(l => {
    const isUrl = /^https?:\/\//i.test(l);
    let value = l;
    if (mode === 'domains') {
      try { value = isUrl ? new URL(l).hostname : l; } catch { value = l; }
      return { raw: l, ok: DOMAIN_RE.test(value), out: DOMAIN_RE.test(value) ? `domain:${value.toLowerCase()}` : null };
    }
    return { raw: l, ok: isUrl, out: isUrl ? l : null };
  });
  const valid = entries.filter(e => e.ok);
  const file = `# Google Disavow file — generated ${new Date().toISOString().slice(0, 10)}\n# Upload at: https://search.google.com/search-console/disavow-links\n${comment}\n${valid.map(v => v.out).join('\n')}\n`;
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className={h3}>Google Disavow Generator — from YOUR verified list</div>
        <div className="flex gap-2 mb-2">{[['domains', 'Domain-level (domain:)'], ['urls', 'URL-level (exact)']].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setMode(id)} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold border ${mode === id ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300' : 'border-slate-700 text-slate-400'}`}>{label}</button>
        ))}</div>
        <textarea className={`${inputCls(darkMode)} h-32`} value={raw} onChange={e => setRaw(e.target.value)} placeholder="one domain or URL per line" />
        <input className={`${inputCls(darkMode)} mt-2`} value={comment} onChange={e => setComment(e.target.value)} placeholder="# optional file comment" />
        <p className="mt-2 text-[10px] text-red-400">⚠ TruthSEO does NOT fabricate backlink data. Only disavow domains you have manually verified as toxic in a real backlink index (Ahrefs/Semrush/DataForSEO/GSC Links report). Random or auto-generated disavows can destroy rankings.</p>
      </Card>
      <Card darkMode={darkMode}>
        <div className="text-[11px] text-slate-300">{valid.length} valid · {entries.length - valid.length} invalid (skipped)</div>
        {entries.filter(e => !e.ok).map((e, i) => <div key={i} className="text-[10px] text-red-400 font-mono">✗ {e.raw}</div>)}
        <pre className="mt-2 max-h-64 overflow-auto rounded border border-slate-800 bg-slate-950 p-3 text-[10px] text-emerald-200 whitespace-pre-wrap">{file}</pre>
        <div className="mt-2 flex gap-2"><Btn onClick={() => download('disavow.txt', file)}>💾 Download disavow.txt</Btn><Btn variant="ghost" onClick={() => navigator.clipboard?.writeText(file)}>📋 Copy</Btn></div>
      </Card>
    </div>
  );
}

/* ---------------- Service Registry & Health Matrix ---------------- */
function ServicesPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [sweeping, setSweeping] = useState(false);
  const [sweep, setSweep] = useState(null);
  useEffect(() => { run(() => get('/api/omni/services')); /* eslint-disable-next-line */ }, []);
  const services = sweep?.services || result?.services || [];
  const doSweep = async () => { setSweeping(true); try { setSweep(await post('/api/omni/services/sweep', {})); } finally { setSweeping(false); } };
  const cats = [...new Set(services.map(s => s.category))];
  const exportCsv = () => {
    const rows = [['name', 'category', 'key_required', 'verdict', 'latency_ms', 'docs']];
    for (const s of services) rows.push([s.name, s.category, s.keyRequired, s.sweep?.verdict ?? 'listed', s.sweep?.latencyMs ?? '', s.docs]);
    download('service-registry.csv', toCsv(rows), 'text/csv');
  };
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><div className={h3 + ' mb-0'}>OmniSEO Enterprise Service Registry</div><div className="text-[10px] text-slate-400">{services.length} platforms tracked · live sweep is opt-in (single vantage point)</div></div>
          <div className="flex gap-2"><Btn onClick={doSweep} loading={sweeping}>📡 Run Live Health Sweep</Btn>{sweep && <Btn variant="ghost" onClick={exportCsv}>⬇ CSV</Btn>}</div>
        </div>
      </Card>
      <Err>{err}</Err>
      {sweep && <IntegrityPill text={sweep.integrity} />}
      {cats.map(cat => (
        <Card key={cat} darkMode={darkMode}><div className={h3}>{cat}</div>
          <Table head={['Service', 'Key required', 'Live sweep']} rows={services.filter(s => s.category === cat).map(s => [<a key="n" href={s.docs} target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline">{s.name}</a>, <span key="k" className="text-[10px] text-slate-400">{s.keyRequired}</span>, <span key="v" className="text-[10px]">{s.sweep ? s.sweep.verdict + (s.sweep.latencyMs ? ` (${s.sweep.latencyMs} ms)` : '') : 'not swept yet'}</span>])} />
        </Card>
      ))}
    </div>
  );
}

/* ---------------- AI Copilot ---------------- */
function CopilotPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [question, setQuestion] = useState('How do I fix LCP on the homepage without redesign?');
  const [ctxUrl, setCtxUrl] = useState('');
  const [context, setContext] = useState('');
  const [loadingCtx, setLoadingCtx] = useState(false);
  const loadContext = async () => {
    if (!ctxUrl) return;
    setLoadingCtx(true);
    try {
      const r = await post('/api/omni/inspect', { url: ctxUrl });
      if (r?.ok) setContext(`URL: ${r.finalUrl}\nTitle: ${r.title}\nH1 count: ${r.h1Count}\nWords: ${r.wordCount}\nOverall ${r.overallHealthScore}/100 · Head ${r.head?.score}/100 · E-E-A-T ${r.eeat?.total}/100 · Top keywords: ${(r.readability?.topKeywords || []).map(k => k.keyword).join(', ')}`);
      else setContext(`(context load failed: ${r?.error || 'unknown'})`);
    } catch (e) { setContext(`(context load failed: ${e.message})`); } finally { setLoadingCtx(false); }
  };
  const r = result;
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className={h3}>OmniSEO AI Strategy Copilot</div>
        <div className="flex flex-col md:flex-row gap-2">
          <input className={inputCls(darkMode)} value={ctxUrl} onChange={e => setCtxUrl(e.target.value)} placeholder="Optional: page URL to ground answers (measured context)" />
          <Btn variant="ghost" onClick={loadContext} loading={loadingCtx}>📎 Load page context</Btn>
        </div>
        {context && <pre className="mt-2 rounded border border-slate-800 bg-slate-950 p-2 text-[9px] text-slate-300 whitespace-pre-wrap">{context}</pre>}
        <textarea className={`${inputCls(darkMode)} mt-2 h-20`} value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ask any strategic SEO question…" />
        <div className="mt-2"><Btn onClick={() => run(() => post('/api/omni/copilot', { question, pageContext: context }))} loading={loading}>🤖 Send to Copilot</Btn></div>
        <p className="mt-1 text-[9px] text-slate-500">Provider chain: your keys (OpenRouter → Gemini → OpenAI) → keyless FreeLLMAPI (Pollinations; prompt leaves the server) → built-in rule-based strategist. Never fabricated metrics.</p>
      </Card>
      <Err>{err}</Err>
      {r?.ok && (<>
        <IntegrityPill text={r.integrity} />
        <div className="text-[10px] font-mono text-emerald-400">{r.provider}</div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-[12px] leading-relaxed text-slate-100 whitespace-pre-wrap">{r.answer}</div>
      </>)}
    </div>
  );
}

/* ---------------- Tool Builders (Screaming Frog / BigQuery / GA4) ---------------- */
function BuildersPanel({ darkMode }) {
  const [tab, setTab] = useState('frog');
  // --- Screaming Frog CLI builder
  const [sf, setSf] = useState({ target: 'https://yatradham.org', mode: '--crawl', profile: 'Standard Technical Audit (Full)', createSitemap: false, saveCrawl: true, exportTabs: ['All Response Codes', 'All Page Titles', 'All Meta Description', 'All H1', 'All Canonicals'] });
  const FROG_TABS = ['Internal:All', 'All Response Codes', 'All Page Titles', 'All Meta Description', 'All H1', 'All Canonicals', 'All Directives', 'All Security', 'All Structured Data', 'All Sitemaps'];
  const frogCmd = `ScreamingFrogSEOSpiderCli.exe --headless --crawl "${sf.target}"${sf.mode !== '--crawl' ? ' # mode set below' : ''} --export-tabs "${sf.exportTabs.join('","')}"${sf.createSitemap ? ' --create-sitemap' : ''}${sf.saveCrawl ? ' --save-crawl' : ''} --output-folder "data/screaming_frog_crawls"`;
  // --- BigQuery CrUX SQL
  const [bq, setBq] = useState({ month: '', origin: 'https://yatradham.org', country: 'India (in)', metric: 'largest_contentful_paint' });
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const yyyymm = `${prev.getFullYear()}${String(prev.getMonth() + 1).padStart(2, '0')}`;
  const table = `chrome-ux-report.all.${yyyymm}`;
  const countryMap = { 'Global (All Countries)': 'ALL', 'United States (us)': 'US', 'India (in)': 'IN', 'United Kingdom (uk)': 'GB', 'Germany (de)': 'DE' };
  const bqSql = `-- CrUX real-user performance for ${bq.origin}
-- Table auto-targets last complete month: ${table}
-- Verify current table suffixes in BigQuery (schema evolves monthly).
SELECT
  origin,
  form_factor,
  effective_connection_type,
  ${bq.metric}.percentiles.p75 AS p75,
  ${bq.country ? `(${bq.metric}.histogram.bin).start AS bin_start` : ''}
FROM \`${table}\`
WHERE origin = '${bq.origin.replace(/\/$/, '')}'
${countryMap[bq.country] !== 'ALL' ? `  AND device = '${countryMap[bq.country]}'  -- NOTE: country column naming varies by table generation` : ''}
ORDER BY form_factor;`;
  // --- GA4 CWV impact model
  const [ga4, setGa4] = useState({ sessions: 40000, convRate: 2.1, aov: 3200, currentLcp: 'needs-improvement' });
  const uplift = ga4.currentLcp === 'poor' ? 0.14 : ga4.currentLcp === 'needs-improvement' ? 0.08 : 0.02;
  const orders = Math.round((ga4.sessions * (ga4.convRate / 100)) * uplift);
  const revenue = Math.round(orders * ga4.aov);
  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-wrap">{[['frog', '🐸 Screaming Frog CLI'], ['bq', '☁️ BigQuery CrUX SQL'], ['ga4', '📈 GA4 CWV Impact Model']].map(([id, label]) => (
        <button key={id} type="button" onClick={() => setTab(id)} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold border ${tab === id ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300' : 'border-slate-700 text-slate-400'}`}>{label}</button>
      ))}</div>

      {tab === 'frog' && (<>
        <Card darkMode={darkMode}>
          <div className={h3}>Screaming Frog SEO Spider — headless CLI composer</div>
          <p className="text-[10px] text-amber-300 mb-2">TruthSEO composes the command for YOUR licensed desktop install (v24+). It does NOT execute .exe files, fake a crawl, or upload anything. Requires a local Screaming Frog licence.</p>
          <div className="grid md:grid-cols-2 gap-2">
            <div><div className={h3}>Target</div><input className={inputCls(darkMode)} value={sf.target} onChange={e => setSf({ ...sf, target: e.target.value })} /></div>
            <div><div className={h3}>Crawl mode</div><select className={inputCls(darkMode)} value={sf.mode} onChange={e => setSf({ ...sf, mode: e.target.value })}><option value="--crawl">Website Spider</option><option value="--crawl-sitemap">XML Sitemap Mode</option><option value="--crawl-list">URL List Mode</option></select></div>
          </div>
          <div className="mt-2 flex gap-4 flex-wrap text-[10px] text-slate-300">
            <label className="flex items-center gap-1"><input type="checkbox" checked={sf.createSitemap} onChange={e => setSf({ ...sf, createSitemap: e.target.checked })} /> --create-sitemap</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={sf.saveCrawl} onChange={e => setSf({ ...sf, saveCrawl: e.target.checked })} /> --save-crawl (.seospider)</label>
          </div>
          <div className="mt-2"><div className={h3}>Export tabs</div>
            <div className="flex flex-wrap gap-2">{FROG_TABS.map(t => <label key={t} className="flex items-center gap-1 text-[10px] text-slate-300 border border-slate-800 rounded px-2 py-1"><input type="checkbox" checked={sf.exportTabs.includes(t)} onChange={e => setSf({ ...sf, exportTabs: e.target.checked ? [...sf.exportTabs, t] : sf.exportTabs.filter(x => x !== t) })} />{t}</label>)}</div>
          </div>
        </Card>
        <pre className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-[10px] text-emerald-200 whitespace-pre-wrap">{frogCmd}</pre>
        <Btn variant="ghost" onClick={() => navigator.clipboard?.writeText(frogCmd)}>📋 Copy CLI command</Btn>
      </>)}

      {tab === 'bq' && (<>
        <Card darkMode={darkMode}>
          <div className={h3}>BigQuery — CrUX public dataset SQL composer</div>
          <div className="grid md:grid-cols-2 gap-2">
            <div><div className={h3}>Origin</div><input className={inputCls(darkMode)} value={bq.origin} onChange={e => setBq({ ...bq, origin: e.target.value })} /></div>
            <div><div className={h3}>Country</div><select className={inputCls(darkMode)} value={bq.country} onChange={e => setBq({ ...bq, country: e.target.value })}>{Object.keys(countryMap).map(k => <option key={k}>{k}</option>)}</select></div>
            <div><div className={h3}>Primary metric</div><select className={inputCls(darkMode)} value={bq.metric} onChange={e => setBq({ ...bq, metric: e.target.value })}>{['largest_contentful_paint', 'interaction_to_next_paint', 'cumulative_layout_shift', 'first_contentful_paint', 'experimental_time_to_first_byte'].map(m => <option key={m} value={m}>{m}</option>)}</select></div>
          </div>
        </Card>
        <pre className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-[10px] text-emerald-200 overflow-x-auto whitespace-pre">{bqSql}</pre>
        <div className="flex gap-2"><Btn variant="ghost" onClick={() => navigator.clipboard?.writeText(bqSql)}>📋 Copy SQL</Btn><Btn variant="ghost" onClick={() => download('crux-bigquery.sql', bqSql, 'application/sql')}>⬇ Download .sql</Btn></div>
        <p className="text-[9px] text-slate-500">Reference template for your own GCP project (BigQuery is billed per TB scanned; CrUX queries are typically &lt; 20 MB). Validate column names against the current month — Google evolves the public schema.</p>
      </>)}

      {tab === 'ga4' && (<>
        <Card darkMode={darkMode}>
          <div className={h3}>GA4 × CWV Financial Impact Model (heuristic, visible assumptions)</div>
          <div className="grid md:grid-cols-4 gap-2">
            <div><div className={h3}>Monthly organic sessions</div><input type="number" className={inputCls(darkMode)} value={ga4.sessions} onChange={e => setGa4({ ...ga4, sessions: Number(e.target.value) })} /></div>
            <div><div className={h3}>Conversion rate %</div><input type="number" step="0.1" className={inputCls(darkMode)} value={ga4.convRate} onChange={e => setGa4({ ...ga4, convRate: Number(e.target.value) })} /></div>
            <div><div className={h3}>Avg order value ₹</div><input type="number" className={inputCls(darkMode)} value={ga4.aov} onChange={e => setGa4({ ...ga4, aov: Number(e.target.value) })} /></div>
            <div><div className={h3}>Current CWV state</div><select className={inputCls(darkMode)} value={ga4.currentLcp} onChange={e => setGa4({ ...ga4, currentLcp: e.target.value })}><option value="poor">Poor</option><option value="needs-improvement">Needs improvement</option><option value="good">Good</option></select></div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <Card darkMode={darkMode} className="!p-2"><div className="text-lg font-extrabold text-emerald-400">+{Math.round(uplift * 100)}%</div><div className="text-[9px] uppercase text-slate-500">Assumed CVR lift</div></Card>
            <Card darkMode={darkMode} className="!p-2"><div className="text-lg font-extrabold text-emerald-400">+{orders}</div><div className="text-[9px] uppercase text-slate-500">Orders / month</div></Card>
            <Card darkMode={darkMode} className="!p-2"><div className="text-lg font-extrabold text-emerald-400">₹{revenue.toLocaleString('en-IN')}</div><div className="text-[9px] uppercase text-slate-500">Revenue / month</div></Card>
          </div>
          <p className="mt-2 text-[9px] text-amber-300">Heuristic model: assumed relative conversion-rate uplift of +14% (CWV poor) / +8% (needs improvement) / +2% (good) after reaching "Good" on LCP/INP/CLS. This is NOT measured data — validate with your own GA4 + CrUX before board-level commitments.</p>
        </Card>
      </>)}
    </div>
  );
}

/* ---------------- Settings & Provenance ---------------- */
function SettingsPanel({ darkMode }) {
  const { loading, err, result, run } = useRun();
  const [form, setForm] = useState({ psiKey: '', cruxKey: '', openrouterKey: '', nvidiaKey: '', geminiKey: '', openaiKey: '', dataForSeoLogin: '', dataForSeoPassword: '', backlinkApiKey: '' });
  const [saved, setSaved] = useState('');
  useEffect(() => { run(() => get('/api/omni/settings')); /* eslint-disable-next-line */ }, []);
  const save = async () => { setSaved(''); const r = await post('/api/omni/settings', form); setSaved(`Applied ${r.applied || 0} key(s) — memory only, restart clears them.`); setForm({ ...form, psiKey: '', cruxKey: '', openrouterKey: '', nvidiaKey: '', geminiKey: '', openaiKey: '', dataForSeoLogin: '', dataForSeoPassword: '', backlinkApiKey: '' }); run(() => get('/api/omni/settings')); };
  const clear = async () => { await api('/api/omni/settings', { method: 'DELETE' }); setSaved('All keys cleared.'); run(() => get('/api/omni/settings')); };
  const p = result?.providers || {};
  const env = result?.envDetected || {};
  const fields = [['psiKey', 'Google PageSpeed API key', 'PSI & CrUX field data'], ['cruxKey', 'CrUX API key (if separate)', 'CrUX History 40-week'], ['openrouterKey', 'OpenRouter API key', 'Copilot (DeepSeek/Llama)'], ['nvidiaKey', 'NVIDIA NIM key', 'Copilot (Llama 3.3 / Nemotron)'], ['geminiKey', 'Google Gemini key', 'Copilot (gemini-2.0-flash)'], ['openaiKey', 'OpenAI key', 'Copilot (gpt-4o-mini)'], ['dataForSeoLogin', 'DataForSEO login', 'Keyword/backlink (when wired)'], ['dataForSeoPassword', 'DataForSEO password', 'Keyword/backlink (when wired)'], ['backlinkApiKey', 'Backlink API key (Ahrefs/other)', 'Authority metrics']];
  const provenance = [
    ['Technical crawler / Inspect DOM', 'Live fetch + Cheerio AST, line-numbered', 'LIVE'],
    ['Tech & TLS radar', 'Node tls + response headers', 'LIVE'],
    ['Robots AI-bot firewall', 'Live /robots.txt parse', 'LIVE'],
    ['XML Sitemap explorer', 'Live fetch + parse (robots declaration or /sitemap.xml)', 'LIVE'],
    ['API endpoint scan', 'Live GET probes + RFC 8594 Sunset parsing', 'LIVE'],
    ['Domain & DNS intel', 'rdap.org + Google DoH + TLS', 'LIVE'],
    ['CrossRef citation verifier', 'api.crossref.org', 'LIVE'],
    ['PSI v5 / CrUX History', 'Official Google APIs — key required', 'LIVE if key set, else NOT CONNECTED'],
    ['E-E-A-T / Helpful Content / readability / density', 'Deterministic content models', 'HEURISTIC'],
    ['Cannibalization radar', 'Token Jaccard overlap on live HTML', 'HEURISTIC'],
    ['Question matrix', 'Deterministic template expansion', 'HEURISTIC'],
    ['Copilot', 'BYOK LLM → keyless FreeLLMAPI → rule-based', 'LIVE LLM or HEURISTIC'],
    ['Backlinks / GSC / rank tracking / brand sentiment', 'No provider key connected', 'NOT CONNECTED — never simulated'],
    ['GA4 CWV impact model', 'Stated assumptions, visible math', 'HEURISTIC'],
    ['BigQuery / Screaming Frog', 'SQL & CLI composers only — no fake runs', 'TEMPLATE']
  ];
  return (
    <div className="space-y-4">
      <Card darkMode={darkMode}>
        <div className={h3}>Provider Keys — memory-only, never persisted</div>
        <p className="text-[10px] text-slate-400 mb-2">Keys live in server RAM only (like the SMTP config) and vanish on restart. Prefer environment variables (<code>PAGESPEED_API_KEY</code>, <code>CRUX_API_KEY</code>, <code>OPENROUTER_API_KEY</code>…) for production. GET returns only booleans.</p>
        <div className="grid md:grid-cols-3 gap-2">
          {fields.map(([k, label, use]) => (
            <label key={k} className="block text-[10px] text-slate-400"><span className="flex items-center justify-between"><span>{label}{(p[k] || env[k.replace('Key', '')]) ? ' ✅' : ''}</span></span>
              <input type="password" autoComplete="off" className={`${inputCls(darkMode)} mt-1`} value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} placeholder={p[k] ? '(set — paste to overwrite)' : 'not set'} />
              <span className="text-[8px] text-slate-600">{use}</span>
            </label>
          ))}
        </div>
        <div className="mt-2 flex gap-2"><Btn onClick={save} loading={loading}>💾 Save Keys (memory)</Btn><Btn variant="ghost" onClick={clear}>🗑️ Clear All Keys</Btn></div>
        {saved && <div className="mt-2 text-[11px] text-emerald-400">{saved}</div>}
        <Err>{err}</Err>
      </Card>
      <Card darkMode={darkMode}>
        <div className={h3}>Data Provenance & Verification Protocol — source of truth for every module</div>
        <Table head={['Module / engine', 'Source of truth', 'Badge']} rows={provenance.map(([a, b, c]) => [a, <span key="b" className="text-[10px] text-slate-400">{b}</span>, <Pill key="c" tone={integrityTone(c === 'LIVE' || c.startsWith('LIVE') ? 'LIVE' : c)}>{c}</Pill>])} />
        <p className="mt-2 text-[9px] text-slate-500">Non-negotiable: anything TruthSEO cannot measure, it labels. Nothing in this deck is backfilled with invented numbers. "Human decides, AI verifies."</p>
      </Card>
    </div>
  );
}

/* ---------------- Tab shell ---------------- */
export default function OmniSeoOps({ darkMode }) {
  const [subTab, setSubTab] = useState('inspect');
  const panel = darkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200';
  return (
    <section aria-label="OmniSEO Unified Intelligence" className="space-y-4">
      <div className={`rounded-2xl border p-4 ${panel}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-emerald-400">⚡ OmniSEO Unified Intelligence <span className="text-slate-500 text-xs font-semibold align-middle">v1.0 — reverse-engineered feature parity, TruthSEO honesty model</span></h2>
            <p className="mt-1 text-[11px] text-slate-400 max-w-3xl">Every major module from the reference system, rebuilt natively: unified inspect with line-level provenance, scraper studio, live TLS/tech radar, RDAP/DNS intelligence, RFC 8594 API scanning, PageSpeed &amp; CrUX (BYOK), E-E-A-T &amp; helpful-content gates, cannibalization radar, CWV patch studio, schema generators, diagram engine, service registry, AI copilot, disavow tooling and enterprise tool builders. TruthSEO's existing audit, repair workbench, enterprise census and exports remain fully intact.</p>
          </div>
          <Pill tone="slate">15 live/heuristic engines</Pill>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {SUB_TABS.map(t => (
            <button key={t.id} type="button" onClick={() => setSubTab(t.id)} className={`rounded-lg px-2.5 py-1.5 text-[10px] font-bold border transition ${subTab === t.id ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300' : darkMode ? 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700' : 'border-slate-200 text-slate-600 hover:text-slate-900'}`}>{t.label}</button>
          ))}
        </div>
      </div>
      {subTab === 'inspect' && <InspectPanel darkMode={darkMode} />}
      {subTab === 'scrape' && <ScrapePanel darkMode={darkMode} />}
      {subTab === 'tech' && <TechPanel darkMode={darkMode} />}
      {subTab === 'domain' && <DomainPanel darkMode={darkMode} />}
      {subTab === 'citations' && <CitationsPanel darkMode={darkMode} />}
      {subTab === 'apiscan' && <ApiScanPanel darkMode={darkMode} />}
      {subTab === 'cwv' && <CwvPanel darkMode={darkMode} />}
      {subTab === 'cannibal' && <CannibalPanel darkMode={darkMode} />}
      {subTab === 'patches' && <PatchesPanel darkMode={darkMode} />}
      {subTab === 'schema' && <SchemaPanel darkMode={darkMode} />}
      {subTab === 'questions' && <QuestionsPanel darkMode={darkMode} />}
      {subTab === 'diagrams' && <DiagramsPanel darkMode={darkMode} />}
      {subTab === 'services' && <ServicesPanel darkMode={darkMode} />}
      {subTab === 'copilot' && <CopilotPanel darkMode={darkMode} />}
      {subTab === 'disavow' && <DisavowPanel darkMode={darkMode} />}
      {subTab === 'builders' && <BuildersPanel darkMode={darkMode} />}
      {subTab === 'settings' && <SettingsPanel darkMode={darkMode} />}
    </section>
  );
}
