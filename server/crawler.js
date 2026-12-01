import * as cheerio from 'cheerio';
import crypto from 'crypto';
import { parseRobotsTxt, isAllowedByRobots, validateSafeTargetUrl } from './security.js';
import { runBrowserTelemetryOnPages } from './browserAuditor.js';

function sanitizeBrokenJsonLdSnippet(fullRawJson, errorPos) {
  // Walk the entire JSON string tracking string-literal state so unescaped \r, \n, \t inside strings are safely cleaned!
  let inString = false;
  let escaped = false;
  let cleaned = '';
  for (let i = 0; i < fullRawJson.length; i++) {
    const ch = fullRawJson[i];
    if (inString) {
      if (escaped) {
        escaped = false;
        cleaned += ch;
      } else if (ch === '\\') {
        escaped = true;
        cleaned += ch;
      } else if (ch === '"') {
        inString = false;
        cleaned += ch;
      } else if (ch === '\n' || ch === '\r' || ch === '\t') {
        cleaned += ' ';
      } else {
        cleaned += ch;
      }
    } else {
      if (ch === '"') inString = true;
      cleaned += ch;
    }
  }
  cleaned = cleaned.replace(/\s+"\s*,/g, '",');
  // Snap excerpt window cleanly to surrounding lines around errorPos
  const lineStart = Math.max(0, fullRawJson.lastIndexOf('\n', Math.max(0, errorPos - 80)) + 1);
  let lineEnd = fullRawJson.indexOf('\n', Math.min(fullRawJson.length - 1, errorPos + 80));
  if (lineEnd === -1) lineEnd = Math.min(fullRawJson.length, errorPos + 140);

  const cleanLineStart = Math.max(0, cleaned.lastIndexOf('\n', Math.max(0, errorPos - 80)) + 1);
  let cleanLineEnd = cleaned.indexOf('\n', Math.min(cleaned.length - 1, errorPos + 80));
  if (cleanLineEnd === -1) cleanLineEnd = Math.min(cleaned.length, errorPos + 140);

  return {
    problemExcerpt: fullRawJson.slice(lineStart, lineEnd).replace(/^\s+/gm, '  ').trim(),
    repairedExcerpt: cleaned.slice(cleanLineStart, cleanLineEnd).replace(/^\s+/gm, '  ').trim()
  };
}

function classifyFetchError(err) {
  const msg = String(err?.cause?.code || err?.code || err?.message || '').toUpperCase();
  if (err?.name === 'AbortError' || msg.includes('TIMEOUT') || msg.includes('ABORT')) {
    return 'TIMEOUT_ERROR';
  }
  if (msg.includes('ENOTFOUND') || msg.includes('EAI_AGAIN')) {
    return 'DNS_FAILURE';
  }
  if (msg.includes('CERT') || msg.includes('SSL') || msg.includes('TLS') || msg.includes('DEPTH_ZERO_SELF_SIGNED')) {
    return 'SSL_ERROR';
  }
  if (msg.includes('ECONNREFUSED') || msg.includes('ECONNRESET')) {
    return 'CONNECTION_REFUSED';
  }
  return 'NETWORK_ERROR';
}

function findLineAndSnippet(html, searchStr) {
  if (!html || !searchStr) return { line: 1, snippet: searchStr || '' };
  const idx = html.indexOf(searchStr);
  if (idx === -1) return { line: 1, snippet: searchStr };
  const line = html.slice(0, idx).split('\n').length;
  const lines = html.split('\n');
  return { line, snippet: (lines[line - 1] || searchStr).trim() };
}

/**
 * Fetches a URL following redirects manually so we capture the exact redirect chain and detect redirect loops.
 */
export async function fetchWithRedirectTrace(startUrl, timeoutMs = 8000, maxRedirects = 6) {
  const chain = [];
  let currentUrl = startUrl;
  const seen = new Set();
  const t0 = Date.now();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (seen.has(currentUrl)) {
      return {
        finalUrl: currentUrl,
        status: 0,
        errorType: 'REDIRECT_LOOP',
        redirectChain: chain,
        responseTimeMs: Date.now() - t0,
        headers: {},
        body: ''
      };
    }
    seen.add(currentUrl);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resp = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'TruthSEOBot/1.0 (+https://truthseo.local/bot; respectful-audit)',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        }
      });
      clearTimeout(timer);

      const status = resp.status;
      const location = resp.headers.get('location');

      if (status >= 300 && status < 400 && location) {
        const nextUrl = new URL(location, currentUrl).toString();
        chain.push({ from: currentUrl, to: nextUrl, status });
        currentUrl = nextUrl;
        continue;
      }

      const headers = {};
      resp.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });

      const contentType = headers['content-type'] || '';
      let body = '';
      if (contentType.includes('text/') || contentType.includes('xml') || contentType.includes('json') || status >= 400) {
        body = await resp.text();
      } else {
        // Consume minimal bytes for binary image/font check
        const buf = await resp.arrayBuffer();
        body = `[Binary ${buf.byteLength} bytes]`;
      }

      let errorType = null;
      if (status === 404) errorType = 'HTTP_404';
      else if (status === 500) errorType = 'HTTP_500';
      else if (status === 502) errorType = 'HTTP_502_BAD_GATEWAY';
      else if (status === 503) errorType = 'HTTP_503_UNAVAILABLE';
      else if (status === 401 || status === 403) errorType = 'AUTH_OR_FORBIDDEN';
      else if (status >= 400) errorType = `HTTP_${status}`;

      return {
        finalUrl: currentUrl,
        status,
        errorType,
        redirectChain: chain,
        responseTimeMs: Date.now() - t0,
        headers,
        body
      };
    } catch (err) {
      clearTimeout(timer);
      return {
        finalUrl: currentUrl,
        status: 0,
        errorType: classifyFetchError(err),
        errorMessage: err?.cause?.message || err?.message || 'Network request failed',
        redirectChain: chain,
        responseTimeMs: Date.now() - t0,
        headers: {},
        body: ''
      };
    }
  }

  return {
    finalUrl: currentUrl,
    status: 0,
    errorType: 'REDIRECT_CHAIN_TOO_LONG',
    redirectChain: chain,
    responseTimeMs: Date.now() - t0,
    headers: {},
    body: ''
  };
}

function sameScope(candidateUrl, rootParsed, allowSubdomains, scopePrefix = '') {
  try {
    const u = new URL(candidateUrl);
    if (!['http:', 'https:'].includes(u.protocol)) return false;
    if (scopePrefix && !u.pathname.startsWith(scopePrefix)) return false;
    const h = u.hostname.toLowerCase();
    const r = rootParsed.hostname.toLowerCase();
    if (h === r && u.port === rootParsed.port) return true;
    if (allowSubdomains && h.endsWith(`.${r}`)) return true;
    return false;
  } catch {
    return false;
  }
}

function normalizeCrawlUrl(raw) {
  try {
    const u = new URL(raw);
    u.hash = '';
    return u.toString();
  } catch {
    return raw;
  }
}

export async function crawlWebsite({
  targetUrl,
  maxPages = 20,
  maxDepth = 3,
  allowSubdomains = false,
  checkExternalLinks = true,
  allowPrivatePermission = false,
  useHeadlessBrowser = true
}) {
  const safety = await validateSafeTargetUrl(targetUrl, allowPrivatePermission);
  let normalizedRoot = normalizeCrawlUrl(targetUrl);
  // Normalize localhost:5173/demo-target -> 127.0.0.1:<active-port>/demo-target so backend crawls directly
  if (safety.isBuiltInDemo) {
    const u = new URL(normalizedRoot);
    u.hostname = '127.0.0.1';
    if (!u.port || u.port === '5173') {
      u.port = process.env.TRUTHSEO_ACTIVE_PORT || process.env.PORT || '4000';
    }
    normalizedRoot = u.toString();
  }

  const rootParsed = new URL(normalizedRoot);
  const scopePrefix = safety.isBuiltInDemo ? '/demo-target' : '';
  const unverifiedChecks = [];

  // 1. Fetch robots.txt
  const robotsUrl = safety.isBuiltInDemo
    ? `${rootParsed.origin}/demo-target/robots.txt`
    : `${rootParsed.origin}/robots.txt`;

  const robotsResp = await fetchWithRedirectTrace(robotsUrl, 5000);
  const robotsFound = robotsResp.status >= 200 && robotsResp.status < 300 && !robotsResp.body.includes('<html');
  const robotsRaw = robotsFound ? robotsResp.body : '';
  const robotsRules = parseRobotsTxt(robotsRaw);

  // 2. Fetch XML Sitemap
  const defaultSitemapUrl = safety.isBuiltInDemo
    ? `${rootParsed.origin}/demo-target/sitemap.xml`
    : `${rootParsed.origin}/sitemap.xml`;
  const sitemapCandidate = robotsRules.sitemaps[0] || defaultSitemapUrl;
  const sitemapResp = await fetchWithRedirectTrace(sitemapCandidate, 5000);
  const sitemapFound = sitemapResp.status === 200 && (sitemapResp.body.includes('<urlset') || sitemapResp.body.includes('<sitemapindex'));
  const sitemapUrls = [];
  if (sitemapFound) {
    const $xml = cheerio.load(sitemapResp.body, { xmlMode: true });
    $xml('loc').each((_, el) => {
      const loc = $xml(el).text().trim();
      if (loc) sitemapUrls.push(normalizeCrawlUrl(loc));
    });
  }

  // 2b. Probe /llms.txt for AI Search & LLM Crawler Readiness
  const llmsUrl = safety.isBuiltInDemo
    ? `${rootParsed.origin}/demo-target/llms.txt`
    : `${rootParsed.origin}/llms.txt`;
  const llmsResp = await fetchWithRedirectTrace(llmsUrl, 3000);
  const llmsTxtFound = llmsResp.status >= 200 && llmsResp.status < 300 && !llmsResp.body.includes('<html') && llmsResp.body.trim().length > 20;
  const llmsTxtChecked = true;

  // Queue BFS
  const queue = [{ url: normalizedRoot, depth: 0, fromSitemapOnly: false }];
  const visited = new Set();
  const inboundInternalLinks = new Map(); // targetUrl -> count of internal pages linking to it
  const pages = [];
  const allLinks = [];
  let blockedByRobotsCount = 0;

  const delayMs = Math.max(80, (robotsRules.crawlDelay || 0) * 1000);

  while (queue.length > 0 && pages.length < maxPages) {
    const item = queue.shift();
    const url = normalizeCrawlUrl(item.url);
    if (visited.has(url)) continue;
    visited.add(url);

    const parsedCurrent = new URL(url);
    if (!isAllowedByRobots(parsedCurrent.pathname, robotsRules)) {
      blockedByRobotsCount++;
      unverifiedChecks.push({
        area: `Crawl of ${url}`,
        status: 'Not verified — reason: Blocked by robots.txt Disallow directive.'
      });
      continue;
    }

    if (pages.length > 0 && delayMs > 0) {
      await new Promise((r) => setTimeout(r, Math.min(delayMs, 350)));
    }

    const res = await fetchWithRedirectTrace(url, 8000);

    if (res.status === 401 || res.status === 403) {
      unverifiedChecks.push({
        area: `Protected URL ${url}`,
        status: `Not verified — reason: Login/WAF protection returned HTTP ${res.status}.`
      });
    }

    const isHtml = (res.headers['content-type'] || '').includes('text/html') || res.body.trim().startsWith('<!DOCTYPE') || res.body.trim().startsWith('<html');
    const html = isHtml ? res.body : '';
    const $ = isHtml ? cheerio.load(html) : null;

    let title = '';
    let metaDescription = '';
    let canonicalUrl = '';
    let robotsDirective = res.headers['x-robots-tag'] || '';
    let lang = '';
    let viewport = '';
    const headings = [];
    const h1Texts = [];
    const schemaTypes = [];
    const invalidJsonLdBlocks = [];
    const hreflangs = [];
    const ogTags = {};
    const twitterTags = {};
    const pageImages = [];
    const pageForms = [];
    let hasSkipLink = false;
    let hasFavicon = false;
    let hasBreadcrumbs = false;
    let wordCount = 0;
    let bodyText = '';
    let spaShellSuspected = false;

    if ($) {
      title = $('title').first().text().trim();
      metaDescription = $('meta[name="description"]').attr('content')?.trim() || '';
      canonicalUrl = $('link[rel="canonical"]').attr('href')?.trim() || '';
      const metaRobots = $('meta[name="robots"]').attr('content')?.trim() || '';
      if (metaRobots) robotsDirective = robotsDirective ? `${robotsDirective}, ${metaRobots}` : metaRobots;
      lang = $('html').attr('lang')?.trim() || '';
      viewport = $('meta[name="viewport"]').attr('content')?.trim() || '';
      hasFavicon = $('link[rel*="icon"]').length > 0;
      hasBreadcrumbs = $('[aria-label*="breadcrumb" i], .breadcrumb, .breadcrumbs').length > 0;

      $('h1, h2, h3, h4, h5, h6').each((_, el) => {
        const tag = el.tagName.toLowerCase();
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        // Skip completely empty placeholder headings (e.g. hidden modal/offcanvas empty <h5></h5>) from hierarchy checks
        if (!text && ($(el).attr('aria-hidden') === 'true' || $(el).children().length === 0)) return;
        headings.push({ tag, text: text || `[${tag.toUpperCase()} element]` });
        if (tag === 'h1') h1Texts.push(text);
      });

      $('script[type="application/ld+json"]').each((blockIdx, el) => {
        const rawJson = $(el).html() || '';
        if (!rawJson.trim()) return;
        try {
          const parsedJson = JSON.parse(rawJson);
          const items = Array.isArray(parsedJson) ? parsedJson : (parsedJson['@graph'] || [parsedJson]);
          for (const obj of items) {
            if (obj && obj['@type']) {
              const types = Array.isArray(obj['@type']) ? obj['@type'] : [obj['@type']];
              schemaTypes.push(...types);
              if (types.includes('BreadcrumbList')) hasBreadcrumbs = true;
            }
          }
        } catch (err) {
          schemaTypes.push('INVALID_JSON_LD');
          const posMatch = String(err.message || '').match(/position\s+(\d+)/i);
          const pos = posMatch ? Number(posMatch[1]) : 0;
          const { problemExcerpt, repairedExcerpt } = sanitizeBrokenJsonLdSnippet(rawJson, pos);
          const loc = findLineAndSnippet(html, problemExcerpt.slice(0, 35));
          invalidJsonLdBlocks.push({
            blockIndex: blockIdx + 1,
            errorMessage: err.message,
            line: loc.line,
            problemExcerpt,
            repairedExcerpt
          });
        }
      });

      $('link[rel="alternate"][hreflang]').each((_, el) => {
        hreflangs.push({
          lang: $(el).attr('hreflang'),
          href: $(el).attr('href')
        });
      });

      $('meta[property^="og:"]').each((_, el) => {
        ogTags[$(el).attr('property')] = $(el).attr('content') || '';
      });
      $('meta[name^="twitter:"]').each((_, el) => {
        twitterTags[$(el).attr('name')] = $(el).attr('content') || '';
      });

      // Extract clean text
      const $clone = cheerio.load(html);
      $clone('script, style, noscript').remove();
      bodyText = $clone('body').text().replace(/\s+/g, ' ').trim();
      wordCount = bodyText ? bodyText.split(/\s+/).filter(Boolean).length : 0;

      if (wordCount < 15 && ($('#root, #app, #__next').length > 0) && $('script[src]').length >= 2) {
        spaShellSuspected = true;
        unverifiedChecks.push({
          area: `Client-Rendered SPA Content on ${url}`,
          status: 'Not verified — reason: Page appears to be a JavaScript SPA shell (<div id="root"> / #__next) with minimal static HTML text; full rendered DOM requires headless browser execution.'
        });
      }

      // Skip link check
      $('a[href^="#"]').each((_, el) => {
        const txt = $(el).text().toLowerCase();
        if (txt.includes('skip')) hasSkipLink = true;
      });

      // Forms check for accessibility & privacy
      $('form').each((_, el) => {
        const inputsWithoutLabel = [];
        $(el).find('input, select, textarea').each((__, inp) => {
          const inpType = ($(inp).attr('type') || '').toLowerCase();
          // Skip hidden, submit, reset, image, and button inputs (buttons with value="..." already have accessible names)
          if (['hidden', 'submit', 'reset', 'button', 'image'].includes(inpType)) return;
          // Skip anti-bot honeypot fields or CSS display:none fields
          const inpName = $(inp).attr('name') || '';
          const inpId = $(inp).attr('id') || '';
          const inlineStyle = ($(inp).attr('style') || '').toLowerCase();
          const parentStyle = ($(inp).parent().attr('style') || '').toLowerCase();
          if (/^(hideit|honeypot|hp_|website_url_confirm|bot_field)/i.test(inpName) || /^(hideit|honeypot)/i.test(inpId)) return;
          if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(inlineStyle) || /display\s*:\s*none/i.test(parentStyle)) return;
          if ($(inp).attr('aria-hidden') === 'true' || $(inp).hasClass('d-none') || $(inp).hasClass('hidden')) return;

          const ariaLabel = $(inp).attr('aria-label') || $(inp).attr('aria-labelledby') || $(inp).attr('title');
          const wrappedInLabel = $(inp).closest('label').length > 0;
          const explicitLabel = inpId ? $(`label[for="${inpId}"]`).length > 0 : false;
          if (!ariaLabel && !wrappedInLabel && !explicitLabel) {
            const rawTag = $.html(inp);
            const loc = findLineAndSnippet(html, rawTag);
            const placeholder = ($(inp).attr('placeholder') || '').trim();
            inputsWithoutLabel.push({
              name: inpName || inpId || inpType || 'field',
              existingId: inpId || '',
              placeholder,
              tagName: inp.tagName?.toLowerCase() || 'input',
              rawHtml: rawTag,
              line: loc.line
            });
          }
        });
        pageForms.push({
          action: $(el).attr('action') || '',
          inputsWithoutLabel
        });
      });

      // Images check
      $('img').each((_, el) => {
        const srcAttr = $(el).attr('src') || '';
        const alt = $(el).attr('alt');
        const ariaHidden = ($(el).attr('aria-hidden') || '').toLowerCase() === 'true' || ($(el).attr('role') || '').toLowerCase() === 'presentation';
        const loading = $(el).attr('loading') || '';
        const width = $(el).attr('width') || '';
        const height = $(el).attr('height') || '';
        const rawTag = $.html(el);
        const loc = findLineAndSnippet(html, rawTag);
        let resolvedSrc = '';
        try { resolvedSrc = srcAttr ? new URL(srcAttr, res.finalUrl || url).toString() : ''; } catch { resolvedSrc = srcAttr; }

        // WCAG 1.1.1 intelligence: if alt="" (explicit empty string) sits inside an <a> or <button> that ALREADY has visible text or aria-label,
        // it is a properly marked decorative icon — NOT a missing alt error!
        const parentControl = $(el).closest('a, button');
        let isValidDecorative = ariaHidden;
        if (!isValidDecorative && typeof alt === 'string' && alt.trim() === '') {
          if (parentControl.length > 0) {
            const parentText = parentControl.text().replace(/\s+/g, ' ').trim();
            const parentAria = (parentControl.attr('aria-label') || '').trim();
            if (parentText.length > 0 || parentAria.length > 0) {
              isValidDecorative = true;
            }
          } else {
            const numW = Number(width) || 0;
            const numH = Number(height) || 0;
            const siblingOrParentText = $(el).parent().text().replace(/\s+/g, ' ').trim();
            if (/icon|arrow|chevron|divider|spacer|bg|decor|badge|star/i.test(srcAttr)) {
              isValidDecorative = true;
            } else if (numW > 0 && numW <= 48 && numH > 0 && numH <= 48 && siblingOrParentText.length > 0) {
              // Small <=48x48px UI/stat icon with explicit alt="" next to visible stat/feature text is WCAG-valid decorative
              isValidDecorative = true;
            }
          }
        }

        pageImages.push({
          src: resolvedSrc,
          rawSrc: srcAttr,
          hasAlt: isValidDecorative || (typeof alt === 'string' && alt.trim().length > 0),
          altAttributePresent: typeof alt === 'string',
          isValidDecorative,
          altText: alt || '',
          loading,
          hasDimensions: Boolean(width && height),
          rawHtml: rawTag,
          line: loc.line
        });

        if (resolvedSrc && (resolvedSrc.startsWith('http://') || resolvedSrc.startsWith('https://'))) {
          allLinks.push({
            sourceUrl: url,
            targetUrl: resolvedSrc,
            anchorText: alt || '[Image Asset]',
            isInternal: sameScope(resolvedSrc, rootParsed, allowSubdomains, scopePrefix) ? 1 : 0,
            resourceType: 'image',
            line: loc.line,
            rawHtml: rawTag
          });
        }
      });

      // CSS & JS asset references
      $('script[src], link[rel="stylesheet"][href]').each((_, el) => {
        const rawRef = $(el).attr('src') || $(el).attr('href') || '';
        if (!rawRef) return;
        const rawTag = $.html(el);
        const loc = findLineAndSnippet(html, rawTag);
        try {
          const resolved = new URL(rawRef, res.finalUrl || url).toString();
          if (resolved.startsWith('http://') || resolved.startsWith('https://')) {
            allLinks.push({
              sourceUrl: url,
              targetUrl: resolved,
              anchorText: `[${el.tagName.toUpperCase()} Resource]`,
              isInternal: sameScope(resolved, rootParsed, allowSubdomains, scopePrefix) ? 1 : 0,
              resourceType: el.tagName.toLowerCase() === 'script' ? 'script' : 'stylesheet',
              line: loc.line,
              rawHtml: rawTag
            });
          }
        } catch {
          // ignore malformed data URI
        }
      });

      // Anchor links
      $('a[href]').each((_, el) => {
        const href = $(el).attr('href')?.trim() || '';
        if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
          return;
        }
        const anchorText = $(el).text().replace(/\s+/g, ' ').trim();
        const rawTag = $.html(el);
        const loc = findLineAndSnippet(html, rawTag);
        let resolved = '';
        try {
          resolved = normalizeCrawlUrl(new URL(href, res.finalUrl || url).toString());
        } catch {
          return;
        }

        const internal = sameScope(resolved, rootParsed, allowSubdomains, scopePrefix);
        allLinks.push({
          sourceUrl: url,
          targetUrl: resolved,
          anchorText,
          isInternal: internal ? 1 : 0,
          resourceType: 'anchor',
          line: loc.line,
          rawHtml: rawTag
        });

        if (internal) {
          inboundInternalLinks.set(resolved, (inboundInternalLinks.get(resolved) || 0) + 1);
          if (!visited.has(resolved) && item.depth + 1 <= maxDepth) {
            const inHeaderOrFooter = $(el).closest('header, nav, footer, .offcanvas, [id*="sidebar" i], [id*="menu" i]').length > 0;
            const entry = { url: resolved, depth: item.depth + 1, fromSitemapOnly: false };
            // Prioritize contextual <main>/<article> content links over global boilerplate nav/offcanvas drawer links!
            if (!inHeaderOrFooter) {
              const firstNavIdx = queue.findIndex((q) => q.isBoilerplateNav);
              if (firstNavIdx !== -1) queue.splice(firstNavIdx, 0, { ...entry, isBoilerplateNav: false });
              else queue.push({ ...entry, isBoilerplateNav: false });
            } else {
              queue.push({ ...entry, isBoilerplateNav: true });
            }
          }
        }
      });
    }

    // Check Soft 404 heuristic (HTTP 200 with "404 not found" title/h1 and very low word count)
    let errorType = res.errorType;
    if (res.status === 200 && wordCount < 60 && (/404|page not found|cannot be found/i.test(title) || /404|not found/i.test(h1Texts[0] || ''))) {
      errorType = 'SOFT_404';
    }

    const noindex = /noindex/i.test(robotsDirective);
    const indexable = (res.status >= 200 && res.status < 300 && !noindex && errorType !== 'SOFT_404') ? 1 : 0;

    const contentHash = bodyText
      ? crypto.createHash('md5').update(bodyText.toLowerCase()).digest('hex')
      : null;

    const securityHeaders = {
      hsts: res.headers['strict-transport-security'] || null,
      csp: res.headers['content-security-policy'] || null,
      xFrameOptions: res.headers['x-frame-options'] || null,
      xContentTypeOptions: res.headers['x-content-type-options'] || null,
      referrerPolicy: res.headers['referrer-policy'] || null,
      cacheControl: res.headers['cache-control'] || null,
      contentEncoding: res.headers['content-encoding'] || null
    };

    pages.push({
      url,
      finalUrl: res.finalUrl,
      depth: item.depth,
      fromSitemapOnly: item.fromSitemapOnly,
      httpStatus: res.status,
      errorType,
      errorMessage: res.errorMessage || null,
      redirectChain: res.redirectChain,
      responseTimeMs: res.responseTimeMs,
      contentType: res.headers['content-type'] || '',
      htmlSizeBytes: Buffer.byteLength(html || '', 'utf8'),
      rawHtml: html,
      bodyText,
      title,
      titleLength: title.length,
      metaDescription,
      metaDescriptionLength: metaDescription.length,
      canonicalUrl,
      robotsDirective,
      lang,
      viewport,
      h1Count: h1Texts.length,
      h1Text: h1Texts.join(' | '),
      headings,
      wordCount,
      contentHash,
      images: pageImages,
      forms: pageForms,
      hasSkipLink,
      hasFavicon,
      hasBreadcrumbs,
      spaShellSuspected,
      schemaTypes,
      invalidJsonLdBlocks,
      hreflangs,
      ogTags,
      twitterTags,
      securityHeaders,
      indexable
    });

    // After initial crawl queue drains, also enqueue sitemap URLs not yet discovered so we detect Orphan Pages!
    if (queue.length === 0 && sitemapUrls.length > 0 && pages.length < maxPages) {
      for (const smUrl of sitemapUrls) {
        let candidate = smUrl;
        if (safety.isBuiltInDemo) {
          const u = new URL(candidate);
          u.hostname = '127.0.0.1';
          u.port = rootParsed.port || process.env.TRUTHSEO_ACTIVE_PORT || process.env.PORT || '4000';
          candidate = normalizeCrawlUrl(u.toString());
        }
        if (!visited.has(candidate) && sameScope(candidate, rootParsed, allowSubdomains, scopePrefix)) {
          queue.push({ url: candidate, depth: 1, fromSitemapOnly: true });
        }
      }
    }
  }

  // Mark orphan pages (pages not root that received 0 internal anchor links)
  for (const p of pages) {
    const isRoot = p.url === normalizedRoot || p.url === `${normalizedRoot}/`;
    const inbound = inboundInternalLinks.get(p.url) || 0;
    p.isOrphan = (!isRoot && inbound === 0) ? 1 : 0;
    p.internalLinksCount = allLinks.filter((l) => l.sourceUrl === p.url && l.isInternal === 1 && l.resourceType === 'anchor').length;
    p.externalLinksCount = allLinks.filter((l) => l.sourceUrl === p.url && l.isInternal === 0 && l.resourceType === 'anchor').length;
  }

  // Verify unique link targets (both internal & external up to reasonable cap) to detect broken links, images, scripts
  const statusByUrl = new Map();
  for (const p of pages) {
    statusByUrl.set(p.url, { status: p.httpStatus, errorType: p.errorType });
  }

  const uniqueTargetsToProbe = [];
  for (const l of allLinks) {
    if (!statusByUrl.has(l.targetUrl)) {
      if (l.isInternal === 1 || checkExternalLinks) {
        if (!uniqueTargetsToProbe.includes(l.targetUrl)) {
          uniqueTargetsToProbe.push(l.targetUrl);
        }
      }
    }
  }

  // Probe up to 35 unvisited link/resource URLs concurrently in small respectful batches
  const cappedProbes = uniqueTargetsToProbe.slice(0, 35);
  for (let i = 0; i < cappedProbes.length; i += 5) {
    const batch = cappedProbes.slice(i, i + 5);
    await Promise.all(batch.map(async (u) => {
      try {
        await validateSafeTargetUrl(u, allowPrivatePermission);
        const probe = await fetchWithRedirectTrace(u, 5000, 4);
        statusByUrl.set(u, { status: probe.status, errorType: probe.errorType });
      } catch (e) {
        statusByUrl.set(u, { status: 0, errorType: 'BLOCKED_OR_INVALID', detail: e.message });
      }
    }));
  }

  const verifiedLinks = allLinks.map((l) => {
    const res = statusByUrl.get(l.targetUrl);
    if (!res) {
      return { ...l, httpStatus: null, isBroken: 0, errorDetail: 'Not probed (rate cap)' };
    }
    const isBroken = (res.status === 0 || res.status >= 400) ? 1 : 0;
    return {
      ...l,
      httpStatus: res.status,
      isBroken,
      errorDetail: res.errorType || null
    };
  });

  // 3. Optional Real Headless Chromium (Playwright) Pass on Primary Entry + Top Key Pages (up to 3 pages per crawl for fast response)
  let actualRenderMode = 'static_html';
  if (useHeadlessBrowser && pages.length > 0) {
    const candidateBrowserUrls = pages
      .filter((p) => p.httpStatus >= 200 && p.httpStatus < 300)
      .slice(0, 3)
      .map((p) => p.url);

    if (candidateBrowserUrls.length > 0) {
      const browserPass = await runBrowserTelemetryOnPages(candidateBrowserUrls);
      if (browserPass.available) {
        actualRenderMode = 'hybrid_chromium_js';
        for (const p of pages) {
          if (browserPass.results.has(p.url)) {
            p.browserTelemetry = browserPass.results.get(p.url);
            if (p.spaShellSuspected && p.browserTelemetry?.renderedWordCount > 20) {
              p.spaShellSuspected = false;
              p.wordCount = p.browserTelemetry.renderedWordCount;
            }
          }
        }
        unverifiedChecks.push({
          area: 'Google CrUX 28-Day Real-User Field Telemetry',
          status: `Lab Core Web Vitals (LCP, CLS, TBT), WCAG Color Contrast, and Mobile Tap Targets WERE verified via real Headless Chromium on ${candidateBrowserUrls.length} key URL(s). 28-day Chrome UX Report (CrUX) field percentiles remain Not verified — reason: No Google PageSpeed/CrUX API key configured.`
        });
      } else {
        unverifiedChecks.push({
          area: 'JavaScript Client-Side Rendering & Lab CWV',
          status: `Not verified — reason: ${browserPass.reason}`
        });
      }
    }
  } else {
    unverifiedChecks.push({
      area: 'JavaScript Client-Side Rendering & Field CrUX',
      status: 'Not verified — reason: Audit executed in Static HTML mode (TruthSEOBot HTTP parser) by user setting.'
    });
  }

  return {
    normalizedRoot,
    domain: rootParsed.host,
    isBuiltInDemo: safety.isBuiltInDemo,
    renderMode: actualRenderMode,
    robotsFound,
    robotsRaw,
    robotsRules,
    sitemapFound,
    sitemapInRobots: robotsRules.sitemaps.length > 0,
    sitemapUrls,
    llmsTxtChecked,
    llmsTxtFound,
    blockedByRobotsCount,
    pages,
    links: verifiedLinks,
    unverifiedChecks
  };
}
