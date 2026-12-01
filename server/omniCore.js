/**
 * OmniSEO-style Unified Intelligence module for TruthSEO.
 * Ported/reverse-engineered feature set from universal-ai-seo-operating-system.onrender.com.
 *
 * Honesty contract (same as TruthSEO core):
 *  - LIVE / MEASURED  : fetched & computed in this process right now.
 *  - HEURISTIC        : deterministic model from crawled content. Clearly labelled.
 *  - NOT CONNECTED    : requires an API key the operator has NOT configured. Never faked.
 */
import * as cheerio from 'cheerio';
import tls from 'tls';
import net from 'net';
import { validateSafeTargetUrl } from './security.js';

const UA = 'TruthSEO-OmniBot/1.0 (+https://truthseo.local/omni)';
const DEFAULT_TIMEOUT = 15000;

/* ---------------- runtime (memory-only) provider settings ---------------- */
const runtimeSettings = {
  psiKey: '', cruxKey: '', openrouterKey: '', nvidiaKey: '', geminiKey: '',
  openaiKey: '', dataForSeoLogin: '', dataForSeoPassword: '', backlinkApiKey: ''
};
export function providerKey(name) {
  if (runtimeSettings[name]) return runtimeSettings[name];
  const envMap = {
    psiKey: ['PAGESPEED_API_KEY', 'PSI_API_KEY', 'GOOGLE_PAGESPEED_API_KEY'],
    cruxKey: ['CRUX_API_KEY', 'PAGESPEED_API_KEY', 'PSI_API_KEY'],
    openrouterKey: ['OPENROUTER_API_KEY'],
    nvidiaKey: ['NVIDIA_NIM_API_KEY', 'NVIDIA_API_KEY'],
    geminiKey: ['GEMINI_API_KEY', 'GOOGLE_GEMINI_API_KEY'],
    openaiKey: ['OPENAI_API_KEY'],
    dataForSeoLogin: ['DATAFORSEO_LOGIN'],
    dataForSeoPassword: ['DATAFORSEO_PASSWORD'],
    backlinkApiKey: ['AHREFS_API_KEY', 'BACKLINK_API_KEY']
  };
  for (const env of envMap[name] || []) { if (process.env[env]) return process.env[env]; }
  return '';
}

/* ---------------- small utilities ---------------- */
export function buildLineIndex(html) {
  const offsets = [0];
  for (let i = 0; i < html.length; i++) if (html.charCodeAt(i) === 10) offsets.push(i + 1);
  return offsets;
}
export function lineAt(offsets, index) {
  let lo = 0, hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= index) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}
export function countSyllables(word) {
  const w = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  const groups = w.match(/[aeiouy]+/g);
  let n = groups ? groups.length : 0;
  if (/e$/.test(w) && n > 1) n -= 1;
  return Math.max(1, n);
}
export function fleschReadingEase(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 0;
  const words = clean.split(' ').filter(Boolean);
  const sentences = Math.max(1, (clean.match(/[.!?]+(\s|$)/g) || []).length);
  const syllables = words.reduce((s, w) => s + countSyllables(w), 0);
  const score = 206.835 - 1.015 * (words.length / sentences) - 84.6 * (syllables / Math.max(1, words.length));
  return Math.round(Math.min(100, Math.max(0, score)));
}
const STOPWORDS = new Set('the a an and or of to in for on with at by from as is are was were be been it this that these those you your we our they their i he she his her its not no do does did has have had will would can could should about into over under more most other some such only same than too very just also new use used using'.split(' '));
export function topKeywords(text, limit = 8) {
  const tokens = String(text || '').toLowerCase().match(/[a-z][a-z0-9'-]{2,}/g) || [];
  const counts = new Map();
  for (const t of tokens) {
    if (STOPWORDS.has(t) || t.length < 4) continue;
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  const total = tokens.length || 1;
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)
    .map(([keyword, count]) => ({ keyword, count, density: Math.round((count / total) * 10000) / 100 }));
}
export function jaccard(a, b) {
  const A = new Set(a), B = new Set(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function clip(s, n = 220) { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; }

async function fetchWithTimeout(url, opts = {}, timeoutMs = DEFAULT_TIMEOUT) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      redirect: 'follow',
      ...opts,
      signal: ctrl.signal,
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml,*/*;q=0.8', ...(opts.headers || {}) }
    });
  } finally { clearTimeout(t); }
}

async function fetchTarget(rawUrl, allowPrivatePermission = false, timeoutMs = DEFAULT_TIMEOUT) {
  await validateSafeTargetUrl(rawUrl, allowPrivatePermission);
  const started = Date.now();
  const resp = await fetchWithTimeout(rawUrl, {}, timeoutMs);
  const body = await resp.text();
  const latencyMs = Date.now() - started;
  return { resp, body, status: resp.status, finalUrl: resp.url || rawUrl, headers: resp.headers, latencyMs };
}

function regexLineTags(rawHtml, re) {
  const out = [];
  const offsets = buildLineIndex(rawHtml);
  let m;
  while ((m = re.exec(rawHtml))) {
    out.push({ match: m, tag: m[0], index: m.index, line: lineAt(offsets, m.index) });
  }
  return out;
}

/* ---------------- EXPLAINABLE HEADERS → MITRE mapping ---------------- */
const SECURITY_HEADER_GUIDE = [
  { name: 'strict-transport-security', label: 'HSTS enforced', risk: 'Adversary can downgrade HTTP to plaintext and intercept sessions (Adversary-in-the-Middle, MITRE ATT&CK T1557)', mitre: 'T1557', fix: 'Strict-Transport-Security: max-age=63072000; includeSubDomains; preload' },
  { name: 'content-security-policy', label: 'CSP present', risk: 'Injected scripts run unconstrained (Drive-by Compromise / XSS, MITRE ATT&CK T1189 / T1059.007)', mitre: 'T1189', fix: "Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'" },
  { name: 'x-frame-options', label: 'Clickjacking guard', risk: 'Page can be framed for UI redress (Drive-by Compromise, MITRE ATT&CK T1189)', mitre: 'T1189', fix: 'X-Frame-Options: DENY  (or CSP frame-ancestors)' },
  { name: 'x-content-type-options', label: 'MIME sniffing guard', risk: 'Browsers may interprete uploads as executable types (MITRE ATT&CK T1204 user execution)', mitre: 'T1204', fix: 'X-Content-Type-Options: nosniff' },
  { name: 'referrer-policy', label: 'Referrer leakage guard', risk: 'Full URLs with tokens leak to third parties (MITRE ATT&CK T1592 gathered victim info)', mitre: 'T1592', fix: 'Referrer-Policy: strict-origin-when-cross-origin' },
  { name: 'permissions-policy', label: 'Permissions-Policy set', risk: 'Powerful features (camera, mic, usb) available to any embedded content (MITRE ATT&CK T1204)', mitre: 'T1204', fix: 'Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()' }
];

/* ---------------- INSPECT: unified live DOM + trust audit ---------------- */
function evaluateHead($) {
  const pick = (sel, attr) => {
    const el = $(sel).first();
    if (!el.length) return null;
    const v = attr ? el.attr(attr) : el.text();
    return v == null ? '' : String(v).trim();
  };
  const rows = [];
  const title = pick('title');
  rows.push({ element: '<title>', factor: 'Title tag', detectedValue: clip(title, 120) || 'NOT FOUND', status: title ? (title.length >= 25 && title.length <= 65 ? 'pass' : 'warn') : 'fail', guidance: 'Unique 25–65 chars, primary keyword near front (Google Search Central: Titles).' });
  const desc = pick('meta[name="description" i]', 'content');
  rows.push({ element: '<meta name="description">', factor: 'Meta description', detectedValue: clip(desc, 170) || 'NOT FOUND', status: desc ? (desc.length >= 50 && desc.length <= 170 ? 'pass' : 'warn') : 'warn', guidance: 'Compelling 50–170 chars; not auto-extracted snippet otherwise.' });
  const charset = pick('meta[charset]', 'charset') || pick('meta[http-equiv="content-type" i]', 'content');
  rows.push({ element: '<meta charset>', factor: 'Character encoding', detectedValue: charset || 'NOT FOUND', status: charset ? 'pass' : 'fail', guidance: 'UTF-8 declaration in first 1024 bytes avoids mojibake and mis-detection.' });
  const viewport = pick('meta[name="viewport" i]', 'content');
  rows.push({ element: '<meta name="viewport">', factor: 'Mobile viewport', detectedValue: viewport || 'NOT FOUND', status: viewport && /width=device-width/.test(viewport) ? 'pass' : 'fail', guidance: 'Required for mobile-first indexing parity.' });
  const canonical = pick('link[rel="canonical" i]', 'href');
  rows.push({ element: '<link rel="canonical">', factor: 'Canonical URL', detectedValue: canonical || 'NOT FOUND', status: canonical ? 'pass' : 'warn', guidance: 'Self-referencing canonical consolidates duplicate signals.' });
  const robots = pick('meta[name="robots" i]', 'content');
  rows.push({ element: '<meta name="robots">', factor: 'Index directive', detectedValue: robots || 'not set (defaults to index,follow)', status: robots ? (/noindex/i.test(robots) ? 'warn' : 'pass') : 'pass', guidance: 'noindex here removes the page from the index — verify intent.' });
  const lang = pick('html', 'lang');
  rows.push({ element: '<html lang>', factor: 'Language declaration', detectedValue: lang || 'NOT FOUND', status: lang ? 'pass' : 'warn', guidance: 'Declares document language for screen readers & hreflang consistency.' });
  const ogTitle = pick('meta[property="og:title" i]', 'content'), ogDesc = pick('meta[property="og:description" i]', 'content'), ogImage = pick('meta[property="og:image" i]', 'content');
  for (const [el, label, v] of [['og:title', 'Open Graph title', ogTitle], ['og:description', 'Open Graph description', ogDesc], ['og:image', 'Open Graph image', ogImage]]) {
    rows.push({ element: `<meta property="${el}">`, factor: label, detectedValue: clip(v, 140) || 'NOT FOUND', status: v ? 'pass' : 'warn', guidance: 'Controls social/link unfurl previews (Facebook, LinkedIn, Teams, Slack).' });
  }
  const twCard = pick('meta[name="twitter:card" i]', 'content');
  rows.push({ element: '<meta name="twitter:card">', factor: 'Twitter Card', detectedValue: twCard || 'NOT FOUND', status: twCard ? 'pass' : 'warn', guidance: 'summary_large_image renders richest unfurl.' });
  const favicon = pick('link[rel~="icon" i]', 'href');
  rows.push({ element: '<link rel="icon">', factor: 'Favicon', detectedValue: clip(favicon, 120) || 'NOT FOUND', status: favicon ? 'pass' : 'warn', guidance: 'Shown in tabs, bookmarks, and Google results.' });
  const hreflang = $('link[rel="alternate" i][hreflang]').length;
  rows.push({ element: '<link rel="alternate" hreflang>', factor: 'Hreflang alternates', detectedValue: hreflang ? `${hreflang} alternate(s) declared` : 'none declared', status: 'info', guidance: 'Required only for multi-regional/multi-language sites.' });
  const generator = pick('meta[name="generator" i]', 'content');
  rows.push({ element: '<meta name="generator">', factor: 'Generator (info)', detectedValue: generator || 'not exposed', status: 'info', guidance: 'CMS disclosure is harmless but advertises patch surface — remove if optional.' });
  return rows;
}

function evaluateEeat($, rawHtml, url, headers) {
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const htmlLower = rawHtml.toLowerCase();
  const who = [], how = [], why = [], trust = [];
  // WHO — authorship 25
  let whoScore = 0;
  const hasByline = /\b(by|author|written by|reviewed by)\s+[A-Z][a-z]+/i.test(bodyText);
  if (hasByline) { whoScore += 9; who.push('Byline detected in visible copy (+9)'); } else who.push('No visible author byline found (0/9)');
  let personSchema = false;
  $('script[type="application/ld+json"]').each((_, el) => { try { const j = JSON.parse($(el).text()); const s = JSON.stringify(j); if (/"@type"\s*:\s*"Person"/.test(s) || /"author"/.test(s)) personSchema = true; } catch {} });
  if (personSchema) { whoScore += 8; who.push('author/Person JSON-LD present (+8)'); } else who.push('No author/Person structured data (0/8)');
  const aboutLinked = $('a[href*="about" i], a[href*="team" i], a[href*="author" i]').length > 0;
  if (aboutLinked) { whoScore += 8; who.push('Link to About/Team/Author page (+8)'); } else who.push('No About/Team page link detected (0/8)');
  // HOW — methodology 25
  let howScore = 0;
  if (/(our process|how we test|methodology|we reviewed|hands-on|field data|we analyzed|our experts)/i.test(bodyText)) { howScore += 9; how.push('Methodology language present (+9)'); } else how.push('No methodology/experience language (0/9)');
  const tableCount = $('table').length;
  if (tableCount > 0) { howScore += 8; how.push(`${tableCount} data table(s) present (+8)`); } else how.push('No data tables (0/8)');
  const outboundAuth = $('a[href^="http"]').filter((_, el) => /\.(gov|edu)(\.|\/)|wikipedia\.org|schema\.org|developers\.google\.com|who\.int|nasa\.gov/i.test($(el).attr('href') || '')).length;
  if (outboundAuth > 0) { howScore += 8; how.push(`${outboundAuth} authoritative outbound reference(s) (+8)`); } else how.push('No authoritative outbound references (0/8)');
  // WHY — people-first 25
  let whyScore = 0;
  const first200 = bodyText.split(' ').slice(0, 200).join(' ');
  if (first200.length >= 120) { whyScore += 9; why.push('Substantive direct answer in first 200 words (+9)'); } else why.push('Thin/weak opening — search intent not answered early (0/9)');
  const filler = /(in today's fast-paced world|unlock the power of|delve into|tapestry|plays a pivotal role)/i.test(bodyText);
  if (!filler) { whyScore += 8; why.push('No generic AI-filler clichés detected (+8)'); } else why.push('AI-filler clichés detected — review for people-first rewrite (0/8)');
  const wordCount = bodyText.split(/\s+/).filter(Boolean).length;
  if (wordCount >= 300) { whyScore += 8; why.push(`${wordCount} words of body copy (+8)`); } else why.push(`Only ${wordCount} words of body copy (0/8)`);
  // TRUST — 25
  let trustScore = 0;
  if (/^https:/i.test(url)) { trustScore += 8; trust.push('Served over HTTPS (+8)'); } else trust.push('Not HTTPS (0/8)');
  const hasContact = /\b(tel:|contact us|call us|@[\w-]+\.\w{2,}|phone)/i.test(rawHtml);
  if (hasContact) { trustScore += 6; trust.push('Contact/phone channel present (+6)'); } else trust.push('No contact channel found (0/6)');
  const legalLinked = $('a[href*="privacy" i], a[href*="terms" i], a[href*="disclaimer" i]').length > 0;
  if (legalLinked) { trustScore += 6; trust.push('Privacy/Terms link present (+6)'); } else trust.push('No Privacy/Terms link (0/6)');
  const dateSignal = $('time[datetime], [itemprop="datePublished"], [itemprop="dateModified"]').length > 0 || /(updated|reviewed|published)\s*(on)?\s*:?\s*(january|february|march|april|may|june|july|august|september|october|november|december|\d{4})/i.test(bodyText);
  if (dateSignal) { trustScore += 5; trust.push('Visible publish/update date signal (+5)'); } else trust.push('No visible freshness date (0/5)');
  const total = whoScore + howScore + whyScore + trustScore;
  return {
    who: { score: whoScore, max: 25, evidence: who },
    how: { score: howScore, max: 25, evidence: how },
    why: { score: whyScore, max: 25, evidence: why },
    trust: { score: trustScore, max: 25, evidence: trust },
    total,
    verdict: total >= 80 ? 'Strong people-first trust profile' : total >= 55 ? 'Partial — fix flagged gaps' : 'Critical trust deficit — E-E-A-T failing'
  };
}

function evaluateHelpfulContent($, rawHtml, url) {
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const words = bodyText.split(/\s+/).filter(Boolean);
  const lower = bodyText.toLowerCase();
  const items = [
    { dimension: 'Original information, reporting or research', status: /(we (tested|measured|surveyed|analyzed)|field data|our study|case study|first-hand|we visited)/i.test(lower) ? 'pass' : 'review', evidence: 'Looks for first-hand evidence language in copy.' },
    { dimension: 'Substantial, complete description of the topic', status: words.length >= 500 ? 'pass' : words.length >= 200 ? 'review' : 'fail', evidence: `${words.length} body words detected.` },
    { dimension: 'Provides insight beyond the obvious', status: $('table').length > 0 || /(price|cost|how much|fees|₹|\$|rs\.)/i.test(lower) ? 'pass' : 'review', evidence: 'Heuristic: data tables or price/cost facts indicate depth. Human confirmation required.' },
    { dimension: 'Main content is easily distinguishable (no ads mixed in)', status: ($('ins.adsbygoogle, [id*="ad-" i], [class*="advert" i]').length === 0) ? 'pass' : 'review', evidence: 'Scanned for ad-slot class names inside content.' },
    { dimension: 'Title is accurate, not exaggerated/clickbait', status: !/(shocking|you won.?t believe|gone wrong|\d+\s*(secret|hack)s)/i.test($('title').text()) ? 'pass' : 'fail', evidence: `Title: "${clip($('title').text(), 90)}"` },
    { dimension: 'Worth bookmarking / sharing with a friend', status: words.length >= 600 && /(guide|how to|checklist|faq|questions)/i.test(rawHtml.toLowerCase()) ? 'pass' : 'review', evidence: 'Heuristic on depth + evergreen format markers.' },
    { dimension: 'Satisfies search intent without re-searching', status: /\b(faq|frequently asked|questions|what is|how to|why)\b/i.test(rawHtml.toLowerCase()) ? 'pass' : 'review', evidence: 'Heuristic: FAQ/question answering present.' },
    { dimension: 'Written for real humans, not automation-first', status: /(in today's fast-paced world|unlock the power of|delve into|tapestry)/i.test(lower) ? 'fail' : 'pass', evidence: 'Anti-AI-filler scan (see AI-Content tab for full report).' }
  ];
  const pass = items.filter(i => i.status === 'pass').length;
  return { score: Math.round((pass / items.length) * 100), max: 100, items, note: 'Heuristic self-assessment mapped to Google Search Central "Creating helpful, reliable, people-first content". Human judgement is final.' };
}

export async function inspectTarget(url, { allowPrivatePermission = false } = {}) {
  const { body: rawHtml, status, finalUrl, headers, latencyMs } = await fetchTarget(url, allowPrivatePermission);
  const ctype = String(headers.get('content-type') || '');
  if (!ctype.includes('text/html') && rawHtml.length > 0 && !/<html[\s>]/i.test(rawHtml)) {
    return { error: `Target returned non-HTML content-type "${ctype || 'unknown'}" — page inspect requires HTML.`, finalUrl, status };
  }
  const $ = cheerio.load(rawHtml);
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const wordCount = bodyText.split(/\s+/).filter(Boolean).length;
  const offsets = buildLineIndex(rawHtml);

  // --- Images with line provenance
  const images = regexLineTags(rawHtml, /<img\b[^>]*>/gi).slice(0, 80).map(({ tag, line }) => {
    const frag = cheerio.load(tag);
    const altAttr = frag('img').attr('alt');
    const src = frag('img').attr('src') || frag('img').attr('data-src') || '';
    let altStatus = 'ok';
    if (altAttr === undefined) altStatus = 'missing';
    else if (!String(altAttr).trim()) altStatus = 'empty';
    else if (/^(image|img|photo|picture|untitled|dsc\d+)[\s_-]*\d*$/i.test(String(altAttr).trim()) || String(altAttr).trim().length < 3) altStatus = 'weak';
    return { line, src: clip(src, 200), alt: altAttr === undefined ? null : clip(altAttr, 140), altStatus };
  });

  // --- Headings with line provenance
  const headings = regexLineTags(rawHtml, /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi).slice(0, 120).map(({ match, line }) => {
    const level = Number(match[1]);
    const text = clip(cheerio.load(match[2]).text().replace(/\s+/g, ' ').trim(), 160);
    return { level, line, text, length: text.length, empty: !text };
  });
  const h1Count = headings.filter(h => h.level === 1).length;
  let prevLevel = 0;
  const headingHealth = headings.map(h => {
    const issues = [];
    if (h.empty) issues.push('empty');
    if (h.length > 70) issues.push('>70 chars');
    if (prevLevel && h.level > prevLevel + 1) issues.push(`skips h${prevLevel}→h${h.level}`);
    prevLevel = h.level;
    return { ...h, issues };
  });

  // --- JSON-LD schema dump
  const schemas = regexLineTags(rawHtml, /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi).slice(0, 25).map(({ match, line }, i) => {
    const raw = match[1];
    try {
      const parsed = JSON.parse(raw);
      const flat = JSON.stringify(parsed);
      const types = [...flat.matchAll(/"@type"\s*:\s*"([^"]+)"/g)].map(m => m[1]);
      return { block: i + 1, line, valid: true, types: [...new Set(types)].join(', ') || 'unknown @type', sizeBytes: raw.length, preview: clip(raw, 240) };
    } catch (err) {
      return { block: i + 1, line, valid: false, types: 'INVALID JSON', sizeBytes: raw.length, error: String(err.message).slice(0, 120), preview: clip(raw, 240) };
    }
  });
  const microdataItems = (rawHtml.match(/itemscope/gi) || []).length;

  const readability = {
    flesch: fleschReadingEase(bodyText),
    wordCount,
    readingTimeMinutes: Math.max(1, Math.round(wordCount / 220)),
    sentenceCount: Math.max(1, (bodyText.match(/[.!?]+(\s|$)/g) || []).length),
    topKeywords: topKeywords(bodyText, 8)
  };

  // --- <head> linter + EEAT + helpful content
  const headRows = evaluateHead($);
  const passN = headRows.filter(r => r.status === 'pass').length;
  const scoreable = headRows.filter(r => r.status !== 'info').length;
  const headScore = Math.round((passN / Math.max(1, scoreable)) * 100);
  const eeat = evaluateEeat($, rawHtml, finalUrl, headers);
  const helpful = evaluateHelpfulContent($, rawHtml, finalUrl);

  // --- Tech stack detection
  const server = String(headers.get('server') || '');
  const powered = String(headers.get('x-powered-by') || '');
  const stack = [];
  const gen = $('meta[name="generator" i]').attr('content'); if (gen) stack.push(gen);
  if (/wp-content|wp-includes/i.test(rawHtml)) stack.push('WordPress');
  if (/_next\//.test(rawHtml)) stack.push('Next.js');
  if (/cdn\.shopify|shopify\.com/i.test(rawHtml)) stack.push('Shopify');
  if (/Magento|mage\/cookies|\/static\/version\d+/i.test(rawHtml)) stack.push('Magento');
  if (/id=["']__next["']/i.test(rawHtml)) stack.push('Next.js (React)');
  if (/id=["']root["'][^>]*>\s*<\/div>/i.test(rawHtml)) stack.push('React SPA shell');
  if (/data-reactroot|react-dom/i.test(rawHtml)) stack.push('React');
  if (/vue\.js|data-v-[0-9a-f]/i.test(rawHtml)) stack.push('Vue.js');
  if (server) stack.push(`Server: ${server}`);
  if (powered) stack.push(`X-Powered-By: ${powered}`);
  if (String(headers.get('cf-ray') || '')) stack.push('Cloudflare CDN');

  // --- Security headers with MITRE mapping
  const security = SECURITY_HEADER_GUIDE.map(h => {
    const v = headers.get(h.name);
    return { ...h, present: !!v, value: v ? clip(v, 160) : null };
  });
  const secScore = Math.round((security.filter(s => s.present).length / security.length) * 100);

  // --- Robots.txt AI firewall matrix
  let robotsRaw = '', aiFirewall = [];
  try {
    const origin = new URL(finalUrl).origin;
    const rr = await fetchWithTimeout(`${origin}/robots.txt`, { headers: { accept: 'text/plain,*/*' } }, 8000);
    robotsRaw = (await rr.text()).slice(0, 200000);
    const AI_BOTS = ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'anthropic-ai', 'PerplexityBot', 'Google-Extended', 'CCBot', 'Bytespider', 'Amazonbot', 'cohere-ai', 'meta-externalagent'];
    const lines = robotsRaw.split(/\r?\n/);
    const groups = [];
    let cur = { agents: [], rules: [] };
    for (const rawLine of lines) {
      const line = rawLine.replace(/#.*$/, '').trim();
      if (!line) { if (cur.agents.length) groups.push(cur); cur = { agents: [], rules: [] }; continue; }
      const idx = line.indexOf(':'); if (idx === -1) continue;
      const k = line.slice(0, idx).trim().toLowerCase(), v = line.slice(idx + 1).trim();
      if (k === 'user-agent') cur.agents.push(v.toLowerCase());
      else if (k === 'disallow') cur.rules.push({ type: 'disallow', path: v });
      else if (k === 'allow') cur.rules.push({ type: 'allow', path: v });
    }
    if (cur.agents.length) groups.push(cur);
    aiFirewall = AI_BOTS.map(bot => {
      const bl = bot.toLowerCase();
      let group = groups.find(g => g.agents.includes(bl));
      if (!group) group = groups.find(g => g.agents.includes('*'));
      if (!group) return { bot, status: 'not-specified', basis: 'No matching group in robots.txt' };
      const rootDisallow = group.rules.some(r => r.type === 'disallow' && (r.path === '/' ));
      const rootAllow = group.rules.some(r => r.type === 'allow' && (r.path === '/' || r.path === '*'));
      if (rootDisallow && !rootAllow) return { bot, status: 'blocked', basis: `Group [${group.agents.join(', ')}] disallows /` };
      return { bot, status: 'allowed', basis: `Group [${group.agents.join(', ')}] has no Disallow: /` };
    });
  } catch (err) {
    aiFirewall = [{ bot: 'ALL', status: 'unavailable', basis: `robots.txt fetch failed: ${String(err.message).slice(0, 80)}` }];
  }

  // --- XML sitemap probe
  let sitemap = { found: false, urlCount: 0, urls: [], source: null, note: '' };
  try {
    const origin = new URL(finalUrl).origin;
    let candidates = [];
    const smFromRobots = [...robotsRaw.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map(m => m[1]);
    candidates = smFromRobots.length ? smFromRobots : [`${origin}/sitemap.xml`];
    let fetched = null, src = null;
    for (const c of candidates.slice(0, 3)) {
      try {
        const r = await fetchWithTimeout(c, {}, 9000);
        const text = await r.text();
        if (r.ok && /<(urlset|sitemapindex)[\s>]/i.test(text)) { fetched = text.slice(0, 1000000); src = c; break; }
      } catch { /* try next */ }
    }
    if (fetched) {
      if (/<sitemapindex/i.test(fetched)) {
        const child = (fetched.match(/<loc>([^<]+)<\/loc>/i) || [])[1];
        if (child) {
          try {
            const r = await fetchWithTimeout(child.trim(), {}, 9000);
            const text = await r.text();
            if (r.ok && /<urlset/i.test(text)) { fetched = text.slice(0, 1000000); src = child.trim(); }
          } catch { /* keep index */ }
        }
      }
      const locs = [...fetched.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map(m => m[1].trim());
      const lastmods = [...fetched.matchAll(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/gi)].map(m => m[1].trim());
      const priorities = [...fetched.matchAll(/<priority>\s*([^<]+?)\s*<\/priority>/gi)].map(m => m[1].trim());
      sitemap = {
        found: true, source: src, urlCount: locs.length, truncated: locs.length > 40,
        urls: locs.slice(0, 40).map((loc, i) => ({ loc, lastmod: lastmods[i] || null, priority: priorities[i] || null })),
        note: /sitemapindex/.test(fetched) ? 'Sitemap index — child URLs shown from first child sitemap.' : 'Flat urlset parsed.'
      };
    } else {
      sitemap.note = 'No XML sitemap found at robots.txt declaration or /sitemap.xml.';
    }
  } catch (err) {
    sitemap.note = `Sitemap probe failed: ${String(err.message).slice(0, 100)}`;
  }

  const overall = Math.round(
    headScore * 0.22 +
    (eeat.total / 100) * 22 +
    helpful.score * 0.18 +
    secScore * 0.12 +
    (h1Count === 1 ? 10 : h1Count === 0 ? 2 : 5) +
    (schemas.some(s => s.valid) ? 6 : 0) +
    (sitemap.found ? 5 : 0) +
    (wordCount >= 200 ? 6 : wordCount >= 80 ? 3 : 0)
  );

  return {
    ok: true,
    finalUrl, status, latencyMs,
    title: clip($('title').text(), 120),
    h1Count, wordCount,
    integrity: { overall: 'MEASURED/LIVE + HEURISTIC mix', detail: 'DOM/Headers/Robots/Sitemap = live probes. E-E-A-T/helpful-content = deterministic heuristics. Backlinks/GSC = NOT CONNECTED.' },
    overallHealthScore: Math.min(100, Math.max(0, overall)),
    head: { score: headScore, rows: headRows },
    images, headings: headingHealth, schemas, microdataItems,
    serp: { title: clip($('title').text(), 120), description: clip($('meta[name="description" i]').attr('content') || '', 200), displayUrl: finalUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''), titleChars: ($('title').text() || '').trim().length, descChars: String($('meta[name="description" i]').attr('content') || '').trim().length },
    readability, eeat, helpfulContent: helpful,
    techStack: [...new Set(stack)],
    security: { score: secScore, headers: security },
    aiFirewall, robotsSample: robotsRaw.slice(0, 3000),
    sitemap
  };
}

/* ---------------- Web Scraper Studio ---------------- */
export async function scrapeTarget(url, { mode = 'markdown', selector = '', stripBoilerplate = true, allowPrivatePermission = false } = {}) {
  const { body: rawHtml, status, finalUrl, latencyMs } = await fetchTarget(url, allowPrivatePermission);
  const $ = cheerio.load(rawHtml);
  const startedClean = cheerio.load(rawHtml);
  if (stripBoilerplate) {
    startedClean('script, style, noscript, iframe, svg, nav, header, footer, [aria-hidden="true"], .cookie, #cookie, .ad, .ads, .advert').remove();
  }

  if (mode === 'markdown') {
    const lines = [];
    const walk = (el, depth = 0) => {
      startedClean(el).contents().each((_, node) => {
        if (node.type === 'text') {
          const t = node.data.replace(/\s+/g, ' ');
          if (t.trim()) lines.push(t);
          return;
        }
        if (node.type !== 'tag') return;
        const tag = node.tagName.toLowerCase();
        const $n = startedClean(node);
        if (/^h[1-6]$/.test(tag)) lines.push(`\n${'#'.repeat(Number(tag[1]))} ${$n.text().replace(/\s+/g, ' ').trim()}\n`);
        else if (tag === 'p') lines.push(`\n${$n.text().replace(/\s+/g, ' ').trim()}\n`);
        else if (tag === 'li') lines.push(`- ${$n.text().replace(/\s+/g, ' ').trim()}`);
        else if (tag === 'a') { const t = $n.text().replace(/\s+/g, ' ').trim(); const href = $n.attr('href') || ''; lines.push(href && t ? `[${t}](${href})` : t); }
        else if (tag === 'img') { lines.push(`![${$n.attr('alt') || ''}](${$n.attr('src') || $n.attr('data-src') || ''})`); }
        else if (tag === 'blockquote') lines.push(`\n> ${$n.text().replace(/\s+/g, ' ').trim()}\n`);
        else if (tag === 'pre' || tag === 'code') lines.push('\n```\n' + $n.text().trim() + '\n```\n');
        else if (tag === 'br') lines.push('');
        else walk(node, depth + 1);
      });
    };
    walk(startedClean('body'));
    const md = lines.join(' ').replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, 30000);
    return { ok: true, mode, finalUrl, status, latencyMs, bytes: Buffer.byteLength(md), output: md };
  }

  if (mode === 'metadata') {
    const meta = {};
    $('meta').each((_, el) => {
      const key = $(el).attr('name') || $(el).attr('property') || $(el).attr('http-equiv');
      const content = $(el).attr('content');
      if (key && content) meta[key] = content;
    });
    const jsonld = [];
    $('script[type="application/ld+json"]').each((_, el) => { try { jsonld.push(JSON.parse($(el).text())); } catch { jsonld.push({ _invalid: true, raw: clip($(el).text(), 300) }); } });
    return {
      ok: true, mode, finalUrl, status, latencyMs,
      output: {
        title: $('title').text().trim(),
        canonical: $('link[rel="canonical" i]').attr('href') || null,
        favicon: $('link[rel~="icon" i]').attr('href') || null,
        hreflangs: $('link[rel="alternate" i][hreflang]').map((_, el) => ({ hreflang: $(el).attr('hreflang'), href: $(el).attr('href') })).get(),
        rss: $('link[type="application/rss+xml" i]').map((_, el) => $(el).attr('href')).get(),
        meta, jsonld
      }
    };
  }

  if (mode === 'headings' || mode === 'images' || mode === 'links') {
    if (mode === 'headings') {
      const offsets = buildLineIndex(rawHtml);
      const out = regexLineTags(rawHtml, /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi).map(({ match, line }) => ({ level: Number(match[1]), line, text: clip(cheerio.load(match[2]).text().replace(/\s+/g, ' ').trim(), 200) }));
      return { ok: true, mode, finalUrl, status, count: out.length, output: out };
    }
    if (mode === 'images') {
      const out = regexLineTags(rawHtml, /<img\b[^>]*>/gi).map(({ tag, line }) => {
        const frag = cheerio.load(tag);
        return { line, src: frag('img').attr('src') || frag('img').attr('data-src') || '', alt: frag('img').attr('alt') ?? null, width: frag('img').attr('width') || null, height: frag('img').attr('height') || null, loading: frag('img').attr('loading') || null };
      });
      return { ok: true, mode, finalUrl, status, count: out.length, output: out };
    }
    const seen = new Set();
    const internal = [], external = [];
    $('a[href]').each((_, el) => {
      let href = ($(el).attr('href') || '').trim();
      if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      try { href = new URL(href, finalUrl).href; } catch { return; }
      if (seen.has(href)) return;
      seen.add(href);
      const rel = ($(el).attr('rel') || '').toLowerCase();
      const entry = { href, rel, text: clip($(el).text().replace(/\s+/g, ' ').trim(), 90) };
      try { (new URL(href).host === new URL(finalUrl).host ? internal : external).push(entry); } catch {}
    });
    return { ok: true, mode, finalUrl, status, count: internal.length + external.length, output: { internal, external, internalCount: internal.length, externalCount: external.length } };
  }

  if (mode === 'cleanHtml') {
    startedClean('script, style, noscript, iframe, svg').remove();
    return { ok: true, mode, finalUrl, status, output: startedClean('body').html()?.slice(0, 60000) || '' };
  }

  if (mode === 'selector') {
    if (!selector.trim()) return { ok: false, error: 'CSS selector required for this mode (e.g. h2, .price, [data-sku]).' };
    let matches;
    try { matches = startedClean(selector); } catch (err) { return { ok: false, error: `Invalid selector: ${String(err.message).slice(0, 120)}` }; }
    const out = matches.slice(0, 100).map((_, i) => {
      const el = matches.eq(i);
      return { tag: el.prop('tagName')?.toLowerCase(), text: clip(el.text().replace(/\s+/g, ' ').trim(), 400), html: clip(el.html() || '', 600) };
    }).get();
    return { ok: true, mode, finalUrl, status, count: out.length, output: out, note: out.length === 100 ? 'Output capped at 100 matches.' : undefined };
  }

  return { ok: false, error: `Unknown scrape mode "${mode}".` };
}

/* ---------------- Tech Radar: live TLS + headers + redirect ---------------- */
function probeTls(host, port, timeoutMs = 7000) {
  return new Promise((resolve) => {
    if (net.isIP(host) && (host.startsWith('127.') || host.startsWith('10.') || host.startsWith('192.168.'))) {
      return resolve({ ok: false, error: 'Skipped TLS probe for private literal IP (SSRF guard).' });
    }
    const socket = tls.connect({ host, port: port || 443, servername: host, timeout: timeoutMs, rejectUnauthorized: false }, () => {
      const cert = socket.getPeerCertificate() || {};
      const authorized = socket.authorized;
      const result = {
        ok: true, authorized, protocol: socket.getProtocol(), cipher: socket.getCipher()?.name || null,
        subjectCN: cert.subject?.CN || null, issuerO: cert.issuer?.O || null, issuerCN: cert.issuer?.CN || null,
        validFrom: cert.valid_from || null, validTo: cert.valid_to || null,
        daysRemaining: cert.valid_to ? Math.floor((new Date(cert.valid_to) - Date.now()) / 86400000) : null,
        sanCount: cert.subjectaltname ? cert.subjectaltname.split(',').length : 0
      };
      socket.end();
      resolve(result);
    });
    socket.on('timeout', () => { socket.destroy(); resolve({ ok: false, error: 'TLS handshake timeout' }); });
    socket.on('error', (err) => resolve({ ok: false, error: String(err.message).slice(0, 140) }));
  });
}

export async function techRadar(url, { allowPrivatePermission = false } = {}) {
  let parsed;
  try { parsed = new URL(url); } catch { return { ok: false, error: 'Invalid URL.' }; }
  const isHttps = parsed.protocol === 'https:';
  const host = parsed.hostname;
  const port = Number(parsed.port) || (isHttps ? 443 : 80);
  const tlsInfo = isHttps ? await probeTls(host, port) : { ok: false, error: 'Plain HTTP — no TLS session.' };
  let headersResp = null, latencyMs = null, fetchError = null;
  try {
    const started = Date.now();
    headersResp = await fetchWithTimeout(url, { method: 'GET' }, 10000);
    await headersResp.arrayBuffer();
    latencyMs = Date.now() - started;
  } catch (err) { fetchError = String(err.message).slice(0, 140); }
  const h = headersResp?.headers;
  const get = (k) => h?.get(k) || null;
  // HTTP→HTTPS redirect check
  let httpsRedirect = 'unknown';
  try {
    const plain = `http://${host}${parsed.port ? ':' + parsed.port : ''}/`;
    const r = await fetchWithTimeout(plain, { redirect: 'manual' }, 7000);
    const loc = r.headers.get('location') || '';
    httpsRedirect = r.status >= 300 && r.status < 400 && /^https:/i.test(loc) ? 'enforced' : 'NOT enforced';
  } catch { httpsRedirect = 'unavailable'; }
  const security = SECURITY_HEADER_GUIDE.map(g => ({ ...g, present: !!get(g.name), value: clip(get(g.name), 160) }));
  return {
    ok: true, finalUrl: url, latencyMs, fetchError,
    tls: tlsInfo,
    httpsRedirect,
    status: headersResp?.status ?? null,
    server: get('server'), contentEncoding: get('content-encoding'), cacheControl: get('cache-control'),
    contentType: get('content-type'),
    securityHeaders: security,
    securityScore: Math.round((security.filter(s => s.present).length / security.length) * 100),
    integrity: 'LIVE PROBE'
  };
}

/* ---------------- Domain & DNS intelligence (RDAP + Google DoH) ---------------- */
const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
export function normalizeDomain(input) {
  let s = String(input || '').trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '').split('/')[0].split('?')[0].split('#')[0];
  if (!HOST_RE.test(s)) throw new Error('Enter a valid public domain, e.g. yatradham.org (not an IP or localhost).');
  return s;
}
export async function domainIntel(input) {
  const domain = normalizeDomain(input);
  const out = { ok: true, domain, integrity: 'LIVE (rdap.org + dns.google)', rdap: null, dns: {}, spf: null, dmarc: null, ssl: null };
  // RDAP registration data
  try {
    const r = await fetchWithTimeout(`https://rdap.org/domain/${domain}`, { headers: { accept: 'application/rdap+json, application/json' } }, 9000);
    if (r.ok) {
      const j = await r.json();
      const events = Array.isArray(j.events) ? j.events : [];
      const reg = events.find(e => /registration/i.test(e.eventAction || ''));
      const exp = events.find(e => /expiration/i.test(e.eventAction || ''));
      const changed = events.find(e => /last changed|last update/i.test(e.eventAction || ''));
      let registrar = null;
      for (const ent of j.entities || []) {
        if ((ent.roles || []).includes('registrar')) {
          const vcard = ent.vcardArray?.[1] || [];
          const fn = vcard.find(v => v[0] === 'fn');
          registrar = fn?.[3] || ent.handle || null;
          break;
        }
      }
      const created = reg?.eventDate ? new Date(reg.eventDate) : null;
      out.rdap = {
        created: reg?.eventDate || null, expires: exp?.eventDate || null, lastChanged: changed?.eventDate || null,
        ageDays: created ? Math.floor((Date.now() - created.getTime()) / 86400000) : null,
        registrar, status: Array.isArray(j.status) ? j.status : [], dnssec: j.secureDNS?.delegationSigned ?? null
      };
    } else {
      out.rdap = { error: `RDAP returned HTTP ${r.status} for ${domain}` };
    }
  } catch (err) { out.rdap = { error: `RDAP lookup failed: ${String(err.message).slice(0, 120)}` }; }
  // DNS over HTTPS
  const doh = async (name, type) => {
    try {
      const r = await fetchWithTimeout(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: 'application/dns-json' } }, 8000);
      const j = await r.json();
      return (j.Answer || []).map(a => ({ type: a.type, data: a.data, ttl: a.TTL }));
    } catch (err) { return [{ error: String(err.message).slice(0, 80) }]; }
  };
  const [a, aaaa, mx, ns, txt, dmarc] = await Promise.all([
    doh(domain, 'A'), doh(domain, 'AAAA'), doh(domain, 'MX'), doh(domain, 'NS'), doh(domain, 'TXT'), doh(`_dmarc.${domain}`, 'TXT')
  ]);
  out.dns = { A: a, AAAA: aaaa, MX: mx, NS: ns, TXT: txt };
  const txtStrings = (txt || []).map(x => x.data || '').join(' ');
  out.spf = /v=spf1/i.test(txtStrings) ? (txtStrings.match(/"?v=spf1[^"]*"?/i) || [''])[0].replace(/"/g, '').slice(0, 300) : null;
  const dmarcStrings = (dmarc || []).map(x => x.data || '').join(' ');
  out.dmarc = /v=DMARC1/i.test(dmarcStrings) ? (dmarcStrings.match(/"?v=DMARC1[^"]*"?/i) || [''])[0].replace(/"/g, '').slice(0, 300) : null;
  out.ssl = await probeTls(domain, 443);
  return out;
}

/* ---------------- CrossRef scholarly citation verification ---------------- */
export async function verifyCitations(query) {
  const q = String(query || '').trim();
  if (q.length < 6) return { ok: false, error: 'Enter a research claim or bibliographic query (min 6 chars).' };
  try {
    const r = await fetchWithTimeout(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(q)}&rows=6&select=DOI,title,author,published,container-title,is-referenced-by-count,type`, { headers: { accept: 'application/json' } }, 10000);
    if (!r.ok) return { ok: false, error: `CrossRef returned HTTP ${r.status}.` };
    const j = await r.json();
    const items = (j.message?.items || []).map(it => ({
      title: clip((it.title || ['Untitled'])[0], 200),
      doi: it.DOI ? `https://doi.org/${it.DOI}` : null,
      year: it.published?.['date-parts']?.[0]?.[0] || null,
      container: clip((it['container-title'] || [''])[0], 120),
      citedBy: it['is-referenced-by-count'] ?? null,
      type: it.type || 'unknown',
      authors: (it.author || []).slice(0, 3).map(a => [a.given, a.family].filter(Boolean).join(' ')).join(', ') + ((it.author || []).length > 3 ? ' et al.' : '')
    }));
    return { ok: true, integrity: 'LIVE (api.crossref.org)', query: q, count: items.length, items, note: 'Citation presence ≠ endorsement. Verify each DOI before citing in content.' };
  } catch (err) {
    return { ok: false, error: `CrossRef unreachable: ${String(err.message).slice(0, 120)}` };
  }
}

/* ---------------- API endpoint discovery + RFC 8594 audit ---------------- */
const API_PROBE_PATHS = ['/openapi.json', '/swagger.json', '/.well-known/openapi.json', '/api', '/api/v1', '/api/health', '/health', '/api/healthz', '/healthz', '/api/status', '/status', '/api/ping', '/api/docs', '/graphql', '/.well-known/security.txt', '/robots.txt'];
export async function scanApiEndpoints(url, { allowPrivatePermission = false } = {}) {
  let origin;
  try {
    await validateSafeTargetUrl(url, allowPrivatePermission);
    origin = new URL(url).origin;
  } catch (err) { return { ok: false, error: err.message }; }
  const probeOne = async (p) => {
    const target = `${origin}${p}`;
    const started = Date.now();
    try {
      const r = await fetchWithTimeout(target, { method: 'GET', headers: { accept: 'application/json, text/plain, */*' } }, 6000);
      const latencyMs = Date.now() - started;
      const bodyText = await r.text();
      const sunset = r.headers.get('sunset');
      const deprecation = r.headers.get('deprecation');
      const ctype = String(r.headers.get('content-type') || '');
      let cls = 'probe-miss';
      if (r.status === 410) cls = 'deprecated';
      else if (sunset || deprecation) cls = 'deprecated';
      else if (r.status === 401 || r.status === 403) cls = 'auth-required';
      else if (r.status >= 200 && r.status < 300 && /json/i.test(ctype)) cls = 'real-api';
      else if (r.status >= 200 && r.status < 300 && /html/i.test(ctype)) cls = 'spa-fallback';
      else if (r.status >= 200 && r.status < 300) cls = 'real-api';
      else if (r.status >= 300 && r.status < 400) cls = 'redirect';
      else if (r.status === 404) cls = 'probe-miss';
      else if (r.status >= 500) cls = 'server-error';
      return { method: 'GET', path: p, url: target, status: r.status, latencyMs, contentType: ctype || '—', sunset: sunset || deprecation || null, class: cls, isSpec: /openapi|swagger/i.test(p) };
    } catch (err) {
      return { method: 'GET', path: p, url: target, status: 0, latencyMs: Date.now() - started, contentType: '—', sunset: null, class: 'unreachable', error: String(err.message).slice(0, 100) };
    }
  };
  const results = [];
  for (let i = 0; i < API_PROBE_PATHS.length; i += 6) {
    results.push(...await Promise.all(API_PROBE_PATHS.slice(i, i + 6).map(probeOne)));
  }
  const count = (c) => results.filter(r => r.class === c).length;
  return {
    ok: true, origin, integrity: 'LIVE PROBE',
    probed: results.length,
    rfc8594: { sunsetHeaderSupported: results.some(r => r.sunset), note: 'Sunset/Deprecation response headers (RFC 8594) flagged as deprecated.' },
    summary: { realApi: count('real-api'), healthy: results.filter(r => r.status >= 200 && r.status < 300).length, deprecated: count('deprecated'), authRequired: count('auth-required'), spaFallback: count('spa-fallback'), specs: results.filter(r => r.isSpec && r.class === 'real-api').length, misses: count('probe-miss'), unreachable: count('unreachable'), serverErrors: count('server-error') },
    avgLatencyMs: Math.round(results.reduce((s, r) => s + (r.latencyMs || 0), 0) / results.length),
    results
  };
}

/* ---------------- Enterprise service registry (static + opt-in live sweep) ---------------- */
export const SERVICE_REGISTRY = [
  { name: 'Google PageSpeed Insights API', category: 'Core SEO & Performance', keyRequired: 'API key', healthUrl: null, docs: 'https://developers.google.com/pagespeed/docs/insights/v5/get-started' },
  { name: 'Chrome UX Report API', category: 'Core SEO & Performance', keyRequired: 'API key', healthUrl: null, docs: 'https://developer.chrome.com/docs/crux' },
  { name: 'Google CrUX Vis', category: 'Core SEO & Performance', keyRequired: 'none (web)', healthUrl: 'https://cruxvis.withgoogle.com/', docs: 'https://cruxvis.withgoogle.com/' },
  { name: 'Google Search Console', category: 'Core SEO & Performance', keyRequired: 'OAuth 2.0', healthUrl: null, docs: 'https://developers.google.com/webmaster-tools' },
  { name: 'Google Keyword Planner', category: 'Core SEO & Performance', keyRequired: 'Google Ads account', healthUrl: null, docs: 'https://developers.google.com/google-ads/api/docs/keyword-planning' },
  { name: 'OpenPageRank', category: 'Core SEO & Performance', keyRequired: 'API key', healthUrl: null, docs: 'https://www.domcop.com/openpagerank/' },
  { name: 'DataForSEO', category: 'Core SEO & Performance', keyRequired: 'login + password', healthUrl: null, docs: 'https://docs.dataforseo.com/' },
  { name: 'Ahrefs API v3', category: 'Core SEO & Performance', keyRequired: 'Enterprise key', healthUrl: null, docs: 'https://ahrefs.com/api' },
  { name: 'Semrush API', category: 'Core SEO & Performance', keyRequired: 'API key', healthUrl: null, docs: 'https://developer.semrush.com/' },
  { name: 'CrossRef', category: 'Public Data & Knowledge', keyRequired: 'none (polite pool)', healthUrl: 'https://api.crossref.org/works?rows=1', docs: 'https://www.crossref.org/documentation/retrieve-metadata/rest-api/' },
  { name: 'RDAP (Domain Registration)', category: 'Public Data & Knowledge', keyRequired: 'none', healthUrl: 'https://rdap.org/domain/example.com', docs: 'https://www.rdap.org/' },
  { name: 'Google DNS-over-HTTPS', category: 'Public Data & Knowledge', keyRequired: 'none', healthUrl: 'https://dns.google/resolve?name=example.com&type=A', docs: 'https://developers.google.com/speed/public-dns/docs/doh' },
  { name: 'Wikidata', category: 'Public Data & Knowledge', keyRequired: 'none', healthUrl: 'https://www.wikidata.org/w/api.php?action=wbsearchentities&search=SEO&language=en&limit=1&format=json', docs: 'https://www.wikidata.org/w/api.php' },
  { name: 'HTTP Archive (BigQuery)', category: 'Public Data & Knowledge', keyRequired: 'GCP project', healthUrl: null, docs: 'https://httparchive.org/' },
  { name: 'OpenRouter (LLM gateway)', category: 'AI & LLMs', keyRequired: 'API key (free tier exists)', healthUrl: 'https://openrouter.ai/api/v1/models', docs: 'https://openrouter.ai/docs' },
  { name: 'NVIDIA NIM', category: 'AI & LLMs', keyRequired: 'API key', healthUrl: null, docs: 'https://build.nvidia.com/' },
  { name: 'OpenAI API', category: 'AI & LLMs', keyRequired: 'API key', healthUrl: 'https://api.openai.com/v1/models', docs: 'https://platform.openai.com/docs' },
  { name: 'Google Gemini API', category: 'AI & LLMs', keyRequired: 'API key (free tier)', healthUrl: null, docs: 'https://ai.google.dev/gemini-api' },
  { name: 'Anthropic API', category: 'AI & LLMs', keyRequired: 'API key', healthUrl: null, docs: 'https://docs.anthropic.com/' },
  { name: 'GitHub API', category: 'Infra & Crawling', keyRequired: 'token optional (60/h anon)', healthUrl: 'https://api.github.com/rate_limit', docs: 'https://docs.github.com/en/rest' },
  { name: 'Cloudflare API', category: 'Infra & Crawling', keyRequired: 'API token', healthUrl: null, docs: 'https://developers.cloudflare.com/api/' },
  { name: 'Stripe API', category: 'Infra & Crawling', keyRequired: 'API key', healthUrl: null, docs: 'https://stripe.com/docs/api' },
  { name: 'Mozilla Observatory', category: 'Infra & Crawling', keyRequired: 'none', healthUrl: 'https://developer.mozilla.org/en-US/observatory', docs: 'https://developer.mozilla.org/en-US/observatory' }
];

export function listServiceRegistry() {
  return { ok: true, count: SERVICE_REGISTRY.length, integrity: 'Static registry; sweep is opt-in and honest (unreachable ≠ down, key-required ≠ broken)', services: SERVICE_REGISTRY };
}

export async function sweepServices() {
  const targets = SERVICE_REGISTRY.filter(s => s.healthUrl);
  const probe = async (s) => {
    const started = Date.now();
    try {
      const r = await fetchWithTimeout(s.healthUrl, { method: 'GET' }, 6000);
      return { name: s.name, status: r.status, latencyMs: Date.now() - started, verdict: r.status >= 200 && r.status < 300 ? 'reachable' : (r.status === 401 || r.status === 403 ? 'auth-required (expected without key)' : `http ${r.status}`) };
    } catch (err) {
      return { name: s.name, status: 0, latencyMs: Date.now() - started, verdict: `unreachable from this network (${String(err.message).slice(0, 60)})` };
    }
  };
  const swept = await Promise.all(targets.map(probe));
  const map = new Map(swept.map(s => [s.name, s]));
  return {
    ok: true, integrity: 'LIVE PROBE (single vantage point — your server; results vary by network/egress rules)',
    services: SERVICE_REGISTRY.map(s => ({ ...s, sweep: map.get(s.name) || { verdict: 'not probed (no anonymous health endpoint documented)' } }))
  };
}

/* ---------------- Keyword & Question matrix (templates — no fake volumes) ---------------- */
export function buildQuestionMatrix(topic) {
  const t = String(topic || '').trim();
  if (t.length < 2) return { ok: false, error: 'Enter a topic, e.g. "Kedarnath Yatra".' };
  const cap = t.replace(/\b\w/g, c => c.toUpperCase());
  const matrix = [];
  const wh = ['Who', 'What', 'Where', 'When', 'Why', 'How', 'Which', 'Can', 'Should'];
  const frames = {
    Who: [`Who should visit ${t}?`, `Who is ${t} suitable for?`, `Who are the best ${t} organisers?`],
    What: [`What is ${t}?`, `What is the best time for ${t}?`, `What is the cost of ${t}?`, `What documents are required for ${t}?`],
    Where: [`Where does ${t} start?`, `Where to stay during ${t}?`, `Where can I book ${t}?`],
    When: [`When is the best season for ${t}?`, `When does ${t} close for the monsoon?`, `When should I register for ${t}?`],
    Why: [`Why choose ${t}?`, `Why is ${t} trending in 2026?`, `Why book ${t} online vs offline?`],
    How: [`How to book ${t} step by step?`, `How much does ${t} cost?`, `How long does ${t} take?`, `How to reach for ${t}?`],
    Which: [`Which route is best for ${t}?`, `Which package is best for ${t}?`, `Which month is ideal for ${t}?`],
    Can: [`Can senior citizens do ${t}?`, `Can I cancel ${t} after booking?`, `Can foreigners do ${t}?`],
    Should: [`Should I do ${t} by helicopter or trek?`, `Should I book ${t} in advance?`]
  };
  for (const w of wh) {
    for (const q of frames[w]) matrix.push({ type: w, question: q });
  }
  const comparisons = [
    { modifier: 'vs', query: `${t} vs ${t.split(' ').slice(-1)[0]} alternative`, kind: 'comparison' },
    { modifier: 'near', query: `${t} near me`, kind: 'local' },
    { modifier: 'for', query: `${t} for family`, kind: 'audience' },
    { modifier: 'for', query: `${t} for senior citizens`, kind: 'audience' },
    { modifier: 'best', query: `best ${t} package`, kind: 'commercial' },
    { modifier: 'price', query: `${t} price ${new Date().getFullYear()}`, kind: 'commercial' },
    { modifier: 'review', query: `${t} reviews`, kind: 'consideration' },
    { modifier: 'booking', query: `${t} online booking`, kind: 'transactional' }
  ];
  return {
    ok: true, integrity: 'HEURISTIC TEMPLATE MATRIX — questions generated deterministically. NO search volume/CPC data is attached (no keyword API connected). Connect DataForSEO/Google Keyword Planner for real volumes.',
    topic: cap, questions: matrix, comparisons,
    paaHint: 'Check each People-Also-Ask box in live Google SERPs for ground truth; do not publish counts you cannot verify.'
  };
}

/* ---------------- Cannibalization radar (heuristic, from live fetch) ---------------- */
export async function detectCannibalization(urls, { allowPrivatePermission = false } = {}) {
  const list = (Array.isArray(urls) ? urls : []).map(u => String(u).trim()).filter(Boolean).slice(0, 12);
  if (list.length < 2) return { ok: false, error: 'Provide at least 2 URLs (max 12).' };
  const tokenized = [];
  for (const u of list) {
    try {
      const { body, finalUrl, status } = await fetchTarget(u, allowPrivatePermission, 10000);
      const $ = cheerio.load(body);
      $('script,style,nav,footer,header').remove();
      const text = `${$('title').text()} ${$('h1').text()} ${$('meta[name="description" i]').attr('content') || ''} ${$('body').text()}`;
      const tokens = new Set((text.toLowerCase().match(/[a-z][a-z0-9'-]{2,}/g) || []).filter(t => !STOPWORDS.has(t) && t.length > 3));
      tokenized.push({ url: finalUrl, status, wordCount: text.split(/\s+/).filter(Boolean).length, title: clip($('title').text(), 120), tokens });
    } catch (err) {
      tokenized.push({ url: u, error: String(err.message).slice(0, 100), tokens: new Set() });
    }
  }
  const pairs = [];
  for (let i = 0; i < tokenized.length; i++) {
    for (let j = i + 1; j < tokenized.length; j++) {
      const a = tokenized[i], b = tokenized[j];
      if (a.error || b.error) continue;
      const sim = jaccard(a.tokens, b.tokens);
      if (sim >= 0.3) {
        const shared = [...a.tokens].filter(t => b.tokens.has(t)).slice(0, 12);
        const victor = a.wordCount >= b.wordCount ? a : b;
        const loser = victor === a ? b : a;
        pairs.push({ urlA: a.url, urlB: b.url, similarity: Math.round(sim * 100) / 100, sharedTerms: shared, action: `Consolidate: 301/canonicalise ${loser.url} → ${victor.url}, or differentiate titles/H1 by intent (informational vs transactional).` });
      }
    }
  }
  pairs.sort((x, y) => y.similarity - x.similarity);
  return {
    ok: true, integrity: 'HEURISTIC — token Jaccard overlap on live-fetched HTML (title+H1+meta+body). Confirm intent overlap in GSC before consolidating.',
    fetched: tokenized.map(t => ({ url: t.url, status: t.status ?? null, words: t.wordCount, title: t.title, error: t.error || null })),
    collisions: pairs
  };
}

/* ---------------- CWV Patch Studio (deterministic from real HTML) ---------------- */
export async function cwvPatchStudio(url, { allowPrivatePermission = false } = {}) {
  const { body: rawHtml, finalUrl, headers } = await fetchTarget(url, allowPrivatePermission);
  const offsets = buildLineIndex(rawHtml);
  const $ = cheerio.load(rawHtml);
  const patches = [];
  const lineOfRegex = (re) => {
    const idx = rawHtml.search(re);
    return idx >= 0 ? lineAt(offsets, idx) : null;
  };
  // LCP candidate: first <img> in document order
  const firstImg = $('img').first();
  if (firstImg.length) {
    const src = firstImg.attr('src') || firstImg.attr('data-src') || '';
    const tag = $.html(firstImg);
    const hasFP = /fetchpriority/i.test(tag);
    if (!hasFP) {
      patches.push({ id: 'LCP-IMG-FETCHPRIORITY', impact: 'High', effort: '1 line', line: lineOfRegex(/<img\b/i), problemCode: clip(tag, 300), fixedCode: tag.replace(/<img\b/i, '<img fetchpriority="high"'), instruction: 'Add fetchpriority="high" to the LCP image so the browser discovers it before CSS/JS. Pair with <link rel="preload" as="image" href="..."> in <head> for maximum effect.', source: 'Lighthouse: LCP discovery' });
    }
    if (!firstImg.attr('width') || !firstImg.attr('height')) {
      patches.push({ id: 'IMG-SIZE-ATTRS', impact: 'Medium', effort: '1–2 attrs', line: lineOfRegex(/<img\b/i), problemCode: clip(tag, 300), fixedCode: tag.replace(/<img\b/i, '<img width="1200" height="630"'), instruction: 'Explicit width/height reserves space and prevents CLS. Use the real intrinsic dimensions.', source: 'web.dev/cls' });
    }
    if (!firstImg.attr('loading') && firstImg.attr('loading') !== 'eager') {
      // LCP image should NOT be lazy-loaded; flag pattern if found elsewhere
    }
    const lazyCount = $('img[loading="lazy"]').length;
    if (lazyCount === 0 && $('img').length > 3) {
      patches.push({ id: 'IMG-LAZY-BELOWFOLD', impact: 'Medium', effort: 'bulk edit', line: null, problemCode: `<img src="…below-fold…"> ×${$('img').length}`, fixedCode: '<img src="…" loading="lazy" decoding="async">', instruction: 'Below-the-fold images should use loading="lazy" decoding="async" to free bandwidth for the LCP resource.', source: 'web.dev/lazy-loading' });
    }
  }
  // Render-blocking scripts in head
  const blockingScripts = $('head script[src]:not([async]):not([defer])');
  if (blockingScripts.length) {
    const first = blockingScripts.first();
    patches.push({ id: 'SCRIPT-ASYNC-DEFER', impact: 'High', effort: '1 attr each', line: lineOfRegex(new RegExp(escapeRe(first.attr('src') || '<script')), ), problemCode: clip($.html(first) || '', 300), fixedCode: clip(($.html(first) || '').replace(/<script\b/i, '<script defer'), 300), instruction: `${blockingScripts.length} head script(s) block first paint. Add defer (order-preserved) or async, or move to end of <body>. Verify no inline dependencies (document.write, DOMContentLoaded assumptions).`, source: 'Lighthouse: render-blocking resources' });
  }
  // Render-blocking stylesheets count
  const cssCount = $('head link[rel="stylesheet" i]').length;
  if (cssCount > 2) {
    patches.push({ id: 'CSS-CRITICAL', impact: 'Medium', effort: 'build step', line: null, problemCode: `${cssCount} render-blocking <link rel="stylesheet"> in <head>`, fixedCode: '<!-- Inline critical CSS (~14 KB) in <style>; load the rest with media="print" onload="this.media=\'all\'" -->', instruction: 'Inline critical CSS for above-the-fold; defer remaining CSS. Removes CSS from the LCP critical path.', source: 'web.dev/render-blocking' });
  }
  // Font display swap
  const gfonts = $('link[href*="fonts.googleapis.com"]').length;
  $('link[href*="fonts.googleapis.com"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    if (!/[?&]display=swap/.test(href)) {
      patches.push({ id: 'FONT-DISPLAY-SWAP', impact: 'Medium', effort: '1 URL param', line: lineOfRegex(new RegExp(escapeRe(href.slice(0, 60)))), problemCode: `<link href="${clip(href, 200)}">`, fixedCode: `<link href="${clip(href + (href.includes('?') ? '&' : '?') + 'display=swap', 220)}">`, instruction: 'Add &display=swap so text renders in fallback font while the webfont loads (eliminates invisible-text FOIT).', source: 'web.dev/font-display' });
    }
  });
  // Preconnect for third-party origins actually used
  const usedOrigins = new Set();
  $('script[src^="http"], link[href^="http"], img[src^="http"]').each((_, el) => {
    try { const o = new URL($(el).attr('src') || $(el).attr('href')).origin; if (o !== new URL(finalUrl).origin) usedOrigins.add(o); } catch {}
  });
  const preconnected = new Set($('link[rel="preconnect" i]').map((_, el) => { try { return new URL($(el).attr('href')).origin; } catch { return null; } }).get().filter(Boolean));
  for (const o of [...usedOrigins].slice(0, 4)) {
    if (!preconnected.has(o)) {
      patches.push({ id: 'PRECONNECT-ORIGIN', impact: 'Low', effort: '1 line', line: null, problemCode: `<!-- no preconnect for ${o} -->`, fixedCode: `<link rel="preconnect" href="${o}" crossorigin>`, instruction: `Establish early connection (DNS+TCP+TLS) to ${o} used by this page.`, source: 'Lighthouse: preconnect' });
    }
  }
  return { ok: true, finalUrl, integrity: 'LIVE DOM + deterministic patch generation', patchCount: patches.length, patches, labHint: 'Confirm with PSI/CrUX (Settings → PSI key) before & after. Field data beats lab guesses.' };
}

/* ---------------- Schema generators ---------------- */
export function buildFaqSchema(items) {
  const clean = (items || []).map(i => ({ q: clip(i.question || '', 300), a: clip(i.answer || '', 1200) })).filter(i => i.q && i.a).slice(0, 40);
  if (!clean.length) return { ok: false, error: 'Provide at least one {question, answer} pair.' };
  const json = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: clean.map(i => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } })) };
  return { ok: true, jsonLd: JSON.stringify(json, null, 2), embed: `<script type="application/ld+json">\n${JSON.stringify(json)}\n</script>`, note: 'FAQ rich results now limited mostly to authoritative government/health sites per Google (Aug 2023). Structured data still helps other engines/assistants.' };
}
export function buildBreadcrumbSchema(items) {
  const clean = (items || []).map(i => ({ name: clip(i.name || '', 120), url: String(i.url || '').trim() })).filter(i => i.name && /^https?:/i.test(i.url)).slice(0, 12);
  if (clean.length < 2) return { ok: false, error: 'Provide ≥2 breadcrumb items with absolute URLs.' };
  const json = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: clean.map((i, idx) => ({ '@type': 'ListItem', position: idx + 1, name: i.name, item: i.url })) };
  return { ok: true, jsonLd: JSON.stringify(json, null, 2), embed: `<script type="application/ld+json">\n${JSON.stringify(json)}\n</script>` };
}
export function buildOrganizationSchema({ name, url, logo, sameAs }) {
  const n = clip(name || '', 120), u = String(url || '').trim();
  if (!n || !/^https?:/i.test(u)) return { ok: false, error: 'name and absolute url are required.' };
  const sameAsArr = (Array.isArray(sameAs) ? sameAs : String(sameAs || '').split('\n')).map(s => s.trim()).filter(s => /^https?:/i.test(s)).slice(0, 20);
  const json = { '@context': 'https://schema.org', '@type': 'Organization', name: n, url: u, ...(logo ? { logo } : {}), ...(sameAsArr.length ? { sameAs: sameAsArr } : {}) };
  return { ok: true, jsonLd: JSON.stringify(json, null, 2), embed: `<script type="application/ld+json">\n${JSON.stringify(json)}\n</script>`, note: 'sameAs anchors entity disambiguation for Knowledge Panel & AI engines (Wikidata, LinkedIn, Crunchbase, official socials).' };
}

/* ---------------- Mermaid diagram engine (deterministic) ---------------- */
export async function buildDiagram(url, type, { allowPrivatePermission = false } = {}) {
  const t = String(type || 'architecture');
  if (t === 'crawler-state') {
    return { ok: true, type: t, mermaid: 'stateDiagram-v2\n  [*] --> Discovered\n  Discovered --> Queued: \n  Queued --> Fetching: slot assigned\n  Fetching --> Parsed: 2xx HTML\n  Fetching --> Redirected: 3xx\n  Fetching --> Failed: DNS/TLS/4xx/5xx\n  Redirected --> Queued: target queued\n  Parsed --> LinkExtract: cheerio AST\n  LinkExtract --> Queued: new in-scope URLs\n  Parsed --> [*]: maxPages/depth reached', notes: 'Generic crawl-state machine. TruthSEO uses exactly this flow in server/crawler.js.' };
  }
  if (t === 'cwv-waterfall') {
    return { ok: true, type: t, mermaid: 'gantt\n  title LCP critical path (typical)\n  dateFormat X\n  axisFormat %L ms\n  section Network\n  DNS+TCP+TLS :crit, 0, 120\n  TTFB :crit, 120, 320\n  section Resources\n  HTML parse : 80, 200\n  Render-blocking CSS :320, 480\n  LCP image fetch : 400, 900\n  section Render\n  LCP paint :milestone, 900, 0', notes: 'Template timing budget — replace numbers with your PSI/CrUX lab run.' };
  }
  if (t === 'redirect-chain') { /* hopped manually below, not via following fetch */ }
  const { body: rawHtml, finalUrl } = t === 'redirect-chain' ? { body: '', finalUrl: url } : await fetchTarget(url, allowPrivatePermission);
  if (t === 'architecture') {
    const $ = cheerio.load(rawHtml);
    const origin = new URL(finalUrl).origin;
    const internal = new Set();
    $('a[href]').each((_, el) => { try { const u = new URL($(el).attr('href'), finalUrl); if (u.origin === origin && u.pathname !== new URL(finalUrl).pathname) internal.add(u.pathname); } catch {} });
    const nodes = [...internal].slice(0, 12);
    const mermaid = ['flowchart TD', `  A["${clip(new URL(finalUrl).pathname || '/', 40).replace(/"/g, "'")} (entry)"]`];
    nodes.forEach((p, i) => mermaid.push(`  A --> B${i}["${p.replace(/"/g, "'").slice(0, 48)}"]`));
    return { ok: true, type: t, mermaid: mermaid.join('\n'), nodeCount: nodes.length + 1, notes: 'First-level internal link graph from the fetched entry page. Multi-level crawl diagrams are generated inside Enterprise → 27-Col Inventory.' };
  }
  if (t === 'redirect-chain') {
    await validateSafeTargetUrl(url, allowPrivatePermission);
    const hops = [];
    let current = url;
    for (let i = 0; i < 8; i++) {
      try {
        const r = await fetchWithTimeout(current, { redirect: 'manual' }, 8000);
        const loc = r.headers.get('location');
        hops.push({ url: current, status: r.status });
        if (r.status >= 300 && r.status < 400 && loc) current = new URL(loc, current).href; else break;
      } catch (err) { hops.push({ url: current, status: 0, error: String(err.message).slice(0, 80) }); break; }
    }
    const mermaid = ['sequenceDiagram', '  participant B as Browser/Googlebot'];
    let prev = 'B';
    hops.forEach((h, i) => {
      const label = `S${i + 1}`;
      const path = (() => { try { return new URL(h.url).pathname || '/'; } catch { return h.url.slice(0, 30); } })();
      mermaid.push(`  participant ${label} as ${path.replace(/:/g, '#58;').slice(0, 40)}`);
      mermaid.push(`  ${prev}->>${label}: GET ${path.slice(0, 60)}`);
      mermaid.push(`  ${label}-->>${prev}: ${h.status}${h.status >= 300 && h.status < 400 ? ' (redirect)' : ' (final)'}`);
      prev = label;
    });
    return { ok: true, type: t, mermaid: mermaid.join('\n'), hops, notes: hops.length >= 4 ? 'Chain ≥3 hops — consolidate to a single 301.' : 'Chain is acceptable length.' };
  }
  if (t === 'eeat') {
    const $ = cheerio.load(rawHtml);
    const entities = [];
    $('script[type="application/ld+json"]').each((_, el) => { try { const j = JSON.parse($(el).text()); const arr = Array.isArray(j) ? j : (j['@graph'] || [j]); for (const n of arr) { if (n && (n['@type'] === 'Organization' || n['@type'] === 'Person' || n['@type'] === 'LocalBusiness')) entities.push({ type: n['@type'], name: clip(n.name || n.legalName || 'Unnamed', 48), sameAs: (n.sameAs || []).slice(0, 5) }); } } catch {} });
    if (!entities.length) return { ok: true, type: t, mermaid: 'flowchart LR\n  A[No Organization/Person JSON-LD found] --> B[Add Organization + Person/author schema with sameAs]', notes: 'Zero entity schema on page — highest-leverage E-E-A-T fix.' };
    const lines = ['flowchart LR', '  A["Your Page"]'];
    entities.slice(0, 6).forEach((e, i) => { lines.push(`  A --> ${e.type[0]}${i}["${e.type}: ${e.name.replace(/"/g, "'")}"]`); e.sameAs.forEach(s => { try { lines.push(`  ${e.type[0]}${i} --> S${i}_${Math.random().toString(36).slice(2, 8)}["sameAs: ${new URL(s).hostname}"]`); } catch {} }); });
    return { ok: true, type: t, mermaid: lines.join('\n'), entities, notes: 'Entity graph from live JSON-LD sameAs links.' };
  }
  return { ok: false, error: `Unknown diagram type "${t}". Use architecture | redirect-chain | eeat | crawler-state | cwv-waterfall.` };
}

/* ---------------- AI Strategy Copilot (BYOK chain + honest fallback) ---------------- */
const COPILOT_SYSTEM = 'You are a senior technical SEO strategist. Ground every recommendation in Google Search Central documentation. NEVER invent statistics, rankings, backlink counts or traffic numbers. If a metric is not provided, state that it is unknown. Output: short verdict, then a numbered action plan, then risks. Max 350 words.';

function ruleBasedAnswer(question) {
  const q = question.toLowerCase();
  const playbook = [
    { match: /title|meta/, answer: 'Title: 25–65 chars, primary entity + differentiator near front. Meta description: 50–170 chars, one benefit + one CTA. Verify uniqueness across the site (Enterprise → 27-Col Inventory → filter duplicates). Re-audit after release.' },
    { match: /lcp|cls|inp|cwv|speed|page ?speed/, answer: 'LCP path: fetchpriority=high on hero image, preconnect critical origins, inline critical CSS, defer head scripts. CLS: explicit width/height on media, font-display:swap, reserved ad/embed slots. INP: break long tasks >50ms, defer non-essential JS. Verify with PSI lab + CrUX field (28-day p75) before/after.' },
    { match: /backlink|off.?page|disavow/, answer: 'Without a connected backlink API (Ahrefs/DataForSEO) no honest DR/backlink counts exist. Actions: (1) claim/clean unlinked brand mentions, (2) digital-PR around original yatradham datasets, (3) disavow ONLY proven-toxic domains after manual review — never auto-generated lists.' },
    { match: /content|helpful|thin|empty|e-e-a-t/, answer: 'Fix in this order: (1) zero-content and near-zero pages — consolidate or 410; (2) thin templates — merge into parent hub or add first-hand substance (prices, routes, timings, FAQs); (3) E-E-A-T — visible author, credentials, dates, citations; (4) people-first check vs Google Self-Assessment. Re-run the page audit and compare content_score.' },
    { match: /cannibal|compet/, answer: 'Run Cannibalization Radar on your top 12 money pages. For collisions ≥30% overlap: pick the canonical winner (most complete + most linked), 301 the losers, and differentiate intent (guide vs booking). For competitors, run Enterprise → Competitor Gap and fix shared-audience pages first.' },
    { match: /schema|structured|json-?ld/, answer: 'Minimum viable set: Organization (sameAs anchors) + BreadcrumbList + page-type schema (FAQPage/Product/Article/Event). Validate via Schema Studio outputs + Google Rich Results Test. Fix invalid JSON-LD FIRST — one syntax error kills the whole block.' },
    { match: /sitemap|crawl|index/, answer: 'Ensure robots.txt declares the sitemap, sitemap has <lastmod>, no 4xx/5xx/redirected URLs, no noindex leaks. Run Enterprise Sitemap Census for full coverage; export the weak-page blueprints and fix top-priority rows first.' }
  ];
  const hit = playbook.find(p => p.match.test(q));
  const body = hit ? hit.answer : 'Baseline sequence: (1) fix Critical/High truth cards from the last audit, (2) zero/thin content consolidation, (3) crawlability (robots/sitemap/canonicals), (4) on-page (title/meta/H1/schema), (5) E-E-A-T signals, (6) CWV field data, (7) earn coverage via digital PR. Re-audit after each change batch — measure, never assume.';
  return { provider: 'built-in rule-based strategist (no LLM connected)', answer: `Verdict: start from your measured audit, not generic advice.\n\n${body}\n\nRisks: any recommendation applied site-wide without a pilot batch can deindex working pages — ship in ≤20-page batches, monitor GSC coverage for 14 days.` };
}

export async function copilotAnswer(question, pageContext = '') {
  const q = String(question || '').trim();
  if (q.length < 4) return { ok: false, error: 'Ask a real question (min 4 chars).' };
  const context = pageContext ? `\n\nPage context (measured):\n${clip(pageContext, 1500)}` : '';
  const messages = [{ role: 'system', content: COPILOT_SYSTEM }, { role: 'user', content: q + context }];

  const tryOpenAICompat = async ({ url, key, model, label, provider }) => {
    if (!key) return null;
    try {
      const r = await fetchWithTimeout(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model, messages, temperature: 0.4, max_tokens: 700 }) }, 30000);
      if (!r.ok) return { provider: label, error: `${label} returned HTTP ${r.status}: ${clip(await r.text(), 160)}` };
      const j = await r.json();
      const text = j.choices?.[0]?.message?.content;
      return text ? { provider: `${label} · ${model}`, answer: text.trim() } : { provider: label, error: `${label} returned no content.` };
    } catch (err) { return { provider: label, error: `${label} unreachable: ${String(err.message).slice(0, 120)}` }; }
  };

  const orKey = providerKey('openrouterKey');
  if (orKey) {
    const res = await tryOpenAICompat({ url: 'https://openrouter.ai/api/v1/chat/completions', key: orKey, model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat', label: 'OpenRouter', provider: 'openrouter' });
    if (res?.answer) return { ok: true, ...res, integrity: 'LIVE LLM (your key)' };
  }
  const gemKey = providerKey('geminiKey');
  if (gemKey) {
    try {
      const r = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || 'gemini-2.0-flash'}:generateContent?key=${encodeURIComponent(gemKey)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: COPILOT_SYSTEM + '\n\n' + q + context }] }], generationConfig: { temperature: 0.4, maxOutputTokens: 700 } }) }, 30000);
      if (r.ok) { const j = await r.json(); const text = j.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || ''; if (text) return { ok: true, provider: 'Google Gemini · gemini-2.0-flash', answer: text.trim(), integrity: 'LIVE LLM (your key)' }; }
    } catch { /* fall through */ }
  }
  const oaiKey = providerKey('openaiKey');
  if (oaiKey) {
    const res = await tryOpenAICompat({ url: 'https://api.openai.com/v1/chat/completions', key: oaiKey, model: process.env.OPENAI_MODEL || 'gpt-4o-mini', label: 'OpenAI', provider: 'openai' });
    if (res?.answer) return { ok: true, ...res, integrity: 'LIVE LLM (your key)' };
  }
  // Keyless FreeLLMAPI tier (Pollinations) — clearly labelled, prompt leaves this server
  try {
    const r = await fetchWithTimeout('https://text.pollinations.ai/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages, model: 'openai', referrer: 'truthseo' }) }, 25000);
    if (r.ok) {
      const text = (await r.text()).trim();
      if (text && text.length > 40) return { ok: true, provider: 'FreeLLMAPI (keyless, Pollinations) — prompt was sent to a public third-party endpoint', answer: clip(text, 4000), integrity: 'LIVE keyless LLM · data leaves your server' };
    }
  } catch { /* fall through to rule-based */ }
  const rb = ruleBasedAnswer(q);
  return { ok: true, ...rb, integrity: 'HEURISTIC — no LLM reachable or configured' };
}

/* ---------------- PageSpeed Insights & CrUX (official Google APIs, key-gated) ---------------- */
export async function runPsi(url, strategy = 'mobile') {
  const key = providerKey('psiKey');
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Enter an absolute URL.' };
  if (!key) return { configured: false, ok: false, message: 'No PageSpeed API key configured. OmniSEO → Settings → paste a Google API key with PageSpeed Insights API enabled (free, 25k queries/day), or set env PAGESPEED_API_KEY. Never simulated.' };
  try {
    const r = await fetchWithTimeout(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=${strategy === 'desktop' ? 'desktop' : 'mobile'}&key=${encodeURIComponent(key)}&category=performance`, {}, 90000);
    if (!r.ok) return { ok: false, error: `PSI API HTTP ${r.status}: ${clip(await r.text(), 200)}` };
    const j = await r.json();
    const le = j.loadingExperience?.metrics || {};
    const lr = j.lighthouseResult || {};
    const audits = lr.audits || {};
    const metric = (m) => le[m] ? { percentile: le[m].percentile, category: le[m].category } : null;
    const failingAudits = Object.entries(audits)
      .filter(([, a]) => a && (a.score === 0 || (a.numericValue && a.score !== null && a.score < 0.9)) && a.title && a.id !== 'first-contentful-paint')
      .slice(0, 8)
      .map(([id, a]) => ({ id, title: a.title, displayValue: a.displayValue || null, score: a.score }));
    return {
      ok: true, configured: true, integrity: 'LIVE (Google PageSpeed Insights API v5)',
      finalUrl: j.id || url, strategy,
      field: { overallCategory: j.loadingExperience?.overall_category || null, lcp: metric('LARGEST_CONTENTFUL_PAINT_MS'), inp: metric('INTERACTION_TO_NEXT_PAINT'), cls: metric('CUMULATIVE_LAYOUT_SHIFT_SCORE'), fcp: metric('FIRST_CONTENTFUL_PAINT_MS'), ttfb: metric('EXPERIMENTAL_TIME_TO_FIRST_BYTE') },
      lab: { performanceScore: lr.categories?.performance?.score != null ? Math.round(lr.categories.performance.score * 100) : null, lcp: audits['largest-contentful-paint']?.displayValue || null, tbt: audits['total-blocking-time']?.displayValue || null, cls: audits['cumulative-layout-shift']?.displayValue || null, fcp: audits['first-contentful-paint']?.displayValue || null, speedIndex: audits['speed-index']?.displayValue || null },
      failingAudits
    };
  } catch (err) { return { ok: false, error: `PSI call failed: ${String(err.message).slice(0, 160)}` }; }
}

export async function runCrux(url, formFactor = 'PHONE') {
  const key = providerKey('cruxKey');
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Enter an absolute URL (page) — origin fallback: paste https://domain.com/' };
  if (!key) return { configured: false, ok: false, message: 'No CrUX API key configured. OmniSEO → Settings → paste a Google API key with Chrome UX Report API enabled, or set env CRUX_API_KEY / PAGESPEED_API_KEY. Never simulated.' };
  const ff = ['PHONE', 'DESKTOP', 'TABLET'].includes(String(formFactor).toUpperCase()) ? String(formFactor).toUpperCase() : 'PHONE';
  const metricNames = ['largest_contentful_paint', 'interaction_to_next_paint', 'cumulative_layout_shift', 'first_contentful_paint', 'experimental_time_to_first_byte'];
  try {
    const r = await fetchWithTimeout(`https://chromeuxreport.googleapis.com/v1/records:queryHistoryRecord?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, formFactor: ff, metrics: metricNames }) }, 30000);
    if (!r.ok) {
      const body = clip(await r.text(), 300);
      return { ok: false, error: `CrUX History API HTTP ${r.status}: ${body}`, hint: 'CrUX requires the origin/URL to have enough real-user traffic. Low-traffic sites return 404 — that is honest absence of field data, not an error to hide.' };
    }
    const j = await r.json();
    const metrics = j.record?.metrics || {};
    const periods = (j.record?.collectionPeriods || []).map(p => ({ firstDate: p.firstDate, lastDate: p.lastDate }));
    const series = {};
    for (const name of metricNames) {
      const m = metrics[name];
      series[name] = { p75s: m?.percentilesTimeseries?.p75s || [], histograms: m?.histogramTimeseries || [] };
    }
    return { ok: true, configured: true, integrity: 'LIVE (Chrome UX Report History API — 28-day rolling, weekly periods)', url, formFactor: ff, periods, metrics: series, latestPeriod: periods[periods.length - 1] || null };
  } catch (err) { return { ok: false, error: `CrUX call failed: ${String(err.message).slice(0, 160)}` }; }
}

/* ---------------- Route registration ---------------- */
export function registerOmniRoutes(app) {
  const allow = (req) => req.body?.allowPrivatePermission === true;

  app.post('/api/omni/inspect', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      if (!/^https?:\/\//i.test(url)) return res.status(400).json({ ok: false, error: 'Provide an absolute http(s) URL.' });
      res.json(await inspectTarget(url, { allowPrivatePermission: allow(req) }));
    } catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/scrape', async (req, res) => {
    try {
      const { url, mode = 'markdown', selector = '', stripBoilerplate = true } = req.body || {};
      if (!/^https?:\/\//i.test(String(url || ''))) return res.status(400).json({ ok: false, error: 'Provide an absolute http(s) URL.' });
      res.json(await scrapeTarget(String(url).trim(), { mode, selector, stripBoilerplate, allowPrivatePermission: allow(req) }));
    } catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/tech', async (req, res) => {
    try { res.json(await techRadar(String(req.body?.url || '').trim(), { allowPrivatePermission: allow(req) })); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/domain', async (req, res) => {
    try { res.json(await domainIntel(String(req.body?.domain || ''))); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/citations', async (req, res) => {
    try { res.json(await verifyCitations(String(req.body?.query || ''))); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/api-scan', async (req, res) => {
    try { res.json(await scanApiEndpoints(String(req.body?.url || '').trim(), { allowPrivatePermission: allow(req) })); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.get('/api/omni/services', (req, res) => res.json(listServiceRegistry()));
  app.post('/api/omni/services/sweep', async (req, res) => {
    try { res.json(await sweepServices()); } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/questions', (req, res) => res.json(buildQuestionMatrix(String(req.body?.topic || ''))));
  app.post('/api/omni/cannibalization', async (req, res) => {
    try { res.json(await detectCannibalization(req.body?.urls || [], { allowPrivatePermission: allow(req) })); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/cwv-patches', async (req, res) => {
    try { res.json(await cwvPatchStudio(String(req.body?.url || '').trim(), { allowPrivatePermission: allow(req) })); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/schema/faq', (req, res) => res.json(buildFaqSchema(req.body?.items || [])));
  app.post('/api/omni/schema/breadcrumb', (req, res) => res.json(buildBreadcrumbSchema(req.body?.items || [])));
  app.post('/api/omni/schema/organization', (req, res) => res.json(buildOrganizationSchema(req.body || {})));
  app.post('/api/omni/diagram', async (req, res) => {
    try { res.json(await buildDiagram(String(req.body?.url || '').trim(), String(req.body?.type || 'architecture'), { allowPrivatePermission: allow(req) })); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/copilot', async (req, res) => {
    try { res.json(await copilotAnswer(String(req.body?.question || ''), String(req.body?.pageContext || ''))); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/psi', async (req, res) => {
    try { res.json(await runPsi(String(req.body?.url || '').trim(), String(req.body?.strategy || 'mobile'))); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  app.post('/api/omni/crux', async (req, res) => {
    try { res.json(await runCrux(String(req.body?.url || '').trim(), String(req.body?.formFactor || 'PHONE'))); }
    catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });
  // Memory-only provider settings — NEVER persisted, NEVER returned as values
  app.get('/api/omni/settings', (req, res) => {
    res.json({
      ok: true, storage: 'memory-only (lost on restart; never written to disk, never returned in GET)',
      providers: Object.fromEntries(Object.entries(runtimeSettings).map(([k, v]) => [k, !!v])),
      envDetected: {
        psi: !!(process.env.PAGESPEED_API_KEY || process.env.PSI_API_KEY || process.env.GOOGLE_PAGESPEED_API_KEY),
        crux: !!(process.env.CRUX_API_KEY || process.env.PAGESPEED_API_KEY || process.env.PSI_API_KEY),
        openrouter: !!process.env.OPENROUTER_API_KEY,
        gemini: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY),
        openai: !!process.env.OPENAI_API_KEY,
        nvidia: !!(process.env.NVIDIA_NIM_API_KEY || process.env.NVIDIA_API_KEY),
        dataForSeo: !!(process.env.DATAFORSEO_LOGIN && process.env.DATAFORSEO_PASSWORD),
        backlink: !!(process.env.AHREFS_API_KEY || process.env.BACKLINK_API_KEY)
      }
    });
  });
  app.post('/api/omni/settings', (req, res) => {
    const b = req.body || {};
    let applied = 0;
    if (Array.isArray(b.clearKeys)) {
      for (const k of b.clearKeys) {
        if (k in runtimeSettings) runtimeSettings[k] = '';
      }
    }
    for (const k of Object.keys(runtimeSettings)) {
      if (typeof b[k] === 'string' && b[k].trim()) { runtimeSettings[k] = b[k].trim(); applied++; }
    }
    logOmni(req, 'OMNI_SETTINGS_UPDATE', `${applied} provider key(s) updated (memory-only)`);
    res.json({ ok: true, applied, providers: Object.fromEntries(Object.entries(runtimeSettings).map(([k, v]) => [k, !!v])) });
  });
  app.delete('/api/omni/settings/:key', (req, res) => {
    const key = String(req.params.key || '');
    if (!(key in runtimeSettings)) return res.status(400).json({ ok: false, error: 'Unknown provider key' });
    runtimeSettings[key] = '';
    logOmni(req, 'OMNI_SETTINGS_CLEAR_KEY', `Cleared provider key: ${key}`);
    res.json({ ok: true, clearedKey: key, providers: Object.fromEntries(Object.entries(runtimeSettings).map(([k, v]) => [k, !!v])) });
  });
  app.delete('/api/omni/settings', (req, res) => {
    for (const k of Object.keys(runtimeSettings)) runtimeSettings[k] = '';
    logOmni(req, 'OMNI_SETTINGS_CLEAR', 'all provider keys cleared');
    res.json({ ok: true, cleared: true });
  });
}
function logOmni(req, action, detail) {
  try {
    // Lazy import cycle-safe logging via db (same pattern as index.js)
    import('./db.js').then(({ db }) => { try { db.prepare('INSERT INTO security_logs (user_id, action, ip_address, detail) VALUES (?, ?, ?, ?)').run(req.user?.id || null, action, req?.ip || '127.0.0.1', detail); } catch {} });
  } catch { /* non-blocking */ }
}
