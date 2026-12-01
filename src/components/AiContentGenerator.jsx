import React, { useEffect, useMemo, useState } from 'react';

const PAGE_TYPES = [['hotel', 'Hotel Page'], ['dharamshala', 'Dharamshala Page'], ['destination', 'Destination Page'], ['ashram', 'Ashram Page'], ['temple', 'Temple Page'], ['city', 'City Page'], ['blog', 'Blog / Article Page']];
const OUT_TABS = [['overview', 'Overview & Policy Gate'], ['seo', 'SEO Meta & SERP'], ['content', 'Full Content'], ['faq', 'FAQs'], ['schema', 'Schema & Links'], ['checklist', 'SEO Checklist'], ['compare', 'Before vs After'], ['history', ' History']];

async function api(path, options) {
  const resp = await fetch(path, options);
  const text = await resp.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!resp.ok && !data.error) throw new Error(`Request failed (${resp.status})`);
  return data;
}
const post = (p, b) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const toMd = (d) => {
  const L = [`# ${stripHtml(d.h1)}`, '', `> Target: ${d.primaryKeyword} · Quality ${d.score?.qualityScore}/100 · ${d.score?.wordCount} words`, '', stripHtml(d.intro), ''];
  for (const s of d.sections || []) L.push(`## ${stripHtml(s.heading)}`, '', stripHtml(s.body), '');
  if ((d.faqs || []).length) { L.push('## Frequently Asked Questions', ''); for (const f of d.faqs) L.push(`### ${stripHtml(f.q)}`, '', stripHtml(f.a), ''); }
  L.push('## Book Now', '', stripHtml(d.cta), '');
  return L.join('\n');
};
const download = (name, content, mime = 'text/plain') => { const b = new Blob([content], { type: mime }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); URL.revokeObjectURL(a.href); };
const Pill = ({ tone = 'slate', children }) => { const t = { emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40', amber: 'bg-amber-500/15 text-amber-300 border-amber-500/40', red: 'bg-red-500/15 text-red-300 border-red-500/40', slate: 'bg-slate-800 text-slate-300 border-slate-700', indigo: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40' }; return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${t[tone]}`}>{children}</span>; };
const pTone = (s) => s === 'pass' ? 'emerald' : s === 'fail' ? 'red' : 'amber';
const integrityTone = (t) => /LIVE|MEASURED|dataforseo/i.test(t || '') ? 'emerald' : /HEURISTIC|template|fallback/i.test(t || '') ? 'amber' : 'slate';
const Card = ({ darkMode, children, className = '' }) => <div className={`rounded-xl border p-4 ${darkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'} ${className}`}>{children}</div>;
const label = (darkMode) => `block text-[10px] font-bold uppercase tracking-wider mb-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`;
const input = (darkMode) => `w-full rounded-lg border px-3 py-2 text-xs ${darkMode ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500' : 'bg-slate-50 border-slate-300'} focus:outline-none focus:ring-2 focus:ring-emerald-500/50`;
const h3 = 'text-[10px] font-extrabold uppercase tracking-widest text-slate-400 mb-2';
const Btn = ({ onClick, loading, children, variant = 'primary' }) => <button type="button" onClick={onClick} disabled={loading} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${variant === 'primary' ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400' : variant === 'warn' ? 'border border-amber-500/60 text-amber-300 hover:bg-amber-500/10' : 'border border-slate-700 text-slate-300 hover:bg-slate-800'}`}>{loading ? 'Researching & writing…' : children}</button>;
const CopyBtn = ({ text }) => <button type="button" onClick={() => navigator.clipboard?.writeText(text)} className="rounded border border-slate-700 px-2 py-1 text-[9px] font-bold text-slate-400 hover:text-slate-100 hover:border-slate-500">📋 Copy</button>;

export default function AiContentGenerator({ darkMode }) {
  const [form, setForm] = useState({
    pageUrl: '', existingContent: '', primaryKeyword: '', secondaryKeywords: '', pageType: 'destination', location: '', brand: 'YatraDham',
    roomTypes: '', facilities: '', checkInOut: '', nearbyAttractions: '', pricing: '', availability: '', contactPhone: '', contactWhatsapp: '', cancellation: '', rating: '', ratingCount: ''
  });
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const [outTab, setOutTab] = useState('overview');
  const [history, setHistory] = useState([]);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const fetchHistory = () => api('/api/ai-content/history').then(d => setHistory(d.generations || [])).catch(() => {});
  useEffect(() => { fetchHistory(); }, []);

  const fetchExisting = async () => {
    if (!form.pageUrl || !/^https?:\/\//i.test(form.pageUrl)) { setErr('Enter a valid absolute URL first.'); return; }
    setFetching(true); setErr('');
    try {
      const r = await post('/api/omni/scrape', { url: form.pageUrl, mode: 'markdown', stripBoilerplate: true, allowPrivatePermission: allowPrivate });
      if (r?.ok && typeof r.output === 'string') set('existingContent', r.output.slice(0, 60000));
      else setErr(r?.error || 'Fetch failed — paste the content manually instead.');
    } catch (e) { setErr(e.message); } finally { setFetching(false); }
  };

  const generate = async (kind) => {
    setErr(''); setLoading(true);
    try {
      const payload = {
        pageUrl: form.pageUrl, existingContent: form.existingContent, primaryKeyword: form.primaryKeyword, secondaryKeywords: form.secondaryKeywords,
        pageType: form.pageType, location: form.location, brand: form.brand, mode: kind, allowPrivatePermission: allowPrivate,
        rating: form.rating ? Number(form.rating) : undefined, ratingCount: form.ratingCount ? Number(form.ratingCount) : undefined,
        bookingDetails: { roomTypes: form.roomTypes, facilities: form.facilities, checkInOut: form.checkInOut, nearbyAttractions: form.nearbyAttractions, pricing: form.pricing, availability: form.availability, contactPhone: form.contactPhone, contactWhatsapp: form.contactWhatsapp, cancellation: form.cancellation }
      };
      const r = await post('/api/ai-content/generate', payload);
      if (r?.ok === false) setErr(r.error || 'Generation failed.');
      else { setResult(r); setOutTab(r.comparison ? 'compare' : 'overview'); fetchHistory(); }
    } catch (e) { setErr(e.message); } finally { setLoading(false); }
  };

  const loadFromHistory = async (id) => { setErr(''); try { const d = await api(`/api/ai-content/${id}`); if (d.ok) setResult(d.generation.output); } catch (e) { setErr(e.message); } };

  const d = result?.draft;
  const canCompare = !!result?.comparison;
  const outTabs = OUT_TABS.filter(([id]) => id !== 'compare' || canCompare);

  return (
    <section aria-label="AI SEO Content Generator" className="grid grid-cols-1 xl:grid-cols-5 gap-4">
      {/* ---------- LEFT: INPUT FORM ---------- */}
      <Card darkMode={darkMode} className="xl:col-span-2 space-y-3">
        <div>
          <h2 className="text-base font-extrabold tracking-tight text-emerald-400">✍️ AI SEO Content Generator</h2>
          <p className="text-[10px] text-slate-400 mt-0.5">YatraDham booking-intent engine · people-first · policy-gated · human sign-off required</p>
        </div>

        <div className="grid md:grid-cols-2 gap-2">
          <div className="md:col-span-2"><label className={label(darkMode)} htmlFor="ac-url">Page URL (optional — new page? leave blank)</label>
            <div className="flex gap-2"><input id="ac-url" className={input(darkMode)} value={form.pageUrl} onChange={e => set('pageUrl', e.target.value)} placeholder="https://yatradham.org/yatradham-destinations/maharashtra/shirdi.html" /><Btn variant="ghost" onClick={fetchExisting} loading={fetching}>🔍 Fetch</Btn></div>
            <label className="mt-1 flex items-center gap-2 text-[9px] text-slate-500"><input type="checkbox" checked={allowPrivate} onChange={e => setAllowPrivate(e.target.checked)} /> Allow private/loopback targets</label>
          </div>
          <div className="md:col-span-2"><label className={label(darkMode)} htmlFor="ac-existing">Existing content (auto-filled by Fetch, or paste)</label>
            <textarea id="ac-existing" className={`${input(darkMode)} h-24 font-mono text-[10px]`} value={form.existingContent} onChange={e => set('existingContent', e.target.value)} placeholder="Paste existing page copy here for comparison…" /></div>
          <div className="md:col-span-2 grid md:grid-cols-3 gap-2">
            <div className="md:col-span-2"><label className={label(darkMode)} htmlFor="ac-kw">Target primary keyword *</label><input id="ac-kw" required className={input(darkMode)} value={form.primaryKeyword} onChange={e => set('primaryKeyword', e.target.value)} placeholder="book dharamshala in dwarka" /></div>
            <div><label className={label(darkMode)} htmlFor="ac-loc">Location / Destination</label><input id="ac-loc" className={input(darkMode)} value={form.location} onChange={e => set('location', e.target.value)} placeholder="Dwarka, Gujarat" /></div>
          </div>
          <div className="md:col-span-2"><label className={label(darkMode)} htmlFor="ac-sec">Secondary keywords (comma-separated)</label><input id="ac-sec" className={input(darkMode)} value={form.secondaryKeywords} onChange={e => set('secondaryKeywords', e.target.value)} placeholder="dwarka dharamshala price, dharamshala near dwarkadheesh temple, dwarka rooms booking" /></div>
          <div><label className={label(darkMode)} htmlFor="ac-type">Page type</label><select id="ac-type" className={input(darkMode)} value={form.pageType} onChange={e => set('pageType', e.target.value)}>{PAGE_TYPES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></div>
          <div><label className={label(darkMode)} htmlFor="ac-brand">Brand name</label><input id="ac-brand" className={input(darkMode)} value={form.brand} onChange={e => set('brand', e.target.value)} /></div>
        </div>

        <div className="rounded-lg border border-slate-800 p-3">
          <div className={h3}>Booking & Property Details (facts only — never invented)</div>
          <div className="grid md:grid-cols-2 gap-2">
            <div><label className={label(darkMode)} htmlFor="ac-rooms">Room types</label><input id="ac-rooms" className={input(darkMode)} value={form.roomTypes} onChange={e => set('roomTypes', e.target.value)} placeholder="Deluxe AC room, Family room, Dormitory beds" /></div>
            <div><label className={label(darkMode)} htmlFor="ac-fac">Facilities / amenities</label><input id="ac-fac" className={input(darkMode)} value={form.facilities} onChange={e => set('facilities', e.target.value)} placeholder="AC, Wi-Fi, parking, 24×7 desk, satvic meals" /></div>
            <div><label className={label(darkMode)} htmlFor="ac-chk">Check-in / Check-out</label><input id="ac-chk" className={input(darkMode)} value={form.checkInOut} onChange={e => set('checkInOut', e.target.value)} placeholder="Check-in 11 AM · Check-out 10 AM" /></div>
            <div><label className={label(darkMode)} htmlFor="ac-att">Nearby attractions & distance</label><input id="ac-att" className={input(darkMode)} value={form.nearbyAttractions} onChange={e => set('nearbyAttractions', e.target.value)} placeholder="Dwarkadheesh temple 400m · Gomti ghat 600m" /></div>
            <div><label className={label(darkMode)} htmlFor="ac-price">Pricing / tariff</label><input id="ac-price" className={input(darkMode)} value={form.pricing} onChange={e => set('pricing', e.target.value)} placeholder="From ₹450 per night · dormitory ₹200" /></div>
            <div><label className={label(darkMode)} htmlFor="ac-avail">Availability & blackout dates</label><input id="ac-avail" className={input(darkMode)} value={form.availability} onChange={e => set('availability', e.target.value)} placeholder="Open all year · Janmashtami block-booking only" /></div>
            <div><label className={label(darkMode)} htmlFor="ac-phone">Booking phone</label><input id="ac-phone" className={input(darkMode)} value={form.contactPhone} onChange={e => set('contactPhone', e.target.value)} placeholder="+91 98XXX XXXXX" /></div>
            <div><label className={label(darkMode)} htmlFor="ac-wa">WhatsApp number</label><input id="ac-wa" className={input(darkMode)} value={form.contactWhatsapp} onChange={e => set('contactWhatsapp', e.target.value)} placeholder="+91 98XXX XXXXX" /></div>
            <div><label className={label(darkMode)} htmlFor="ac-cancel">Cancellation policy</label><input id="ac-cancel" className={input(darkMode)} value={form.cancellation} onChange={e => set('cancellation', e.target.value)} placeholder="Free cancellation till 48h before check-in" /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className={label(darkMode)} htmlFor="ac-rating">Avg rating (real)</label><input id="ac-rating" type="number" min="0" max="5" step="0.1" className={input(darkMode)} value={form.rating} onChange={e => set('rating', e.target.value)} placeholder="4.6" /></div>
              <div><label className={label(darkMode)} htmlFor="ac-rcount"># Reviews</label><input id="ac-rcount" type="number" min="0" className={input(darkMode)} value={form.ratingCount} onChange={e => set('ratingCount', e.target.value)} placeholder="1,240" /></div>
            </div>
          </div>
          <p className="mt-1 text-[9px] text-slate-500">Leave rating blank if not verified — AggregateRating schema will be omitted rather than fabricated.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => generate('write')} loading={loading}>✍️ Write New Content</Btn>
          <Btn onClick={() => generate('generate')} loading={loading} variant="warn">⚡ Generate Content</Btn>
          {result?.id && <Btn variant="ghost" onClick={() => window.open(`/api/ai-content/${result.id}/pdf`, '_blank')}>📄 Download PDF</Btn>}
        </div>
        <ErrBox err={err} />
      </Card>

      {/* ---------- RIGHT: OUTPUT ---------- */}
      <div className="xl:col-span-3 space-y-3">
        {!result && (
          <Card darkMode={darkMode} className="text-center py-14">
            <div className="text-5xl">🕉️</div>
            <h3 className="mt-3 text-sm font-extrabold text-slate-300">Your generated content package appears here</h3>
            <p className="mt-1 text-[11px] text-slate-500 max-w-md mx-auto">Fill in the keyword and booking details → click Write New Content. You'll get a complete, policy-gated SEO package: content, FAQs, meta, schema, internal links, checklist, quality score and a downloadable PDF.</p>
            <p className="mt-3 text-[9px] text-slate-600">Research: live page fetch · keyword tiers (DataForSEO if keyed, else clearly-labelled heuristics) · human sign-off required before publish.</p>
          </Card>
        )}
        {d && (<>
          <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${darkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex items-center gap-4">
              <div className="text-center"><div className={`text-3xl font-extrabold ${d.score?.qualityScore >= 75 ? 'text-emerald-400' : d.score?.qualityScore >= 50 ? 'text-amber-400' : 'text-red-400'}`}>{d.score?.qualityScore}</div><div className="text-[8px] uppercase text-slate-500">Quality /100</div></div>
              <div className="text-[10px] text-slate-400 max-w-[220px]"><Pill tone={integrityTone(d.integrity)}>{d.mode === 'llm' ? 'Live AI draft' : 'Heuristic draft'}</Pill><div className="mt-1">{d.integrity}</div>{result.llmError && <div className="text-red-400 mt-1">LLM note: {result.llmError}</div>}</div>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Btn variant="ghost" onClick={() => navigator.clipboard?.writeText(toMd(d))}>📋 Copy article</Btn>
              <Btn variant="ghost" onClick={() => download(`${d.slug || 'content'}.md`, toMd(d), 'text/markdown')}>⬇ .md</Btn>
              {result.id && <Btn variant="ghost" onClick={() => window.open(`/api/ai-content/${result.id}/pdf`, '_blank')}>📄 PDF</Btn>}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">{outTabs.map(([id, l]) => <button key={id} type="button" onClick={() => setOutTab(id)} className={`rounded-lg px-2.5 py-1.5 text-[10px] font-bold border ${outTab === id ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300' : 'border-slate-800 text-slate-400 hover:text-slate-200'}`}>{l}</button>)}</div>

          {outTab === 'overview' && <OverviewTab d={d} darkMode={darkMode} result={result} />}
          {outTab === 'seo' && <SeoTab d={d} darkMode={darkMode} />}
          {outTab === 'content' && <ContentTab d={d} darkMode={darkMode} />}
          {outTab === 'faq' && <FaqTab d={d} darkMode={darkMode} />}
          {outTab === 'schema' && <SchemaTab result={result} darkMode={darkMode} />}
          {outTab === 'checklist' && <ChecklistTab d={d} darkMode={darkMode} research={result.research} />}
          {outTab === 'compare' && <CompareTab result={result} darkMode={darkMode} />}
          {outTab === 'history' && <HistoryTab history={history} darkMode={darkMode} onLoad={loadFromHistory} />}
        </>)}
        {!d && history.length > 0 && <HistoryTab history={history} darkMode={darkMode} onLoad={loadFromHistory} />}
      </div>
    </section>
  );
}
function ErrBox({ err }) { return err ? <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-300">{err}</div> : null; }

const kv = (labelText, value) => (<div className="flex flex-col sm:flex-row sm:items-baseline gap-1 border-b border-slate-800/60 py-1.5"><span className="w-40 shrink-0 text-[9px] font-bold uppercase tracking-wide text-slate-500">{labelText}</span><span className="text-[11px] text-slate-100">{value}</span></div>);

function OverviewTab({ d, darkMode, result }) {
  const gate = d.policyGate || {};
  return (<div className="space-y-3">
    <Card darkMode={darkMode}>
      <div className={h3}>SEO Meta Snapshot</div>
      {kv('H1', d.h1)}
      {kv('Primary keyword', d.primaryKeyword)}
      {kv('Secondary', (d.secondaryKeywords || []).join(', ') || '—')}
      {kv('Slug', `/${d.slug}`)}
      {kv('Word target vs actual', `${(d.wordTarget || []).join('–')} vs ${d.score?.wordCount}`)}
      {kv('Keyword density', `${d.score?.density}% (occurrences ${d.score?.occurrences})`)}
      {kv('Flesch readability', d.score?.flesch)}
    </Card>
    <Card darkMode={darkMode}>
      <div className={h3}>Pre-Publish Policy Gate — Google Policy Link Hub</div>
      <div className={`rounded-lg border px-3 py-2 text-[11px] font-bold ${gate.pass ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-red-500/40 bg-red-500/10 text-red-300'}`}>{gate.pass ? '✅ MANDATORY GATE: PASS — proceed to Core sign-off & fact-check.' : `⛔ PUBLISH BLOCKED — ${gate.mandatoryFailures} Mandatory failure(s). Fix or obtain SEO-lead veto sign-off.`}</div>
      <table className="w-full mt-2 text-left"><thead><tr><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Tier</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Status</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Item — evidence</th></tr></thead>
        <tbody>{(gate.items || []).map((i, idx) => <tr key={idx} className="border-t border-slate-800/70 align-top"><td className="px-1 py-1.5 text-[9px] text-slate-500">{i.tier}</td><td className="px-1 py-1.5"><Pill tone={i.status === 'pass' ? 'emerald' : i.status === 'fail' ? 'red' : 'amber'}>{i.status === 'human-review' ? 'HUMAN REVIEW' : i.status.toUpperCase()}</Pill></td><td className="px-1 py-1.5 text-[10px] text-slate-300">{i.item}<span className="block text-[9px] text-slate-500">{i.note}</span></td></tr>)}</tbody></table>
      <p className="mt-2 text-[9px] text-slate-500">{gate.note}</p>
    </Card>
    {result.research && <Card darkMode={darkMode}><div className={h3}>Research Integrity</div><Pill tone={integrityTone(result.research.integrity)}>{result.research.provider === 'dataforseo' ? 'DataForSEO · live volumes' : 'Heuristic tiers — no keyword API'}</Pill><p className="mt-1 text-[9px] text-slate-500">{result.research.integrity}</p></Card>}
  </div>);
}

function SeoTab({ d, darkMode }) {
  const serpUrl = (d.pageUrl || 'https://yatradham.org').replace(/^https?:\/\//, '').replace(/\/$/, '') + ' › ' + (d.slug || '');
  return (<div className="space-y-3">
    <Card darkMode={darkMode} className="max-w-2xl"><div className={h3}>Google SERP Preview</div>
      <div className="rounded-lg bg-white p-3"><div className="text-[11px] text-emerald-900">{serpUrl}</div><div className="text-[18px] leading-snug text-[#1a0dab]">{d.seoTitle}</div><div className="text-[12px] text-slate-600">{d.metaDescription}</div></div>
      <div className="mt-1 text-[10px] text-slate-500">Title {String(d.seoTitle || '').length}/60 · Description {String(d.metaDescription || '').length}/160</div>
    </Card>
    {[['SEO title', d.seoTitle], ['Meta description', d.metaDescription], ['URL slug', `/${d.slug}`], ['H1', d.h1]].map(([l, v]) => (
      <Card key={l} darkMode={darkMode} className="flex items-center justify-between gap-3"><div><div className="text-[9px] uppercase text-slate-500">{l}</div><div className="text-[12px] text-slate-100">{v}</div></div><CopyBtn text={v} /></Card>
    ))}
  </div>);
}

function ContentTab({ d, darkMode }) {
  return (<Card darkMode={darkMode} className="prose prose-invert max-w-none"><div className="flex items-center justify-between"><div className={h3 + ' mb-0'}>Full Article — publish after sign-off</div><CopyBtn text={toMd(d)} /></div>
    <p className="mt-3 text-[13px] leading-relaxed text-slate-100">{stripHtml(d.intro)}</p>
    {(d.sections || []).map((s, i) => (<div key={i} className="mt-4"><h3 className="text-[15px] font-bold text-emerald-300">{stripHtml(s.heading)}</h3><p className="mt-1 text-[13px] leading-relaxed text-slate-200">{stripHtml(s.body)}</p></div>))}
    <div className="mt-5 rounded-lg border border-saffron-500 border-amber-500/40 bg-amber-500/5 p-3"><div className="text-[9px] uppercase font-extrabold text-amber-400">Booking Call-to-Action</div><p className="mt-1 text-[13px] text-amber-100">{stripHtml(d.cta)}</p></div>
  </Card>);
}

function FaqTab({ d, darkMode }) {
  return (<div className="space-y-2">{(d.faqs || []).map((f, i) => (
    <Card key={i} darkMode={darkMode}><div className="flex items-start justify-between gap-3"><div><div className="text-[12px] font-bold text-slate-100">Q. {stripHtml(f.q)}</div><p className="mt-1 text-[11px] leading-relaxed text-slate-300">{stripHtml(f.a)}</p></div><CopyBtn text={`Q. ${stripHtml(f.q)}\nA. ${stripHtml(f.a)}`} /></div></Card>
  ))}</div>);
}

function SchemaTab({ result, darkMode }) {
  const out = result;
  return (<div className="space-y-3">
    <Card darkMode={darkMode}><div className={h3}>Schema Markup Recommendations</div><p className="text-[9px] text-amber-300">Only mark up what's visibly on the page. aggregateRating appears only if you passed REAL rating + review count.</p>
      {(out.schema || []).map((s, i) => (<div key={i} className="mt-3"><div className="flex items-center justify-between"><Pill tone="indigo">@type: {s.type}</Pill><CopyBtn text={typeof s.jsonLd === 'string' ? s.jsonLd : '(FAQPage — see FAQ tab)'} /></div><p className="mt-1 text-[9px] text-slate-500">{s.reason}</p><pre className="mt-1 max-h-56 overflow-auto rounded border border-slate-800 bg-slate-950 p-2 text-[9px] text-emerald-200 whitespace-pre-wrap">{typeof s.jsonLd === 'string' ? s.jsonLd : '// FAQPage JSON-LD embed is generated server-side in the PDF'}</pre></div>))}
    </Card>
    <Card darkMode={darkMode}><div className={h3}>Internal Link Recommendations</div>
      <table className="w-full text-left"><thead><tr><th className="text-[9px] uppercase text-slate-500 px-1 py-1">Anchor text</th><th className="text-[9px] uppercase text-slate-500 px-1 py-1">URL</th><th className="text-[9px] uppercase text-slate-500 px-1 py-1">Why</th></tr></thead><tbody>{(out.internalLinks || []).map((l, i) => <tr key={i} className="border-t border-slate-800/70 align-top"><td className="px-1 py-1.5 text-[10px] text-emerald-300">{l.anchor}</td><td className="px-1 py-1.5 text-[9px] font-mono text-slate-400 break-all">{l.url}</td><td className="px-1 py-1.5 text-[9px] text-slate-500">{l.reason}<br /><span className="uppercase text-[8px] text-slate-600">{l.source}</span></td></tr>)}</tbody></table>
    </Card>
    <Card darkMode={darkMode}><div className={h3}>Image & Alt-Text Recommendations</div>
      <table className="w-full text-left"><thead><tr><th className="text-[9px] uppercase text-slate-500 px-1 py-1">Placement</th><th className="text-[9px] uppercase text-slate-500 px-1 py-1">Alt text (use exactly)</th><th className="text-[9px] uppercase text-slate-500 px-1 py-1">Note</th></tr></thead><tbody>{(out.images || []).map((im, i) => <tr key={i} className="border-t border-slate-800/70 align-top"><td className="px-1 py-1.5 text-[10px] text-slate-200">{im.placement}<br /><span className="font-mono text-[8px] text-slate-500">{im.fileHint}</span></td><td className="px-1 py-1.5 text-[10px] text-slate-300">{im.alt}</td><td className="px-1 py-1.5 text-[9px] text-slate-500">{im.note}</td></tr>)}</tbody></table>
    </Card>
  </div>);
}

function ChecklistTab({ d, darkMode, research }) {
  const rows = d.score?.checks || [];
  return (<div className="space-y-3">
    <Card darkMode={darkMode}><div className={h3}>SEO Checklist — {rows.filter(r => r.status === 'pass').length}/{rows.length} passing</div>
      <table className="w-full text-left"><tbody>{rows.map((r, i) => <tr key={i} className="border-t border-slate-800/70"><td className="px-1 py-1.5 w-16"><Pill tone={pTone(r.status)}>{r.status.toUpperCase()}</Pill></td><td className="px-1 py-1.5 text-[11px] text-slate-200">{r.check}</td></tr>)}</tbody></table>
    </Card>
    {research?.rows?.length > 0 && <Card darkMode={darkMode}><div className={h3}>Keyword Opportunity Table {research.provider === 'dataforseo' ? '(live DataForSEO)' : '(heuristic tiers)'}</div>
      <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Keyword</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Tier</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Monthly</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Weekly</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Daily</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Yearly</th></tr></thead><tbody>{research.rows.slice(0, 14).map((r, i) => <tr key={i} className="border-t border-slate-800/70"><td className="px-1 py-1.5 text-[10px] text-slate-200">{r.keyword}</td><td className="px-1 py-1.5"><Pill tone={r.tier === 'High' ? 'emerald' : r.tier === 'Medium' ? 'amber' : 'slate'}>{r.tier}</Pill></td><td className="px-1 py-1.5 text-[10px] font-mono">{r.monthly ?? '—'}</td><td className="px-1 py-1.5 text-[10px] font-mono">{r.weekly ?? '—'}</td><td className="px-1 py-1.5 text-[10px] font-mono">{r.daily ?? '—'}</td><td className="px-1 py-1.5 text-[10px] font-mono">{r.yearly ?? '—'}</td></tr>)}</tbody></table></div></Card>}
  </div>);
}

function CompareTab({ result, darkMode }) {
  const cmp = result.comparison;
  if (!cmp) return <Card darkMode={darkMode}><p className="text-[11px] text-slate-400">Comparison appears when existing content is supplied (paste it or use Fetch).</p></Card>;
  return (<div className="space-y-3">
    <Card darkMode={darkMode}><div className={h3}>Before → After — {cmp.improvedCount} dimensions improved</div><p className="text-[11px] text-emerald-300 font-semibold">{cmp.summary}</p>
      <table className="w-full mt-2 text-left"><thead><tr><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Dimension</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Before</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">After</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Verdict</th></tr></thead><tbody>{(cmp.rows || []).map((r, i) => <tr key={i} className="border-t border-slate-800/70 align-top"><td className="px-1 py-1.5 text-[10px] font-bold text-slate-200">{r.dimension}<span className="block text-[8px] font-normal text-slate-500">{r.why}</span></td><td className="px-1 py-1.5 text-[10px] text-slate-400">{String(r.before)}</td><td className="px-1 py-1.5 text-[10px] text-emerald-300">{String(r.after)}</td><td className="px-1 py-1.5"><Pill tone={r.verdict === 'improved' ? 'emerald' : 'slate'}>{r.verdict.toUpperCase()}</Pill></td></tr>)}</tbody></table>
    </Card>
    <div className="grid lg:grid-cols-2 gap-3">
      <Card darkMode={darkMode}><div className={h3}>Existing content — audit snapshot</div>{cmp.old && <div className="text-[11px] text-slate-300 space-y-1"><div>Words: <b>{cmp.old.wordCount}</b></div><div>Flesch readability: <b>{cmp.old.flesch}</b></div><div>Primary-keyword density: <b>{cmp.old.density}%</b></div><div>AI-filler clichés: <b>{cmp.old.fillerHits}</b></div><div>Questions (FAQ proxy): <b>{cmp.old.questionCount}</b></div><div>Booking CTA present: <b>{cmp.old.ctaPresent ? 'yes' : 'no'}</b></div></div>}<div className={h3 + ' mt-3'}>What changed & why</div><ul className="list-disc pl-4 text-[10px] text-slate-400 space-y-1">{(cmp.rows || []).filter(r => r.verdict === 'improved').map((r, i) => <li key={i}><b className="text-slate-200">{r.dimension}:</b> {r.why}</li>)}</ul></Card>
      <Card darkMode={darkMode}><div className={h3}>New content</div><pre className="max-h-96 overflow-auto whitespace-pre-wrap text-[9px] text-emerald-200">{toMd(result.draft).slice(0, 4200)}</pre></Card>
    </div>
  </div>);
}

function HistoryTab({ history, darkMode, onLoad }) {
  return (<Card darkMode={darkMode}><div className={h3}>Generation History (latest 30)</div>
    <table className="w-full text-left"><thead><tr><th className="text-[9px] text-slate-500 uppercase px-1 py-1">#</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Keyword</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Type</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Quality</th><th className="text-[9px] text-slate-500 uppercase px-1 py-1">Date</th><th></th></tr></thead>
      <tbody>{(history || []).map(h => <tr key={h.id} className="border-t border-slate-800/70"><td className="px-1 py-1.5 text-[10px] font-mono text-slate-500">#{h.id}</td><td className="px-1 py-1.5 text-[10px] text-slate-200">{h.primary_keyword}<span className="block text-[8px] text-slate-500">{h.page_url || h.location || ''}</span></td><td className="px-1 py-1.5 text-[9px] text-slate-400">{h.page_type}</td><td className="px-1 py-1.5 text-[10px] font-bold text-emerald-400">{h.quality_score ?? '—'}</td><td className="px-1 py-1.5 text-[9px] text-slate-500">{h.created_at}</td><td className="px-1 py-1.5"><div className="flex gap-1"><button className="rounded border border-slate-700 px-2 py-1 text-[9px] text-slate-300" onClick={() => onLoad(h.id)}>Open</button><a className="rounded border border-slate-700 px-2 py-1 text-[9px] text-slate-300" href={`/api/ai-content/${h.id}/pdf`} target="_blank" rel="noreferrer">PDF</a></div></td></tr>)}</tbody></table>
    {(!history || !history.length) && <p className="text-[11px] text-slate-500 py-4 text-center">No generations yet — create your first package.</p>}
  </Card>);
}
