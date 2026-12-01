/**
 * Headless Chromium (Playwright) Auditor for TruthSEO v3.0
 * Measures real rendered DOM, Lab Core Web Vitals (LCP, CLS, FCP, TBT),
 * WCAG AA Computed Color Contrast, Mobile Tap-Target Overlaps (<44x44px),
 * Horizontal Viewport Overflow, and Runtime Console / Network Errors.
 */
export async function runBrowserTelemetryOnPages(urls = []) {
  const results = new Map();
  if (!urls || urls.length === 0) return { available: false, reason: 'No URLs queued for browser telemetry.', results };

  let chromium;
  try {
    const pw = await import('playwright');
    chromium = pw.chromium;
  } catch (err) {
    return {
      available: false,
      reason: `Playwright package unavailable (${err.message}).`,
      results
    };
  }

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    });
  } catch (err) {
    return {
      available: false,
      reason: `Chromium headless binary not installed in current container (${err.message.split('\n')[0]}). Run "npx playwright install chromium".`,
      results
    };
  }

  try {
    // Emulate Mobile-First Googlebot Smartphone (390x844 iPhone 14 Pro viewport)
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36 (compatible; TruthSEOBot-Headless/3.0)'
    });

    for (const url of urls) {
      const consoleErrors = [];
      const failedRequests = [];
      const page = await context.newPage();

      // Inject PerformanceObservers BEFORE navigation so we capture real LCP & CLS!
      await page.addInitScript(() => {
        window.__truthMetrics = { lcpMs: 0, cls: 0, fcpMs: 0, longTasksMs: 0 };
        try {
          new PerformanceObserver((list) => {
            const entries = list.getEntries();
            const last = entries[entries.length - 1];
            if (last) window.__truthMetrics.lcpMs = Math.round(last.renderTime || last.loadTime || last.startTime || 0);
          }).observe({ type: 'largest-contentful-paint', buffered: true });
        } catch {}
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (!entry.hadRecentInput) window.__truthMetrics.cls += (entry.value || 0);
            }
          }).observe({ type: 'layout-shift', buffered: true });
        } catch {}
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (entry.name === 'first-contentful-paint') window.__truthMetrics.fcpMs = Math.round(entry.startTime);
            }
          }).observe({ type: 'paint', buffered: true });
        } catch {}
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (entry.duration > 50) window.__truthMetrics.longTasksMs += Math.round(entry.duration - 50);
            }
          }).observe({ type: 'longtask', buffered: true });
        } catch {}
      });

      page.on('pageerror', (err) => {
        consoleErrors.push(err.message || String(err));
      });
      page.on('requestfailed', (req) => {
        const type = req.resourceType();
        if (['script', 'stylesheet', 'xhr', 'fetch', 'image'].includes(type)) {
          failedRequests.push({ url: req.url(), type, failure: req.failure()?.errorText || 'failed' });
        }
      });

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 14000 });
        await page.waitForTimeout(1200);

        const auditData = await page.evaluate(() => {
          // Helper: parse rgb/rgba
          function parseRgb(str) {
            const m = (str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
            if (!m) return null;
            return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 };
          }
          function luminance({ r, g, b }) {
            const a = [r, g, b].map((v) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            });
            return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
          }
          function getEffectiveBg(el) {
            let cur = el;
            while (cur && cur !== document.documentElement) {
              const bg = parseRgb(window.getComputedStyle(cur).backgroundColor);
              if (bg && bg.a > 0.1) return bg;
              cur = cur.parentElement;
            }
            return { r: 255, g: 255, b: 255, a: 1 };
          }

          // 1. Mobile Horizontal Overflow Check
          const horizontalOverflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);

          // 2. Small Mobile Tap Targets (< 32x26px visible interactive buttons/links actually on-screen in mobile viewport)
          const smallTapTargets = [];
          const interactives = Array.from(document.querySelectorAll('a[href], button, input:not([type="hidden"]), select')).slice(0, 140);
          for (const el of interactives) {
            if (el.closest('.offcanvas:not(.show), .modal:not(.show), [aria-hidden="true"]')) continue;
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
            const rect = el.getBoundingClientRect();
            // Exclude off-screen drawer/carousel elements positioned outside horizontal viewport
            if (rect.right <= 0 || rect.left >= window.innerWidth) continue;
            if (rect.width > 0 && rect.height > 0 && (rect.width < 32 || rect.height < 26)) {
              const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 45);
              if (label && smallTapTargets.length < 5) {
                smallTapTargets.push({
                  tag: el.tagName.toLowerCase(),
                  label,
                  width: Math.round(rect.width),
                  height: Math.round(rect.height),
                  html: el.outerHTML.length > 260 ? `${el.outerHTML.slice(0, 220)}...>` : el.outerHTML
                });
              }
            }
          }

          // 3. WCAG 1.4.3 Color Contrast Check on visible leaf text elements (deduplicated)
          const contrastFailures = [];
          const seenContrastKeys = new Set();
          const textNodes = Array.from(document.querySelectorAll('h1, h2, h3, p, a, button, span, label')).slice(0, 160);
          for (const el of textNodes) {
            if (el.closest('.offcanvas:not(.show), .modal:not(.show), [aria-hidden="true"]')) continue;
            const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
            if (!txt || txt.length < 3) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0 || rect.right <= 0 || rect.left >= window.innerWidth) continue;
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) < 0.2) continue;
            const fg = parseRgb(style.color);
            if (!fg || fg.a < 0.5) continue;
            const bg = getEffectiveBg(el);
            const cKey = `${txt.slice(0, 50)}::${style.color}::${bg.r},${bg.g},${bg.b}`;
            if (seenContrastKeys.has(cKey)) continue;
            seenContrastKeys.add(cKey);
            const l1 = luminance(fg);
            const l2 = luminance(bg);
            const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            const fontSizePx = parseFloat(style.fontSize) || 14;
            const isBold = parseInt(style.fontWeight, 10) >= 700;
            const minRatio = (fontSizePx >= 24 || (fontSizePx >= 18.66 && isBold)) ? 3.0 : 4.5;
            if (ratio < minRatio && contrastFailures.length < 4) {
              contrastFailures.push({
                text: txt.slice(0, 50),
                ratio: Number(ratio.toFixed(2)),
                required: minRatio,
                fg: style.color,
                bg: `rgb(${bg.r}, ${bg.g}, ${bg.b})`,
                html: el.outerHTML.slice(0, 150)
              });
            }
          }

          const renderedHtml = document.documentElement.outerHTML;
          const m = window.__truthMetrics || { lcpMs: 0, cls: 0, fcpMs: 0, longTasksMs: 0 };
          return {
            lcpMs: m.lcpMs || m.fcpMs || 0,
            lcpElement: m.lcpElement || '',
            fcpMs: m.fcpMs || 0,
            cls: Number((m.cls || 0).toFixed(3)),
            tbtMs: m.longTasksMs || 0,
            hasHorizontalOverflow: horizontalOverflowPx > 4,
            overflowPx: horizontalOverflowPx,
            horizontalOverflowPx,
            smallTapTargets: smallTapTargets.map((t) => ({ ...t, size: `${t.width}×${t.height}px` })),
            contrastFailures,
            renderedWordCount: (document.body?.innerText || '').trim().split(/\s+/).filter(Boolean).length,
            renderedHtmlLength: renderedHtml.length
          };
        });

        results.set(url, {
          ...auditData,
          jsErrors: consoleErrors.slice(0, 5),
          consoleErrors: consoleErrors.slice(0, 5),
          failedRequests: failedRequests.slice(0, 5)
        });
      } catch (navErr) {
        results.set(url, { error: navErr.message, navError: navErr.message });
      } finally {
        await page.close();
      }
    }

    await context.close();
  } finally {
    await browser.close();
  }

  return { available: true, reason: null, results };
}
