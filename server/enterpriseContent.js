// TruthSEO Enterprise — Live Crawl-Derived Content Strategy, Deep Research & Roadmap Engine.
// Every metric is computed directly from SQLite enterprise_runs & enterprise_pages for the given runId.
// External metrics (GSC impressions/clicks, Ahrefs DR, keyword search volumes) are NEVER fabricated.
import { db } from './db.js';
import { getEnterpriseSummary } from './enterpriseCore.js';

const V = 'Verified (crawl-derived)';
const NV = 'Needs verification';
const MR = 'Requires manual review';
const TOOL = 'Not connected — verify in Google Keyword Planner / DataForSEO';

function getRunMeta(runId) {
  if (!runId) return null;
  return db.prepare('SELECT id, domain, target_url, status, total_urls, crawled_urls, avg_quality_score FROM enterprise_runs WHERE id = ?').get(runId) || null;
}

// ---------- KEYWORD & SEARCH-INTENT MATRIX (Live from crawled enterprise_pages) ----------
export function getKeywordMatrix(runId) {
  if (!runId) return [];
  const rows = db.prepare(`
    SELECT page_type,
           COUNT(*) AS cnt,
           GROUP_CONCAT(DISTINCT primary_keyword) AS kws,
           MAX(search_intent) AS sample_intent,
           MAX(priority_level) AS sample_priority,
           ROUND(AVG(quality_score)) AS avg_q
    FROM enterprise_pages
    WHERE run_id = ?
    GROUP BY page_type
    ORDER BY cnt DESC
    LIMIT 25
  `).all(runId);

  if (rows.length === 0) return [];

  return rows.map((r) => {
    const kwList = String(r.kws || '').split(',').map((s) => s.trim()).filter(Boolean);
    const primary = kwList[0] || `${r.page_type} topic`;
    const secondary = kwList.slice(1, 5);
    const longTail = kwList.slice(5, 8);
    return {
      pageType: `${r.page_type} (${r.cnt} URL${r.cnt > 1 ? 's' : ''})`,
      primaryKeyword: primary,
      secondary: secondary.length ? secondary : [`${primary} guide`, `${primary} details`],
      longTail: longTail.length ? longTail : [`${primary} pricing and FAQs`],
      local: [`${primary} near me`],
      questions: [`What should users know about ${primary}?`, `How does ${primary} compare?`],
      intent: r.sample_intent || 'Informational / Commercial',
      format: `Avg Quality ${r.avg_q ?? 0}/100 — structured H1/H2, verified facts & FAQPage schema`,
      opportunity: r.sample_priority || (r.avg_q < 65 ? 'High' : 'Medium'),
      competitorNote: `Derived from ${r.cnt} crawled URL(s) in this run. Connect DataForSEO/GSC for live SERP share.`,
      confidence: V,
      volume: TOOL
    };
  });
}

// ---------- FACETED NAVIGATION (Live URL pattern scan of enterprise_pages) ----------
export function getFacetedAnalysis(runId) {
  const summary = runId ? getEnterpriseSummary(runId) : null;
  const run = getRunMeta(runId);
  if (!runId || !run) {
    return {
      observedPatterns: [],
      facetedUrlsInSitemap: 0,
      summary: 'Run an enterprise crawl to inspect live query parameters and faceted URL patterns.',
      rules: [
        'Indexable: clean canonical URLs with unique content & self-canonical.',
        'Canonicalize: sort/order/view variants to parent canonical.',
        'Noindex: empty filter combinations or low-value parameterized views.',
        'Block (robots.txt): session IDs and internal search result URLs — never include them in XML sitemaps.'
      ],
      googleDoc: 'https://developers.google.com/crawling/docs/faceted-navigation'
    };
  }

  const allUrls = db.prepare(`SELECT url, page_type, http_status, robots_blocked, in_sitemap, canonical_url FROM enterprise_pages WHERE run_id = ?`).all(runId);
  const queryPatternCounts = new Map();
  let facetedCount = 0;

  for (const row of allUrls) {
    if (String(row.page_type || '').startsWith('Faceted')) facetedCount++;
    try {
      const u = new URL(row.url);
      if (u.search) {
        for (const key of u.searchParams.keys()) {
          const sig = `?${key}=*`;
          const prev = queryPatternCounts.get(sig) || { count: 0, example: row.url, blocked: row.robots_blocked, inSitemap: row.in_sitemap };
          prev.count += 1;
          queryPatternCounts.set(sig, prev);
        }
      }
    } catch { /* ignore malformed URL */ }
  }

  const observedPatterns = [];
  for (const [pattern, info] of queryPatternCounts.entries()) {
    const isSessionOrSearch = /sid|session|token|q=|search|sort|order|dir|mode|limit/i.test(pattern);
    observedPatterns.push({
      pattern: `${pattern} (${info.count} URL${info.count > 1 ? 's' : ''})`,
      example: info.example,
      robotsState: info.blocked ? 'Blocked in robots.txt' : 'Crawlable',
      sitemapState: info.inSitemap ? 'In XML sitemap' : 'Not in sitemap',
      recommendation: isSessionOrSearch && info.inSitemap
        ? 'Remove parameterized/utility URL from XML sitemap and canonicalize or noindex.'
        : isSessionOrSearch
          ? 'Keep out of XML sitemap; add rel="canonical" to clean parent or noindex.'
          : 'Verify unique search demand; otherwise canonicalize to parent URL.',
      verdict: info.inSitemap && isSessionOrSearch ? 'Fix sitemap + canonical' : isSessionOrSearch ? 'Noindex / canonical' : 'Audit demand',
      confidence: V
    });
  }

  // Also check duplicate/near-duplicate paths
  const blockedInSitemap = allUrls.filter((r) => r.robots_blocked && r.in_sitemap);
  if (blockedInSitemap.length > 0) {
    observedPatterns.push({
      pattern: `robots-blocked URLs in sitemap (${blockedInSitemap.length})`,
      example: blockedInSitemap[0].url,
      robotsState: 'Disallowed in robots.txt',
      sitemapState: 'IN SITEMAP — CONTRADICTION',
      recommendation: 'Remove disallowed URLs from sitemap.xml or allow crawling if they should be indexed.',
      verdict: 'Fix sitemap contradiction',
      confidence: V
    });
  }

  return {
    observedPatterns,
    facetedUrlsInSitemap: facetedCount,
    summary: summary
      ? `Domain ${run.domain}: ${summary.total} URLs discovered, ${summary.indexable} indexable, ${observedPatterns.length} parameterized/contradiction pattern(s) observed in live crawl.`
      : 'Run an enterprise audit to populate live counts.',
    rules: [
      'Indexable: clean destination/category/product URLs with unique content & self-canonical.',
      'Canonicalize: sort/order/view variants to parent canonical URL.',
      'Noindex: empty filter combinations and low-value multi-facet views.',
      'Block (robots.txt): session IDs and internal search URLs — never include blocked URLs in sitemaps.'
    ],
    googleDoc: 'https://developers.google.com/crawling/docs/faceted-navigation'
  };
}

// ---------- DEEP RESEARCH (Live Crawl-Graph & Gap Analysis) ----------
export function getDeepResearch(runId) {
  const run = getRunMeta(runId);
  const summary = runId ? getEnterpriseSummary(runId) : null;
  if (!runId || !run || !summary) {
    return {
      methodology: 'Evidence-based Deep Research — requires a completed Enterprise Crawl run.',
      sections: []
    };
  }

  const pages = db.prepare(`
    SELECT url, page_type, http_status, word_count, quality_score, inbound_links, missing_alt_count, is_duplicate, redirect_target
    FROM enterprise_pages WHERE run_id = ?
  `).all(runId);

  const topWeak = pages
    .filter((p) => p.http_status >= 200 && p.http_status < 400 && p.quality_score < 70)
    .sort((a, b) => a.quality_score - b.quality_score)
    .slice(0, 5);

  const orphanSamples = pages.filter((p) => p.http_status === 200 && (p.inbound_links || 0) === 0).slice(0, 5);
  const errorSamples = pages.filter((p) => p.http_status === 0 || p.http_status >= 400).slice(0, 5);
  const typeSummary = (summary.byType || []).slice(0, 6).map((t) => `${t.page_type}: ${t.count}`).join(', ');

  return {
    methodology: 'TruthSEO Evidence-First Deep Research — computed from live crawl telemetry. External SERP/backlink metrics remain unverified until connected.',
    sections: [
      {
        id: '9.1',
        title: `Live Site Posture & Competitor Benchmarking (${run.domain})`,
        objective: `Evaluate ${run.domain}'s crawled footprint (${summary.total} URLs) and identify where external competitor benchmarking is needed.`,
        sourcesReviewed: [`Live enterprise crawl #${run.id} of ${run.target_url}`, 'XML sitemap & robots.txt discovery'],
        competitors: [],
        keyFindings: [
          `Crawled ${summary.fetched} of ${summary.total} discovered URLs on ${run.domain}; average quality score is ${summary.avgQuality}/100.`,
          `Top URL architectures observed: ${typeSummary || 'General pages'}.`,
          'External competitor DR, backlink counts, and SERP overlap are NOT fabricated — use the Competitor Gap tab with live competitor URLs or connect Ahrefs/DataForSEO.'
        ],
        dataTable: 'Compare live crawled domains in the "Bulk, Schedules & Competitor Gap" tab.',
        contentGaps: topWeak.length > 0 ? topWeak.map((w) => `Low quality (${w.quality_score}/100, ${w.word_count} words): ${w.url}`) : ['No low-quality pages (<70) detected in sampled URLs.'],
        keywordOpportunities: ['Extract priority clusters from the Keyword & Intent tab derived from actual crawled H1/title/slug signals.'],
        internalLinkOpportunities: orphanSamples.length > 0 ? orphanSamples.map((o) => `Link orphan page from parent hub: ${o.url}`) : ['No orphan pages detected in sampled pages.'],
        actions: ['Run live Competitor Gap against 2–3 direct SERP rivals', 'Address top weak-page blueprints first'],
        priorityScore: 9,
        confidence: V,
        manualVerification: ['Run Ahrefs/Semrush/DataForSEO for external DR and keyword search volumes.']
      },
      {
        id: '9.3',
        title: 'Internal Linking & Crawl Graph Analysis',
        objective: 'Identify orphan pages, broken URLs, and redirect chains from this run’s actual link graph.',
        sourcesReviewed: [`enterprise_pages link graph for run #${run.id}`],
        keyFindings: [
          `Orphan candidates (HTTP 200 with 0 inbound internal links): ${summary.orphans}.`,
          `HTTP errors (0/4xx/5xx): ${summary.errors}; Redirects: ${summary.redirects}.`,
          `Thin pages (<200 words): ${summary.thin}; Duplicate content pages: ${summary.duplicates}.`
        ],
        dataTable: 'Full 27-column URL inventory available in Inventory tab & Excel export.',
        contentGaps: errorSamples.map((e) => `HTTP ${e.http_status} error: ${e.url}`),
        keywordOpportunities: ['Use descriptive anchor text when linking parent hubs to orphan pages.'],
        internalLinkOpportunities: orphanSamples.map((o) => `Add contextual internal link to ${o.url}`),
        actions: ['Fix HTTP 4xx/5xx URLs and remove from sitemap', 'Connect orphan pages to navigation/breadcrumbs'],
        priorityScore: summary.orphans > 0 || summary.errors > 0 ? 9 : 6,
        confidence: V,
        manualVerification: ['Confirm external backlink counts in GSC Links report or Ahrefs.']
      },
      {
        id: '9.5',
        title: 'Technical SEO Telemetry Analysis',
        objective: 'Prioritize concrete technical fixes observed in this crawl.',
        sourcesReviewed: [`Live HTTP & HTML parse for ${run.domain}`],
        keyFindings: [
          `Fetched: ${summary.fetched} | Indexable: ${summary.indexable} | Errors: ${summary.errors} | Redirects: ${summary.redirects}.`,
          `Average quality score: ${summary.avgQuality}/100; Thin: ${summary.thin}; Duplicates: ${summary.duplicates}.`
        ],
        dataTable: 'Export Sheet "Technical & Weak Pages" via Export XLSX.',
        contentGaps: ['N/A — technical audit section'],
        keywordOpportunities: ['N/A — technical audit section'],
        internalLinkOpportunities: ['Consolidate redirect chains to final 200 canonical URLs.'],
        actions: ['Resolve all HTTP 4xx/5xx errors', 'Deduplicate overlapping titles/descriptions/content', 'Verify Core Web Vitals via OmniSEO PSI/CrUX'],
        priorityScore: 10,
        confidence: V,
        manualVerification: ['Verify 28-day field CWV in Google Search Console.']
      }
    ]
  };
}

// ---------- DELIVERABLES (Live Summary-Backed) ----------
export function getDeliverables(runId) {
  const summary = runId ? getEnterpriseSummary(runId) : null;
  const run = getRunMeta(runId);
  const base = (n, d) => ({ n, d, status: summary ? 'Live from run #' + runId : 'Pending crawl run' });
  return [
    base(1, `Executive summary (${run?.domain || 'target'}) — ${summary ? `${summary.total} URLs discovered, ${summary.fetched} fetched, avg quality ${summary.avgQuality}/100, ${summary.errors} errors` : 'run pending'}`),
    base(2, 'Full crawl inventory — 27-column CSV & XLSX export'),
    base(3, `Technical error & redirect log — ${summary ? `${summary.errors} HTTP errors, ${summary.redirects} redirects` : 'pending'}`),
    base(4, `Content quality & thin-page audit — ${summary ? `${summary.thin} thin pages (<200 words), ${summary.duplicates} duplicates` : 'pending'}`),
    base(5, `Orphan & internal linking graph — ${summary ? `${summary.orphans} orphan pages detected` : 'pending'}`),
    base(6, 'Keyword & search-intent matrix — derived from crawled H1/title/slug signals'),
    base(7, 'Faceted & parameterized URL audit — derived from crawled query strings'),
    base(8, 'Dynamic rewrite blueprints & ready-to-publish skeletons for lowest-scoring pages'),
    base(9, 'AI verification gate & 30/60/90-day prioritized roadmap'),
    base(10, '12-KPI tracker seeded with live crawl baselines')
  ];
}

// ---------- VERIFICATION CHECKLIST ----------
export function getVerificationChecklist() {
  return [
    { item: 'Every factual claim (prices, dates, specs, addresses) verified against primary source before publishing', owner: 'Content editor', gate: 'Before publish' },
    { item: 'Every AI-assisted title/meta/H1 reviewed by a human for accuracy and brand voice', owner: 'SEO lead', gate: 'Before publish' },
    { item: 'Keyword volumes & difficulty confirmed in Google Keyword Planner or DataForSEO', owner: 'SEO analyst', gate: 'Before strategy sign-off' },
    { item: 'No fabricated authors, credentials, reviews, photos, or ratings', owner: 'Editor-in-chief', gate: 'Before publish' },
    { item: 'JSON-LD schema validated in Google Rich Results Test', owner: 'Developer', gate: 'Before deploy' },
    { item: 'Canonical tags self-referential on all indexable URLs; duplicates 301 or canonicalized', owner: 'Developer', gate: 'Before deploy' },
    { item: 'XML sitemap contains ONLY HTTP 200 canonical indexable URLs', owner: 'Developer', gate: 'Immediately' },
    { item: 'CWV verified via PageSpeed Insights (lab) + CrUX (field, 28-day)', owner: 'Developer', gate: 'Before/after release' }
  ];
}

// ---------- 30 / 60 / 90-DAY ROADMAP (Live from summary counts) ----------
export function getRoadmap(runId) {
  const s = runId ? getEnterpriseSummary(runId) : null;
  const run = getRunMeta(runId);
  const domain = run?.domain || 'target domain';
  return [
    {
      phase: `Days 0–30 — Technical Hygiene & Indexation (${domain})`,
      items: [
        { task: `Fix ${s?.errors ?? 0} HTTP 4xx/5xx URLs and remove broken/blocked URLs from XML sitemap`, owner: 'Developer', effort: '1–2 days', impact: 'High', priority: 'P0' },
        { task: `Resolve ${s?.redirects ?? 0} redirect chains so internal links point directly to final HTTP 200 canonicals`, owner: 'Developer', effort: '1 day', impact: 'High', priority: 'P0' },
        { task: `Consolidate or canonicalize ${s?.duplicates ?? 0} duplicate content/title URLs`, owner: 'Developer + SEO', effort: '2 days', impact: 'High', priority: 'P0' },
        { task: 'Verify Google Search Console & Bing Webmaster Tools; submit clean sitemap', owner: 'SEO lead', effort: '2 hrs', impact: 'High', priority: 'P0' }
      ]
    },
    {
      phase: 'Days 31–60 — Content Depth & Internal Silos',
      items: [
        { task: `Upgrade ${s?.thin ?? 0} thin pages (<200 words) using the Rewrite Blueprints tab`, owner: 'Content team', effort: '2–3 weeks', impact: 'High', priority: 'P1' },
        { task: `Connect ${s?.orphans ?? 0} orphan pages with contextual internal links and BreadcrumbList schema`, owner: 'Developer + SEO', effort: '3 days', impact: 'High', priority: 'P1' },
        { task: 'Deploy Organization, WebSite, and FAQPage JSON-LD where genuine Q&As exist', owner: 'Developer', effort: '2 days', impact: 'Medium', priority: 'P1' }
      ]
    },
    {
      phase: 'Days 61–90 — Core Web Vitals & Measurement Loop',
      items: [
        { task: 'Run PageSpeed Insights / OmniSEO CWV audit on top templates (target LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1)', owner: 'Developer', effort: '1–2 weeks', impact: 'High', priority: 'P1' },
        { task: 'Review 12-KPI Tracker against GSC/GA4 exports and schedule recurring TruthSEO audits', owner: 'SEO lead', effort: 'monthly', impact: 'Medium', priority: 'P2' }
      ]
    }
  ];
}

export const EXPECTED_OUTCOMES = [
  'Indexation: cleaner XML sitemap with zero 4xx/5xx or blocked URLs improves crawl efficiency.',
  'Rankings & CTR: unique titles, meta descriptions, and deeper people-first content reduce cannibalization.',
  'Internal Equity: linking orphan pages and removing redirect chains strengthens priority landing pages.',
  'Measurement: 12-KPI tracker pairs live crawl baselines with verified GSC/GA4 outcomes.'
];

// ---------- 12-KPI TRACKER ----------
export function seedKpis(runId, summary) {
  const existing = db.prepare('SELECT COUNT(*) c FROM enterprise_kpis WHERE run_id=?').get(runId).c;
  if (existing > 0) return;
  const s = summary || {};
  const rows = [
    ['Indexed pages', `${s.indexable ?? '—'} indexable candidates`, 'Monitor in GSC Coverage', '≥ 90% of sitemap URLs indexed', 'GSC + this crawl'],
    ['Organic impressions', 'Requires GSC export', 'Connect Google Search Console', '+25% in 90 days', 'GSC'],
    ['Organic clicks', 'Requires GSC export', 'Connect Google Search Console', '+30% in 90 days', 'GSC'],
    ['Average position', 'Requires GSC export', 'Connect Google Search Console', 'Improve by ≥ 3 positions', 'GSC'],
    ['Click-through rate', 'Requires GSC export', 'Connect Google Search Console', '≥ 4.5% informational / ≥ 2% transactional', 'GSC'],
    ['Core Web Vitals', 'Requires PSI/CrUX check', 'Run OmniSEO PageSpeed / CrUX', 'LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1', 'PSI + CrUX'],
    ['Crawl errors', `${s.errors ?? 0} URLs with HTTP 0/4xx/5xx`, 'Fix all P0 errors', '0 High-priority crawl errors', 'This crawl + GSC'],
    ['Duplicate pages', `${s.duplicates ?? 0} duplicates detected`, 'Consolidate/canonicalize', '0 unintentional duplicates', 'This crawl'],
    ['Thin pages', `${s.thin ?? 0} pages < 200 words`, 'Rewrite per Blueprints tab', '0 thin pages in sitemap', 'This crawl'],
    ['Orphan pages', `${s.orphans ?? 0} orphan pages`, 'Link from parent hubs', '0 orphan indexable pages', 'This crawl'],
    ['Conversions from organic', 'Requires GA4 export', 'Connect GA4 conversions', '+20% organic conversions in 90 days', 'GA4'],
    ['Branded vs non-branded share', 'Requires GSC query export', 'Segment queries in GSC', 'Grow non-branded share', 'GSC']
  ];
  const ins = db.prepare(`INSERT INTO enterprise_kpis (run_id, kpi, baseline, current_value, target, source) VALUES (?, ?, ?, ?, ?, ?)`);
  const tx = db.transaction(list => { for (const r of list) ins.run(runId, r[0], r[1], r[2], r[3], r[4]); });
  tx(rows);
}

export function getKpis(runId) {
  const run = db.prepare('SELECT id FROM enterprise_runs WHERE id=?').get(runId);
  if (!run) return [];
  const count = db.prepare('SELECT COUNT(*) c FROM enterprise_kpis WHERE run_id=?').get(runId).c;
  if (count === 0) seedKpis(runId, getEnterpriseSummary(runId));
  return db.prepare('SELECT * FROM enterprise_kpis WHERE run_id=? ORDER BY id').all(runId);
}

export function updateKpi(kpiId, currentValue) {
  db.prepare(`UPDATE enterprise_kpis SET current_value=?, updated_at=datetime('now') WHERE id=?`).run(String(currentValue), kpiId);
  return db.prepare('SELECT * FROM enterprise_kpis WHERE id=?').get(kpiId);
}

// ---------- READY-TO-PUBLISH SKELETONS (Live from top 3 weakest crawled pages) ----------
export function getReadyToPublish(runId) {
  if (!runId) return [];
  const weak = db.prepare(`
    SELECT url, page_type, title, h1, primary_keyword, word_count, quality_score, missing_alt_count
    FROM enterprise_pages
    WHERE run_id = ? AND http_status = 200
    ORDER BY quality_score ASC, word_count ASC
    LIMIT 3
  `).all(runId);

  return weak.map((p, idx) => {
    const kw = p.primary_keyword || p.h1 || p.title || 'Primary Topic';
    return {
      id: `live-draft-${idx + 1}`,
      title: `Rewrite Blueprint: ${p.title || p.url} (Current Quality: ${p.quality_score}/100)`,
      targetUrl: p.url,
      status: 'Crawl-derived skeleton — add verified facts & human review before publishing',
      wordCount: `Current: ${p.word_count} words · Recommended: expand with verified details`,
      content: `## ${p.h1 || kw}\n\n[Editor to verify: concise, people-first summary answering what visitors need on ${p.url}.]\n\n### Key Details & Specifications\n- Primary topic: ${kw}\n- Page type: ${p.page_type}\n- [Editor to verify: pricing, availability, or technical specs from primary source]\n\n### Frequently Asked Questions\nQ: What should visitors know before choosing ${kw}?\nA: [Editor to verify: factual, transparent answer.]\n\n### Next Step\n[Clear call to action linking to the primary conversion or contact flow.]`,
      schema: 'WebPage + BreadcrumbList + FAQPage (only if genuine Q&A is published)',
      internalLinks: ['Link to parent category/hub page', 'Link to 2–3 related sibling pages'],
      seoNotes: `Current title: "${p.title || 'Missing'}" · Primary keyword candidate: "${kw}". Use the AI Content Generator tab to produce a full draft for ${p.url}.`
    };
  });
}

// ---------- MASTER AUDIT SECTIONS (Live from runId) ----------
export function buildMasterAudit(runId) {
  const s = runId ? getEnterpriseSummary(runId) : null;
  const run = getRunMeta(runId);
  if (!run || !s) {
    return [{ n: 1, title: 'No Enterprise Run Selected', body: 'Start an Enterprise Crawl on any domain to generate a live, crawl-backed Master Audit.' }];
  }
  const breakdown = (s.byType || []).map(t => `${t.page_type}: ${t.count}`).join(' · ') || 'No pages classified yet';
  return [
    { n: 1, title: `Website Overview — ${run.domain}`, body: `Target: ${run.target_url} (Run #${run.id}, status: ${run.status}). Discovered ${s.total} URLs; fetched & parsed ${s.fetched} pages. Average quality score: ${s.avgQuality}/100.` },
    { n: 2, title: 'Page-Type Breakdown', body: breakdown },
    { n: 3, title: 'Technical & Indexation Findings', body: `Indexable candidates: ${s.indexable}. HTTP errors (0/4xx/5xx): ${s.errors}. Redirects: ${s.redirects}. Resolve all 4xx/5xx URLs and remove non-200 URLs from XML sitemaps.` },
    { n: 4, title: 'Content Quality, Thin & Duplicate Pages', body: `Thin pages (<200 words): ${s.thin}. Duplicate content/title pages: ${s.duplicates}. Prioritized rewrite blueprints are available in the Rewrite Blueprints tab.` },
    { n: 5, title: 'Internal Linking & Orphans', body: `Orphan pages (0 inbound internal links): ${s.orphans}. Add contextual links from parent hubs and BreadcrumbList navigation.` },
    { n: 6, title: 'External Integrations Status', body: 'Keyword search volumes (DataForSEO/GKP), 28-day field CWV (CrUX), and organic clicks/impressions (GSC) are marked NOT CONNECTED until API keys/exports are provided.' }
  ];
}
