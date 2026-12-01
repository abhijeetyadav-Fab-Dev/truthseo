import * as cheerio from 'cheerio';

const AI_FILLER_PATTERNS = [
  { regex: /ask chatgpt/i, label: 'Explicit AI prompt phrase ("Ask ChatGPT")' },
  { regex: /ask claude/i, label: 'Explicit AI prompt phrase ("Ask Claude")' },
  { regex: /as an ai/i, label: 'AI self-reference ("As an AI")' },
  { regex: /in today['’]s fast-paced world/i, label: 'Generic AI cliché ("In today\'s fast-paced world")' },
  { regex: /unlock the power of/i, label: 'Generic AI marketing filler ("Unlock the power of")' },
  { regex: /let['’]s delve into|\bdelve\b/i, label: 'High-frequency LLM filler ("delve")' },
  { regex: /\btapestry\b/i, label: 'Overused LLM metaphor ("tapestry")' },
  { regex: /in conclusion,/i, label: 'Formulaic essay wrap-up ("In conclusion,")' },
  { regex: /it is important to note that/i, label: 'Repetitive LLM hedging ("It is important to note that")' },
  { regex: /plays a pivotal role/i, label: 'Generic filler ("plays a pivotal role")' }
];

const VAGUE_ANCHORS = new Set(['click here', 'read more', 'learn more', 'here', 'more', 'link']);

function inferPageTemplatePath(urlStr) {
  try {
    const u = new URL(urlStr);
    let p = u.pathname.replace(/^\/demo-target/, '');
    if (!p || p === '/') return 'index.html (or /app/page.tsx)';
    p = p.replace(/\/$/, '').replace(/\.(html|htm|php|aspx)$/i, '');
    return `${p.slice(1)}.html (or /app${p}/page.tsx)`;
  } catch {
    return 'index.html';
  }
}

function suggestSlugKeyword(urlStr, fallbackDomain = 'website') {
  try {
    const u = new URL(urlStr);
    const parts = u.pathname
      .replace(/^\/demo-target/, '')
      .split('/')
      .filter(Boolean)
      .map((seg) => seg.replace(/\.(html|htm|php|aspx)$/i, ''))
      .filter(Boolean);
    if (parts.length === 0) return `${fallbackDomain} Primary Service`;
    return parts
      .map((seg) => seg.replace(/[-_]/g, ' '))
      .map((seg) => seg.replace(/\b\w/g, (c) => c.toUpperCase()))
      .reverse()
      .slice(0, 2)
      .join(' — ');
  } catch {
    return 'Primary Topic';
  }
}

const RHETORICAL_HEADING_PATTERNS = [
  /^why\s+choose\b/i,
  /^what\s+our\s+(pilgrims|customers|clients|guests|users|patients|travelers)\s+say\??$/i,
  /^planning\s+(for|a|your)\b/i,
  /^ready\s+to\b/i,
  /^looking\s+for\b/i,
  /^need\s+help\b/i,
  /^who\s+we\s+are\??$/i,
  /^what\s+we\s+(do|offer)\??$/i
];

function extractQuestionsFromHtml(rawHtml) {
  if (!rawHtml) return [];
  const $ = cheerio.load(rawHtml);
  const qs = [];
  $('h2, h3, h4, dt, summary, [class*="faq"] h5, .accordion-header, .accordion-button').each((_, el) => {
    const q = $(el).text().replace(/\s+/g, ' ').trim();
    if (!q.endsWith('?') || q.length <= 14 || q.length >= 180) return;
    if (RHETORICAL_HEADING_PATTERNS.some((rx) => rx.test(q))) return;

    // Require either an explicit FAQ container/numbering OR a substantive prose answer immediately following
    const inFaqContainer = $(el).closest('[id*="faq" i], [class*="faq" i], [class*="accordion" i], dl, details').length > 0;
    const isNumberedQ = /^(q\.?\s*\d+|\d+[.)]\s+)/i.test(q);
    let answerText = $(el).nextAll('p, dd, .accordion-body, .faq-answer, div').first().text().replace(/\s+/g, ' ').trim();
    if (!answerText && el.tagName?.toLowerCase() === 'summary') {
      answerText = $(el).parent('details').clone().children('summary').remove().end().text().replace(/\s+/g, ' ').trim();
    }

    // Filter out testimonial carousels or card grids mistaken for FAQ answers
    if (!inFaqContainer && !isNumberedQ && answerText.length < 25) return;
    if (qs.some((existing) => existing.question.toLowerCase() === q.toLowerCase())) return;

    qs.push({
      question: q,
      answer: answerText.slice(0, 360) || 'Provide a clear, factual answer verified by your subject-matter team.'
    });
  });
  return qs;
}

export function runAuditEngine(crawlResult) {
  const issues = [];
  const { pages, links, normalizedRoot, domain, robotsFound, sitemapFound, sitemapInRobots, unverifiedChecks, isBuiltInDemo } = crawlResult;

  // Map crawled pages by URL so we can resolve exact HTML line numbers for any issue automatically
  const rawHtmlByUrl = new Map(pages.map((p) => [p.url, p.rawHtml || '']));

  const resolveExactLineNumber = (card) => {
    if (card.lineNumber && Number(card.lineNumber) > 0) return Number(card.lineNumber);
    const locMatch = String(card.codeLocation || '').match(/\bLine\s+~?(\d+)/i);
    if (locMatch) return Number(locMatch[1]);
    const evMatch = String(card.evidence || '').match(/\(line\s+(\d+)\)/i);
    if (evMatch && card.ruleCode === 'TRAILING_SLASH_DUPLICATE_URL') {
      // Also attach referring source URL if needed, or search rawHtml
    }
    const html = rawHtmlByUrl.get(card.affectedUrl) || '';
    if (!html) return 1;

    // Try matching problemCode, <title>, canonical, or h1/h3 needle inside the page's raw HTML
    const candidates = [];
    if (card.problemCode && !card.problemCode.startsWith('#') && !card.problemCode.startsWith('/*') && !card.problemCode.startsWith('//') && !card.problemCode.startsWith('<!--')) {
      const firstLine = card.problemCode.split(/\r?\n/)[0].trim();
      if (firstLine.length >= 6) candidates.push(firstLine.slice(0, 70));
      if (firstLine.length >= 14) candidates.push(firstLine.slice(0, 32));
      const idM = card.problemCode.match(/\bid="([^"]+)"/i);
      if (idM) candidates.push(`id="${idM[1]}"`);
      const srcM = card.problemCode.match(/\bsrc="([^"]+)"/i);
      if (srcM) candidates.push(srcM[1].split('/').pop());
      const nameM = card.problemCode.match(/\bname="([^"]+)"/i);
      if (nameM) candidates.push(`name="${nameM[1]}"`);
    }
    if (card.ruleCode?.startsWith('TITLE_')) candidates.push('<title');
    if (card.ruleCode?.startsWith('META_DESC')) candidates.push('name="description"', "name='description'", '<head');
    if (card.ruleCode === 'NON_SELF_CANONICAL' || card.ruleCode === 'CANONICAL_MISSING') candidates.push('rel="canonical"', '<head');
    if (card.ruleCode === 'HEADING_SKIP') {
      const tagText = String(card.problemCode || '').replace(/<[^>]+>/g, '').trim();
      if (tagText) candidates.push(tagText.slice(0, 45));
    }
    if (card.ruleCode === 'WCAG_CONTRAST_FAILURE' && card.detectedValue) {
      const qMatch = card.detectedValue.match(/"([^"]+)"/);
      if (qMatch && qMatch[1]) candidates.push(qMatch[1].slice(0, 40));
    }
    if (card.ruleCode === 'MISSING_FAQ_SCHEMA' && card.detectedValue) {
      const qMatch = card.detectedValue.match(/"([^"]+)"/);
      if (qMatch && qMatch[1]) candidates.push(qMatch[1].slice(0, 40));
    }

    const lowerHtml = html.toLowerCase();
    for (const needle of candidates) {
      if (!needle) continue;
      let idx = html.indexOf(needle);
      if (idx === -1) idx = lowerHtml.indexOf(needle.toLowerCase());
      if (idx !== -1) {
        return html.slice(0, idx).split('\n').length;
      }
    }
    return 1;
  };

  // Helper to push standardized Error Truth Card
  const addIssue = (card) => {
    const lineNumber = resolveExactLineNumber(card);
    issues.push({
      category: card.category,
      ruleCode: card.ruleCode,
      title: card.title,
      affectedUrl: card.affectedUrl,
      targetResource: card.targetResource || null,
      httpStatus: card.httpStatus ? String(card.httpStatus) : null,
      severity: card.severity,
      complianceState: card.complianceState || 'Confirmed issue',
      effort: card.effort || 'Quick fix',
      seoImpact: card.seoImpact,
      userImpact: card.userImpact,
      detectedValue: card.detectedValue || '',
      expectedValue: card.expectedValue || '',
      evidence: card.evidence,
      codeLocation: card.codeLocation,
      lineNumber,
      problemCode: card.problemCode,
      fixedCode: card.fixedCode,
      fixInstructions: card.fixInstructions,
      testingMethod: card.testingMethod,
      expectedResult: card.expectedResult
    });
  };

  // --- SITE-LEVEL TECHNICAL CHECKS ---
  if (!robotsFound) {
    addIssue({
      category: 'Technical SEO',
      ruleCode: 'ROBOTS_MISSING',
      title: 'Missing robots.txt file at domain root',
      affectedUrl: `${ new URL(normalizedRoot).origin }/robots.txt`,
      httpStatus: '404 Not Found',
      severity: 'Medium',
      effort: 'Quick fix',
      seoImpact: 'Search engine crawlers lack explicit crawl budget directives and XML sitemap discovery hints.',
      userImpact: 'Minimal direct visitor impact, but private/staging paths risk accidental indexing.',
      detectedValue: 'No valid plain-text robots.txt found',
      expectedValue: 'HTTP 200 text/plain robots.txt with User-agent and Sitemap directives',
      evidence: `GET ${new URL(normalizedRoot).origin}/robots.txt did not return a valid robots policy.`,
      codeLocation: '/public/robots.txt, line 1',
      problemCode: `# Missing /public/robots.txt (HTTP 404)`,
      fixedCode: `User-agent: *\nAllow: /\nDisallow: /admin/\nSitemap: ${new URL(normalizedRoot).origin}/sitemap.xml`,
      fixInstructions: [
        'Create a plain-text file named robots.txt inside your web root or /public directory.',
        'Declare User-agent: * and disallow non-public admin/checkout session endpoints.',
        'Add the absolute URL of your XML sitemap on the final line.',
        'Verify HTTP 200 and Content-Type: text/plain.'
      ],
      testingMethod: `Run curl -i ${new URL(normalizedRoot).origin}/robots.txt and verify status 200.`,
      expectedResult: 'Clean crawler directives and immediate XML sitemap discovery.'
    });
  } else if (!sitemapInRobots) {
    addIssue({
      category: 'Technical SEO',
      ruleCode: 'SITEMAP_NOT_IN_ROBOTS',
      title: 'XML Sitemap not declared inside robots.txt',
      affectedUrl: `${new URL(normalizedRoot).origin}/robots.txt`,
      httpStatus: '200 OK',
      severity: 'Low',
      effort: 'Quick fix',
      seoImpact: 'Search bots outside Google Search Console may take longer to discover new or updated URLs.',
      userImpact: 'New content takes longer to surface in organic search results.',
      detectedValue: '0 Sitemap: directives in robots.txt',
      expectedValue: `Sitemap: ${new URL(normalizedRoot).origin}/sitemap.xml`,
      evidence: `robots.txt was parsed (${crawlResult.robotsRaw.length} bytes) with zero Sitemap lines.`,
      codeLocation: '/public/robots.txt, final line',
      problemCode: crawlResult.robotsRaw.trim().split('\n').slice(0, 3).join('\n') || 'User-agent: *',
      fixedCode: `${crawlResult.robotsRaw.trim()}\nSitemap: ${new URL(normalizedRoot).origin}/sitemap.xml`,
      fixInstructions: [
        'Open /public/robots.txt.',
        `Append "Sitemap: ${new URL(normalizedRoot).origin}/sitemap.xml" at the bottom of the file.`,
        'Deploy and re-audit.'
      ],
      testingMethod: 'Fetch /robots.txt and confirm the Sitemap URL returns HTTP 200 XML.',
      expectedResult: 'Automated sitemap discovery across all compliant search crawlers.'
    });
  }

  if (!sitemapFound) {
    addIssue({
      category: 'Technical SEO',
      ruleCode: 'SITEMAP_MISSING',
      title: 'Missing or invalid XML Sitemap (sitemap.xml)',
      affectedUrl: `${new URL(normalizedRoot).origin}/sitemap.xml`,
      httpStatus: '404 / Invalid XML',
      severity: 'High',
      effort: 'Medium',
      seoImpact: 'Search engines cannot reliably inventory canonical indexable URLs or track lastmod freshness.',
      userImpact: 'Important deep service or product pages remain unindexed for searchers.',
      detectedValue: 'No valid <urlset> or <sitemapindex> XML found',
      expectedValue: 'Valid UTF-8 XML sitemap listing only HTTP 200 canonical indexable URLs',
      evidence: `Checked robots.txt Sitemap directive and ${new URL(normalizedRoot).origin}/sitemap.xml — no valid XML returned.`,
      codeLocation: '/public/sitemap.xml (or /app/sitemap.ts), line 1',
      problemCode: `<!-- Missing /sitemap.xml -->`,
      fixedCode: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${normalizedRoot}</loc>\n    <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>\n  </url>\n</urlset>`,
      fixInstructions: [
        'Generate sitemap.xml dynamically from your CMS/router so only 200 OK indexable canonical pages are included.',
        'Exclude 404, 301/302, and noindex URLs from sitemap.xml.',
        'Reference the sitemap in robots.txt and submit it in Google Search Console.'
      ],
      testingMethod: 'Open /sitemap.xml in a browser and validate <urlset> schema.',
      expectedResult: 'Faster, complete indexing of canonical site architecture.'
    });
  }

  // Track duplicate titles, meta descriptions, and content hashes across crawled 200 pages
  const titleMap = new Map();
  const descMap = new Map();
  const hashMap = new Map();

  for (const p of pages) {
    if (p.httpStatus >= 200 && p.httpStatus < 300) {
      if (p.title) {
        const list = titleMap.get(p.title.toLowerCase()) || [];
        list.push(p.url);
        titleMap.set(p.title.toLowerCase(), list);
      }
      if (p.metaDescription) {
        const list = descMap.get(p.metaDescription.toLowerCase()) || [];
        list.push(p.url);
        descMap.set(p.metaDescription.toLowerCase(), list);
      }
      if (p.contentHash && p.wordCount > 40) {
        const list = hashMap.get(p.contentHash) || [];
        list.push(p.url);
        hashMap.set(p.contentHash, list);
      }
    }
  }

  // Check if site has any privacy policy link/page
  const hasPrivacyPage = pages.some((p) => /privacy/i.test(p.url) || /privacy/i.test(p.title)) ||
    links.some((l) => /privacy/i.test(l.targetUrl) || /privacy|cookie/i.test(l.anchorText || ''));

  if (!hasPrivacyPage && pages.length > 0) {
    addIssue({
      category: 'Security & Privacy',
      ruleCode: 'MISSING_PRIVACY_POLICY',
      title: 'No Privacy Policy or Cookie Consent link detected on crawled pages',
      affectedUrl: normalizedRoot,
      httpStatus: '200 OK',
      severity: 'Medium',
      complianceState: 'Likely risk',
      effort: 'Medium',
      seoImpact: 'Reduces E-E-A-T trustworthiness signals and ad/merchant compliance readiness.',
      userImpact: 'Visitors have no transparency into how form submissions, analytics, or cookies are handled.',
      detectedValue: '0 links matching /privacy or cookie preference controls',
      expectedValue: 'Accessible footer link to /privacy-policy and granular cookie preference control',
      evidence: `Scanned ${pages.length} page(s) and ${links.length} link(s); no privacy policy URL or anchor text was found.`,
      codeLocation: `footer component — ${inferPageTemplatePath(normalizedRoot)}`,
      problemCode: `<footer>\n  <p>&copy; 2026 ${domain}</p>\n</footer>`,
      fixedCode: `<footer>\n  <p>&copy; 2026 ${domain} · <a href="/privacy-policy">Privacy Policy</a> · <button type="button" data-open-cookie-prefs>Cookie Preferences</button></p>\n</footer>`,
      fixInstructions: [
        'Publish a clear plain-language Privacy Policy at /privacy-policy explaining data collection, retention, and deletion rights.',
        'Link /privacy-policy in the global site footer on every page.',
        'Provide an accessible Cookie Preferences trigger if non-essential analytics or marketing cookies are used.'
      ],
      testingMethod: 'Crawl the homepage and verify the /privacy-policy link resolves with HTTP 200.',
      expectedResult: 'Improved user trust, GDPR/DPDP/CCPA transparency, and stronger E-E-A-T signals.'
    });
  }

  // Check AI Search / LLM Crawler Readiness (/llms.txt)
  if (crawlResult.llmsTxtChecked && !crawlResult.llmsTxtFound && pages.length > 0) {
    const rootOrigin = (() => { try { return new URL(normalizedRoot).origin; } catch { return normalizedRoot; } })();
    addIssue({
      category: 'AI-Content Risk',
      ruleCode: 'AI_LLMS_TXT_MISSING',
      title: 'Missing /llms.txt manifest for AI search & answer engines',
      affectedUrl: `${rootOrigin}/llms.txt`,
      httpStatus: '404 Not Found',
      severity: 'Low',
      effort: 'Quick fix',
      seoImpact: 'AI answer engines (ChatGPT Search, Perplexity, Claude) increasingly check /llms.txt to discover authoritative site summaries and canonical docs.',
      userImpact: 'AI assistants may cite outdated or low-value pages instead of your primary service and pricing pages.',
      detectedValue: 'No valid /llms.txt file found at site root',
      expectedValue: 'Concise Markdown /llms.txt listing canonical pages, services, and citation guidelines',
      evidence: `Probed ${rootOrigin}/llms.txt; no plain-text/Markdown llms.txt manifest was returned.`,
      codeLocation: 'public/llms.txt (web root)',
      problemCode: `# ${rootOrigin}/llms.txt -> 404 Not Found`,
      fixedCode: `# ${domain}\n\n> Authoritative guide to ${domain} services, pricing, and verified documentation.\n\n## Core Pages\n- [Home](${normalizedRoot}): Primary overview and service scope\n- [Sitemap](${rootOrigin}/sitemap.xml): Complete XML URL index`,
      fixInstructions: [
        'Create a plain-text UTF-8 file at /llms.txt in your public web root.',
        'List your top 5–15 canonical service, pricing, and documentation URLs with 1-line factual descriptions.'
      ],
      testingMethod: `Fetch ${rootOrigin}/llms.txt and confirm HTTP 200 with Content-Type: text/plain or text/markdown.`,
      expectedResult: 'Cleaner, more accurate brand citations in AI search and LLM-powered answers.'
    });
  }

  // Track global boilerplate deduplication so identical nav/header/footer icons & search inputs aren't spammed 20×
  const seenBoilerplateAltSrc = new Set();
  const seenBoilerplateInputSig = new Set();

  // Map crawled URLs without trailing slash so trailing-slash mirrors (e.g. /why-choose-us.html/) emit ONLY TRAILING_SLASH_DUPLICATE_URL
  const crawledUrlSet = new Set(pages.filter((p) => p.httpStatus === 200).map((p) => p.url));

  // --- PAGE-BY-PAGE CHECKS ---
  for (const page of pages) {
    const templateFile = inferPageTemplatePath(page.url);
    const strippedSelfUrl = page.url.replace(/\/$/, '');
    const isFileExtensionWithTrailingSlash = /\.(html|htm|php|aspx)\/$/i.test(page.url);
    let resolvedCanonNoSlash = '';
    try {
      if (page.canonicalUrl) resolvedCanonNoSlash = new URL(page.canonicalUrl, page.url).toString().replace(/\/$/, '');
    } catch { /* ignore */ }

    const isMalformedSlashUrl = page.httpStatus === 200
      && page.url.endsWith('/')
      && strippedSelfUrl !== new URL(normalizedRoot).origin
      && (crawledUrlSet.has(strippedSelfUrl) || isFileExtensionWithTrailingSlash || (resolvedCanonNoSlash === strippedSelfUrl && !page.canonicalUrl.endsWith('/')));

    if (isMalformedSlashUrl) {
      // Find which internal pages linked to this broken trailing-slash variant
      const referringLinks = links
        .filter((l) => l.targetUrl === page.url && l.isInternal === 1)
        .map((l) => `${l.sourceUrl} (line ${l.line})`)
        .slice(0, 4);

      addIssue({
        category: 'Technical SEO',
        ruleCode: 'TRAILING_SLASH_DUPLICATE_URL',
        title: 'Trailing-slash duplicate URL serves HTTP 200 instead of 301 redirecting to canonical URL',
        affectedUrl: page.url,
        targetResource: strippedSelfUrl,
        httpStatus: String(page.httpStatus),
        severity: 'High',
        effort: 'Developer required',
        seoImpact: 'Both the slash and non-slash URLs return 200 OK with identical content, wasting 2× crawl budget and splitting link equity.',
        userImpact: 'Inconsistent URLs in browser address bars, analytics reports, and shared links.',
        detectedValue: `${page.url} returns HTTP 200 (canonical URL is ${strippedSelfUrl})`,
        expectedValue: `HTTP 301 Permanent Redirect from ${page.url} -> ${strippedSelfUrl}`,
        evidence: `${page.url} returned 200 OK while canonical points to ${page.canonicalUrl || strippedSelfUrl}.${referringLinks.length > 0 ? ` Linked from: ${referringLinks.join('; ')}.` : ''}`,
        codeLocation: 'Nginx / Apache .htaccess / Router trailing-slash rule',
        problemCode: `# Server currently renders HTTP 200 OK for ${new URL(page.url).pathname}`,
        fixedCode: isFileExtensionWithTrailingSlash
          ? `# Nginx 301 redirect removing trailing slash on .html / file paths:\nrewrite ^/(.+\\.(?:html|htm|php))/$ /$1 permanent;`
          : `# Nginx 301 redirect removing trailing slash on canonical route (${new URL(page.url).pathname} -> ${new URL(strippedSelfUrl).pathname}):\nrewrite ^(${new URL(strippedSelfUrl).pathname})/$ $1 permanent;`,
        fixInstructions: [
          `Configure a 301 redirect from ${page.url} to ${strippedSelfUrl} at the Nginx/Apache/CDN edge.`,
          `Update internal links (${referringLinks.join(', ') || 'in site templates'}) so no anchor points to ${new URL(page.url).pathname}.`,
          'Re-crawl to confirm the slash variant returns 301 rather than 200.'
        ],
        testingMethod: `Run curl -I ${page.url} and confirm HTTP/2 301 with Location: ${strippedSelfUrl}.`,
        expectedResult: 'Eliminates duplicate URL indexing and consolidates crawl budget.'
      });
      // Only skip the remaining on-page checks if the canonical non-slash URL was ALREADY crawled in this run!
      if (crawledUrlSet.has(strippedSelfUrl)) {
        continue;
      }
    }

    // 1. Server / Gateway / Network Errors (502, 500, 503, 404, Timeout, DNS, SSL)
    if (page.httpStatus === 502) {
      addIssue({
        category: 'Technical SEO',
        ruleCode: 'HTTP_502_BAD_GATEWAY',
        title: '502 Bad Gateway — Upstream server returned an invalid response',
        affectedUrl: page.url,
        httpStatus: '502 Bad Gateway',
        severity: 'Critical',
        effort: 'Developer required',
        seoImpact: 'Persistent 5xx errors halt crawling, drop rankings rapidly, and risk temporary de-indexing of critical conversion URLs.',
        userImpact: 'Visitors hit a dead gateway error page and cannot complete checkout, booking, or lead submission.',
        detectedValue: 'HTTP 502 Bad Gateway',
        expectedValue: 'HTTP 200 OK from healthy upstream application service',
        evidence: `Meaning: A gateway or proxy received an invalid response from the upstream server. Response body excerpt: "${(page.bodyText || '').slice(0, 180)}"`,
        codeLocation: 'Reverse Proxy / Upstream Service (e.g. /etc/nginx/conf.d/app.conf & upstream process)',
        problemCode: `# Upstream service crashed, refused connection, or closed socket prematurely:\nupstream app_backend {\n  server 127.0.0.1:9009; # <-- returning invalid/closed response -> HTTP 502\n}`,
        fixedCode: `# 1. Restore healthy upstream process (Node/PM2/systemd/PHP-FPM) first!\n# 2. Only tune proxy timeouts AFTER confirming root cause:\nlocation / {\n  proxy_pass http://app_backend;\n  proxy_http_version 1.1;\n  proxy_connect_timeout 60s;\n  proxy_send_timeout 60s;\n  proxy_read_timeout 60s;\n}`,
        fixInstructions: [
          'Check application server logs (Node.js, Python, PHP-FPM, Go) for uncaught exceptions or OOM restarts.',
          'Check Nginx / Apache / Cloudflare gateway error logs for upstream connection resets.',
          'Confirm the upstream backend service is running and listening on the expected port/socket.',
          'Check memory, CPU saturation, and database/API connection pool exhaustion.',
          'Test the upstream URL directly (bypassing CDN/proxy where safe). Do NOT blindly increase timeouts before fixing the failing upstream service.'
        ],
        testingMethod: `Run curl -i ${page.url} and verify HTTP 200 OK under load, then trigger a TruthSEO Re-Audit.`,
        expectedResult: 'Restored conversion flow, zero 5xx crawl failures, and protected search indexation.'
      });
      continue;
    }

    if (page.httpStatus >= 500 || page.errorType === 'DNS_FAILURE' || page.errorType === 'SSL_ERROR' || page.errorType === 'TIMEOUT_ERROR' || page.errorType === 'CONNECTION_REFUSED') {
      const label = page.httpStatus >= 500 ? `HTTP ${page.httpStatus} Server Error` : page.errorType;
      addIssue({
        category: 'Technical SEO',
        ruleCode: label,
        title: `Critical Availability Failure (${label})`,
        affectedUrl: page.url,
        httpStatus: label,
        severity: 'Critical',
        effort: 'Developer required',
        seoImpact: 'Search bots cannot crawl or index the page; sustained outages cause ranking removal.',
        userImpact: 'Site or page is completely unreachable for users.',
        detectedValue: `${label} (${page.errorMessage || 'Unreachable'})`,
        expectedValue: 'HTTP 200 OK with valid TLS certificate and < 500ms TTFB',
        evidence: `Crawler request to ${page.url} failed with ${label} after ${page.responseTimeMs}ms.`,
        codeLocation: 'DNS / TLS / Application Server Infrastructure',
        problemCode: `GET ${page.url} -> ${label}`,
        fixedCode: `# Verify DNS A/AAAA records, renew SSL/TLS certificate (Let's Encrypt), and verify process health:\nsystemctl status app.service && curl -Iv ${page.url}`,
        fixInstructions: [
          'Verify DNS resolution (`dig` / `nslookup`) and TLS certificate expiration (`openssl s_client`).',
          'Inspect backend application error logs and database connectivity.',
          'Ensure firewall / security group allows inbound HTTPS (port 443).',
          'Re-crawl in TruthSEO after service recovery.'
        ],
        testingMethod: `Verify HTTP 200 via curl -Iv ${page.url}.`,
        expectedResult: 'Reliable uptime for crawlers and human visitors.'
      });
      continue;
    }

    if (page.httpStatus === 404 || page.errorType === 'SOFT_404') {
      addIssue({
        category: 'Technical SEO',
        ruleCode: page.errorType === 'SOFT_404' ? 'SOFT_404' : 'HTTP_404',
        title: page.errorType === 'SOFT_404'
          ? 'Soft 404 detected — Error/empty page returning HTTP 200 OK'
          : '404 Not Found on crawled URL',
        affectedUrl: page.url,
        httpStatus: page.errorType === 'SOFT_404' ? '200 OK (Soft 404)' : '404 Not Found',
        severity: 'High',
        effort: 'Quick fix',
        seoImpact: 'Wastes crawl budget and leaks link equity; Soft 404s confuse search indexers by serving error text with status 200.',
        userImpact: 'Visitors land on a missing or unhelpful dead-end page.',
        detectedValue: `HTTP ${page.httpStatus} — Title: "${page.title || 'None'}", Words: ${page.wordCount}`,
        expectedValue: 'Either restore valid HTTP 200 content, return real HTTP 404/410, or 301 redirect to closest matching page',
        evidence: `Crawled ${page.url}: status ${page.httpStatus}, word count ${page.wordCount}, title "${page.title}".`,
        codeLocation: `${templateFile}, route handler`,
        problemCode: `res.status(200).send("<h1>Page Not Found</h1>");`,
        fixedCode: `// Return real 404 for removed pages or 301 redirect to relevant successor:\nreturn res.redirect(301, "/services/");`,
        fixInstructions: [
          'If the URL moved permanently, configure a single-hop 301 redirect to the most relevant live URL.',
          'If intentionally deleted with no replacement, return real HTTP 404 or 410 (never 200 OK with "Not Found" text).',
          'Update internal links and remove dead URLs from sitemap.xml.'
        ],
        testingMethod: `Check HTTP status headers on ${page.url} with curl -I.`,
        expectedResult: 'Clean indexation signals and preserved link equity.'
      });
      continue;
    }

    if (page.httpStatus < 200 || page.httpStatus >= 300) continue;

    // 2. Redirect Chain Check (>1 hop to reach this page)
    if (page.redirectChain && page.redirectChain.length > 1) {
      const chainText = page.redirectChain.map((c) => `${c.from} [${c.status}]`).join(' -> ') + ` -> ${page.finalUrl}`;
      addIssue({
        category: 'Technical SEO',
        ruleCode: 'REDIRECT_CHAIN',
        title: `Multi-hop redirect chain (${page.redirectChain.length} hops) adds latency and dilutes crawl efficiency`,
        affectedUrl: page.url,
        httpStatus: `${page.redirectChain[0].status} -> ${page.httpStatus}`,
        severity: 'Medium',
        effort: 'Quick fix',
        seoImpact: 'Multiple sequential redirects slow down bot crawling, risk crawl-depth abandonment, and add unnecessary round-trips.',
        userImpact: `Adds extra network round-trips (${page.responseTimeMs}ms total) before the page begins rendering.`,
        detectedValue: chainText,
        expectedValue: `Single direct link or single 301 hop directly to ${page.finalUrl}`,
        evidence: `Redirect trace: ${chainText}`,
        codeLocation: `Router / Redirect config & links pointing to ${page.url}`,
        problemCode: `Redirect 301 ${new URL(page.url).pathname} ${new URL(page.redirectChain[0].to).pathname}\nRedirect 302 ${new URL(page.redirectChain[0].to).pathname} ${new URL(page.finalUrl).pathname}`,
        fixedCode: `Redirect 301 ${new URL(page.url).pathname} ${new URL(page.finalUrl).pathname}`,
        fixInstructions: [
          `Point the redirect rule for ${page.url} directly to the final destination ${page.finalUrl} with HTTP 301.`,
          `Update all internal <a href> links that still reference ${page.url} so they link directly to ${page.finalUrl}.`,
          'Re-run TruthSEO crawl to confirm 0 redirect chains.'
        ],
        testingMethod: `Run curl -IL ${page.url} and verify at most 1 redirect hop.`,
        expectedResult: 'Faster TTFB and cleaner canonical link signals.'
      });
    }

    // 3. HTTPS check (skip flagging localhost demo-target protocol itself unless mixed content exists, or flag real HTTP public sites)
    if (page.url.startsWith('http://') && !isBuiltInDemo) {
      const httpsUrl = page.url.replace(/^http:\/\//i, 'https://');
      addIssue({
        category: 'Security & Privacy',
        ruleCode: 'INSECURE_HTTP',
        title: 'Page served over unencrypted HTTP instead of HTTPS',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Critical',
        effort: 'Medium',
        seoImpact: 'HTTPS is a confirmed Google ranking signal; HTTP pages lose search trust and referral headers.',
        userImpact: 'Browsers display a "Not Secure" warning and user traffic/forms can be intercepted in transit.',
        detectedValue: page.url,
        expectedValue: httpsUrl,
        evidence: `URL crawled over plaintext HTTP without automatic 301 redirect to HTTPS.`,
        codeLocation: 'Web Server / Load Balancer TLS config',
        problemCode: `listen 80;\nserver_name ${domain};`,
        fixedCode: `server {\n  listen 80;\n  server_name ${domain};\n  return 301 https://$host$request_uri;\n}`,
        fixInstructions: [
          'Provision a valid TLS certificate (e.g., Let\'s Encrypt / Cloudflare / ACM).',
          'Enforce a permanent 301 redirect from HTTP (port 80) to HTTPS (port 443).',
          'Enable Strict-Transport-Security (HSTS) header once all subdomains support HTTPS.'
        ],
        testingMethod: `Verify http://${domain} redirects with 301 to https://${domain}.`,
        expectedResult: 'Encrypted visitor sessions and full HTTPS ranking compliance.'
      });
    }

    // 4. Missing security headers (HSTS / CSP / X-Content-Type-Options)
    if (!page.securityHeaders.xContentTypeOptions && !page.securityHeaders.csp) {
      addIssue({
        category: 'Security & Privacy',
        ruleCode: 'MISSING_SECURITY_HEADERS',
        title: 'Missing HTTP Security Headers (Content-Security-Policy & X-Content-Type-Options)',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Low',
        effort: 'Quick fix',
        seoImpact: 'Indirect SEO protection: prevents XSS defacement, malicious script injection, and Safe Browsing blacklisting.',
        userImpact: 'Leaves visitors more exposed to MIME-sniffing and cross-site scripting attacks.',
        detectedValue: 'X-Content-Type-Options: missing, Content-Security-Policy: missing',
        expectedValue: 'X-Content-Type-Options: nosniff, Referrer-Policy: strict-origin-when-cross-origin, CSP configured',
        evidence: `Inspected HTTP response headers on ${page.url}; neither CSP nor X-Content-Type-Options was returned.`,
        codeLocation: 'Middleware / next.config.js / Nginx headers',
        problemCode: `// Response sent without hardening headers`,
        fixedCode: `res.setHeader("X-Content-Type-Options", "nosniff");\nres.setHeader("X-Frame-Options", "SAMEORIGIN");\nres.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");`,
        fixInstructions: [
          'Add X-Content-Type-Options: nosniff and Referrer-Policy headers in your web server or framework middleware.',
          'Define a Content-Security-Policy (start in Report-Only mode if third-party scripts exist).',
          'Verify response headers with curl -I.'
        ],
        testingMethod: `Run curl -I ${page.url} and verify security headers are present.`,
        expectedResult: 'Hardened browser security posture against XSS and clickjacking.'
      });
    }

    // 5. Mixed Content (http:// image/script on page)
    const insecureImgs = (page.images || []).filter((img) => img.src.startsWith('http://') && !img.src.includes('127.0.0.1') && !img.src.includes('localhost'));
    for (const badImg of insecureImgs) {
      const secureSrc = badImg.src.replace(/^http:\/\//i, 'https://');
      addIssue({
        category: 'Security & Privacy',
        ruleCode: 'MIXED_CONTENT_ASSET',
        title: 'Mixed content asset loaded over insecure http:// URL',
        affectedUrl: page.url,
        targetResource: badImg.src,
        httpStatus: String(page.httpStatus),
        severity: 'High',
        effort: 'Quick fix',
        seoImpact: 'Browsers block or downgrade mixed-content pages, breaking visual rendering during search bot inspection.',
        userImpact: 'Padlock security indicator degrades or images fail to render in modern browsers.',
        detectedValue: badImg.src,
        expectedValue: secureSrc,
        evidence: `Found insecure HTTP asset on line ${badImg.line}: ${badImg.rawHtml}`,
        codeLocation: `Line ${badImg.line}, ${templateFile}`,
        problemCode: badImg.rawHtml,
        fixedCode: badImg.rawHtml.replace(badImg.rawSrc, badImg.rawSrc.replace(/^http:\/\//i, 'https://')),
        fixInstructions: [
          `Open ${templateFile} at line ${badImg.line}.`,
          `Update the asset URL from http:// to https:// (${secureSrc}) or host the asset on your primary HTTPS origin.`,
          'Reload the page with browser DevTools Security tab open to verify zero mixed-content warnings.'
        ],
        testingMethod: 'Inspect browser DevTools Console & Security panel for zero Mixed Content warnings.',
        expectedResult: 'Clean HTTPS padlock and unbroken visual rendering.'
      });
    }

    // 6. Title Checks (Missing, Too Short, Too Long, Duplicate)
    const topicHint = suggestSlugKeyword(page.url, domain);
    if (!page.title) {
      addIssue({
        category: 'On-Page / Organic SEO',
        ruleCode: 'TITLE_MISSING',
        title: 'Missing <title> tag on indexable page',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Critical',
        effort: 'Quick fix',
        seoImpact: 'The <title> element is one of the strongest on-page relevance and SERP click-through signals.',
        userImpact: 'Browser tabs and search snippets show raw URLs or auto-generated fragments.',
        detectedValue: 'Empty / missing <title>',
        expectedValue: `Unique 50–60 character title targeting "${topicHint}"`,
        evidence: `Crawled <head> of ${page.url}: 0 <title> characters detected.`,
        codeLocation: `<head> section — ${templateFile}`,
        problemCode: `<head>\n  <meta charset="UTF-8" />\n</head>`,
        fixedCode: `<head>\n  <meta charset="UTF-8" />\n  <title>${topicHint} | Trusted Experts</title>\n</head>`,
        fixInstructions: [
          `Add a unique 50–60 character <title> targeting "${topicHint}" to ${page.url}.`,
          'Place the primary topic keyword near the start of the title and brand name at the end.',
          'Re-crawl the page to confirm uniqueness.'
        ],
        testingMethod: 'Inspect <head><title> in page source and verify 50–60 character length.',
        expectedResult: 'Higher organic keyword relevance and stronger SERP CTR.'
      });
    } else if (page.titleLength < 20 || page.titleLength > 65) {
      const brandLabel = domain.split(':')[0];
      let cleanFixedTitle = `<title>${topicHint} | ${brandLabel}</title>`;
      if (page.titleLength > 65) {
        // Intelligently trim redundant trailing suffixes or clip at word boundary <= 60 chars without dangling conjunctions
        const trimmed = page.title
          .replace(/\s*[-|»:]?\s*Dharamshala Booking$/i, '')
          .replace(/\s+/g, ' ')
          .trim();
        let fitted = trimmed.length <= 60 ? trimmed : trimmed.slice(0, 60).replace(/\s+\S*$/, '');
        fitted = fitted.replace(/\s+(and|or|of|for|in|with|at|by|to|the|[-|&:])$/i, '').trim();
        cleanFixedTitle = `<title>${fitted}</title>`;
      } else {
        // Avoid repeating page.title if topicHint already contains page.title
        const hintLower = topicHint.toLowerCase();
        const titleLower = page.title.toLowerCase();
        const basePhrase = hintLower.includes(titleLower)
          ? `${topicHint} Booking & Guide`
          : `${page.title} — ${topicHint}`;
        const expanded = `${basePhrase} | ${brandLabel}`.slice(0, 60).replace(/\s+\S*$/, (m) => (basePhrase.length + brandLabel.length + 3 <= 60 ? m : '')).trim();
        cleanFixedTitle = `<title>${expanded}</title>`;
      }

      addIssue({
        category: 'On-Page / Organic SEO',
        ruleCode: page.titleLength < 20 ? 'TITLE_TOO_SHORT' : 'TITLE_TOO_LONG',
        title: page.titleLength < 20
          ? `Generic or under-optimized <title> (${page.titleLength} chars: "${page.title}")`
          : `Page <title> exceeds SERP pixel/character limit (${page.titleLength} chars)`,
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: page.titleLength < 15 ? 'High' : 'Medium',
        effort: 'Quick fix',
        seoImpact: page.titleLength < 20
          ? 'Fails to communicate specific topic or geographic/commercial intent to search engines.'
          : 'Google truncates overly long titles with ellipses (...) or rewrites them in SERPs.',
        userImpact: 'Searchers cannot quickly verify that this page answers their specific query.',
        detectedValue: `"${page.title}" (${page.titleLength} characters)`,
        expectedValue: `Unique 50–60 character descriptive title targeting "${topicHint}"`,
        evidence: `Detected <title>${page.title}</title> on ${page.url}.`,
        codeLocation: `<head> — ${templateFile}`,
        problemCode: `<title>${page.title}</title>`,
        fixedCode: cleanFixedTitle,
        fixInstructions: [
          `Update <title> on ${page.url} so total length stays between 50 and 60 characters.`,
          'Avoid single-word titles ("Contact Us") or auto-appended boilerplate suffixes that push titles past 65 characters.',
          'Verify no other URL shares the same title.'
        ],
        testingMethod: 'Verify rendered <title> length is between 50 and 60 characters.',
        expectedResult: 'Clearer search intent alignment and higher organic click-through rate.'
      });
    }

    if (page.title && (titleMap.get(page.title.toLowerCase()) || []).length > 1) {
      const dupPeers = titleMap.get(page.title.toLowerCase()).filter((u) => u !== page.url);
      const strippedSelf = page.url.replace(/\/$/, '');
      const isTrailingSlashMirror = dupPeers.some((peer) => peer.replace(/\/$/, '') === strippedSelf);

      if (!isTrailingSlashMirror) {
        addIssue({
          category: 'On-Page / Organic SEO',
          ruleCode: 'DUPLICATE_TITLE',
          title: 'Duplicate <title> shared across distinct URLs (keyword cannibalization risk)',
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'High',
          effort: 'Quick fix',
          seoImpact: 'Identical titles force distinct internal pages to compete against each other in SERPs.',
          userImpact: 'Users comparing tabs or search listings cannot tell pages apart.',
          detectedValue: `"${page.title}" also used on: ${dupPeers.slice(0, 2).join(', ')}`,
          expectedValue: `Distinct <title> tailored uniquely to ${page.url}`,
          evidence: `Exact title collision detected across ${dupPeers.length + 1} distinct URLs.`,
          codeLocation: `<head> — ${templateFile}`,
          problemCode: `<title>${page.title}</title>`,
          fixedCode: `<title>${topicHint} | ${domain.split(':')[0]}</title>`,
          fixInstructions: [
            `Write a unique <title> for ${page.url} reflecting its specific intent (${topicHint}).`,
            `Differentiate it from ${dupPeers[0]}.`
          ],
          testingMethod: 'Re-run TruthSEO crawl and verify 0 duplicate title warnings.',
          expectedResult: 'Eliminated title cannibalization across internal pages.'
        });
      }
    }

    // 7. Meta Description Checks
    if (!page.metaDescription) {
      addIssue({
        category: 'On-Page / Organic SEO',
        ruleCode: 'META_DESC_MISSING',
        title: 'Missing meta description tag',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'High',
        effort: 'Quick fix',
        seoImpact: 'Search engines must scrape arbitrary body text for snippets, often lowering organic CTR.',
        userImpact: 'Search result snippet lacks a clear value proposition or call to action.',
        detectedValue: 'Missing <meta name="description">',
        expectedValue: 'Unique 140–160 character summary with primary value proposition and CTA',
        evidence: `No <meta name="description" content="..."> element found in <head> of ${page.url}.`,
        codeLocation: `<head> — ${templateFile}`,
        problemCode: `<title>${page.title || topicHint}</title>\n<!-- Missing meta description -->`,
        fixedCode: `<title>${page.title || topicHint}</title>\n<meta name="description" content="Explore ${topicHint} with transparent pricing, verified credentials, and fast support. View full details and book online today." />`,
        fixInstructions: [
          `Open ${templateFile} and insert a unique <meta name="description"> of 140–160 characters inside <head>.`,
          'Summarize the exact service, proof point, and next step on this specific URL.',
          'Ensure every indexable page has its own distinct description.'
        ],
        testingMethod: 'Inspect <head> in View Source and confirm 140–160 characters.',
        expectedResult: 'Compelling, controlled search result snippets that lift organic CTR.'
      });
    } else if (page.metaDescriptionLength < 70 || page.metaDescriptionLength > 165) {
      addIssue({
        category: 'On-Page / Organic SEO',
        ruleCode: 'META_DESC_LENGTH',
        title: `Meta description length suboptimal (${page.metaDescriptionLength} chars)`,
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Low',
        effort: 'Quick fix',
        seoImpact: 'Descriptions under 70 chars underutilize SERP real estate; over 165 chars truncate mid-sentence.',
        userImpact: 'Incomplete or vague preview snippet in search results.',
        detectedValue: `${page.metaDescriptionLength} chars: "${page.metaDescription}"`,
        expectedValue: '120–160 characters',
        evidence: `<meta name="description"> measured ${page.metaDescriptionLength} characters.`,
        codeLocation: `<head> — ${templateFile}`,
        problemCode: `<meta name="description" content="${page.metaDescription}" />`,
        fixedCode: `<meta name="description" content="${page.metaDescription.slice(0, 130).trim()} — Verified details, pricing, and expert guidance." />`,
        fixInstructions: [
          `Edit <meta name="description"> in ${templateFile} to stay within 120–160 characters.`,
          'Front-load key differentiators and end with an action-oriented phrase.'
        ],
        testingMethod: 'Re-audit URL and verify description character count is 120–160.',
        expectedResult: 'Clean, untruncated SERP descriptions.'
      });
    }

    if (page.metaDescription && (descMap.get(page.metaDescription.toLowerCase()) || []).length > 1) {
      const dupDescPeers = descMap.get(page.metaDescription.toLowerCase()).filter((u) => u !== page.url);
      const strippedSelf = page.url.replace(/\/$/, '');
      const isTrailingSlashMirror = dupDescPeers.some((peer) => peer.replace(/\/$/, '') === strippedSelf);
      if (!isTrailingSlashMirror) {
        addIssue({
          category: 'On-Page / Organic SEO',
          ruleCode: 'DUPLICATE_META_DESCRIPTION',
          title: 'Duplicate meta description shared across distinct URLs',
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'Medium',
          effort: 'Quick fix',
          seoImpact: 'Shared meta descriptions dilute page differentiation in SERPs and reduce click-through rates.',
          userImpact: 'Searchers see identical snippet copy for different pages and struggle to pick the right result.',
          detectedValue: `Shared with ${dupDescPeers.slice(0, 2).join(', ')}`,
          expectedValue: `Unique 120–160 character meta description tailored to ${topicHint}`,
          evidence: `Exact meta description collision detected across ${dupDescPeers.length + 1} URLs.`,
          codeLocation: `<head> — ${templateFile}`,
          problemCode: `<meta name="description" content="${page.metaDescription}" />`,
          fixedCode: `<meta name="description" content="${topicHint}: verified scope, transparent pricing, and direct booking on ${domain.split(':')[0]}." />`,
          fixInstructions: [
            `Write a unique description for ${page.url} highlighting its specific offer (${topicHint}).`,
            `Differentiate it from ${dupDescPeers[0]}.`
          ],
          testingMethod: 'Re-run TruthSEO crawl and verify 0 duplicate meta description warnings.',
          expectedResult: 'Distinct, high-CTR SERP snippets for every indexable page.'
        });
      }
    }

    if (page.contentHash && page.wordCount > 40 && (hashMap.get(page.contentHash) || []).length > 1) {
      const dupContentPeers = hashMap.get(page.contentHash).filter((u) => u !== page.url);
      const strippedSelf = page.url.replace(/\/$/, '');
      const isTrailingSlashMirror = dupContentPeers.some((peer) => peer.replace(/\/$/, '') === strippedSelf);
      if (!isTrailingSlashMirror) {
        addIssue({
          category: 'Content Quality',
          ruleCode: 'DUPLICATE_CONTENT_HASH',
          title: 'Exact duplicate body content across distinct URLs',
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'High',
          effort: 'Content rewrite',
          seoImpact: 'Near-identical pages split link equity and risk search engine canonicalization or crawl-budget waste.',
          userImpact: 'Visitors clicking different navigation links land on repetitive copy.',
          detectedValue: `${page.wordCount} words identical to ${dupContentPeers[0]}`,
          expectedValue: 'Unique primary body content or rel="canonical" consolidation',
          evidence: `Content hash ${page.contentHash.slice(0, 12)} matched across ${dupContentPeers.length + 1} URLs.`,
          codeLocation: `<main> — ${templateFile}`,
          problemCode: `<!-- Identical content hash (${page.wordCount} words) shared with ${dupContentPeers[0]} -->`,
          fixedCode: `<link rel="canonical" href="${dupContentPeers[0]}" />\n<!-- Or rewrite ${page.url} with unique local/topic details -->`,
          fixInstructions: [
            `Either consolidate ${page.url} to ${dupContentPeers[0]} via 301 redirect / rel="canonical", or author unique page copy.`
          ],
          testingMethod: 'Re-run TruthSEO crawl and verify unique content hashes across indexable URLs.',
          expectedResult: 'Consolidated ranking authority and zero duplicate-content dilution.'
        });
      }
    }

    // 7b. OpenGraph & Twitter Social Card Verification (when ogTags metadata was collected)
    if (page.indexable && page.ogTags && typeof page.ogTags === 'object') {
      const missingOg = [];
      if (!page.ogTags['og:title']) missingOg.push('og:title');
      if (!page.ogTags['og:description']) missingOg.push('og:description');
      if (!page.ogTags['og:image']) missingOg.push('og:image');
      const hasTwitterCard = Boolean(page.twitterTags && page.twitterTags['twitter:card']);
      if (missingOg.length >= 2 || (!hasTwitterCard && missingOg.length >= 1)) {
        addIssue({
          category: 'Off-Page SEO',
          ruleCode: 'MISSING_SOCIAL_META',
          title: `Incomplete OpenGraph / Social share metadata (${missingOg.join(', ') || 'twitter:card'})`,
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'Low',
          effort: 'Quick fix',
          seoImpact: 'Missing OG/Twitter cards degrade link previews on Slack, WhatsApp, LinkedIn, and X, reducing referral traffic.',
          userImpact: 'Shared links render as plain unformatted URLs without title, summary, or preview image.',
          detectedValue: `Missing: ${[...missingOg, ...(!hasTwitterCard ? ['twitter:card'] : [])].join(', ')}`,
          expectedValue: 'og:title, og:description, og:image, and twitter:card="summary_large_image"',
          evidence: `Inspected <head> meta properties on ${page.url}.`,
          codeLocation: `<head> — ${templateFile}`,
          problemCode: `<!-- Missing social share tags on ${page.url} -->`,
          fixedCode: `<meta property="og:type" content="website" />\n<meta property="og:title" content="${page.title || topicHint}" />\n<meta property="og:description" content="${page.metaDescription || `Explore ${topicHint} on ${domain.split(':')[0]}.`}" />\n<meta property="og:image" content="${new URL(normalizedRoot).origin}/og-cover.jpg" />\n<meta name="twitter:card" content="summary_large_image" />`,
          fixInstructions: [
            `Add og:title, og:description, og:image (1200×630), and twitter:card to <head> in ${templateFile}.`
          ],
          testingMethod: 'Inspect rendered <head> or validate with OpenGraph debugger.',
          expectedResult: 'Rich, clickable social link cards across messaging and social platforms.'
        });
      }
    }

    // 8. Canonical Tag Check
    if (!page.canonicalUrl && page.indexable) {
      addIssue({
        category: 'Technical SEO',
        ruleCode: 'CANONICAL_MISSING',
        title: 'Missing rel="canonical" link tag',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Medium',
        effort: 'Quick fix',
        seoImpact: 'UTM query parameters, trailing-slash variants, or uppercase URLs can split ranking signals across duplicate URLs.',
        userImpact: 'Search engines may surface messy tracking URLs instead of the clean canonical address.',
        detectedValue: 'No <link rel="canonical"> found',
        expectedValue: `<link rel="canonical" href="${page.url}" />`,
        evidence: `Parsed <head> on ${page.url}: rel="canonical" absent.`,
        codeLocation: `<head> — ${templateFile}`,
        problemCode: `<head>\n  <title>${page.title || ''}</title>\n</head>`,
        fixedCode: `<head>\n  <title>${page.title || ''}</title>\n  <link rel="canonical" href="${page.url}" />\n</head>`,
        fixInstructions: [
          `Add a self-referencing <link rel="canonical" href="${page.url}" /> inside <head>.`,
          'Always use absolute URLs (including https:// and preferred host) without tracking query strings.'
        ],
        testingMethod: 'Inspect <link rel="canonical"> in HTML source.',
        expectedResult: 'Consolidated link equity and prevention of parameter-based duplicate indexing.'
      });
    }

    // 9. H1 & Heading Hierarchy Checks
    if (!page.spaShellSuspected) {
      if (page.h1Count === 0) {
        addIssue({
          category: 'On-Page / Organic SEO',
          ruleCode: 'H1_MISSING',
          title: 'Missing primary <h1> heading on page',
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'High',
          effort: 'Quick fix',
          seoImpact: 'Weakens topical hierarchy and primary on-page keyword clarity for crawlers.',
          userImpact: 'Screen-reader users and visual scanners lack a clear top-level page heading.',
          detectedValue: '0 <h1> elements',
          expectedValue: `Exactly 1 descriptive <h1> matching "${topicHint}"`,
          evidence: `Found ${page.headings.length} subheadings on ${page.url}, but zero <h1> tags.`,
          codeLocation: `<main> — ${templateFile}`,
          problemCode: `<main>\n  <h2>${page.headings[0]?.text || 'Welcome'}</h2>\n</main>`,
          fixedCode: `<main>\n  <h1>${topicHint}</h1>\n  <h2>${page.headings[0]?.text || 'Overview'}</h2>\n</main>`,
          fixInstructions: [
            `Add a single visible <h1> near the top of <main> in ${templateFile}.`,
            'Align the H1 closely with user search intent and keep all subsections as H2–H3.'
          ],
          testingMethod: 'Run document.querySelectorAll("h1").length in DevTools — expect 1.',
          expectedResult: 'Clear semantic outline for both search bots and assistive technologies.'
        });
      } else if (page.h1Count > 1) {
        addIssue({
          category: 'On-Page / Organic SEO',
          ruleCode: 'MULTIPLE_H1',
          title: `Multiple <h1> tags detected (${page.h1Count} H1s) diluting heading hierarchy`,
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'Medium',
          effort: 'Quick fix',
          seoImpact: 'Dilutes primary document topic focus when multiple competing headings are marked as H1.',
          userImpact: 'Confuses screen-reader heading navigation landmarks.',
          detectedValue: `${page.h1Count} H1 tags: "${page.h1Text}"`,
          expectedValue: '1 primary <h1> followed by logical <h2> and <h3> sections',
          evidence: `Detected H1 list on ${page.url}: ${page.h1Text}`,
          codeLocation: `<body> — ${templateFile}`,
          problemCode: page.headings.filter((h) => h.tag === 'h1').map((h) => `<h1>${h.text}</h1>`).join('\n'),
          fixedCode: page.headings.filter((h) => h.tag === 'h1').map((h, i) => i === 0 ? `<h1>${h.text}</h1>` : `<h2>${h.text}</h2>`).join('\n'),
          fixInstructions: [
            `Keep only the primary topic heading as <h1> in ${templateFile}.`,
            'Demote secondary banner or section headings from <h1> to <h2>.'
          ],
          testingMethod: 'Verify single <h1> and sequential H2->H3 hierarchy.',
          expectedResult: 'Clean WCAG & SEO document outline.'
        });
      }

      // Check skipped heading levels (e.g. H1 -> H4)
      for (let i = 1; i < page.headings.length; i++) {
        const prevLevel = Number(page.headings[i - 1].tag.slice(1));
        const currLevel = Number(page.headings[i].tag.slice(1));
        if (currLevel - prevLevel > 1) {
          addIssue({
            category: 'Accessibility',
            ruleCode: 'HEADING_SKIP',
            title: `Skipped heading hierarchy level (<${page.headings[i - 1].tag}> jumped directly to <${page.headings[i].tag}>)`,
            affectedUrl: page.url,
            httpStatus: String(page.httpStatus),
            severity: 'Low',
            effort: 'Quick fix',
            seoImpact: 'Breaks clean semantic sub-topic nesting used by passage-ranking parsers.',
            userImpact: 'Screen reader users navigating by heading level may assume intermediate sections are missing.',
            detectedValue: `<${page.headings[i - 1].tag}>${page.headings[i - 1].text}</${page.headings[i - 1].tag}> followed by <${page.headings[i].tag}>${page.headings[i].text}</${page.headings[i].tag}>`,
            expectedValue: `Follow <h${prevLevel}> with <h${prevLevel + 1}> (style visual font size with CSS, not skipped tags)`,
            evidence: `Heading sequence on ${page.url}: ${page.headings.map((h) => h.tag.toUpperCase()).join(' -> ')}`,
            codeLocation: `${templateFile}`,
            problemCode: `<${page.headings[i].tag}>${page.headings[i].text}</${page.headings[i].tag}>`,
            fixedCode: `<h${prevLevel + 1} class="text-base font-semibold">${page.headings[i].text}</h${prevLevel + 1}>`,
            fixInstructions: [
              `Change <${page.headings[i].tag}> to <h${prevLevel + 1}> in ${templateFile}.`,
              'Apply Tailwind/CSS classes if you want smaller visual typography.'
            ],
            testingMethod: 'Audit page with axe-core or Lighthouse Accessibility.',
            expectedResult: 'Sequential, accessible H1->H2->H3 outline.'
          });
          break;
        }
      }
    }

    // 10. Accessibility: Missing html[lang], Missing viewport, Missing image alt, Form inputs without labels, Missing skip link
    if (!page.lang) {
      addIssue({
        category: 'Accessibility',
        ruleCode: 'HTML_LANG_MISSING',
        title: 'Missing lang attribute on <html> root element (WCAG 3.1.1)',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Medium',
        effort: 'Quick fix',
        seoImpact: 'Clarifies primary document language for international indexing and voice search.',
        userImpact: 'Screen readers cannot select the correct pronunciation engine, misreading content aloud.',
        detectedValue: '<html> (no lang attribute)',
        expectedValue: '<html lang="en"> (or appropriate BCP-47 language tag)',
        evidence: `Root <html> tag on ${page.url} has no lang attribute.`,
        codeLocation: `Line 2, ${templateFile}`,
        problemCode: `<html>`,
        fixedCode: `<html lang="en">`,
        fixInstructions: [
          `Add lang="en" (or the page's exact language code) to the root <html> element in ${templateFile}.`
        ],
        testingMethod: 'Inspect document.documentElement.lang in browser console.',
        expectedResult: 'WCAG 2.2 Level A 3.1.1 compliance and accurate voice-interface pronunciation.'
      });
    }

    if (!page.viewport) {
      addIssue({
        category: 'UX / Performance',
        ruleCode: 'VIEWPORT_MISSING',
        title: 'Missing mobile <meta name="viewport"> tag',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'High',
        effort: 'Quick fix',
        seoImpact: 'Google uses mobile-first indexing; pages without a responsive viewport fail mobile usability checks.',
        userImpact: 'Mobile visitors see zoomed-out desktop text requiring horizontal pinch-scrolling and tiny tap targets.',
        detectedValue: 'Missing <meta name="viewport">',
        expectedValue: '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
        evidence: `No viewport meta declaration found in <head> of ${page.url}.`,
        codeLocation: `<head> — ${templateFile}`,
        problemCode: `<head>\n  <meta charset="UTF-8" />\n</head>`,
        fixedCode: `<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n</head>`,
        fixInstructions: [
          `Insert <meta name="viewport" content="width=device-width, initial-scale=1.0" /> inside <head> of ${templateFile}.`,
          'Do NOT set maximum-scale=1 or user-scalable=no so low-vision users can zoom freely.'
        ],
        testingMethod: 'Emulate a 375px mobile screen in DevTools and verify responsive reflow.',
        expectedResult: 'Mobile-first indexing readiness and comfortable mobile tap targets.'
      });
    }

    for (const img of page.images || []) {
      if (!img.hasAlt) {
        const dedupeKey = img.src || img.rawHtml;
        if (seenBoilerplateAltSrc.has(dedupeKey)) continue;
        seenBoilerplateAltSrc.add(dedupeKey);

        const fileName = (img.rawSrc || 'image').split('/').pop() || 'image';
        const cleanAlt = `${fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]/g, ' ')} — ${topicHint}`;
        const cleanImgFixed = /\balt\s*=\s*["'][^"']*["']/i.test(img.rawHtml)
          ? img.rawHtml.replace(/\balt\s*=\s*["'][^"']*["']/i, `alt="${cleanAlt}"`)
          : img.rawHtml.replace(/<img\b/i, `<img alt="${cleanAlt}"`);

        addIssue({
          category: 'Accessibility',
          ruleCode: 'IMG_ALT_MISSING',
          title: `Image missing descriptive alt text (${fileName})`,
          affectedUrl: page.url,
          targetResource: img.src,
          httpStatus: String(page.httpStatus),
          severity: 'Medium',
          effort: 'Quick fix',
          seoImpact: 'Prevents Google Images indexing and removes contextual visual relevance from surrounding copy.',
          userImpact: 'Blind and screen-reader users hear raw filenames or nothing at all (WCAG 1.1.1 failure).',
          detectedValue: img.rawHtml,
          expectedValue: `Descriptive alt="..." explaining the visual subject of ${fileName} (or aria-hidden="true" if purely decorative)`,
          evidence: `Line ${img.line} on ${page.url}: ${img.rawHtml}`,
          codeLocation: `Line ${img.line}, ${templateFile}`,
          problemCode: img.rawHtml,
          fixedCode: cleanImgFixed,
          fixInstructions: [
            `Locate ${fileName} at line ${img.line} of ${templateFile} (or shared header/nav component if global).`,
            `Add concise, factual alt text describing what the image shows in context of ${topicHint}.`,
            'Add loading="lazy" and explicit width/height attributes for below-the-fold images to prevent CLS.'
          ],
          testingMethod: 'Inspect <img> element in Accessibility tree to confirm accessible name.',
          expectedResult: 'WCAG 1.1.1 compliance and improved Google Image search visibility.'
        });
      }
    }

    for (const form of page.forms || []) {
      for (const badInput of form.inputsWithoutLabel) {
        const inputSig = badInput.rawHtml;
        if (seenBoilerplateInputSig.has(inputSig)) continue;
        seenBoilerplateInputSig.add(inputSig);

        // Reuse existing id="..." on the element if present so we NEVER produce duplicate id="" attributes!
        const existingIdMatch = badInput.rawHtml.match(/\bid\s*=\s*["']([^"']+)["']/i);
        const existingId = badInput.existingId || (existingIdMatch ? existingIdMatch[1] : '');
        const targetId = existingId || `field-${badInput.name.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'input'}`;

        // Build clean human-readable label text (prefer placeholder or humanized snake/kebab name; map "q" -> "Search")
        let humanLabel = (badInput.placeholder || '').replace(/\.{2,}$/, '').trim();
        if (!humanLabel) {
          const rawKey = badInput.name.toLowerCase();
          if (rawKey === 'q' || rawKey.includes('search')) humanLabel = 'Search Stays & Destinations';
          else if (rawKey === 'field' || rawKey === 'input') humanLabel = 'Select Category';
          else {
            humanLabel = badInput.name
              .replace(/^cu_/i, '')
              .replace(/[-_]+/g, ' ')
              .replace(/\b\w/g, (c) => c.toUpperCase())
              .trim();
          }
        }

        const fixedInputTag = existingId
          ? badInput.rawHtml
          : badInput.rawHtml.replace(/^<(input|select|textarea)\b/i, `<$1 id="${targetId}"`);

        addIssue({
          category: 'Accessibility',
          ruleCode: 'FORM_LABEL_MISSING',
          title: `Form control "${badInput.name}" missing programmatic <label> (WCAG 1.3.1 / 3.3.2)`,
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'Medium',
          effort: 'Quick fix',
          seoImpact: 'Poor form usability hurts conversion engagement metrics on landing pages.',
          userImpact: 'Screen readers cannot announce what data the field expects; placeholders vanish as soon as typing begins.',
          detectedValue: badInput.rawHtml,
          expectedValue: `<label for="${targetId}">${humanLabel}</label> paired with id="${targetId}"`,
          evidence: `Unlabeled form control at line ${badInput.line} on ${page.url}: ${badInput.rawHtml}`,
          codeLocation: `Line ${badInput.line}, ${templateFile}`,
          problemCode: badInput.rawHtml,
          fixedCode: `<label for="${targetId}" class="form-label">${humanLabel}</label>\n${fixedInputTag}`,
          fixInstructions: [
            `Open ${templateFile} (or shared search/booking header partial) at line ${badInput.line}.`,
            `Add <label for="${targetId}">${humanLabel}</label> (or class="visually-hidden" if compact search bar) linked to id="${targetId}".`,
            'Do not rely solely on placeholder attributes as labels.'
          ],
          testingMethod: 'Click the visible label text in a browser — focus must jump into the input box.',
          expectedResult: 'Accessible, keyboard- and screen-reader-friendly lead & booking forms.'
        });
      }
    }

    // 11. Malformed / Invalid JSON-LD Structured Data Syntax Errors (Critical Rich-Results Blocker!)
    for (const badSchema of page.invalidJsonLdBlocks || []) {
      addIssue({
        category: 'Technical SEO',
        ruleCode: 'INVALID_JSON_LD_SYNTAX',
        title: `Broken JSON-LD Structured Data (Block #${badSchema.blockIndex}) — ${badSchema.errorMessage}`,
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Critical',
        effort: 'Developer required',
        seoImpact: 'Google Rich Results parser completely discards any application/ld+json script containing unescaped newlines, tabs, or syntax errors — wiping out Hotel, Product, Price, or Review rich snippets.',
        userImpact: 'Search listings lose star ratings, room prices, and availability rich snippets in Google Search.',
        detectedValue: `JSON.parse failed in ld+json block #${badSchema.blockIndex}: ${badSchema.errorMessage}`,
        expectedValue: 'Strictly valid RFC 8259 JSON generated via json_encode() / JSON.stringify() with no raw unescaped line breaks inside strings',
        evidence: `Line ~${badSchema.line} on ${page.url}: ${badSchema.errorMessage}`,
        codeLocation: `Line ${badSchema.line}, <script type="application/ld+json"> #${badSchema.blockIndex} in ${templateFile}`,
        problemCode: badSchema.problemExcerpt,
        fixedCode: badSchema.repairedExcerpt,
        fixInstructions: [
          `Open the backend template generating JSON-LD block #${badSchema.blockIndex} on ${page.url} (around line ${badSchema.line}).`,
          'Never concatenate raw database fields (such as streetAddress or description containing \\r\\n newlines or quotes) directly into a JSON string template.',
          'Build a native PHP array / JS object and serialize the entire payload with json_encode($schema, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) or JSON.stringify().',
          'Test the live URL in Google Rich Results Test to verify all @graph Hotel/FAQPage entities parse cleanly.'
        ],
        testingMethod: `Run Google Rich Results Test or JSON.parse() on all <script type="application/ld+json"> blocks on ${page.url}.`,
        expectedResult: 'Restored Hotel, Pricing, Rating, and FAQ Rich Snippets in Google SERPs.'
      });
    }

    // 11b. Canonical Tag Conflict Check (page canonical points to a different URL while returning 200)
    if (page.canonicalUrl && page.indexable) {
      let resolvedCanon = page.canonicalUrl;
      try { resolvedCanon = new URL(page.canonicalUrl, page.url).toString(); } catch { /* ignore */ }
      if (resolvedCanon !== page.url && resolvedCanon.replace(/\/$/, '') !== page.url.replace(/\/$/, '')) {
        addIssue({
          category: 'Technical SEO',
          ruleCode: 'NON_SELF_CANONICAL',
          title: 'Conflicting Canonical Signal — Page is indexable (200 OK) but canonicalizes to a different URL',
          affectedUrl: page.url,
          targetResource: resolvedCanon,
          httpStatus: String(page.httpStatus),
          severity: 'Medium',
          effort: 'Quick fix',
          seoImpact: 'Instructs Google to drop this URL from the index in favor of the canonical target, losing unique keyword rankings if unintentional.',
          userImpact: 'None directly, unless searchers cannot find this specific landing page in Google.',
          detectedValue: `<link rel="canonical" href="${page.canonicalUrl}"> on ${page.url}`,
          expectedValue: `<link rel="canonical" href="${page.url}" /> (unless intentional duplicate)`,
          evidence: `Page ${page.url} points rel="canonical" to ${resolvedCanon}.`,
          codeLocation: `<head> — ${templateFile}`,
          problemCode: `<link rel="canonical" href="${page.canonicalUrl}" />`,
          fixedCode: `<link rel="canonical" href="${page.url}" />`,
          fixInstructions: [
            `Verify whether ${page.url} is supposed to rank independently in Google.`,
            'If yes, update rel="canonical" to self-reference the exact current URL.',
            `If no, 301 redirect ${page.url} to ${resolvedCanon} or remove internal navigation links to this non-canonical variant.`
          ],
          testingMethod: 'Inspect <link rel="canonical"> in View Source and Google Search Console URL Inspection.',
          expectedResult: 'Unambiguous canonical indexing signals.'
        });
      }
    }

    // 11. Structured Data / FAQ Opportunity & Open Graph
    const detectedFaqs = extractQuestionsFromHtml(page.rawHtml);
    if (detectedFaqs.length >= 2 && !page.schemaTypes.includes('FAQPage')) {
      const schemaObj = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: detectedFaqs.slice(0, 3).map((q) => ({
          '@type': 'Question',
          name: q.question,
          acceptedAnswer: { '@type': 'Answer', text: q.answer }
        }))
      };
      addIssue({
        category: 'Technical SEO',
        ruleCode: 'MISSING_FAQ_SCHEMA',
        title: `Detected ${detectedFaqs.length} FAQ questions on page without FAQPage JSON-LD schema`,
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Medium',
        effort: 'Quick fix',
        seoImpact: 'Explicit FAQPage structured data helps search engines and AI answer engines extract verified Q&A entities accurately.',
        userImpact: 'Clearer structured answers in search and voice assistants.',
        detectedValue: `${detectedFaqs.length} question headings (${detectedFaqs.map((q) => `"${q.question}"`).join('; ')}) with 0 FAQPage schema`,
        expectedValue: 'Valid JSON-LD FAQPage matching visible on-page Q&A text',
        evidence: `Questions detected in HTML on ${page.url}: ${detectedFaqs.map((q) => q.question).join(' | ')}`,
        codeLocation: `<head> — ${templateFile}`,
        problemCode: `<!-- Visible FAQ headings present, but no application/ld+json FAQPage block -->`,
        fixedCode: `<script type="application/ld+json">\n${JSON.stringify(schemaObj, null, 2)}\n</script>`,
        fixInstructions: [
          `Copy the generated FAQPage JSON-LD snippet above (built directly from the ${detectedFaqs.length} questions detected on ${page.url}).`,
          `Paste it into the <head> or body of ${templateFile}.`,
          'Ensure the JSON-LD text stays strictly identical to the visible answers on the page.'
        ],
        testingMethod: 'Validate URL in Schema Markup Validator (validator.schema.org).',
        expectedResult: 'Machine-readable Q&A entities for search engines and voice assistants.'
      });
    }

    if (Object.keys(page.ogTags || {}).length === 0) {
      addIssue({
        category: 'Technical SEO',
        ruleCode: 'MISSING_OPEN_GRAPH',
        title: 'Missing Open Graph (og:title, og:description, og:image) & social preview tags',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Low',
        effort: 'Quick fix',
        seoImpact: 'Improves social/Slack/LinkedIn share click-through and referral traffic signals.',
        userImpact: 'Shared links appear as bare URLs without rich preview cards.',
        detectedValue: '0 Open Graph meta tags',
        expectedValue: 'og:title, og:description, og:url, og:image, and twitter:card',
        evidence: `No <meta property="og:*"> tags detected on ${page.url}.`,
        codeLocation: `<head> — ${templateFile}`,
        problemCode: `<title>${page.title || topicHint}</title>`,
        fixedCode: `<meta property="og:title" content="${page.title || topicHint}" />\n<meta property="og:description" content="${page.metaDescription || `Learn more about ${topicHint}`}" />\n<meta property="og:url" content="${page.url}" />\n<meta name="twitter:card" content="summary_large_image" />`,
        fixInstructions: [
          `Add Open Graph and Twitter Card meta tags inside <head> of ${templateFile}.`,
          'Include a 1200×630px og:image URL for rich social previews.'
        ],
        testingMethod: 'Inspect social meta tags or preview in OpenGraph.xyz.',
        expectedResult: 'High-trust visual preview cards across social and messaging platforms.'
      });
    }

    // 12. Orphan Page Detection
    if (page.isOrphan) {
      addIssue({
        category: 'Technical SEO',
        ruleCode: 'ORPHAN_PAGE',
        title: 'Orphan page — Listed in XML sitemap but receives 0 internal links',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'High',
        effort: 'Quick fix',
        seoImpact: 'Orphan pages receive zero internal PageRank/link equity and are treated by search engines as low-importance.',
        userImpact: 'Visitors browsing the website navigation can never discover this page.',
        detectedValue: '0 inbound internal anchor links across crawled pages',
        expectedValue: 'At least 2–3 contextual internal links from related hub/navigation pages',
        evidence: `${page.url} was discovered via sitemap.xml, while 0 crawled pages linked to it.`,
        codeLocation: `Navigation / Hub page linking to ${templateFile}`,
        problemCode: `<!-- 0 internal <a href="${new URL(page.url).pathname}"> links found across site -->`,
        fixedCode: `<p>Review our full coverage terms in <a href="${new URL(page.url).pathname}">${page.title || topicHint}</a>.</p>`,
        fixInstructions: [
          `Add contextual links pointing to ${page.url} from relevant service, pricing, or footer pages.`,
          'Use descriptive anchor text matching the target page topic rather than generic anchors.',
          'Re-crawl the site to confirm inbound internal link count >= 2.'
        ],
        testingMethod: 'Run TruthSEO crawl and verify Orphan status clears.',
        expectedResult: 'Stronger internal link equity flow and user discoverability.'
      });
    }

    // 13. Proper Page Content Execution — Empty / Near-Empty / Thin / Shallow pages
    const pageStatusOk = Number(page.httpStatus || 0) >= 200 && Number(page.httpStatus || 0) < 400;
    const cleanBody = (page.bodyText || '').replace(/\s+/g, ' ').trim();
    if (pageStatusOk && page.spaShellSuspected) {
      addIssue({
        category: 'Content Quality',
        ruleCode: 'JS_RENDER_SHELL_CONTENT',
        title: 'JavaScript-only or inaccessible page content — No meaningful HTML copy available to verify',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'High',
        complianceState: 'Requires render verification',
        effort: 'Developer required',
        seoImpact: 'If Googlebot cannot render equivalent content, the page has no reliable topical relevance and cannot satisfy people-first content requirements.',
        userImpact: 'Visitors may see a blank/loading shell, or content that depends on client-side JavaScript and slows down or fails on real devices.',
        detectedValue: `0 meaningful static HTML words (JS shell suspected); ${page.headings?.length || 0} static headings`,
        expectedValue: 'Primary copy, headings, internal links, FAQs, pricing/location facts and structured data available in server-rendered or reliably pre-rendered HTML',
        evidence: `Fetched ${page.url}: static HTML contains ${page.wordCount} words, ${page.headings?.length || 0} headings, ${(page.schemaTypes || []).length} schema types. SPA shell root detected.`,
        codeLocation: `HTML shell / JS bundle — ${templateFile}`,
        problemCode: `<div id="root"></div>\n<script src="/assets/app.js"></script>`,
        fixedCode: `<main>\n  <h1>${topicHint}</h1>\n  <p><!-- Server-render the primary answer, verified facts, pricing/timings and next step here --></p>\n</main>`,
        fixInstructions: [
          'Ensure the page has server-rendered, statically generated or reliably pre-rendered primary content.',
          'Do not rely on client-side useEffect/localStorage/API calls to reveal the main answer or navigation links.',
          'Add meaningful static headings, copy, breadcrumb links and JSON-LD to the initial HTML response.',
          'Verify with curl (no JS) and Google Rich Results Test / URL Inspection.'
        ],
        testingMethod: 'curl -s <url> | compare main copy/headings/schema against rendered DOM; then GSC URL Inspection → View crawled page.',
        expectedResult: 'Googlebot and users receive the same primary content without depending on JavaScript execution.'
      });
    } else if (pageStatusOk && page.wordCount === 0) {
      addIssue({
        category: 'Content Quality',
        ruleCode: 'EMPTY_CONTENT',
        title: 'Zero-content page — HTTP response has no extractable body copy',
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: 'Critical',
        complianceState: 'Confirmed issue',
        effort: 'Medium',
        seoImpact: 'A page with zero unique content cannot rank, cannot satisfy people-first intent, wastes crawl budget, and may be treated as a soft-404/thin template by Google systems.',
        userImpact: 'Visitors get nothing: no answer, no next step, no route, price, timing, or trust proof — they return to search results immediately.',
        detectedValue: `0 extractable body words; ${page.headings?.length || 0} headings; ${page.images?.length || 0} images; body preview: "${cleanBody.slice(0, 80)}"`,
        expectedValue: 'Visible, unique, intent-matching main content in the HTML response (or a deliberate 301/410 if the page should not exist)',
        evidence: `Crawled ${page.url}: word count 0, title "${page.title || 'EMPTY'}", H1 "${page.h1Texts?.[0] || 'none'}", status ${page.httpStatus}.`,
        codeLocation: `<main> / page template body — ${templateFile}`,
        problemCode: `<main>\n  <!-- Empty template output: no visible copy, no FAQs, no verified facts -->\n</main>`,
        fixedCode: `<main>\n  <h1>${topicHint}</h1>\n  <p>Start with a direct, useful answer, then add verified routes, timings, prices, eligibility, booking steps and 3–5 genuine FAQs drawn from first-hand/local knowledge.</p>\n  <h2>Common Questions</h2>\n</main>`,
        fixInstructions: [
          'First verify this URL should exist. If the property/service was removed, return 410 or 301 to the closest relevant live equivalent instead of an empty page.',
          'If the page should exist, publish unique, accurate main content: what it is, who it is for, verified facts, location/route, price/timing/eligibility, FAQs, and a clear next step.',
          'Remove the URL from the XML sitemap until it has unique, indexable content.',
          'Confirm the rebuilt page returns ≥200 words of visible human copy in raw HTML or reliably server-rendered HTML.'
        ],
        testingMethod: 'Re-crawl and verify word count > 0, one H1, unique title/meta, then use GSC URL Inspection.',
        expectedResult: 'Either the page is properly removed from the index, or it becomes a useful people-first page with measurable impressions/clicks.'
      });
    } else if (pageStatusOk && page.wordCount > 0 && page.wordCount < 200) {
      const isCriticallyThin = page.wordCount < 80;
      const isSeverelyThin = page.wordCount >= 80 && page.wordCount < 120;
      const severity = isCriticallyThin ? 'High' : isSeverelyThin ? 'Medium' : 'Low';
      addIssue({
        category: 'Content Quality',
        ruleCode: 'THIN_CONTENT',
        title: `${isCriticallyThin ? 'Near-zero' : 'Thin'} page content (${page.wordCount} words) — Missing unique user value`,
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity,
        complianceState: 'Needs human review',
        effort: 'Medium',
        seoImpact: 'Google Helpful Content and spam systems devalue pages that exist only to capture a keyword, template variations with little unique value, and pages that leave searchers without a complete answer.',
        userImpact: 'Visitors cannot decide or act: they must search again for prices, timings, routes, eligibility, booking rules, or trust proof.',
        detectedValue: `${page.wordCount} words of body copy (${cleanBody.split('.').filter(Boolean).length || 0} sentences); ${page.headings?.length || 0} headings`,
        expectedValue: 'Unique, intent-complete, people-first copy — usually ≥350 words for destination/service pages, with verified local facts, FAQs, and clear next steps',
        evidence: `Extracted ${page.wordCount} body words on ${page.url}: "${cleanBody.slice(0, 180)}${cleanBody.length > 180 ? '…' : ''}"`,
        codeLocation: `<main> content — ${templateFile}`,
        problemCode: `<p>${cleanBody.slice(0, 120)}</p>\n<!-- Template output with no verified local value -->`,
        fixedCode: `<main>\n  <h2>Direct answer</h2>\n  <p>Put the verified answer first, then the exact route/timings/prices/eligibility that competitors usually omit.</p>\n  <h2>Practical details</h2>\n  <ul>\n    <li>Route / reach</li>\n    <li>Timings / price / eligibility</li>\n    <li>Booking / next step</li>\n  </ul>\n  <h2>Frequently asked questions</h2>\n</main>`,
        fixInstructions: [
          `Rewrite ${page.url} for the user's actual decision, not for keyword density: verified route, timings, prices, eligibility, booking steps, local proof and 3–5 real FAQs.`,
          'If this is a template-generated listing with no unique inventory/facts, consolidate it into the parent hub with 301/canonical — do not thin-expand hundreds of doorway pages.',
          'Add original photos, real phone/address/policy details for the property/destination where applicable, and cite primary sources for factual claims.',
          'Keep the page indexable only if it contains unique, satisfying value; otherwise noindex or consolidate.'
        ],
        testingMethod: 'Compare raw HTML word count (≥350 recommended), verify no duplicate hash, then re-run the page audit and manually read the page as a first-time visitor.',
        expectedResult: 'More complete answers, better engagement, reduced pogo-sticking, stronger eligibility for rankings and rich results.'
      });
    }

    // 14. AI Content & Trust Review Module
    const matchedAiPhrases = [];
    for (const pat of AI_FILLER_PATTERNS) {
      const m = (page.bodyText || '').match(pat.regex) || (page.metaDescription || '').match(pat.regex);
      if (m) matchedAiPhrases.push({ phrase: m[0], label: pat.label });
    }

    const hasAuthorOrDate = /by\s+[a-z]+\s+[a-z]+|published|updated|author/i.test(page.bodyText || '') ||
      page.schemaTypes.includes('Article');

    if (matchedAiPhrases.length > 0) {
      const riskLabel = matchedAiPhrases.length >= 2 ? 'High generic-language risk' : 'Possible AI-assisted content';
      page.aiRiskLabel = riskLabel;
      addIssue({
        category: 'AI-Content Risk',
        ruleCode: 'AI_GENERIC_LANGUAGE_RISK',
        title: `${riskLabel} — Detected ${matchedAiPhrases.length} low-value AI/filler pattern(s) without first-hand E-E-A-T evidence`,
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: matchedAiPhrases.length >= 3 ? 'High' : 'Medium',
        complianceState: 'Needs human review',
        effort: 'Medium',
        seoImpact: 'Google notes automation is not automatically spam, but generic unoriginal filler lacking Experience, Expertise, Authoritativeness, and Trustworthiness (E-E-A-T) underperforms under Helpful Content systems.',
        userImpact: 'Readers immediately sense templated filler language, unsupported claims, and missing real-world proof, eroding brand trust.',
        detectedValue: matchedAiPhrases.map((x) => `"${x.phrase}" (${x.label})`).join('; ') + (hasAuthorOrDate ? '' : ' + Missing author credentials/publish date'),
        expectedValue: 'First-hand human expertise, named author credentials, cited primary data, and concrete field examples',
        evidence: `Matched patterns in content of ${page.url}: ${matchedAiPhrases.map((x) => `"${x.phrase}"`).join(', ')}. Author/date attribution detected: ${hasAuthorOrDate ? 'Yes' : 'No'}.`,
        codeLocation: `<article> / body copy — ${templateFile}`,
        problemCode: `<p>In today's fast-paced world, unlock the power of... Ask ChatGPT for generic checklists...</p>`,
        fixedCode: `<p class="byline">Reviewed by [Name, Credential/License #] · Updated ${new Date().toISOString().split('T')[0]}</p>\n<p>Based on [X] real customer projects completed in [Location/Year], we measured [specific metric] (Source: [Primary Citation]). Here is the exact step-by-step field checklist...</p>`,
        fixInstructions: [
          'Remove generic filler openings ("In today\'s fast-paced world", "Unlock the power of", "delve", "Ask ChatGPT", "In conclusion").',
          'Add a named human author/reviewer byline with verifiable domain credentials and Published/Updated dates.',
          'Replace unsupported claims with specific measurements, original screenshots/photos, case studies, and cited primary sources.',
          'Note: AI detection is probabilistic — treat this as an editorial E-E-A-T & originality review signal.'
        ],
        testingMethod: 'Have a subject-matter expert verify every factual claim and re-run TruthSEO AI-Content Review.',
        expectedResult: 'Authentic E-E-A-T trust signals aligned with Google Helpful Content guidelines.'
      });
    } else {
      page.aiRiskLabel = 'Low originality risk';
    }

    // 15. Slow Page Response Time Check
    if (page.responseTimeMs > 1200) {
      addIssue({
        category: 'UX / Performance',
        ruleCode: 'SLOW_SERVER_TTFB',
        title: `Slow server response time (${page.responseTimeMs}ms TTFB)`,
        affectedUrl: page.url,
        httpStatus: String(page.httpStatus),
        severity: page.responseTimeMs > 2500 ? 'High' : 'Medium',
        effort: 'Developer required',
        seoImpact: 'High Time-to-First-Byte directly degrades Largest Contentful Paint (LCP) Core Web Vitals and slows bot crawl rate.',
        userImpact: 'Users experience sluggish blank screens and higher bounce rates.',
        detectedValue: `${page.responseTimeMs}ms`,
        expectedValue: '< 500ms server response time with HTTP caching & Brotli/Gzip compression',
        evidence: `Measured ${page.responseTimeMs}ms HTTP response on ${page.url}. Cache-Control: ${page.securityHeaders.cacheControl || 'none'}.`,
        codeLocation: 'Server / CDN caching & DB query layer',
        problemCode: `Cache-Control: no-store (dynamic uncached render taking ${page.responseTimeMs}ms)`,
        fixedCode: `Cache-Control: public, s-maxage=300, stale-while-revalidate=3600`,
        fixInstructions: [
          'Profile backend database queries and third-party synchronous API calls on this route.',
          'Enable Brotli/Gzip compression and CDN edge caching (stale-while-revalidate) for public HTML.',
          'Serve hero images in compressed WebP/AVIF under 200 KB.'
        ],
        testingMethod: `Measure curl -o /dev/null -s -w "%{time_starttransfer}\\n" ${page.url} (< 0.5s).`,
        expectedResult: 'Faster LCP Core Web Vitals and snappier user navigation.'
      });
    }

    // 16. Real Headless Chromium Telemetry Checks (Lab LCP, CLS, WCAG Contrast, Mobile Tap Targets, Viewport Overflow, JS Runtime Errors)
    if (page.browserTelemetry && !page.browserTelemetry.error) {
      const bt = page.browserTelemetry;

      if (bt.lcpMs && bt.lcpMs > 2500) {
        addIssue({
          category: 'UX / Performance',
          ruleCode: 'POOR_LAB_LCP',
          title: `Slow Largest Contentful Paint (${(bt.lcpMs / 1000).toFixed(2)}s Lab LCP in Mobile Chromium)`,
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: bt.lcpMs > 4000 ? 'High' : 'Medium',
          effort: 'Developer required',
          seoImpact: 'LCP > 2.5s fails Google Core Web Vitals Good threshold, hurting mobile Page Experience competitiveness.',
          userImpact: 'Mobile visitors stare at an incomplete hero section before the main visual content finishes painting.',
          detectedValue: `Lab LCP: ${bt.lcpMs}ms (${(bt.lcpMs / 1000).toFixed(2)}s) · Element: ${bt.lcpElement || 'hero element'}`,
          expectedValue: 'LCP <= 2,500ms (2.5s) on 390×844 mobile viewport',
          evidence: `Measured in headless Chromium (390×844 mobile viewport) on ${page.url}: LCP=${bt.lcpMs}ms, FCP=${bt.fcpMs || 'N/A'}ms, TBT=${bt.tbtMs || 0}ms.`,
          codeLocation: `Hero / LCP element (${bt.lcpElement || 'above-the-fold'}) — ${templateFile}`,
          problemCode: `<img src="hero-banner.jpg" loading="lazy" /> <!-- Unpreloaded or render-blocked LCP element -->`,
          fixedCode: `<link rel="preload" as="image" href="/assets/hero-banner.webp" fetchpriority="high" />\n<img src="/assets/hero-banner.webp" fetchpriority="high" width="1200" height="630" alt="${topicHint}" />`,
          fixInstructions: [
            `Never put loading="lazy" on the primary above-the-fold LCP element (${bt.lcpElement || 'hero image'}).`,
            'Add fetchpriority="high" and <link rel="preload" as="image"> for the hero banner in compressed WebP/AVIF.',
            'Defer non-critical render-blocking CSS/JS bundles in <head>.'
          ],
          testingMethod: 'Run TruthSEO Chromium Audit or Lighthouse Mobile and confirm LCP <= 2.5s.',
          expectedResult: 'Passing Core Web Vitals LCP and faster perceived mobile load.'
        });
      }

      if (typeof bt.cls === 'number' && bt.cls > 0.1) {
        addIssue({
          category: 'UX / Performance',
          ruleCode: 'HIGH_LAB_CLS',
          title: `High Cumulative Layout Shift (CLS = ${bt.cls}) detected in Mobile Chromium`,
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: bt.cls > 0.25 ? 'High' : 'Medium',
          effort: 'Quick fix',
          seoImpact: 'CLS > 0.10 fails Google Core Web Vitals visual stability threshold.',
          userImpact: 'Buttons and text jump unexpectedly on mobile while banners, fonts, or late-injected widgets load.',
          detectedValue: `Lab CLS: ${bt.cls}`,
          expectedValue: 'CLS <= 0.10',
          evidence: `Headless Chromium LayoutShift PerformanceObserver recorded CLS=${bt.cls} on ${page.url}.`,
          codeLocation: `Above-the-fold images, carousels, and font declarations — ${templateFile}`,
          problemCode: `<img src="banner.jpg" class="w-100" /> <!-- Missing intrinsic width/height aspect ratio -->`,
          fixedCode: `<img src="banner.jpg" width="1200" height="500" style="aspect-ratio: 1200 / 500; height: auto;" alt="${topicHint}" />`,
          fixInstructions: [
            'Set explicit width and height attributes (or CSS aspect-ratio) on every image, carousel container, and ad/promo banner.',
            'Use font-display: optional or size-adjusted fallback fonts to prevent font-swap reflow.'
          ],
          testingMethod: 'Reload on a 390×844 viewport and verify CLS <= 0.10.',
          expectedResult: 'Zero unexpected layout jumps during mobile load.'
        });
      }

      if (bt.hasHorizontalOverflow) {
        addIssue({
          category: 'UX / Performance',
          ruleCode: 'MOBILE_VIEWPORT_OVERFLOW',
          title: `Mobile horizontal scroll overflow (${bt.overflowPx}px wider than 390px viewport)`,
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'Medium',
          effort: 'Quick fix',
          seoImpact: 'Horizontal viewport overflow degrades Google mobile usability and increases mobile pogo-sticking.',
          userImpact: `Mobile users must pan sideways because page content expands ${bt.overflowPx}px past the screen edge.`,
          detectedValue: `scrollWidth exceeds 390px viewport by +${bt.overflowPx}px`,
          expectedValue: 'documentElement.scrollWidth <= window.innerWidth (0px horizontal overflow)',
          evidence: `Verified in 390×844 headless Chromium on ${page.url}: horizontal overflow = ${bt.overflowPx}px.`,
          codeLocation: `CSS layout container — ${templateFile}`,
          problemCode: `.container-fixed { min-width: ${390 + bt.overflowPx}px; }`,
          fixedCode: `html, body { max-width: 100%; overflow-x: clip; }\nimg, table, iframe { max-width: 100%; }`,
          fixInstructions: [
            'Inspect wide fixed-width elements, tables, or negative Bootstrap row margins in Chrome DevTools 390px device mode.',
            'Apply max-width: 100% and responsive flex/grid wrapping.'
          ],
          testingMethod: 'Check document.documentElement.scrollWidth <= window.innerWidth at 390px width.',
          expectedResult: 'Clean edge-to-edge mobile layout with zero sideways scrolling.'
        });
      }

      if (bt.contrastFailures && bt.contrastFailures.length > 0) {
        const worst = bt.contrastFailures[0];
        const isWhiteTextOnColoredBtn = /255,\s*255,\s*255/.test(worst.fg) && !/255,\s*255,\s*255/.test(worst.bg);
        const smartContrastFix = isWhiteTextOnColoredBtn
          ? `/* Keep white button text & darken brand background (e.g. deep saffron #b45309 = 5.02:1 AA) */\ncolor: #ffffff;\nbackground-color: #b45309;`
          : `/* Darken foreground text on light background (e.g. #b45309 = 5.02:1 AA or #1e293b = 12.6:1 AAA) */\ncolor: #b45309;\nbackground-color: ${worst.bg};`;

        addIssue({
          category: 'Accessibility',
          ruleCode: 'WCAG_CONTRAST_FAILURE',
          title: `Insufficient text color contrast (${bt.contrastFailures.length} element${bt.contrastFailures.length > 1 ? 's' : ''}, lowest ${worst.ratio}:1 < ${worst.required}:1)`,
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'Medium',
          effort: 'Quick fix',
          seoImpact: 'Poor readability hurts mobile user engagement and fails WCAG 2.1 AA accessibility audits.',
          userImpact: 'Low-vision users and mobile travelers reading in bright sunlight struggle to read low-contrast labels and CTAs.',
          detectedValue: bt.contrastFailures.slice(0, 3).map((c) => `"${c.text}" (${c.ratio}:1, fg ${c.fg} on bg ${c.bg})`).join('; '),
          expectedValue: `WCAG 1.4.3 AA contrast >= ${worst.required}:1 (4.5:1 normal text, 3.0:1 large text)`,
          evidence: `Computed CSS styles in headless Chromium on ${page.url}: ${worst.html} rendered ${worst.fg} on ${worst.bg} (${worst.ratio}:1).`,
          codeLocation: `CSS color tokens — ${templateFile}`,
          problemCode: `/* Rendered ${worst.ratio}:1 contrast on "${worst.text}" */\ncolor: ${worst.fg};\nbackground-color: ${worst.bg};`,
          fixedCode: smartContrastFix,
          fixInstructions: [
            `Update the CSS color token for ${bt.contrastFailures.slice(0, 3).map((c) => `"${c.text}"`).join(', ')} on ${page.url}.`,
            'Ensure white text on orange/amber brand buttons uses a darker shade (e.g., #b45309 or #9a3412) or dark text (#111827) so contrast >= 4.5:1.'
          ],
          testingMethod: 'Inspect computed contrast ratio in Chrome DevTools Accessibility picker (>= 4.5:1).',
          expectedResult: 'WCAG 1.4.3 AA readable typography and buttons.'
        });
      }

      if (bt.smallTapTargets && bt.smallTapTargets.length >= 2) {
        const sample = bt.smallTapTargets.slice(0, 3);
        const firstTap = sample[0];
        const fixedTapHtml = firstTap.html.includes('style="')
          ? firstTap.html.replace(/style="([^"]*)"/i, 'style="$1; min-width: 44px; min-height: 44px; padding: 8px 12px;"')
          : firstTap.html.replace(/^<([a-z0-9]+)/i, '<$1 style="min-width: 44px; min-height: 44px; padding: 8px 12px; display: inline-flex; align-items: center;"');

        addIssue({
          category: 'UX / Performance',
          ruleCode: 'SMALL_TAP_TARGETS',
          title: `Undersized mobile touch targets (${bt.smallTapTargets.length} controls smaller than 32×26px)`,
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'Low',
          effort: 'Quick fix',
          seoImpact: 'Cramped mobile links and icon buttons cause mis-taps and degrade mobile usability.',
          userImpact: 'Thumb navigation on smartphones accidentally triggers adjacent links or fails to register taps.',
          detectedValue: sample.map((t) => `"${t.label}" (${t.size})`).join('; '),
          expectedValue: 'Minimum 44×44px (WCAG 2.5.5) or >= 24×24px with spacing (WCAG 2.5.8)',
          evidence: `Measured bounding boxes in 390×844 Chromium on ${page.url}: ${sample.map((t) => `${t.html} -> ${t.size}`).join(' | ')}`,
          codeLocation: `Interactive links/buttons — ${templateFile}`,
          problemCode: firstTap.html,
          fixedCode: fixedTapHtml,
          fixInstructions: [
            'Add min-height: 44px; min-width: 44px; padding: 8px 12px; to mobile navigation links, pagination numbers, and footer links.',
            'Maintain at least 8px gap between adjacent interactive controls.'
          ],
          testingMethod: 'Emulate 390×844 mobile viewport in DevTools and verify touch targets >= 44×44px.',
          expectedResult: 'Effortless thumb-friendly mobile tapping.'
        });
      }

      if (bt.jsErrors && bt.jsErrors.length > 0) {
        addIssue({
          category: 'Technical SEO',
          ruleCode: 'JS_RUNTIME_CONSOLE_ERROR',
          title: `Uncaught JavaScript runtime exception during page load (${bt.jsErrors.length} error${bt.jsErrors.length > 1 ? 's' : ''})`,
          affectedUrl: page.url,
          httpStatus: String(page.httpStatus),
          severity: 'Medium',
          effort: 'Developer required',
          seoImpact: 'Uncaught JS exceptions can abort client-side UI hydration, interactive booking widgets, and Googlebot rendering.',
          userImpact: 'Interactive date-pickers, modals, or search filters may silently stop responding.',
          detectedValue: bt.jsErrors[0],
          expectedValue: '0 uncaught pageerror exceptions during initial load',
          evidence: `Captured by Playwright page.on("pageerror") on ${page.url}: ${bt.jsErrors.join(' | ')}`,
          codeLocation: `Client JS bundle — ${templateFile}`,
          problemCode: `// Uncaught runtime exception:\n// ${bt.jsErrors[0]}`,
          fixedCode: `// Guard null DOM selectors & third-party globals before invoking methods:\nconst el = document.querySelector('#widget');\nif (el) { /* initialize safely */ }`,
          fixInstructions: [
            `Open Chrome DevTools Console on ${page.url} and inspect stack trace for: ${bt.jsErrors[0]}.`,
            'Add null-checks around page-specific DOM selectors when shared scripts run across templates that omit that widget.'
          ],
          testingMethod: 'Reload page with DevTools Console open and confirm 0 uncaught red exceptions.',
          expectedResult: 'Resilient frontend execution for users and search renderers.'
        });
      }
    }
  }

  // --- LINK-LEVEL CHECKS (Broken Internal Links, Broken External Links, Broken Assets, Vague Anchor Text) ---
  for (const link of links) {
    const templateFile = inferPageTemplatePath(link.sourceUrl);

    if (link.isBroken) {
      const isInternal = link.isInternal === 1;
      const isAsset = link.resourceType !== 'anchor';
      const suggestedReplacement = new URL(normalizedRoot).pathname === '/' ? '/services/' : `${new URL(normalizedRoot).pathname.replace(/\/$/, '')}/pricing`;

      addIssue({
        category: isAsset ? 'Technical SEO' : 'On-Page / Organic SEO',
        ruleCode: isAsset ? 'BROKEN_ASSET_REFERENCE' : (isInternal ? 'BROKEN_INTERNAL_LINK' : 'BROKEN_EXTERNAL_LINK'),
        title: isAsset
          ? `Broken ${link.resourceType} resource (${link.httpStatus || link.errorDetail})`
          : (isInternal ? 'Broken internal link' : 'Broken external outbound link'),
        affectedUrl: link.sourceUrl,
        targetResource: link.targetUrl,
        httpStatus: link.httpStatus ? `${link.httpStatus} ${link.httpStatus === 404 ? 'Not Found' : 'Error'}` : (link.errorDetail || 'Unreachable'),
        severity: isInternal ? 'High' : 'Medium',
        effort: 'Quick fix',
        seoImpact: isInternal
          ? 'This broken link wastes crawl budget, damages user experience, and drops internal link equity flow.'
          : 'Dead outbound citations weaken content maintenance and trust signals.',
        userImpact: isAsset
          ? 'Broken image, stylesheet, or script degrades page layout or interactivity.'
          : 'Users clicking this link reach an error page.',
        detectedValue: `${link.targetUrl} -> HTTP ${link.httpStatus || link.errorDetail}`,
        expectedValue: 'HTTP 200 OK live destination URL',
        evidence: `Anchor/Asset: "${link.anchorText || 'N/A'}"\nFound in HTML on ${link.sourceUrl}:\n${link.rawHtml}`,
        codeLocation: `Line ${link.line}, ${templateFile}`,
        problemCode: link.rawHtml,
        fixedCode: link.rawHtml.replace(link.targetUrl, suggestedReplacement).replace(/href="[^"]*"/, `href="${suggestedReplacement}"`),
        fixInstructions: [
          'Replace the broken URL with the live destination URL in the template.',
          'If an internal page was permanently retired, add a 301 redirect from the old path to the closest relevant page.',
          'Update sitemap.xml if the old URL was previously listed.',
          'Re-crawl the page after deployment.'
        ],
        testingMethod: `Click the updated link on ${link.sourceUrl} and confirm HTTP 200 OK.`,
        expectedResult: 'No broken link, better crawlability, improved user experience.'
      });
    } else if (link.resourceType === 'anchor' && link.anchorText && VAGUE_ANCHORS.has(link.anchorText.toLowerCase())) {
      const targetTopic = suggestSlugKeyword(link.targetUrl, domain);
      addIssue({
        category: 'Accessibility',
        ruleCode: 'VAGUE_ANCHOR_TEXT',
        title: `Non-descriptive link anchor text ("${link.anchorText}") hurts SEO & screen-reader clarity`,
        affectedUrl: link.sourceUrl,
        targetResource: link.targetUrl,
        httpStatus: '200 OK',
        severity: 'Low',
        effort: 'Quick fix',
        seoImpact: 'Generic anchors like "click here" pass zero topical keyword context to the linked destination page.',
        userImpact: 'Screen-reader users navigating via a list of links hear "click here" out of context (WCAG 2.4.4).',
        detectedValue: `Anchor text: "${link.anchorText}"`,
        expectedValue: `Descriptive topic anchor (e.g., "View ${targetTopic}")`,
        evidence: `Line ${link.line} on ${link.sourceUrl}: ${link.rawHtml}`,
        codeLocation: `Line ${link.line}, ${templateFile}`,
        problemCode: link.rawHtml,
        fixedCode: `<a href="${new URL(link.targetUrl).pathname}">View ${targetTopic}</a>`,
        fixInstructions: [
          `Open ${templateFile} at line ${link.line}.`,
          `Replace "${link.anchorText}" with concise text describing the destination (${targetTopic}).`
        ],
        testingMethod: 'Read the link text standalone without surrounding sentence — its destination must be obvious.',
        expectedResult: 'Stronger internal keyword context and WCAG 2.4.4 link clarity.'
      });
    }
  }

  // --- OFF-PAGE SEO SIGNALS & HONEST VERIFICATION ---
  const hasLocalBusinessSchema = pages.some((p) => p.schemaTypes.includes('LocalBusiness') || p.schemaTypes.includes('Organization'));
  const socialProfilesDetected = links
    .filter((l) => /linkedin\.com|twitter\.com|x\.com|facebook\.com|instagram\.com|youtube\.com|github\.com/i.test(l.targetUrl))
    .map((l) => l.targetUrl);
  const napDetected = pages.some((p) => /\(\d{3}\)\s*\d{3}-\d{4}|\+\d{1,2}-\d{3}/i.test(p.bodyText || ''));

  unverifiedChecks.push({
    area: 'External Backlink Index & Toxic Domain Graph',
    status: 'Not verified — reason: Live third-party backlink index API credentials (Ahrefs / Majestic / Moz) are not configured. Off-Page score reflects verifiable on-site entity authority, outbound citation hygiene, NAP consistency, and structured Organization/LocalBusiness signals only.'
  });

  const offpageSignals = {
    totalBacklinks: 'Not verified — reason: External backlink API key not connected',
    referringDomains: 'Not verified — reason: External backlink API key not connected',
    toxicSpamRisk: 'Not verified — reason: External backlink API key not connected',
    entitySchemaPresent: hasLocalBusinessSchema,
    napConsistencySignal: napDetected ? 'Verified phone/address trust footprint on site' : 'Missing clear NAP (Name, Address, Phone) footprint',
    socialProfilesCount: new Set(socialProfilesDetected).size,
    outboundBrokenCitations: links.filter((l) => l.isInternal === 0 && l.isBroken === 1).length,
    digitalPrOpportunities: [
      'Publish original local/industry benchmark data with downloadable charts (earns editorial citations).',
      'Claim and link verified Organization / Google Business Profile sameAs URLs inside JSON-LD.'
    ]
  };

  if (!hasLocalBusinessSchema) {
    addIssue({
      category: 'Off-Page SEO',
      ruleCode: 'ENTITY_SCHEMA_MISSING',
      title: 'Missing Organization / LocalBusiness JSON-LD entity & sameAs authority signals',
      affectedUrl: normalizedRoot,
      httpStatus: '200 OK',
      severity: 'Low',
      effort: 'Quick fix',
      seoImpact: 'Weakens Knowledge Graph entity disambiguation, brand citation matching, and local pack eligibility.',
      userImpact: 'Searchers see fewer verified brand contact and review details in Knowledge Panels.',
      detectedValue: '0 Organization or LocalBusiness JSON-LD blocks across crawled pages',
      expectedValue: 'Organization or LocalBusiness schema with name, url, logo, telephone, and sameAs social profile URLs',
      evidence: `Checked structured data across ${pages.length} crawled page(s); Organization/LocalBusiness not found.`,
      codeLocation: `<head> — ${inferPageTemplatePath(normalizedRoot)}`,
      problemCode: `<!-- Missing Organization / LocalBusiness structured data -->`,
      fixedCode: `<script type="application/ld+json">\n{\n  "@context": "https://schema.org",\n  "@type": "Organization",\n  "name": "${domain.split(':')[0]}",\n  "url": "${normalizedRoot}",\n  "sameAs": ["https://www.linkedin.com/company/example"]\n}\n</script>`,
      fixInstructions: [
        'Add Organization (or LocalBusiness for local service companies) JSON-LD to the homepage <head>.',
        'Include verified social profile URLs in sameAs and consistent NAP (Name, Address, Phone) matching directory citations.'
      ],
      testingMethod: 'Validate homepage URL in Schema.org Validator.',
      expectedResult: 'Stronger entity trust and consistent off-page brand reconciliation.'
    });
  }

  // --- TRANSPARENT WEIGHTED SCORING ENGINE (Page-Normalized + Rule-Capped so 1 boilerplate bug doesn't zero out a 25-page site!) ---
  const severityWeights = { Critical: 20, High: 10, Medium: 5, Low: 2 };
  const scaleDivisor = Math.max(1, Math.sqrt((pages.length || 1) / 3));

  // Distinguish catastrophic availability/indexation blockers (5xx, noindex homepage, plaintext HTTP) from rich-snippet syntax defects
  const CATASTROPHIC_RULES = new Set(['HTTP_502_BAD_GATEWAY', 'SERVER_UNREACHABLE_OR_5XX', 'HOMEPAGE_NOINDEX', 'INSECURE_HTTP']);

  const computeCategoryScore = (catName, baseCap = 100) => {
    const catIssues = issues.filter((i) => i.category === catName);
    const penaltyByRule = new Map();
    for (const iss of catIssues) {
      const w = severityWeights[iss.severity] || 3;
      let ruleCap = 24;
      if (CATASTROPHIC_RULES.has(iss.ruleCode)) ruleCap = 58;
      else if (iss.severity === 'Critical') ruleCap = 32;
      else if (iss.severity === 'High') ruleCap = 28;
      penaltyByRule.set(iss.ruleCode, Math.min(ruleCap, (penaltyByRule.get(iss.ruleCode) || 0) + w));
    }
    let rawPenalty = 0;
    for (const p of penaltyByRule.values()) rawPenalty += p;
    const hasCatastrophic = catIssues.some((i) => CATASTROPHIC_RULES.has(i.ruleCode));
    const hasCritical = catIssues.some((i) => i.severity === 'Critical');
    let normalizedPenalty = rawPenalty / scaleDivisor;
    if (hasCatastrophic) {
      normalizedPenalty = Math.max(28, rawPenalty / Math.min(scaleDivisor, 1.4));
    } else if (hasCritical) {
      normalizedPenalty = Math.max(18, rawPenalty / Math.min(scaleDivisor, 1.8));
    }
    return Math.max(0, Math.min(100, Math.round(baseCap - normalizedPenalty)));
  };

  const technicalScore = computeCategoryScore('Technical SEO');
  const onpageScore = computeCategoryScore('On-Page / Organic SEO');
  const contentScore = computeCategoryScore('Content Quality');
  const uxScore = computeCategoryScore('UX / Performance');
  const accessibilityScore = computeCategoryScore('Accessibility');
  // Off-page starts from verifiable trust baseline (82 if entity + NAP present, 68 otherwise) minus broken citations/issues
  const offpageBaseline = (hasLocalBusinessSchema ? 85 : 72) + (napDetected ? 8 : 0) - (offpageSignals.outboundBrokenCitations * 8);
  const offpageScore = computeCategoryScore('Off-Page SEO', Math.min(95, offpageBaseline));
  const securityScore = computeCategoryScore('Security & Privacy');
  // AI-Content Trust Score: 100 = high human originality / low AI filler risk; drops when AI filler issues exist
  const aiRiskScore = computeCategoryScore('AI-Content Risk');

  // Exact Weighted Formula from Specification Section 13:
  // (Technical × 0.25) + (On-Page × 0.25) + (Content × 0.15) + (UX × 0.10) + (Accessibility × 0.10) + (Off-Page × 0.10) + (Security × 0.05)
  const overallScore = Math.round(
    (technicalScore * 0.25) +
    (onpageScore * 0.25) +
    (contentScore * 0.15) +
    (uxScore * 0.10) +
    (accessibilityScore * 0.10) +
    (offpageScore * 0.10) +
    (securityScore * 0.05)
  );

  let scoreStatus = 'Critical';
  if (overallScore >= 80) scoreStatus = 'Excellent';
  else if (overallScore >= 60) scoreStatus = 'Good';
  else if (overallScore >= 40) scoreStatus = 'Needs Improvement';

  // Sort issues by severity priority: Critical -> High -> Medium -> Low
  const rank = { Critical: 0, High: 1, Medium: 2, Low: 3 };
  issues.sort((a, b) => (rank[a.severity] ?? 4) - (rank[b.severity] ?? 4));

  const avgResponseMs = pages.length > 0
    ? Math.round(pages.reduce((acc, p) => acc + (p.responseTimeMs || 0), 0) / pages.length)
    : 0;

  const hasViewportEverywhere = pages.filter((p) => p.httpStatus === 200).every((p) => Boolean(p.viewport));
  const browserSampledPages = pages.filter((p) => p.browserTelemetry && !p.browserTelemetry.error);
  const entryBt = browserSampledPages[0]?.browserTelemetry;
  const anyOverflow = browserSampledPages.some((p) => p.browserTelemetry?.hasHorizontalOverflow);

  let cwvStatus = avgResponseMs < 600
    ? `Lab TTFB ${avgResponseMs}ms (Healthy) · Field CrUX Not verified (no CrUX key)`
    : `Lab TTFB ${avgResponseMs}ms (Needs Optimization) · Field CrUX Not verified`;

  if (entryBt) {
    const lcpLabel = entryBt.lcpMs ? `LCP ${(entryBt.lcpMs / 1000).toFixed(2)}s` : 'LCP N/A';
    const clsLabel = `CLS ${entryBt.cls ?? 0}`;
    const tbtLabel = `TBT ${entryBt.tbtMs ?? 0}ms`;
    cwvStatus = `Verified Chromium Lab (${lcpLabel} · ${clsLabel} · ${tbtLabel} · TTFB ${avgResponseMs}ms) · 28d CrUX Not verified`;
  }

  let mobileStatus = hasViewportEverywhere ? 'Good (Viewport verified)' : 'Needs Improvement (Missing viewport detected)';
  if (entryBt) {
    mobileStatus = (!hasViewportEverywhere || anyOverflow)
      ? 'Needs Improvement (Mobile overflow or viewport issue verified in 390×844 Chromium)'
      : `Good (Verified in 390×844 Headless Chromium · ${entryBt.smallTapTargets?.length || 0} small tap targets)`;
  }

  return {
    scores: {
      overallScore,
      scoreStatus,
      technicalScore,
      onpageScore,
      contentScore,
      uxScore,
      accessibilityScore,
      offpageScore,
      securityScore,
      aiRiskScore
    },
    metrics: {
      pagesCrawled: pages.length,
      pagesIndexed: pages.filter((p) => p.indexable === 1).length,
      pagesNotIndexed: pages.filter((p) => p.indexable === 0).length,
      pagesBlocked: crawlResult.blockedByRobotsCount,
      internalLinksChecked: links.filter((l) => l.isInternal === 1).length,
      externalLinksChecked: links.filter((l) => l.isInternal === 0).length,
      brokenLinksFound: links.filter((l) => l.isBroken === 1).length,
      criticalCount: issues.filter((i) => i.severity === 'Critical').length,
      highCount: issues.filter((i) => i.severity === 'High').length,
      mediumCount: issues.filter((i) => i.severity === 'Medium').length,
      lowCount: issues.filter((i) => i.severity === 'Low').length,
      avgResponseMs,
      cwvStatus,
      mobileStatus
    },
    issues,
    offpageSignals,
    unverifiedChecks
  };
}

/**
 * Ranks issues by impact-to-effort leverage so teams can tackle Quick Wins first.
 */
export function prioritizeIssues(issues = []) {
  const sevWeight = { Critical: 40, High: 24, Medium: 12, Low: 5 };
  const effortDivisor = (effort = '') => {
    const e = String(effort).toLowerCase();
    if (e.includes('quick')) return 1;
    if (e.includes('medium') || e.includes('content')) return 1.8;
    return 2.6;
  };
  return issues
    .filter((i) => (i.resolution_status || i.resolutionStatus || 'open') !== 'fixed' && (i.resolution_status || i.resolutionStatus) !== 'ignored')
    .map((i) => {
      const sev = sevWeight[i.severity] ?? 8;
      const div = effortDivisor(i.effort);
      const priorityScore = Math.round((sev / div) * 10) / 10;
      return {
        ...i,
        priorityScore,
        isQuickWin: String(i.effort || '').toLowerCase().includes('quick') && (i.severity === 'Critical' || i.severity === 'High' || i.severity === 'Medium')
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore);
}
