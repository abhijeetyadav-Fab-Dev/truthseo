import * as cheerio from 'cheerio';
import crypto from 'crypto';
import ExcelJS from 'exceljs';
import { db } from './db.js';
import { parseRobotsTxt, isAllowedByRobots } from './security.js';

const UA = 'TruthSEOBot/2.0 (+https://yatradham.org; respectful-enterprise-audit)';

// ---------- URL CLASSIFICATION ----------
const STATE_NAMES = {
  gujarat: 'Gujarat', maharashtra: 'Maharashtra', uttarakhand: 'Uttarakhand', rajasthan: 'Rajasthan',
  uttarpradesh: 'Uttar Pradesh', 'madhya-pradesh': 'Madhya Pradesh', 'andhra-pradesh': 'Andhra Pradesh',
  'tamilnadu': 'Tamil Nadu', karnataka: 'Karnataka', 'west-bengal': 'West Bengal', telangana: 'Telangana',
  haryana: 'Haryana', bihar: 'Bihar', odisha: 'Odisha', kerala: 'Kerala', 'himachal-pradesh': 'Himachal Pradesh',
  chhattisgarh: 'Chhattisgarh', jharkhand: 'Jharkhand', punjab: 'Punjab', 'jammu-kashmir': 'Jammu & Kashmir',
  delhi: 'Delhi', nepal: 'Nepal', goa: 'Goa', assam: 'Assam', sikkim: 'Sikkim', 'arunachal-pradesh': 'Arunachal Pradesh',
  meghalaya: 'Meghalaya', 'dadra-and-nagar-haveli-and-daman-and-diu': 'Dadra & Nagar Haveli and Daman & Diu'
};

export function prettifySlug(slug = '') {
  return slug.replace(/\.html?$/i, '').split('-').filter(Boolean)
    .map(w => w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .replace(/\bAjmer\b/i, 'Ajmer');
}

export function classifyUrl(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch { return { pageType: 'Unknown', depth: 2, primaryKeyword: '', searchIntent: 'Informational', priorityHint: 'Low' }; }
  const p = u.pathname.replace(/\/+$/, '') || '/';
  const segs = p.split('/').filter(Boolean);
  // Faceted / parameter URLs
  if (/[?&](dir|mode|limit|order|sort|SID)=/i.test(rawUrl) || /\/catalogsearch\//i.test(p) || /\/catalog\/product\//i.test(p)) {
    return { pageType: 'Faceted / Parameter', depth: 3, primaryKeyword: '', searchIntent: 'Mixed', priorityHint: 'Low' };
  }
  if (p === '/' || p === '/home' || p === '/index.html') {
    return { pageType: 'Homepage', depth: 0, primaryKeyword: 'yatradham dharamshala booking', searchIntent: 'Transactional', priorityHint: 'High' };
  }
  // Destination hub / state / city / sub-city templates
  let m = p.match(/^\/yatradham-destinations\.html$/i);
  if (m) return { pageType: 'Category / Listing', depth: 1, primaryKeyword: 'yatradham destinations pilgrimage', searchIntent: 'Commercial investigation', priorityHint: 'High' };
  let mState = p.match(/^\/yatradham-destinations\/([a-z0-9-]+)\.html$/i);
  if (mState) {
    const st = STATE_NAMES[mState[1]] || prettifySlug(mState[1]);
    return { pageType: 'State page', depth: 1, primaryKeyword: `${st} pilgrimage destinations`, searchIntent: 'Commercial investigation', priorityHint: 'High', state: st };
  }
  let mCity = p.match(/^\/yatradham-destinations\/([a-z0-9-]+)\/([a-z0-9-]+)\.html$/i);
  if (mCity) {
    const st = STATE_NAMES[mCity[1]] || prettifySlug(mCity[1]);
    const city = prettifySlug(mCity[2]);
    return { pageType: 'City / Pilgrimage destination', depth: 2, primaryKeyword: `dharamshala in ${city}`, searchIntent: 'Transactional', priorityHint: 'High', state: st, city };
  }
  let mSub = p.match(/^\/yatradham-destinations\/([a-z0-9-]+)\/([a-z0-9-]+)\/([a-z0-9-]+)\.html$/i);
  if (mSub) {
    const city = prettifySlug(mSub[2]);
    const leaf = mSub[3].toLowerCase();
    let pageType = 'Template listing (sub-city)';
    let kw = `hotels in ${city}`;
    if (/budget-stay/.test(leaf)) { pageType = 'Budget stay listing'; kw = `budget stay in ${city}`; }
    else if (/dormitor/.test(leaf)) { pageType = 'Dormitory listing'; kw = `dormitory in ${city}`; }
    else if (/ac-room|non-ac/.test(leaf)) { pageType = 'Room-type listing'; kw = `AC dharamshala in ${city}`; }
    else if (/accommodation-in/.test(leaf)) { pageType = 'Accommodation listing (near-dup pattern)'; kw = `accommodation in ${city}`; }
    else if (/hotels?$/.test(leaf)) { pageType = 'Hotel listing'; kw = `hotels in ${city}`; }
    else if (/guest-house/.test(leaf)) { pageType = 'Guest house listing'; kw = `guest house in ${city}`; }
    return { pageType, depth: 3, primaryKeyword: kw, searchIntent: 'Transactional', priorityHint: 'Medium', city, state: STATE_NAMES[mSub[1]] || prettifySlug(mSub[1]) };
  }
  // Group hall booking funnels
  if (/^\/group-hall-booking(\/|\.html)/.test(p)) {
    return { pageType: 'Booking / Service (group hall)', depth: 2, primaryKeyword: 'group hall booking pilgrimage', searchIntent: 'Transactional', priorityHint: 'High' };
  }
  if (/^\/event-package\//.test(p) || /^\/ram-navami-tour|^\/saraswati-pushkaralu|^\/tamil-nadu-ttdc/.test(p)) {
    return { pageType: 'Event / Tour package', depth: 2, primaryKeyword: 'pilgrimage tour package', searchIntent: 'Transactional', priorityHint: 'Medium' };
  }
  if (/^\/top-destinations\.html$/.test(p)) {
    return { pageType: 'Category / Listing', depth: 1, primaryKeyword: 'top pilgrimage destinations India', searchIntent: 'Commercial investigation', priorityHint: 'High' };
  }
  // CMS / utility pages
  if (/^\/(about-us|contact|why-choose-us|travel-agents|ada-divya-ayodhya|terms-of-use|user-agreement|privacy-policy|enable-cookies|test-yatradham|home)$/.test(p)) {
    const map = { 'about-us': 'Corporate / Trust', 'contact': 'Corporate / Trust', 'why-choose-us': 'Corporate / Trust', 'travel-agents': 'B2B / Travel agents', 'test-yatradham': 'Test / Internal', 'home': 'Homepage duplicate', 'enable-cookies': 'Utility / Legal', 'terms-of-use': 'Legal', 'user-agreement': 'Legal', 'privacy-policy-cookie-restriction-mode': 'Legal' };
    return { pageType: map[segs[0]] || 'CMS page', depth: 1, primaryKeyword: '', searchIntent: 'Navigational', priorityHint: 'Low' };
  }
  // Flat property detail pages (4,400+)
  if (segs.length === 1 && p.endsWith('.html')) {
    const slug = segs[0].replace(/\.html$/, '');
    const cityHint = slug.split('-')[0];
    const isDharamshala = /dharamshala|dharamshala|ashram|seva-sadan|atithi|bhavan|bhawan|niwas|guest-house|guesthouse|hotel|resort|lodge|homestay|inn|residency|palace|comforts|nivas|sadan/i.test(slug);
    return {
      pageType: isDharamshala ? 'Property detail (Dharamshala/Hotel)' : 'Property detail',
      depth: 2,
      primaryKeyword: `${prettifySlug(slug).slice(0, 48)} booking`,
      searchIntent: 'Transactional',
      priorityHint: 'Medium',
      cityHint: prettifySlug(cityHint)
    };
  }
  if (p.endsWith('.html')) return { pageType: 'Content page', depth: 2, primaryKeyword: '', searchIntent: 'Informational', priorityHint: 'Low' };
  return { pageType: 'CMS / Other', depth: 2, primaryKeyword: '', searchIntent: 'Navigational', priorityHint: 'Low' };
}

// ---------- ROBOTS & SITEMAP ----------
export async function fetchRobots(origin) {
  try {
    const resp = await fetch(origin + '/robots.txt', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (!resp.ok) return { raw: '', sitemaps: [], rules: null };
    const raw = await resp.text();
    const sitemaps = [...raw.matchAll(/^sitemap:\s*(\S+)/gim)].map(m => m[1].trim());
    return { raw, sitemaps, rules: parseRobotsTxt(raw, 'TruthSEOBot') };
  } catch {
    return { raw: '', sitemaps: [], rules: null };
  }
}

async function fetchText(url, timeoutMs = 9000, maxHops = 5) {
  const chain = [];
  let current = url;
  const seen = new Set();
  const t0 = Date.now();
  for (let hop = 0; hop <= maxHops; hop++) {
    if (seen.has(current)) return { finalUrl: current, status: 0, body: '', chain, timeMs: Date.now() - t0, errorType: 'REDIRECT_LOOP' };
    seen.add(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(current, {
        redirect: 'manual', signal: controller.signal,
        headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }
      });
      clearTimeout(timer);
      const status = resp.status;
      const loc = resp.headers.get('location');
      if (status >= 300 && status < 400 && loc) {
        const next = new URL(loc, current).toString();
        chain.push({ from: current, to: next, status });
        current = next;
        continue;
      }
      const ct = resp.headers.get('content-type') || '';
      const body = (ct.includes('text/html') || ct.includes('application/xml') || ct.includes('text/xml') || ct.includes('text/plain') || ct === '') ? await resp.text() : '';
      return { finalUrl: current, status, body, chain, timeMs: Date.now() - t0, contentType: ct };
    } catch (err) {
      clearTimeout(timer);
      const code = String(err?.cause?.code || err?.code || err?.name || '').toUpperCase();
      const errorType = code.includes('ABORT') || code.includes('TIMEOUT') ? 'TIMEOUT_ERROR'
        : code.includes('ENOTFOUND') || code.includes('EAI_AGAIN') ? 'DNS_FAILURE'
        : code.includes('CERT') || code.includes('SSL') || code.includes('TLS') ? 'SSL_ERROR' : 'NETWORK_ERROR';
      return { finalUrl: current, status: 0, body: '', chain, timeMs: Date.now() - t0, errorType };
    }
  }
  return { finalUrl: current, status: 0, body: '', chain, timeMs: Date.now() - t0, errorType: 'TOO_MANY_REDIRECTS' };
}

async function collectSitemapUrls(origin, robotsSitemaps, maxUrls) {
  const candidates = robotsSitemaps.length ? robotsSitemaps : [origin + '/sitemap.xml', origin + '/sitemap_index.xml', origin + '/sitemap-index.xml'];
  const out = new Set();
  const visited = new Set();
  async function parseSitemap(url, depth = 0) {
    if (visited.has(url) || depth > 2 || out.size >= maxUrls) return;
    visited.add(url);
    const r = await fetchText(url, 15000, 2);
    if (!r.body) return;
    const locs = [...r.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1].trim());
    if (/<sitemapindex/i.test(r.body)) {
      for (const child of locs) {
        if (out.size >= maxUrls) break;
        await parseSitemap(child, depth + 1);
      }
    } else {
      for (const loc of locs) {
        if (out.size >= maxUrls) break;
        out.add(loc);
      }
    }
  }
  for (const c of candidates) {
    if (out.size >= maxUrls) break;
    await parseSitemap(c, 0);
  }
  return [...out];
}

// ---------- RUN LIFECYCLE ----------
export function listEnterpriseRuns() {
  return db.prepare('SELECT * FROM enterprise_runs ORDER BY id DESC LIMIT 20').all();
}

export function getEnterpriseRun(runId) {
  return db.prepare('SELECT * FROM enterprise_runs WHERE id = ?').get(runId) || null;
}

export function getLatestEnterpriseRun() {
  return db.prepare('SELECT * FROM enterprise_runs ORDER BY id DESC LIMIT 1').get() || null;
}

// ---------- INSTANT 10,000-URL SITEMAP CENSUS (<60 seconds; no page fetch) ----------
// Produces a complete classified inventory from robots.txt + XML sitemap only.
// HTML-level verification (status, title, canonical, word count, quality) is intentionally NOT fabricated.
export async function quickSitemapScan({ targetUrl, maxPages = 20000 } = {}) {
  const origin = new URL(targetUrl).origin;
  const mp = Math.min(25000, Math.max(10, Number(maxPages) || 20000));
  const started = Date.now();
  const robots = await fetchRobots(origin);
  const rules = robots.rules;
  const sitemapUrls = await collectSitemapUrls(origin, robots.sitemaps, mp);

  const rows = sitemapUrls.map(u => {
    const cls = classifyUrl(u);
    let pathname = '/';
    try { pathname = new URL(u).pathname; } catch {}
    const blocked = rules ? !isAllowedByRobots(pathname, rules) : false;
    return { u, cls, blocked };
  });
  const blockedCount = rows.filter(r => r.blocked).length;
  const elapsedMs = Date.now() - started;
  const phase = {
    stage: 'sitemap-only',
    elapsedMs,
    detail: `Instant sitemap census completed in ${(elapsedMs / 1000).toFixed(1)}s — ${rows.length.toLocaleString()} URLs classified. No page was fetched; run Deep Audit to verify.`
  };

  const runInfo = db.prepare(`INSERT INTO enterprise_runs
    (target_url, status, batch_size, max_pages, total_sitemap_urls, processed_count, fetched_count, skipped_count, current_batch, total_batches, sitemap_found, robots_txt_raw, robots_sitemap, phase_json, completed_at)
    VALUES (?, 'completed', 0, ?, ?, ?, 0, ?, 1, 1, ?, ?, ?, ?, datetime('now'))`).run(
      targetUrl, mp, rows.length, rows.length, blockedCount,
      robots.sitemaps.length ? 1 : 0, robots.raw || '', robots.sitemaps[0] || '', JSON.stringify(phase)
    );
  const runId = Number(runInfo.lastInsertRowid);

  const tx = db.transaction(() => {
    const insert = db.prepare(`INSERT INTO enterprise_pages
      (run_id, url, page_type, crawl_depth, http_status, indexable, indexability_reason, fetch_status, quality_score, duplicate_status, content_gap, action_required, priority, primary_keyword, search_intent, response_time_ms)
      VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 0, 'Not checked — sitemap-only census', 'Unverified inventory row — deep audit pending', ?, ?, ?, ?, 0)`);
    for (const { u, cls, blocked } of rows) {
      insert.run(
        runId, u, cls.pageType, cls.depth,
        blocked ? 0 : 1,
        blocked ? 'Blocked by robots.txt' : 'Not fetched — sitemap-only census',
        blocked ? 'skipped-robots' : 'sitemap-only',
        blocked ? 'Keep blocked; it is declared in robots.txt' : (cls.priorityHint === 'High' ? 'Priority candidate — run Deep Audit to fetch and verify' : 'Run Deep Audit to fetch and verify'),
        cls.priorityHint || 'Medium',
        cls.primaryKeyword || '',
        cls.searchIntent || 'Informational'
      );
    }
  });
  tx();
  return getEnterpriseRun(runId);
}

export async function startEnterpriseRun({ targetUrl, batchSize = 500, maxPages = 10000 } = {}) {
  const origin = new URL(targetUrl).origin;
  const bs = Math.min(1000, Math.max(100, Number(batchSize) || 500));
  const mp = Math.min(20000, Math.max(10, Number(maxPages) || 10000));
  const info = db.prepare(`INSERT INTO enterprise_runs (target_url, status, batch_size, max_pages, phase_json) VALUES (?, 'classifying', ?, ?, '{}')`)
    .run(targetUrl, bs, mp);
  const runId = info.lastInsertRowid;
  // Fire-and-forget; UI polls progress
  setImmediate(() => {
    runEnterpriseAudit(runId, origin, bs, mp).catch(err => {
      try { db.prepare(`UPDATE enterprise_runs SET status='failed', error_message=?, completed_at=datetime('now') WHERE id=?`).run(String(err?.message || err), runId); } catch {}
    });
  });
  return getEnterpriseRun(runId);
}

async function runEnterpriseAudit(runId, origin, batchSize, maxPages) {
  const phase = (p) => { try { db.prepare('UPDATE enterprise_runs SET phase_json=? WHERE id=?').run(JSON.stringify(p), runId); } catch {} };
  const robots = await fetchRobots(origin);
  const rules = robots.rules;
  db.prepare('UPDATE enterprise_runs SET robots_txt_raw=?, robots_sitemap=?, sitemap_found=? WHERE id=?')
    .run(robots.raw || '', robots.sitemaps[0] || '', robots.sitemaps.length ? 1 : 0, runId);

  // Phase 1 — Sitemap discovery + classification (no page fetch yet)
  phase({ stage: 'sitemap', detail: 'Parsing robots.txt and XML sitemap…' });
  const sitemapUrls = await collectSitemapUrls(origin, robots.sitemaps, maxPages);
  const insert = db.prepare(`INSERT INTO enterprise_pages
    (run_id, url, page_type, crawl_depth, fetch_status, indexability_reason, primary_keyword, search_intent, priority)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const tx = db.transaction((urls) => {
    for (const u of urls) {
      const cls = classifyUrl(u);
      let pathname = '/';
      try { pathname = new URL(u).pathname; } catch {}
      const blocked = rules ? !isAllowedByRobots(pathname, rules) : false;
      insert.run(runId, u, cls.pageType, cls.depth, blocked ? 'skipped-robots' : 'queued',
        blocked ? 'Blocked by robots.txt' : '', cls.primaryKeyword || '', cls.searchIntent || 'Informational', cls.priorityHint || 'Medium');
    }
  });
  tx(sitemapUrls);
  const total = sitemapUrls.length;
  db.prepare('UPDATE enterprise_runs SET total_sitemap_urls=?, status=? WHERE id=?').run(total, 'running', runId);

  // Phase 2 — Batched fetching & extraction (batches of batchSize; bounded concurrency)
  const queued = db.prepare(`SELECT id, url FROM enterprise_pages WHERE run_id=? AND fetch_status='queued' ORDER BY id`).all(runId);
  const totalBatches = Math.max(1, Math.ceil(queued.length / batchSize));
  db.prepare('UPDATE enterprise_runs SET total_batches=? WHERE id=?').run(totalBatches, runId);
  let processed = 0;
  let fetched = 0;
  const CONCURRENCY = 8;
  for (let b = 0; b < totalBatches; b++) {
    const batch = queued.slice(b * batchSize, (b + 1) * batchSize);
    db.prepare('UPDATE enterprise_runs SET current_batch=? WHERE id=?').run(b + 1, runId);
    phase({ stage: 'fetching', detail: `Batch ${b + 1}/${totalBatches} — fetching ${batch.length} URLs (concurrency ${CONCURRENCY})…` });
    for (let i = 0; i < batch.length; i += CONCURRENCY) {
      const slice = batch.slice(i, i + CONCURRENCY);
      await Promise.all(slice.map(async (row) => {
        const r = await fetchText(row.url, 9000, 5);
        const parsed = r.body ? extractPageFacts(r.body, row.url) : null;
        updateFetchedRow(runId, row.id, r, parsed, row.url);
        processed++; fetched++;
        db.prepare('UPDATE enterprise_runs SET processed_count=?, fetched_count=? WHERE id=?').run(processed, fetched, runId);
      }));
    }
  }

  // Phase 3 — Cross-page analysis: duplicates, inbound links, quality score, actions & priority
  phase({ stage: 'analysis', detail: 'Computing duplicates, link graph, quality scores, actions & priorities…' });
  computeCrossPageAnalysis(runId);
  phase({ stage: 'done', detail: 'Enterprise audit complete.' });
  db.prepare(`UPDATE enterprise_runs SET status='completed', completed_at=datetime('now'), skipped_count=(SELECT COUNT(*) FROM enterprise_pages WHERE run_id=? AND fetch_status='skipped-robots') WHERE id=?`)
    .run(runId, runId);
}

function updateFetchedRow(runId, id, r, parsed, originalUrl) {
  if (!parsed) {
    db.prepare(`UPDATE enterprise_pages SET http_status=?, fetch_status='error', error_type=?, response_time_ms=?, redirect_chain_json=?, indexable=0, indexability_reason=?, quality_score=5, action_required='Investigate fetch failure / status code; fix or redirect', priority='High' WHERE id=?`)
      .run(r.status || 0, r.errorType || `HTTP_${r.status}`, r.timeMs || 0, JSON.stringify(r.chain || []), `HTTP ${r.status || r.errorType || 'error'}`, id);
    return;
  }
  const { title, metaDesc, canonical, robotsMeta, h1Text, h1Count, headings, wordCount, imagesCount, missingAlt, schemaTypes, internalLinks, externalLinks, lang, hasViewport } = parsed;
  const noindex = /noindex/i.test(robotsMeta || '');
  const canonicalized = canonical && normalizeUrl(canonical) !== normalizeUrl(r.finalUrl);
  const redirected = Array.isArray(r.chain) && r.chain.length > 0;
  const finalTarget = redirected ? r.chain[r.chain.length - 1].to : '';
  const redirectToHome = redirected && normalizeUrl(finalTarget || '') === 'https://yatradham.org';
  const indexable = (!noindex && !canonicalized && !redirected && (r.status >= 200 && r.status < 300)) ? 1 : 0;
  let reason = '';
  if (r.status >= 400) reason = `HTTP ${r.status}`;
  else if (redirectToHome) reason = '301 → homepage (soft 404 candidate)';
  else if (redirected) reason = `301 → ${finalTarget}`;
  else if (noindex) reason = 'noindex meta robots';
  else if (canonicalized) reason = `Canonical → ${canonical}`;
  else if (r.status >= 300) reason = `Final status ${r.status}`;
  db.prepare(`UPDATE enterprise_pages SET
    http_status=?, fetch_status='fetched', response_time_ms=?, redirect_chain_json=?,
    canonical_url=?, robots_directive=?, title=?, title_length=?, meta_description=?, meta_description_length=?,
    h1_text=?, h1_count=?, headings_json=?, word_count=?, images_count=?, missing_alt_count=?,
    schema_types_json=?, outbound_links=?, external_links=?, internal_links_json=?, indexable=?, indexability_reason=?,
    mobile_status=?, content_hash=? WHERE id=?`)
    .run(r.finalUrl || '', r.status || 0, r.timeMs || 0, JSON.stringify(r.chain || []),
      canonical || null, robotsMeta || null, title || null, (title || '').length, metaDesc || null, (metaDesc || '').length,
      h1Text || null, h1Count, JSON.stringify(headings.slice(0, 40)), wordCount, imagesCount, missingAlt,
      JSON.stringify(schemaTypes), internalLinks.length + externalLinks, externalLinks, JSON.stringify(internalLinks.slice(0, 300)),
      indexable, reason, hasViewport ? 'Viewport present' : 'Missing viewport', parsed.contentHash, id);
}

function normalizeUrl(u) {
  try { const x = new URL(u); return (x.origin + x.pathname.replace(/\/+$/, '')).toLowerCase(); } catch { return String(u || '').toLowerCase(); }
}

function extractPageFacts(html, pageUrl) {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg').remove();
  const title = $('title').first().text().trim();
  const metaDesc = $('meta[name="description"]').attr('content')?.trim() || '';
  const canonical = $('link[rel="canonical"]').attr('href')?.trim() || '';
  const robotsMeta = $('meta[name="robots"]').attr('content')?.trim() || '';
  const h1s = $('h1').map((_, el) => $(el).text().trim()).get().filter(Boolean);
  const headings = $('h2, h3').map((_, el) => ({ level: el.tagName.toLowerCase(), text: $(el).text().trim().slice(0, 160) })).get().filter(h => h.text);
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const wordCount = bodyText ? bodyText.split(' ').filter(Boolean).length : 0;
  const images = $('img');
  const imagesCount = images.length;
  let missingAlt = 0;
  images.each((_, el) => { const alt = $(el).attr('alt'); if (alt === undefined || alt.trim() === '') missingAlt++; });
  const schemaTypes = new Set();
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const raw = $(el).contents().text();
      const parsedJson = JSON.parse(raw);
      const list = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
      for (const item of list) {
        const collect = (node) => {
          if (!node || typeof node !== 'object') return;
          const t = node['@type'];
          if (typeof t === 'string') schemaTypes.add(t); else if (Array.isArray(t)) t.forEach(x => schemaTypes.add(String(x)));
          if (node['@graph']) (Array.isArray(node['@graph']) ? node['@graph'] : [node['@graph']]).forEach(collect);
        };
        collect(item);
      }
    } catch { /* invalid JSON-LD flagged by audit engine separately */ }
  });
  const origin = (() => { try { return new URL(pageUrl).origin; } catch { return ''; } })();
  const internalLinks = new Set();
  let externalLinks = 0;
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    try {
      const abs = new URL(href, pageUrl).toString();
      if (origin && abs.startsWith(origin)) internalLinks.add(abs.split('#')[0]);
      else externalLinks++;
    } catch { /* ignore */ }
  });
  const lang = $('html').attr('lang') || '';
  const hasViewport = !!$('meta[name="viewport"]').attr('content');
  const contentHash = crypto.createHash('md5').update(bodyText.toLowerCase().replace(/\s+/g, ' ').slice(0, 20000)).digest('hex');
  return {
    title, metaDesc, canonical, robotsMeta, h1Text: h1s[0] || '', h1Count: h1s.length, headings, wordCount,
    imagesCount, missingAlt, schemaTypes: [...schemaTypes], internalLinks: [...internalLinks], externalLinks,
    lang, hasViewport, contentHash
  };
}

// ---------- CROSS-PAGE ANALYSIS ----------
export function computeCrossPageAnalysis(runId) {
  const pages = db.prepare(`SELECT id, url, title, meta_description, word_count, content_hash, internal_links_json, http_status, fetch_status, page_type, indexable, missing_alt_count, schema_types_json, h1_count, images_count, redirect_chain_json FROM enterprise_pages WHERE run_id=?`).all(runId)
    .map(p => { let chain = []; try { chain = JSON.parse(p.redirect_chain_json || '[]'); } catch {} return { ...p, redirectChain: chain }; });
  // Inbound link counts
  const inbound = new Map();
  const urlSet = new Set(pages.map(p => normalizeUrl(p.url)));
  for (const p of pages) {
    let links = [];
    try { links = JSON.parse(p.internal_links_json || '[]'); } catch {}
    for (const l of links) {
      const n = normalizeUrl(l);
      if (urlSet.has(n)) inbound.set(n, (inbound.get(n) || 0) + 1);
    }
  }
  // Content-hash duplicates
  const hashGroups = new Map();
  for (const p of pages) if (p.content_hash) {
    if (!hashGroups.has(p.content_hash)) hashGroups.set(p.content_hash, []);
    hashGroups.get(p.content_hash).push(p);
  }
  const dupStatus = new Map();
  for (const [, group] of hashGroups) {
    if (group.length > 1) {
      const keeper = group[0];
      for (const p of group) dupStatus.set(p.id, p.id === keeper.id ? 'Original (hash match group)' : `Exact duplicate of ${keeper.url}`);
    }
  }
  // Duplicate titles / meta descriptions
  const titleGroups = new Map(), metaGroups = new Map();
  for (const p of pages) {
    const t = (p.title || '').trim().toLowerCase();
    if (t) { if (!titleGroups.has(t)) titleGroups.set(t, []); titleGroups.get(t).push(p.id); }
    const m = (p.meta_description || '').trim().toLowerCase();
    if (m) { if (!metaGroups.has(m)) metaGroups.set(m, []); metaGroups.get(m).push(p.id); }
  }
  const dupTitle = new Set(), dupMeta = new Set();
  for (const [, ids] of titleGroups) if (ids.length > 1) ids.forEach(id => dupTitle.add(id));
  for (const [, ids] of metaGroups) if (ids.length > 1) ids.forEach(id => dupMeta.add(id));

  const upd = db.prepare(`UPDATE enterprise_pages SET inbound_links=?, duplicate_status=?, quality_score=?, content_gap=?, action_required=?, priority=? WHERE id=?`);
  const tx = db.transaction((rows) => {
    for (const p of rows) {
      const inboundCount = inbound.get(normalizeUrl(p.url)) || 0;
      const dup = dupStatus.get(p.id) || (dupTitle.has(p.id) && dupMeta.has(p.id) ? 'Duplicate title & meta' : dupTitle.has(p.id) ? 'Duplicate title' : dupMeta.has(p.id) ? 'Duplicate meta description' : 'Unique');
      const q = computeQualityScore(p, dup);
      const { gap, action, priority } = deriveAction(p, dup, q, inboundCount);
      upd.run(inboundCount, dup, q, gap, action, priority, p.id);
    }
  });
  tx(pages);
}

function computeQualityScore(p, dup) {
  let s = 100;
  const st = p.http_status || 0;
  if (p.fetch_status === 'skipped-robots') return 50;
  if (p.fetch_status === 'error' || st === 0) s -= 50;
  else if (st >= 500) s -= 45; else if (st >= 400) s -= 40; else if (st >= 300) s -= 6;
  const wc = p.word_count || 0;
  if (wc < 100) s -= 35; else if (wc < 200) s -= 25; else if (wc < 400) s -= 15; else if (wc < 800) s -= 7;
  if (!p.title) s -= 20; else if (p.title.length > 65 || p.title.length < 12) s -= 5;
  if (!p.meta_description) s -= 10; else if (p.meta_description.length > 165 || p.meta_description.length < 60) s -= 4;
  if ((p.h1_count || 0) === 0) s -= 10; else if ((p.h1_count || 0) > 1) s -= 6;
  s -= Math.min(12, (p.missing_alt_count || 0) * 2);
  let schemaCount = 0;
  try { schemaCount = JSON.parse(p.schema_types_json || '[]').length; } catch {}
  if (schemaCount === 0) s -= 5;
  if (Array.isArray(p.redirectChain) && p.redirectChain.length) s -= 10;
  if (/duplicate/i.test(dup)) s -= 15;
  if (!p.indexable) s -= 8;
  return Math.max(0, Math.min(100, Math.round(s)));
}

function deriveAction(p, dup, q, inboundCount) {
  const wc = p.word_count || 0;
  const st = p.http_status || 0;
  let gap = '', action = 'Monitor & maintain', priority = 'Low';
  if (Array.isArray(p.redirectChain) && p.redirectChain.length) {
    const to = p.redirectChain[p.redirectChain.length - 1].to || '';
    if (normalizeUrl(to) === 'https://yatradham.org') {
      return { gap: 'Sitemap URL 301s to homepage (soft 404)', action: 'Remove from sitemap; restore the property page or 301 to its closest live equivalent (the parent city hub) — never to “/”; the property likely no longer exists', priority: 'High' };
    }
    return { gap: 'Sitemap URL redirects', action: `Update XML sitemap & internal links to the final URL (${to}); eliminate the redirect hop`, priority: 'Medium' };
  }
  if (p.fetch_status === 'skipped-robots') return { gap: 'Blocked by robots.txt', action: 'Keep blocked or move to allowed path intentionally', priority: 'Low' };
  if (st === 0 || st >= 400) {
    return { gap: 'Unreachable / erroring URL', action: st === 404 ? 'Return 410/404 with helpful links or 301 to the closest live equivalent; remove from sitemap' : 'Fix server/redirect error; verify with URL Inspection', priority: 'High' };
  }
  if (/faceted|parameter/i.test(p.page_type)) {
    return { gap: 'Filter/sort URL without unique value', action: 'Canonicalize to the clean listing, or noindex + exclude from sitemap; block only if crawl-waste is proven', priority: 'Medium' };
  }
  if (/duplicate/i.test(dup)) {
    return { gap: 'Duplicated or near-duplicated template content', action: 'Consolidate: 301 to preferred URL or canonical + rewrite with unique local value (distances, routes, FAQs, prices)', priority: 'High' };
  }
  if (wc < 200) {
    return { gap: 'Thin content — low unique value', action: 'Rewrite with verified local detail: how to reach, timings, amenities, prices, FAQs, original photos; avoid scaled templates', priority: 'High' };
  }
  if (q < 60) {
    return { gap: 'Weak page — missing on-page fundamentals', action: 'Apply 12-point rewrite blueprint (title, meta, H1, H2/H3, internal links, schema, FAQs)', priority: 'High' };
  }
  if (q < 78) {
    return { gap: 'Average page — missing depth or trust elements', action: 'Add FAQs, internal links to related temples/cities, LodgingBusiness/FAQPage schema, fresh price & timing info', priority: 'Medium' };
  }
  if (inboundCount === 0) {
    return { gap: 'Orphan — no inbound internal links', action: 'Link from the parent state/city hub and 2 related property pages with descriptive anchors', priority: 'Medium' };
  }
  return { gap: 'Healthy — minor optimizations', action: 'Refresh prices/timings, compress images to WebP, add missing alt text, verify schema in Rich Results Test', priority: 'Low' };
}

// ---------- QUERIES ----------
export function getEnterprisePages(runId, { pageType, priority, q, page = 1, limit = 50 } = {}) {
  const where = ['run_id = ?'];
  const params = [runId];
  if (pageType && pageType !== 'All') { where.push('page_type = ?'); params.push(pageType); }
  if (priority && priority !== 'All') { where.push('priority = ?'); params.push(priority); }
  if (q) { where.push('(url LIKE ? OR title LIKE ? OR primary_keyword LIKE ?)'); const like = `%${q}%`; params.push(like, like, like); }
  const whereSql = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) as c FROM enterprise_pages WHERE ${whereSql}`).get(...params).c;
  const offset = (Math.max(1, Number(page)) - 1) * Number(limit);
  const rows = db.prepare(`SELECT * FROM enterprise_pages WHERE ${whereSql} ORDER BY CASE priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, quality_score ASC, url ASC LIMIT ? OFFSET ?`).all(...params, Number(limit), offset);
  return { total, page: Number(page), limit: Number(limit), rows };
}

export function getEnterpriseSummary(runId) {
  const run = getEnterpriseRun(runId);
  if (!run) return null;
  let runPhase = {};
  try { runPhase = JSON.parse(run.phase_json || '{}'); } catch {}
  const sitemapOnly = runPhase?.stage === 'sitemap-only';
  const unverified = 'Unverified — deep audit pending';
  const total = db.prepare('SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=?').get(runId).c;
  const fetched = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND fetch_status='fetched'`).get(runId).c;
  const indexable = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND indexable=1`).get(runId).c;
  const errors = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND (http_status=0 OR http_status>=400)`).get(runId).c;
  const redirects = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND (redirect_chain_json!='[]' AND redirect_chain_json IS NOT NULL)`).get(runId).c;
  const thin = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND word_count>0 AND word_count<200`).get(runId).c;
  const dup = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND duplicate_status LIKE '%duplicate%'`).get(runId).c;
  const orphans = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND inbound_links=0 AND fetch_status='fetched'`).get(runId).c;
  const missingAlt = db.prepare(`SELECT COALESCE(SUM(missing_alt_count),0) s FROM enterprise_pages WHERE run_id=?`).get(runId).s;
  const missingMeta = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND fetch_status='fetched' AND (meta_description IS NULL OR meta_description='')`).get(runId).c;
  const missingTitle = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND fetch_status='fetched' AND (title IS NULL OR title='')`).get(runId).c;
  const missingH1 = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND fetch_status='fetched' AND h1_count=0`).get(runId).c;
  const noSchema = db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND fetch_status='fetched' AND (schema_types_json IS NULL OR schema_types_json IN ('[]',''))`).get(runId).c;
  const avgQuality = db.prepare(`SELECT COALESCE(ROUND(AVG(quality_score),1),0) s FROM enterprise_pages WHERE run_id=? AND fetch_status='fetched'`).get(runId).s;
  const avgResponse = db.prepare(`SELECT COALESCE(ROUND(AVG(response_time_ms),0),0) s FROM enterprise_pages WHERE run_id=? AND response_time_ms>0`).get(runId).s;
  const byType = db.prepare(`SELECT page_type, COUNT(*) count, COALESCE(ROUND(AVG(quality_score),1),0) avg_quality FROM enterprise_pages WHERE run_id=? GROUP BY page_type ORDER BY count DESC`).all(runId);
  const byPriority = db.prepare(`SELECT priority, COUNT(*) count FROM enterprise_pages WHERE run_id=? GROUP BY priority`).all(runId);
  const byStatus = db.prepare(`SELECT http_status, COUNT(*) count FROM enterprise_pages WHERE run_id=? GROUP BY http_status ORDER BY count DESC LIMIT 12`).all(runId);
  const topGaps = db.prepare(`SELECT content_gap, COUNT(*) count FROM enterprise_pages WHERE run_id=? GROUP BY content_gap ORDER BY count DESC LIMIT 8`).all(runId);
  const cwvNotVerified = fetched;
  return {
    run, mode: sitemapOnly ? 'sitemap-only' : 'deep-audit', sitemapOnly,
    total, fetched,
    indexable: sitemapOnly ? total - db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND fetch_status='skipped-robots'`).get(runId).c : indexable,
    nonIndexable: sitemapOnly ? db.prepare(`SELECT COUNT(*) c FROM enterprise_pages WHERE run_id=? AND fetch_status='skipped-robots'`).get(runId).c : total - indexable,
    errors: sitemapOnly ? unverified : errors,
    redirects: sitemapOnly ? unverified : redirects,
    thin: sitemapOnly ? unverified : thin,
    duplicates: sitemapOnly ? unverified : dup,
    orphans: sitemapOnly ? unverified : orphans,
    missingAlt: sitemapOnly ? unverified : missingAlt,
    missingMeta: sitemapOnly ? unverified : missingMeta,
    missingTitle: sitemapOnly ? unverified : missingTitle,
    missingH1: sitemapOnly ? unverified : missingH1,
    noSchema: sitemapOnly ? unverified : noSchema,
    avgQuality: sitemapOnly ? unverified : avgQuality,
    avgResponseMs: sitemapOnly ? unverified : avgResponse,
    cwvNotVerified, byType, byPriority, byStatus, topGaps
  };
}

export function getPageTypeList(runId) {
  return db.prepare('SELECT DISTINCT page_type FROM enterprise_pages WHERE run_id=? ORDER BY page_type').all(runId).map(r => r.page_type);
}

// ---------- WEAK-PAGE REWRITE BLUEPRINTS (Section 3 spec: 12 fields) ----------
const STATE_HUBS = {
  gujarat: 'dwarka.html', maharashtra: 'shirdi.html', uttarakhand: 'kedarnath.html', rajasthan: 'khatu-shyam.html',
  uttarpradesh: 'ayodhya.html', 'madhya-pradesh': 'ujjain.html', odisha: 'jagannath-puri.html',
  'andhra-pradesh': 'tirupati.html', karnataka: 'bangalore.html', 'west-bengal': 'kolkata.html',
  telangana: 'hyderabad.html', haryana: 'kurukshetra.html', bihar: 'patna.html', punjab: 'amritsar.html',
  kerala: 'kochi-cochi-ernakulam.html', 'himachal-pradesh': 'shimla.html', 'jammu-kashmir': 'katra.html'
};

function suggestedFor(p) {
  const cityMatch = p.url.match(/\/yatradham-destinations\/([a-z0-9-]+)\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?\.html/i);
  let city = '', state = '', hubCity = '';
  if (cityMatch) {
    state = STATE_NAMES[cityMatch[1]] || prettifySlug(cityMatch[1]);
    city = prettifySlug(cityMatch[2]);
  } else {
    const slug = p.url.split('/').pop().replace(/\.html$/, '');
    city = prettifySlug(slug.split('-')[0]);
  }
  const isProperty = /property detail/i.test(p.page_type) || /dharamshala|hotel|guest|resort/i.test(p.page_type);
  if (cityMatch) hubCity = STATE_HUBS[cityMatch[1]] || '';
  const base = city || 'This Pilgrimage Destination';
  let title, meta, h1, outline, schema;
  if (isProperty) {
    const propSlug = p.url.split('/').pop().replace(/\.html$/, '');
    const propName = prettifySlug(propSlug).replace(/\b\w/g, c => c.toUpperCase());
    const shortName = propName.length <= 30 ? propName : propName.slice(0, 30).trim().replace(/[\s—-]+$/, '');
    title = `${shortName} — Book Rooms & Tariffs`.slice(0, 60);
    meta = `Book ${shortName} near the temple. Check room types, AC/Non-AC tariffs, amenities, check-in rules, distance from darshan & FAQs. Verified pilgrim accommodation.`.slice(0, 160);
    h1 = `${propName} — Rooms, Tariffs, Amenities & Booking`;
    outline = ['Overview & who this stay suits', 'Distance from temple / main ghat with route', 'Room categories & tariff table (AC, Non-AC, dormitory)', 'Amenities & check-in/check-out policy', 'How to reach (rail / road / nearest bus stand)', 'Food, hot water, parking, CCTV & trust facilities', 'Guest reviews & how YatraDham verifies them', 'FAQs (cancellation, ID proof, group booking)', 'Similar properties nearby'];
    schema = ['LodgingBusiness (or Hotel) with address, telephone, checkinTime/checkoutTime, priceRange', 'AggregateRating ONLY if genuine on-page reviews exist', 'FAQPage for the FAQ block', 'BreadcrumbList'];
  } else if (cityMatch && cityMatch[3]) {
    const leaf = cityMatch[3].replace(/-/g, ' ');
    title = `${prettifySlug(city)} ${prettifySlug(cityMatch[3])} — Verified Price & Booking`.slice(0, 60);
    meta = `Compare verified ${leaf} in ${prettifySlug(city)}: tariffs, distance from temple, amenities, check-in rules & online booking. People-first guide for ${prettifySlug(city)} pilgrims.`.slice(0, 160);
    h1 = `${leaf.charAt(0).toUpperCase() + leaf.slice(1)} in ${prettifySlug(city)}`;
    outline = ['Quick answer: how to choose and what to expect', 'Verified property table (name, distance, price, booking link)', 'Neighbourhood guide — best area to stay near the temple', 'Budget vs AC vs dormitory comparison', 'Booking steps & YatraDham customer care', 'FAQs'];
    schema = ['ItemList of LocalBusiness entries', 'FAQPage', 'BreadcrumbList'];
  } else if (cityMatch) {
    title = `${city} Dharamshala & Hotels — Verified Stay Near Temple`.slice(0, 60);
    meta = `Plan your ${city} pilgrimage: verified dharamshala, hotel & ashram stays near the temple — tariffs, distance, booking steps, temple timings, route & FAQs.`.slice(0, 160);
    h1 = `${city} Dharamshala & Hotels Near Temple — Complete Pilgrim Guide`;
    outline = ['Quick answer: best area & typical tariff range', 'Verified accommodation table (distance, price, booking)', 'Temple darshan & aarti timings (verify current schedule before travel)', 'How to reach — rail, road, nearest airport', 'Suggested 1–2 day itinerary', 'Festival crowd calendar & booking advice', 'Group / family booking & group hall options', 'FAQs'];
    schema = ['TouristAttraction (the temple/destination)', 'ItemList of LodgingBusiness', 'FAQPage', 'BreadcrumbList'];
  } else if (/State page/i.test(p.page_type)) {
    title = `${state || 'State'} Pilgrimage Destinations — Temples & Stays`.slice(0, 60);
    meta = `Explore verified ${state || ''} pilgrimage destinations: temple guides, darshan timings, how to reach, dharamshala/hotel booking and itineraries across ${state || 'the state'}.`.slice(0, 160);
    h1 = `${state || 'State'} Pilgrimage Destinations & Sacred Circuits`;
    outline = ['Sacred geography overview of the state', 'Top temples & circuits (Jyotirlinga/Shakti Peetha/Char Dham where applicable)', 'Best time & festival calendar', 'How to reach & suggested circuits', 'Dharamshala & hotel booking per destination', 'FAQs'];
    schema = ['TouristTrip / TouristAttraction list', 'BreadcrumbList', 'FAQPage'];
  } else {
    title = `${p.primary_keyword ? prettifySlug(p.primary_keyword.split(' ')[0]) : 'YatraDham'} — Verified Pilgrim Guide`.slice(0, 60);
    meta = (p.meta_description || 'YatraDham: verified dharamshala, hotel & pilgrimage guides across India.').slice(0, 160);
    h1 = p.title ? p.title.slice(0, 80) : 'Pilgrim Guide';
    outline = ['Direct answer to the search intent in the intro', 'Verified, current facts with sources', 'Practical plan: timings, routes, costs', 'FAQs', 'Booking CTA'];
    schema = ['BreadcrumbList', 'FAQPage'];
  }
  return { title, meta, h1, outline, schema, city: base, state, hubCity };
}

export function getWeakPageBlueprints(runId, limit = 40) {
  const rows = db.prepare(`SELECT * FROM enterprise_pages WHERE run_id=? AND fetch_status='fetched' AND (quality_score < 78 OR duplicate_status LIKE '%duplicate%' OR word_count < 250)
    ORDER BY CASE priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, quality_score ASC LIMIT ?`).all(runId, limit);
  return rows.map(p => {
    const sug = suggestedFor(p);
    const issues = [];
    if (!p.title) issues.push('Missing title tag'); else if (p.title.length > 65) issues.push(`Title ${p.title.length} chars (>65)`); else if (p.title.length < 12) issues.push('Title too short');
    if (!p.meta_description) issues.push('Missing meta description'); else if (p.meta_description.length > 165) issues.push(`Meta ${p.meta_description.length} chars (>165)`);
    if ((p.h1_count || 0) === 0) issues.push('No H1'); else if (p.h1_count > 1) issues.push(`${p.h1_count} H1 tags`);
    if (p.word_count < 100) issues.push(`Thin: ${p.word_count} words`); else if (p.word_count < 250) issues.push(`Shallow: ${p.word_count} words`);
    if (/duplicate/i.test(p.duplicate_status || '')) issues.push(p.duplicate_status);
    if (p.missing_alt_count > 0) issues.push(`${p.missing_alt_count} images missing alt`);
    let schemaCount = 0; try { schemaCount = JSON.parse(p.schema_types_json || '[]').length; } catch {}
    if (schemaCount === 0) issues.push('No structured data');
    if (p.indexable === 0 && p.indexability_reason) issues.push(`Not indexable: ${p.indexability_reason}`);
    if (p.inbound_links === 0) issues.push('Orphan — zero inbound internal links');
    const currentIssue = issues.length ? issues.join('; ') : 'Below quality threshold — needs depth, trust elements and internal links';
    const priority = p.priority || (p.quality_score < 60 ? 'High' : 'Medium');
    const internal = [];
    if (sug.city && sug.city !== 'This Pilgrimage Destination') {
      internal.push(`State hub: /yatradham-destinations/${(p.url.match(/destinations\/([a-z0-9-]+)\//) || [])[1] || ''}.html`);
      internal.push(`Parent city page (if sub-city): same folder hotels.html`);
      internal.push('Top 3 related property pages in the same city (descriptive anchors)');
      internal.push('Blog: matching “places to visit” / “best dharamshala” post on blog.yatradham.org');
    } else {
      internal.push('Parent category hub (/top-destinations.html)');
      internal.push('Two related state/city pages');
    }
    return {
      url: p.url, pageType: p.page_type, qualityScore: p.quality_score,
      currentIssue,
      seoImpact: /duplicate|thin|thin/i.test(currentIssue)
        ? 'Unlikely to rank for competitive temple/dharamshala queries; risks being treated as scaled thin content under Google spam policies.'
        : 'Weak relevance signals, lower CTR from missing/poor title-meta, lost rich-result eligibility without schema.',
      userImpact: 'Visitor cannot decide: unclear room details, timings, prices or next step — they bounce to an OTA or competitor.',
      recommendedAction: p.action_required,
      contentOutline: sug.outline,
      suggestedTitle: sug.title,
      suggestedMeta: sug.meta,
      suggestedH1: sug.h1,
      h2h3: sug.outline.map((o, i) => ({ level: i === 0 ? 'H2' : 'H2', text: o })),
      internalLinksToAdd: internal,
      schemaToAdd: sug.schema,
      priority,
      verification: 'Requires manual review — verify prices, timings & distances with the property before publishing'
    };
  });
}

// ---------- EXPORTERS ----------
export function buildInventoryCsv(runId) {
  const header = ['URL','Page type','Crawl depth','HTTP status','Indexable / non-indexable','Canonical tag','Meta robots','Title tag','Meta description','H1','H2/H3 structure','Word count','Main content quality score','Duplicate content status','Internal inbound links','Internal outbound links','External links','Images','Missing alt text','Structured data','Core Web Vitals status','Mobile usability','Primary keyword','Search intent','Content gap','Action required','Priority'];
  const rows = db.prepare('SELECT * FROM enterprise_pages WHERE run_id=? ORDER BY url').all(runId);
  const esc = (v) => {
    const s = v == null ? '' : String(v).replace(/"/g, '""');
    return /[",\n]/.test(s) ? `"${s}"` : s;
  };
  const lines = [header.join(',')];
  for (const p of rows) {
    let h2h3 = '';
    try { h2h3 = JSON.parse(p.headings_json || '[]').map(h => `${h.level.toUpperCase()}: ${h.text}`).join(' | '); } catch {}
    let schema = '';
    try { schema = JSON.parse(p.schema_types_json || '[]').join(', '); } catch {}
    lines.push([
      p.url, p.page_type, p.crawl_depth, p.http_status,
      p.indexable ? 'Indexable' : `Non-indexable (${p.indexability_reason || 'n/a'})`,
      p.canonical_url || '', p.robots_directive || '', p.title || '', p.meta_description || '', p.h1_text || '',
      h2h3, p.word_count, p.quality_score, p.duplicate_status, p.inbound_links, p.outbound_links, p.external_links,
      p.images_count, p.missing_alt_count, schema, p.cwv_status, p.mobile_status, p.primary_keyword, p.search_intent,
      p.content_gap, p.action_required, p.priority
    ].map(esc).join(','));
  }
  return lines.join('\n');
}

export async function buildEnterpriseWorkbook(runId) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TruthSEO Enterprise Suite';
  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF064E3B' } };
  const headerFont = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  const styleHeader = (ws) => {
    const row = ws.getRow(1);
    row.eachCell(cell => { cell.fill = headerFill; cell.font = headerFont; cell.alignment = { vertical: 'middle', wrapText: true }; });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.autoFilter = { from: 'A1', to: { row: 1, column: ws.columnCount } };
  };
  // Sheet 1 — 27-column inventory
  const inv = wb.addWorksheet('1. URL Inventory (27 cols)');
  inv.columns = [
    ['URL', 60], ['Page type', 26], ['Depth', 8], ['HTTP', 8], ['Indexable', 30], ['Canonical', 50], ['Meta robots', 18],
    ['Title tag', 55], ['Meta description', 70], ['H1', 45], ['H2/H3 structure', 80], ['Words', 9], ['Quality /100', 11],
    ['Duplicate status', 42], ['Inbound links', 9], ['Outbound links', 9], ['External links', 9], ['Images', 8], ['Missing alt', 9],
    ['Structured data', 34], ['CWV', 16], ['Mobile', 18], ['Primary keyword', 34], ['Intent', 20], ['Content gap', 46], ['Action required', 70], ['Priority', 10]
  ].map(([header, width]) => ({ header, key: header, width }));
  for (const p of db.prepare('SELECT * FROM enterprise_pages WHERE run_id=? ORDER BY priority DESC, url').all(runId)) {
    let h2h3 = ''; try { h2h3 = JSON.parse(p.headings_json || '[]').map(h => `${h.level.toUpperCase()}: ${h.text}`).join(' | '); } catch {}
    let schema = ''; try { schema = JSON.parse(p.schema_types_json || '[]').join(', '); } catch {}
    inv.addRow({
      'URL': p.url, 'Page type': p.page_type, 'Depth': p.crawl_depth, 'HTTP': p.http_status,
      'Indexable': p.indexable ? 'Indexable' : `Non-indexable (${p.indexability_reason || ''})`,
      'Canonical': p.canonical_url || '', 'Meta robots': p.robots_directive || '', 'Title tag': p.title || '',
      'Meta description': p.meta_description || '', 'H1': p.h1_text || '', 'H2/H3 structure': h2h3,
      'Words': p.word_count, 'Quality /100': p.quality_score, 'Duplicate status': p.duplicate_status,
      'Inbound links': p.inbound_links, 'Outbound links': p.outbound_links, 'External links': p.external_links,
      'Images': p.images_count, 'Missing alt': p.missing_alt_count, 'Structured data': schema,
      'CWV': p.cwv_status, 'Mobile': p.mobile_status, 'Primary keyword': p.primary_keyword,
      'Intent': p.search_intent, 'Content gap': p.content_gap, 'Action required': p.action_required, 'Priority': p.priority
    });
  }
  styleHeader(inv);
  // Sheet 2 — Weak-page rewrite blueprints
  const weak = wb.addWorksheet('2. Weak-Page Rewrite Blueprints');
  weak.columns = [
    ['URL', 55], ['Page type', 26], ['Quality /100', 11], ['Current issue', 60], ['SEO impact', 55], ['User impact', 55],
    ['Recommended action', 60], ['Suggested title (50–60)', 60], ['Suggested meta (140–160)', 70], ['Suggested H1', 55],
    ['Content outline', 90], ['Internal links to add', 60], ['Schema to add', 60], ['Priority', 10], ['Verification', 46]
  ].map(([header, width]) => ({ header, key: header, width }));
  for (const b of getWeakPageBlueprints(runId, 250)) {
    weak.addRow({
      'URL': b.url, 'Page type': b.pageType, 'Quality /100': b.qualityScore, 'Current issue': b.currentIssue,
      'SEO impact': b.seoImpact, 'User impact': b.userImpact, 'Recommended action': b.recommendedAction,
      'Suggested title (50–60)': b.suggestedTitle, 'Suggested meta (140–160)': b.suggestedMeta, 'Suggested H1': b.suggestedH1,
      'Content outline': b.contentOutline.join(' → '), 'Internal links to add': b.internalLinksToAdd.join(' | '),
      'Schema to add': b.schemaToAdd.join(' | '), 'Priority': b.priority, 'Verification': b.verification
    });
  }
  styleHeader(weak);
  const summary = getEnterpriseSummary(runId);
  // Sheet 4 — Technical issues (prioritized)
  const tech = wb.addWorksheet('3. Technical Issues');
  tech.columns = [
    ['URL / Pattern', 62], ['Issue', 58], ['Impact', 46], ['Recommended fix', 72], ['Priority', 10]
  ].map(([header, width]) => ({ header, key: header, width }));
  const techRows = db.prepare(`SELECT url, http_status, fetch_status, error_type, indexability_reason, quality_score, duplicate_status, missing_alt_count FROM enterprise_pages WHERE run_id=? AND (http_status=0 OR http_status>=400 OR indexable=0 OR duplicate_status LIKE '%duplicate%' OR missing_alt_count>0) ORDER BY CASE WHEN http_status>=400 OR http_status=0 THEN 0 ELSE 1 END, quality_score ASC LIMIT 500`).all(runId);
  for (const p of techRows) {
    const issue = p.fetch_status === 'error' ? `Fetch failure: ${p.error_type}` : (p.http_status >= 400 ? `HTTP ${p.http_status}` : (p.duplicate_status.includes('duplicate') ? p.duplicate_status : (p.missing_alt_count > 0 ? `${p.missing_alt_count} images missing alt` : `Not indexable: ${p.indexability_reason}`)));
    tech.addRow({
      'URL / Pattern': p.url, 'Issue': issue,
      'Impact': 'Lost crawl budget, diluted canonical signals, or wasted impressions',
      'Recommended fix': p.http_status >= 400 ? '301 to closest equivalent or serve 410; remove from sitemap' : (p.duplicate_status.includes('duplicate') ? 'Consolidate/canonicalize + rewrite with unique local value' : 'Add alt text; set correct canonical/robots'),
      'Priority': (p.http_status >= 400 || p.http_status === 0) ? 'High' : 'Medium'
    });
  }
  styleHeader(tech);
  // Sheet 5 — Schema plan
  const sch = wb.addWorksheet('4. Schema Plan');
  sch.columns = [['Page type', 34], ['Recommended schema', 90], ['Required fields', 70]].map(([header, width]) => ({ header, key: header, width }));
  const schemaRows = [
    ['Site-wide', 'Organization + WebSite (SearchAction) + BreadcrumbList', 'Organization: name,url,logo,contactPoint · WebSite: url, potentialAction SearchAction · BreadcrumbList: itemListElement[]'],
    ['City / destination hub', 'TouristAttraction + ItemList of LodgingBusiness + FAQPage', 'TouristAttraction: name,address,geo · ItemList: itemListElement[] · FAQPage: mainEntity[] Question/acceptedAnswer'],
    ['State page', 'TouristTrip / ItemList of TouristAttraction + BreadcrumbList', 'TouristTrip: name,itinerary · BreadcrumbList'],
    ['Property detail', 'LodgingBusiness (or Hotel) + FAQPage; AggregateRating ONLY with genuine on-page reviews', 'LodgingBusiness: name,address,telephone,checkinTime,checkoutTime,priceRange,amenityFeature,aggregateRating(optional)'],
    ['Darshan / aarti timings', 'FAQPage + Event (for festivals)', 'FAQPage mainEntity[]; Event: name,startDate,location,organizer (verify dates)'],
    ['Blog post', 'BlogPosting + BreadcrumbList', 'BlogPosting: headline,author(real),datePublished,image,publisher'],
    ['Booking / enquiry', 'Service + FAQPage', 'Service: name,provider,areaServed'],
    ['Category / listing', 'ItemList + CollectionPage', 'ItemList itemListElement[]']
  ];
  for (const r of schemaRows) sch.addRow({ 'Page type': r[0], 'Recommended schema': r[1], 'Required fields': r[2] });
  styleHeader(sch);
  // Sheet 6 — Keyword & Intent map (reference to live tab)
  const kw = wb.addWorksheet('5. Keyword & Intent Map');
  kw.columns = [
    ['Page type', 30], ['Primary keyword', 34], ['Secondary', 60], ['Long-tail', 55], ['Intent', 24], ['Recommended format', 55], ['Opportunity', 13], ['Volume/KD', 30]
  ].map(([header, width]) => ({ header, key: header, width }));
  const { getKeywordMatrix } = await import('./enterpriseContent.js');
  for (const k of getKeywordMatrix()) {
    kw.addRow({
      'Page type': k.pageType, 'Primary keyword': k.primaryKeyword, 'Secondary': (k.secondary || []).join(' | '),
      'Long-tail': (k.longTail || []).join(' | '), 'Intent': k.intent, 'Recommended format': k.format,
      'Opportunity': k.opportunity, 'Volume/KD': 'to verify in an SEO tool'
    });
  }
  styleHeader(kw);
  // Sheet 7 — Executive summary
  const sum = wb.addWorksheet('6. Executive Summary');
  sum.columns = [{ header: 'Metric', key: 'm', width: 44 }, { header: 'Value', key: 'v', width: 80 }];
  const kv = [
    ['Target', summary.run.target_url], ['Audit mode', summary.sitemapOnly ? 'Instant sitemap census — URLs only, nothing verified' : 'Deep audit — pages fetched and verified'], ['URLs in XML sitemap', summary.total],
    ['Fetched & parsed', summary.fetched], ['Indexable candidates (sitemap/robots only)', summary.indexable],
    ['Non-indexable', summary.nonIndexable], ['HTTP errors (0/4xx/5xx)', summary.errors],
    ['Redirect chains detected', summary.redirects], ['Thin pages (<200 words)', summary.thin],
    ['Duplicate / near-duplicate pages', summary.duplicates], ['Orphan pages (0 inbound internal links)', summary.orphans],
    ['Missing meta description', summary.missingMeta], ['Missing title', summary.missingTitle], ['Missing H1', summary.missingH1],
    ['Pages with no structured data', summary.noSchema], ['Images missing alt (sum)', summary.missingAlt],
    ['Average content quality score', summary.avgQuality], ['Average response time (ms)', summary.avgResponseMs],
    ['Core Web Vitals', 'Not verified in this lab crawl — run PageSpeed Insights / Lighthouse per template; see Roadmap'],
    ['Verification status', 'All AI-generated recommendations require human fact-check before publishing. Keyword volumes marked “to verify in an SEO tool”.']
  ];
  for (const [m, v] of kv) sum.addRow({ m, v });
  styleHeader(sum);
  return wb;
}
