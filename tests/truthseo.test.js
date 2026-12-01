import { describe, it, expect } from 'vitest';
import { validateSafeTargetUrl, parseRobotsTxt, isAllowedByRobots } from '../server/security.js';
import { runAuditEngine, prioritizeIssues } from '../server/auditEngine.js';

describe('TruthSEO Security, Crawler Policy & Audit Rule Engine', () => {
  it('blocks SSRF attempts targeting cloud metadata IP 169.254.169.254 and RFC1918 private IPs', async () => {
    await expect(validateSafeTargetUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(/SSRF Protection/);
    await expect(validateSafeTargetUrl('http://10.0.0.5/internal')).rejects.toThrow(/SSRF Protection/);
    await expect(validateSafeTargetUrl('ftp://example.com')).rejects.toThrow(/Unsupported protocol/);
  });

  it('respects robots.txt Disallow, Allow, Crawl-delay, and Sitemap extraction', () => {
    const raw = `
      User-agent: *
      Disallow: /private-admin
      Allow: /private-admin/public-note
      Crawl-delay: 2
      Sitemap: https://example.com/sitemap.xml
    `;
    const rules = parseRobotsTxt(raw);
    expect(rules.crawlDelay).toBe(2);
    expect(rules.sitemaps).toContain('https://example.com/sitemap.xml');
    expect(isAllowedByRobots('/services', rules)).toBe(true);
    expect(isAllowedByRobots('/private-admin/secret', rules)).toBe(false);
    expect(isAllowedByRobots('/private-admin/public-note', rules)).toBe(true);
  });

  it('distinguishes HTTP 502 Bad Gateway from 404/500 and generates evidence-backed Error Truth Cards + exact weighted score', () => {
    const mockCrawl = {
      normalizedRoot: 'https://example.com/',
      domain: 'example.com',
      isBuiltInDemo: false,
      renderMode: 'static_html',
      robotsFound: true,
      robotsRaw: 'User-agent: *\nSitemap: https://example.com/sitemap.xml',
      sitemapFound: true,
      sitemapInRobots: true,
      blockedByRobotsCount: 0,
      unverifiedChecks: [],
      pages: [
        {
          url: 'https://example.com/',
          finalUrl: 'https://example.com/',
          httpStatus: 200,
          redirectChain: [],
          responseTimeMs: 180,
          rawHtml: '<html lang="en"><head><title>Home</title></head><body><h1>Main</h1><img src="/hero.jpg"></body></html>',
          bodyText: 'In today\'s fast-paced world, unlock the power of our service. Ask ChatGPT for more.',
          title: 'Home',
          titleLength: 4,
          metaDescription: '',
          metaDescriptionLength: 0,
          canonicalUrl: '',
          lang: 'en',
          viewport: 'width=device-width, initial-scale=1',
          h1Count: 1,
          h1Text: 'Main',
          headings: [{ tag: 'h1', text: 'Main' }],
          wordCount: 16,
          images: [{ src: 'https://example.com/hero.jpg', rawSrc: '/hero.jpg', hasAlt: false, line: 1, rawHtml: '<img src="/hero.jpg">' }],
          forms: [],
          schemaTypes: ['Organization'],
          ogTags: { 'og:title': 'Example' },
          securityHeaders: { xContentTypeOptions: 'nosniff' },
          indexable: 1,
          isOrphan: 0
        },
        {
          url: 'https://example.com/checkout/',
          finalUrl: 'https://example.com/checkout/',
          httpStatus: 502,
          errorType: 'HTTP_502_BAD_GATEWAY',
          redirectChain: [],
          responseTimeMs: 95,
          bodyText: '502 Bad Gateway nginx upstream closed',
          securityHeaders: {},
          indexable: 0,
          isOrphan: 0
        }
      ],
      links: [
        {
          sourceUrl: 'https://example.com/',
          targetUrl: 'https://example.com/old-page',
          anchorText: 'View Our Services',
          isInternal: 1,
          resourceType: 'anchor',
          httpStatus: 404,
          isBroken: 1,
          errorDetail: 'HTTP_404',
          line: 14,
          rawHtml: '<a href="https://example.com/old-page">View Our Services</a>'
        }
      ]
    };

    const result = runAuditEngine(mockCrawl);

    // Must detect 502 Bad Gateway with Critical severity and upstream explanation
    const gatewayIssue = result.issues.find((i) => i.ruleCode === 'HTTP_502_BAD_GATEWAY');
    expect(gatewayIssue).toBeDefined();
    expect(gatewayIssue.severity).toBe('Critical');
    expect(gatewayIssue.evidence).toMatch(/gateway or proxy received an invalid response from the upstream server/i);

    // Must detect broken internal link with problem & fixed code
    const brokenLinkIssue = result.issues.find((i) => i.ruleCode === 'BROKEN_INTERNAL_LINK');
    expect(brokenLinkIssue).toBeDefined();
    expect(brokenLinkIssue.problemCode).toContain('old-page');
    expect(brokenLinkIssue.fixedCode).not.toContain('old-page');

    // Must detect AI filler patterns ("In today's fast-paced world", "Ask ChatGPT")
    const aiIssue = result.issues.find((i) => i.ruleCode === 'AI_GENERIC_LANGUAGE_RISK');
    expect(aiIssue).toBeDefined();

    // Verify exact weighted Truth Score formula
    const s = result.scores;
    const expectedWeighted = Math.round(
      (s.technicalScore * 0.25) +
      (s.onpageScore * 0.25) +
      (s.contentScore * 0.15) +
      (s.uxScore * 0.10) +
      (s.accessibilityScore * 0.10) +
      (s.offpageScore * 0.10) +
      (s.securityScore * 0.05)
    );
    expect(s.overallScore).toBe(expectedWeighted);
  });

  it('handles RFC 9309 wildcard/end-anchor robots rules, rhetorical FAQ filters, trailing-slash deduplication, and Headless Chromium telemetry', () => {
    const yatraRobots = `
      User-agent: *
      Disallow: /*.php$
      Allow: /*.html$
      sitemap: https://yatradham.org/sitemap.xml
    `;
    const r = parseRobotsTxt(yatraRobots);
    expect(isAllowedByRobots('/shirdi.html', r)).toBe(true);
    expect(isAllowedByRobots('/admin.php', r)).toBe(false);
    expect(isAllowedByRobots('/admin.php?id=1', r)).toBe(true);

    const mockV3 = {
      normalizedRoot: 'https://yatradham.org/',
      domain: 'yatradham.org',
      isBuiltInDemo: false,
      renderMode: 'hybrid_chromium_js',
      robotsFound: true,
      robotsRaw: yatraRobots,
      sitemapFound: true,
      sitemapInRobots: true,
      blockedByRobotsCount: 0,
      unverifiedChecks: [],
      pages: [
        {
          url: 'https://yatradham.org/why-choose-us.html',
          finalUrl: 'https://yatradham.org/why-choose-us.html',
          httpStatus: 200,
          redirectChain: [],
          responseTimeMs: 310,
          rawHtml: '<html lang="en"><head><title>Why Choose YatraDham.Org for Verified Dharamshala Booking</title></head><body><h1>Why Choose Us</h1><h2>Why Choose YatraDham.Org?</h2><div>Card</div><h2>What Our Pilgrims Say?</h2><div>Review</div></body></html>',
          bodyText: 'Trusted verified booking across India with transparent policies and pilgrim support.',
          title: 'Why Choose YatraDham.Org for Verified Dharamshala Booking',
          titleLength: 57,
          metaDescription: 'Trusted dharamshala booking platform across India with verified rooms, clear check-in rules, and pilgrim support.',
          metaDescriptionLength: 113,
          canonicalUrl: 'https://yatradham.org/why-choose-us.html',
          lang: 'en',
          viewport: 'width=device-width, initial-scale=1',
          h1Count: 1,
          h1Text: 'Why Choose Us',
          headings: [{ tag: 'h1', text: 'Why Choose Us' }, { tag: 'h2', text: 'Why Choose YatraDham.Org?' }],
          wordCount: 150,
          images: [
            {
              src: 'https://yatradham.org/icon.png',
              rawSrc: '/icon.png',
              hasAlt: false,
              line: 5,
              rawHtml: '<img src="/icon.png" alt="">'
            }
          ],
          forms: [
            {
              action: '/search',
              inputsWithoutLabel: [
                {
                  name: 'q',
                  existingId: 'mobile-search',
                  placeholder: 'Search for Stays...',
                  tagName: 'input',
                  rawHtml: '<input type="search" id="mobile-search" name="q" placeholder="Search for Stays...">',
                  line: 12
                }
              ]
            }
          ],
          schemaTypes: ['Organization'],
          ogTags: { 'og:title': 'Why Choose Us' },
          securityHeaders: { xContentTypeOptions: 'nosniff' },
          indexable: 1,
          isOrphan: 0,
          browserTelemetry: {
            lcpMs: 3100,
            fcpMs: 920,
            cls: 0.14,
            tbtMs: 85,
            hasHorizontalOverflow: false,
            overflowPx: 0,
            contrastFailures: [{ text: 'Book Now', ratio: 2.9, required: 4.5, fg: 'rgb(255,255,255)', bg: 'rgb(249,115,22)', html: '<button>Book Now</button>' }],
            smallTapTargets: [],
            jsErrors: []
          }
        },
        {
          url: 'https://yatradham.org/why-choose-us.html/',
          finalUrl: 'https://yatradham.org/why-choose-us.html/',
          httpStatus: 200,
          redirectChain: [],
          responseTimeMs: 300,
          rawHtml: '<html lang="en"><head><title>Why Choose YatraDham.Org for Verified Dharamshala Booking</title></head><body><h1>Why Choose Us</h1></body></html>',
          bodyText: 'Mirror copy',
          title: 'Why Choose YatraDham.Org for Verified Dharamshala Booking',
          titleLength: 57,
          metaDescription: '',
          metaDescriptionLength: 0,
          canonicalUrl: 'https://yatradham.org/why-choose-us.html',
          lang: 'en',
          viewport: 'width=device-width, initial-scale=1',
          h1Count: 1,
          h1Text: 'Why Choose Us',
          headings: [{ tag: 'h1', text: 'Why Choose Us' }],
          wordCount: 50,
          images: [],
          forms: [],
          schemaTypes: [],
          ogTags: {},
          securityHeaders: {},
          indexable: 1,
          isOrphan: 0
        }
      ],
      links: []
    };

    const resV3 = runAuditEngine(mockV3);

    // 1. Rhetorical headings ("Why Choose YatraDham.Org?", "What Our Pilgrims Say?") must NOT trigger MISSING_FAQ_SCHEMA
    expect(resV3.issues.find((i) => i.ruleCode === 'MISSING_FAQ_SCHEMA')).toBeUndefined();

    // 2. Existing alt="" replacement must replace alt="" cleanly rather than emitting duplicate alt attributes
    const imgIssue = resV3.issues.find((i) => i.ruleCode === 'IMG_ALT_MISSING');
    expect(imgIssue).toBeDefined();
    expect((imgIssue.fixedCode.match(/\balt=/gi) || []).length).toBe(1);

    // 3. Trailing-slash mirror (/why-choose-us.html/) must emit ONLY TRAILING_SLASH_DUPLICATE_URL and not duplicate on-page issues
    const slashIssues = resV3.issues.filter((i) => i.affectedUrl === 'https://yatradham.org/why-choose-us.html/');
    expect(slashIssues.length).toBe(1);
    expect(slashIssues[0].ruleCode).toBe('TRAILING_SLASH_DUPLICATE_URL');

    // 4. Headless Chromium CWV & WCAG Contrast telemetry rules must fire cleanly
    expect(resV3.issues.find((i) => i.ruleCode === 'POOR_LAB_LCP')).toBeDefined();
    expect(resV3.issues.find((i) => i.ruleCode === 'HIGH_LAB_CLS')).toBeDefined();
    const contrastIssue = resV3.issues.find((i) => i.ruleCode === 'WCAG_CONTRAST_FAILURE');
    expect(contrastIssue).toBeDefined();
    expect(contrastIssue.fixedCode).toContain('#b45309'); // Preserves white text on darkened saffron button!
    expect(resV3.metrics.cwvStatus).toContain('Verified Chromium Lab');

    // 5. Form label fix must reuse existing id="mobile-search" with zero duplicate id="" attributes
    const formIssue = resV3.issues.find((i) => i.ruleCode === 'FORM_LABEL_MISSING');
    expect(formIssue).toBeDefined();
    expect(formIssue.fixedCode).toContain('for="mobile-search"');
    expect((formIssue.fixedCode.match(/\bid=/gi) || []).length).toBe(1);
  });

  it('detects duplicate meta descriptions, duplicate content hashes, missing social meta, missing llms.txt, and ranks Quick Wins', () => {
    const mockV4 = {
      normalizedRoot: 'https://example.org/',
      domain: 'example.org',
      isBuiltInDemo: false,
      renderMode: 'static_html',
      robotsFound: true,
      robotsRaw: 'User-agent: *\nSitemap: https://example.org/sitemap.xml',
      sitemapFound: true,
      sitemapInRobots: true,
      llmsTxtChecked: true,
      llmsTxtFound: false,
      blockedByRobotsCount: 0,
      unverifiedChecks: [],
      pages: [
        {
          url: 'https://example.org/page-a',
          httpStatus: 200,
          responseTimeMs: 120,
          rawHtml: '<html lang="en"><head><title>Page A</title></head><body><h1>Page A</h1></body></html>',
          bodyText: 'Detailed service overview for Austin homeowners.',
          title: 'Page A — Verified Plumbing',
          titleLength: 27,
          metaDescription: 'Shared boilerplate description that appears identically on multiple distinct landing pages across our website.',
          metaDescriptionLength: 109,
          canonicalUrl: 'https://example.org/page-a',
          lang: 'en',
          viewport: 'width=device-width, initial-scale=1',
          h1Count: 1,
          h1Text: 'Page A',
          headings: [{ tag: 'h1', text: 'Page A' }],
          wordCount: 60,
          contentHash: 'abc123duplicatehash',
          images: [],
          forms: [],
          schemaTypes: ['Organization'],
          ogTags: {},
          twitterTags: {},
          securityHeaders: { xContentTypeOptions: 'nosniff' },
          indexable: 1,
          isOrphan: 0
        },
        {
          url: 'https://example.org/page-b',
          httpStatus: 200,
          responseTimeMs: 130,
          rawHtml: '<html lang="en"><head><title>Page B</title></head><body><h1>Page B</h1></body></html>',
          bodyText: 'Detailed service overview for Austin homeowners.',
          title: 'Page B — Emergency Repairs',
          titleLength: 26,
          metaDescription: 'Shared boilerplate description that appears identically on multiple distinct landing pages across our website.',
          metaDescriptionLength: 109,
          canonicalUrl: 'https://example.org/page-b',
          lang: 'en',
          viewport: 'width=device-width, initial-scale=1',
          h1Count: 1,
          h1Text: 'Page B',
          headings: [{ tag: 'h1', text: 'Page B' }],
          wordCount: 60,
          contentHash: 'abc123duplicatehash',
          images: [],
          forms: [],
          schemaTypes: ['Organization'],
          ogTags: { 'og:title': 'Page B', 'og:description': 'Desc', 'og:image': 'https://example.org/b.jpg' },
          twitterTags: { 'twitter:card': 'summary_large_image' },
          securityHeaders: { xContentTypeOptions: 'nosniff' },
          indexable: 1,
          isOrphan: 0
        }
      ],
      links: []
    };

    const res = runAuditEngine(mockV4);
    expect(res.issues.find((i) => i.ruleCode === 'DUPLICATE_META_DESCRIPTION')).toBeDefined();
    expect(res.issues.find((i) => i.ruleCode === 'DUPLICATE_CONTENT_HASH')).toBeDefined();
    expect(res.issues.find((i) => i.ruleCode === 'AI_LLMS_TXT_MISSING')).toBeDefined();
    expect(res.issues.find((i) => i.ruleCode === 'MISSING_SOCIAL_META' && i.affectedUrl === 'https://example.org/page-a')).toBeDefined();
    expect(res.issues.find((i) => i.ruleCode === 'MISSING_SOCIAL_META' && i.affectedUrl === 'https://example.org/page-b')).toBeUndefined();

    const ranked = prioritizeIssues([
      { id: 1, severity: 'Low', effort: 'Developer required', resolution_status: 'open' },
      { id: 2, severity: 'Critical', effort: 'Quick fix', resolution_status: 'open' },
      { id: 3, severity: 'Critical', effort: 'Quick fix', resolution_status: 'fixed' }
    ]);
    expect(ranked.length).toBe(2);
    expect(ranked[0].id).toBe(2);
    expect(ranked[0].isQuickWin).toBe(true);
  });
});
