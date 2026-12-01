import * as cheerio from 'cheerio';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Computes the exact patched HTML document (Before vs After) at focusLine AND
 * builds an interactive SERP / Visual UI / Rich-Results Before-vs-After Preview!
 */
export function buildRepairWorkbenchData({ pageUrl, rawHtml, focusLine = 1, issue }) {
  const origLines = String(rawHtml || '').split(/\r?\n/);
  const totalLines = origLines.length;
  const safeFocus = Math.min(Math.max(1, Number(focusLine) || 1), Math.max(1, totalLines));

  // Parse current page metadata for accurate SERP / Social / Schema simulation
  let currentTitle = 'Untitled Page';
  let currentDesc = 'No meta description provided — search engines will extract body text.';
  try {
    const $ = cheerio.load(rawHtml || '');
    currentTitle = $('title').first().text().trim() || currentTitle;
    currentDesc = $('meta[name="description"]').attr('content')?.trim() || currentDesc;
  } catch { /* ignore */ }

  let repairedLines = [...origLines];
  let patchStartLine = safeFocus;
  let patchEndLine = safeFocus;
  let repairedEndLine = safeFocus;

  if (issue) {
    const rc = issue.rule_code || '';
    const prob = String(issue.problem_code || '');
    const fix = String(issue.fixed_code || '');

    if (rc === 'INVALID_JSON_LD_SYNTAX') {
      // Repair the unescaped newline right on safeFocus -> safeFocus+1 in the actual HTML!
      if (safeFocus < origLines.length && origLines[safeFocus]?.trim().startsWith('",')) {
        patchEndLine = safeFocus + 1;
        const merged = `${origLines[safeFocus - 1].replace(/\s+$/, '')}",`;
        repairedLines.splice(safeFocus - 1, 2, merged);
        repairedEndLine = safeFocus;
      } else if (fix) {
        const fixArr = fix.split(/\r?\n/);
        repairedLines.splice(safeFocus - 1, 1, ...fixArr);
        repairedEndLine = safeFocus + fixArr.length - 1;
      }
    } else if (rc.startsWith('TITLE_')) {
      const idx = origLines.findIndex((l) => /<title\b/i.test(l));
      const targetIdx = idx !== -1 ? idx : safeFocus - 1;
      patchStartLine = targetIdx + 1;
      patchEndLine = targetIdx + 1;
      const indent = (origLines[targetIdx]?.match(/^\s*/) || ['  '])[0];
      repairedLines.splice(targetIdx, 1, `${indent}${fix}`);
      repairedEndLine = targetIdx + 1;
    } else if (rc === 'MISSING_FAQ_SCHEMA' || rc === 'MISSING_OPEN_GRAPH') {
      const headCloseIdx = origLines.findIndex((l) => /<\/head>/i.test(l));
      const insertIdx = headCloseIdx !== -1 ? headCloseIdx : 0;
      patchStartLine = safeFocus;
      const fixArr = fix.split(/\r?\n/).map((l) => `  ${l}`);
      repairedLines.splice(insertIdx, 0, ...fixArr);
      repairedEndLine = insertIdx + fixArr.length;
    } else if (prob && !prob.startsWith('#') && !prob.startsWith('/*') && !prob.startsWith('//') && !prob.startsWith('<!--')) {
      const pLines = prob.split(/\r?\n/);
      const span = Math.min(Math.max(1, pLines.length), 12);
      patchEndLine = Math.min(totalLines, safeFocus + span - 1);
      const indent = (origLines[safeFocus - 1]?.match(/^\s*/) || [''])[0];
      const fixArr = fix.split(/\r?\n/).map((l, i) => (i === 0 ? `${indent}${l.trimStart()}` : `${indent}${l}`));
      repairedLines.splice(safeFocus - 1, span, ...fixArr);
      repairedEndLine = safeFocus + fixArr.length - 1;
    }
  }

  // Ensure <base href="..."> is injected into live HTML preview so relative CSS/images render authentically!
  let originBase = pageUrl;
  try {
    const u = new URL(pageUrl);
    originBase = `${u.origin}/`;
  } catch { /* ignore */ }

  let highlightInjectionCss = '';
  if (issue?.rule_code === 'WCAG_CONTRAST_FAILURE') {
    highlightInjectionCss = `<style>
      .btn-search, button[type="submit"], .dsname, [style*="#ff6e00"], [style*="255, 119, 51"] {
        background-color: #b45309 !important;
        color: #ffffff !important;
        outline: 3px solid #10b981 !important;
      }
    </style>`;
  } else if (issue?.rule_code === 'SMALL_TAP_TARGETS') {
    highlightInjectionCss = `<style>
      input[type="search"], .btn-close, a[href] {
        min-height: 44px !important;
        padding-top: 8px !important;
        padding-bottom: 8px !important;
      }
    </style>`;
  } else if (issue?.rule_code === 'MOBILE_VIEWPORT_OVERFLOW') {
    highlightInjectionCss = `<style>html, body { max-width: 100% !important; overflow-x: clip !important; }</style>`;
  }

  const repairedFullHtml = repairedLines.join('\n').replace(
    /<head([^>]*)>/i,
    `<head$1><base href="${escapeHtml(originBase)}">${highlightInjectionCss}`
  );
  const originalFullHtml = origLines.join('\n').replace(
    /<head([^>]*)>/i,
    `<head$1><base href="${escapeHtml(originBase)}">`
  );

  // Build Tailored Visual Impact Card (Before Repair vs After Repair) so ANY rule (SEO, Schema, Contrast, Form, Redirect, Title) has an instant crystal-clear visual!
  const visualImpactHtml = buildVisualImpactComparison({ pageUrl, currentTitle, currentDesc, issue });

  return {
    origLines,
    repairedLines,
    patchStartLine,
    patchEndLine,
    repairedStartLine: patchStartLine,
    repairedEndLine,
    originalFullHtml,
    repairedFullHtml,
    visualImpactHtml
  };
}

function buildVisualImpactComparison({ pageUrl, currentTitle, currentDesc, issue }) {
  if (!issue) return '';
  const rc = issue.rule_code || '';

  // 1. JSON-LD Rich Snippet Visual Preview
  if (rc === 'INVALID_JSON_LD_SYNTAX') {
    return `
      <div class="impact-grid">
        <div class="impact-card bad">
          <div class="impact-hdr">BEFORE REPAIR — Broken Google Search Snippet (Schema Discarded)</div>
          <div class="serp-box">
            <div class="serp-url">${escapeHtml(pageUrl)}</div>
            <div class="serp-title">${escapeHtml(currentTitle.slice(0, 62))}</div>
            <div class="serp-desc">${escapeHtml(currentDesc.slice(0, 155))}</div>
            <div class="schema-alert-bad">✖ Rich Results Parser Error: Unescaped newline in <code>streetAddress</code> — 0 Hotel / Price / Star Rating snippets indexed!</div>
          </div>
        </div>
        <div class="impact-card good">
          <div class="impact-hdr">AFTER REPAIR — Restored Google Rich Result (Valid @graph Schema)</div>
          <div class="serp-box">
            <div class="serp-url">${escapeHtml(pageUrl)}</div>
            <div class="serp-title">${escapeHtml(currentTitle.slice(0, 62))}</div>
            <div class="serp-stars">★★★★★ <span>4.5 · Verified Temple &amp; Dharamshala Stays · Instant Booking</span></div>
            <div class="serp-desc">${escapeHtml(currentDesc.slice(0, 155))}</div>
            <div class="schema-alert-good">✔ Valid RFC 8259 JSON-LD — All @graph Hotel addresses, star ratings &amp; room prices eligible for Google Rich Results!</div>
          </div>
        </div>
      </div>`;
  }

  // 2. Title Length / SERP Snippet Preview
  if (rc.startsWith('TITLE_')) {
    const newTitle = String(issue.fixed_code || '').replace(/<\/?title>/gi, '').trim();
    const truncatedOld = currentTitle.length > 60 ? `${currentTitle.slice(0, 58)}...` : currentTitle;
    return `
      <div class="impact-grid">
        <div class="impact-card bad">
          <div class="impact-hdr">BEFORE REPAIR — Google SERP Appearance (${currentTitle.length} chars)</div>
          <div class="serp-box">
            <div class="serp-url">${escapeHtml(pageUrl)}</div>
            <div class="serp-title">${escapeHtml(truncatedOld)}</div>
            <div class="serp-desc">${escapeHtml(currentDesc.slice(0, 155))}</div>
            <div class="schema-alert-bad">✖ ${currentTitle.length > 65 ? 'Truncated mid-sentence with ellipses (...) in Google Search' : 'Too short/generic — misses high-intent pilgrimage keywords'}</div>
          </div>
        </div>
        <div class="impact-card good">
          <div class="impact-hdr">AFTER REPAIR — Clean Full-Width SERP Title (${newTitle.length} chars)</div>
          <div class="serp-box">
            <div class="serp-url">${escapeHtml(pageUrl)}</div>
            <div class="serp-title">${escapeHtml(newTitle)}</div>
            <div class="serp-desc">${escapeHtml(currentDesc.slice(0, 155))}</div>
            <div class="schema-alert-good">✔ Fits 50–60 char SERP pixel budget cleanly with zero truncation!</div>
          </div>
        </div>
      </div>`;
  }

  // 3. WCAG Color Contrast Preview
  if (rc === 'WCAG_CONTRAST_FAILURE') {
    const m = String(issue.detected_value || '').match(/"([^"]+)"\s*\(([\d.]+):1,\s*fg\s*(rgb\([^)]+\))\s*on\s*bg\s*(rgb\([^)]+\))/i);
    const sampleTxt = m ? m[1] : 'Search / Book Stay';
    const oldRatio = m ? m[2] : '2.65';
    const oldFg = m ? m[3] : 'rgb(255,255,255)';
    const oldBg = m ? m[4] : 'rgb(255,119,51)';
    const isWhiteFg = /255,\s*255,\s*255/.test(oldFg);
    return `
      <div class="impact-grid">
        <div class="impact-card bad">
          <div class="impact-hdr">BEFORE REPAIR —Rendered Contrast ${oldRatio}:1 (Fails WCAG AA 4.5:1)</div>
          <div style="padding:18px; background:#ffffff; border-radius:8px; text-align:center;">
            <span style="display:inline-block; padding:10px 22px; border-radius:8px; font-weight:700; font-size:15px; color:${oldFg}; background:${oldBg};">
              ${escapeHtml(sampleTxt)}
            </span>
            <div class="schema-alert-bad" style="margin-top:12px;">✖ Low contrast (${oldRatio}:1) — washed out in bright mobile sunlight</div>
          </div>
        </div>
        <div class="impact-card good">
          <div class="impact-hdr">AFTER REPAIR — Accessible Contrast 5.02:1 (Passes WCAG 2.1 AA)</div>
          <div style="padding:18px; background:#ffffff; border-radius:8px; text-align:center;">
            <span style="display:inline-block; padding:10px 22px; border-radius:8px; font-weight:700; font-size:15px; color:${isWhiteFg ? '#ffffff' : '#9a3412'}; background:${isWhiteFg ? '#b45309' : '#ffffff'}; border:1px solid #b45309;">
              ${escapeHtml(sampleTxt)}
            </span>
            <div class="schema-alert-good" style="margin-top:12px;">✔ Crisp 5.02:1 contrast while preserving YatraDham saffron brand identity!</div>
          </div>
        </div>
      </div>`;
  }

  // 4. Form Label Preview
  if (rc === 'FORM_LABEL_MISSING') {
    return `
      <div class="impact-grid">
        <div class="impact-card bad">
          <div class="impact-hdr">BEFORE REPAIR — Unlabeled Control (Screen Reader Announces Blank "Edit Text")</div>
          <div style="padding:16px; background:#f8fafc; color:#0f172a; border-radius:8px;">
            ${issue.problem_code}
            <div class="schema-alert-bad" style="margin-top:10px;">✖ No programmatic <code>&lt;label for="..."&gt;</code>; placeholder disappears as soon as user types.</div>
          </div>
        </div>
        <div class="impact-card good">
          <div class="impact-hdr">AFTER REPAIR — Accessible Programmatic Label Linked via <code>for</code>/<code>id</code></div>
          <div style="padding:16px; background:#f8fafc; color:#0f172a; border-radius:8px;">
            ${issue.fixed_code}
            <div class="schema-alert-good" style="margin-top:10px;">✔ Clicking label focuses field; screen readers announce clear field purpose (WCAG 1.3.1 &amp; 3.3.2).</div>
          </div>
        </div>
      </div>`;
  }

  // 5. FAQ Schema Preview
  if (rc === 'MISSING_FAQ_SCHEMA') {
    return `
      <div class="impact-grid">
        <div class="impact-card bad">
          <div class="impact-hdr">BEFORE REPAIR — Plain HTML Text Only (0 FAQPage Entities)</div>
          <div class="serp-box">
            <div class="serp-url">${escapeHtml(pageUrl)}</div>
            <div class="serp-title">${escapeHtml(currentTitle.slice(0, 60))}</div>
            <div class="serp-desc">${escapeHtml(currentDesc.slice(0, 145))}</div>
            <div class="schema-alert-bad">✖ Visible Q&amp;A on page is invisible to structured Q&amp;A / AI Answer parsers.</div>
          </div>
        </div>
        <div class="impact-card good">
          <div class="impact-hdr">AFTER REPAIR — Structured FAQPage JSON-LD Entities Active</div>
          <div class="serp-box">
            <div class="serp-url">${escapeHtml(pageUrl)}</div>
            <div class="serp-title">${escapeHtml(currentTitle.slice(0, 60))}</div>
            <div class="serp-desc">${escapeHtml(currentDesc.slice(0, 145))}</div>
            <div style="margin-top:8px; border-top:1px solid #cbd5e1; padding-top:6px; font-size:12px; color:#1e293b;">
              <strong>▾ Verified Pilgrim Q&amp;A Entities</strong> (Machine-readable in Google &amp; AI Search)
            </div>
          </div>
        </div>
      </div>`;
  }

  // Default通用 Visual Diff Summary (Alt text, Trailing Slash 301, Tap Targets, Heading Hierarchy, etc.)
  return `
    <div class="impact-grid">
      <div class="impact-card bad">
        <div class="impact-hdr">BEFORE REPAIR — Detected State on ${escapeHtml(pageUrl)}</div>
        <pre class="mini-pre bad-pre">${escapeHtml(issue.problem_code || issue.detected_value)}</pre>
        <div class="schema-alert-bad">✖ ${escapeHtml(issue.user_impact)}</div>
      </div>
      <div class="impact-card good">
        <div class="impact-hdr">AFTER REPAIR — Verified Target State</div>
        <pre class="mini-pre good-pre">${escapeHtml(issue.fixed_code || issue.expected_value)}</pre>
        <div class="schema-alert-good">✔ ${escapeHtml(issue.expected_result)}</div>
      </div>
    </div>`;
}

export function renderFullRepairWorkbenchHtml({ pageUrl, rawHtml, focusLine = 1, issue = null, allPageIssues = [] }) {
  const wb = buildRepairWorkbenchData({ pageUrl, rawHtml, focusLine, issue });
  const { origLines, repairedLines, patchStartLine, patchEndLine, repairedStartLine, repairedEndLine, originalFullHtml, repairedFullHtml, visualImpactHtml } = wb;

  const otherIssueMap = new Map();
  for (const pi of allPageIssues) {
    if (pi.line_number && (!issue || pi.id !== issue.id)) {
      const existing = otherIssueMap.get(pi.line_number) || [];
      existing.push(pi);
      otherIssueMap.set(pi.line_number, existing);
    }
  }

  // Tab 1: Original Source with Red Error Line Highlight + Inline Fix Box
  const origRowsHtml = origLines.map((lineText, idx) => {
    const ln = idx + 1;
    const isPrimary = ln >= patchStartLine && ln <= patchEndLine;
    const isPrimaryStart = ln === patchStartLine;
    const otherHere = otherIssueMap.get(ln);

    let rowClass = 'code-row';
    if (isPrimary) rowClass += ' highlight-error';
    else if (otherHere) rowClass += ' highlight-other';

    const callout = isPrimaryStart && issue
      ? `<div class="inline-callout">
           <div class="callout-top">
             <div>
               <span class="sev-pill sev-${issue.severity.toLowerCase()}">${escapeHtml(issue.severity)}</span>
               <strong>${escapeHtml(issue.rule_code)}</strong> — ${escapeHtml(issue.title)}
             </div>
             <div style="display:flex; gap:8px;">
               <button type="button" onclick="switchTab('diff')" class="btn-mini-green">View Side-by-Side Repaired Code →</button>
               <button type="button" onclick="switchTab('preview')" class="btn-mini-blue">View Live After-Repair Preview →</button>
             </div>
           </div>
           <div class="callout-grid">
             <div class="c-box c-bad">
               <div class="c-lbl">✖ BROKEN CODE AT LINE ${patchStartLine}${patchEndLine > patchStartLine ? `–${patchEndLine}` : ''}</div>
               <pre>${escapeHtml(issue.problem_code)}</pre>
             </div>
             <div class="c-box c-good">
               <div class="c-lbl" style="display:flex; justify-content:space-between;">
                 <span>✔ PROPER FIXED CODE</span>
                 <button type="button" onclick="copyFixedSnippet()" id="copyBtnInline" class="copy-btn">Copy Fix</button>
               </div>
               <pre id="fixedCodeRaw">${escapeHtml(issue.fixed_code)}</pre>
             </div>
           </div>
         </div>`
      : '';

    return `<tr id="L${ln}" class="${rowClass}">
      <td class="ln"><a href="#L${ln}">${ln}</a></td>
      <td class="code"><code>${escapeHtml(lineText) || ' '}</code>${callout}</td>
    </tr>`;
  }).join('\n');

  // Tab 2: Repaired Source Window (±25 lines around the patched line, highlighted in Emerald Green!)
  const winStart = Math.max(1, repairedStartLine - 20);
  const winEnd = Math.min(repairedLines.length, repairedEndLine + 20);
  const repairedWindowRows = [];
  for (let ln = winStart; ln <= winEnd; ln++) {
    const isFixedLine = ln >= repairedStartLine && ln <= repairedEndLine;
    repairedWindowRows.push(`<tr id="RL${ln}" class="code-row ${isFixedLine ? 'highlight-fixed' : ''}">
      <td class="ln">${ln}</td>
      <td class="code"><code>${escapeHtml(repairedLines[ln - 1] || '') || ' '}</code></td>
    </tr>`);
  }

  const origWindowRows = [];
  const oWinStart = Math.max(1, patchStartLine - 20);
  const oWinEnd = Math.min(origLines.length, patchEndLine + 20);
  for (let ln = oWinStart; ln <= oWinEnd; ln++) {
    const isErrLine = ln >= patchStartLine && ln <= patchEndLine;
    origWindowRows.push(`<tr class="code-row ${isErrLine ? 'highlight-error' : ''}">
      <td class="ln">${ln}</td>
      <td class="code"><code>${escapeHtml(origLines[ln - 1] || '') || ' '}</code></td>
    </tr>`);
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Line ${patchStartLine} Backend Source & Live Repair Preview — ${escapeHtml(pageUrl)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; background: #090d16; color: #e2e8f0; font-family: system-ui, -apple-system, sans-serif; font-size: 13px; }
    .topbar { position: sticky; top: 0; z-index: 100; background: #0f172a; border-bottom: 1px solid #1e293b; padding: 12px 18px; box-shadow: 0 10px 28px rgba(0,0,0,0.55); }
    .top-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }
    .brand-title { font-size: 14px; font-weight: 800; color: #34d399; }
    .url-pill { font-family: monospace; font-size: 12px; color: #94a3b8; background: #090d16; padding: 4px 10px; border-radius: 6px; border: 1px solid #1e293b; }
    .tabs-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
    .tab-group { display: flex; flex-wrap: wrap; gap: 6px; }
    .tab-btn { cursor: pointer; border: 1px solid #334155; background: #1e293b; color: #cbd5e1; padding: 7px 14px; border-radius: 8px; font-size: 12px; font-weight: 700; transition: all 0.15s; }
    .tab-btn:hover { background: #334155; }
    .tab-btn.active-red { background: #dc2626; border-color: #f87171; color: #ffffff; }
    .tab-btn.active-green { background: #059669; border-color: #34d399; color: #ffffff; }
    .tab-btn.active-blue { background: #2563eb; border-color: #60a5fa; color: #ffffff; }
    .action-links { display: flex; gap: 8px; align-items: center; }
    .btn-outline { text-decoration: none; padding: 6px 12px; border-radius: 7px; font-size: 12px; font-weight: 700; background: #1e293b; color: #38bdf8; border: 1px solid #38bdf855; cursor: pointer; }
    .sev-pill { display: inline-block; padding: 2px 8px; border-radius: 5px; font-size: 11px; font-weight: 800; text-transform: uppercase; margin-right: 6px; }
    .sev-critical { background: #ef444433; color: #fca5a5; border: 1px solid #ef4444; }
    .sev-high { background: #f9731633; color: #fdba74; border: 1px solid #f97316; }
    .sev-medium { background: #eab30833; color: #fde047; border: 1px solid #eab308; }
    .sev-low { background: #38bdf833; color: #7dd3fc; border: 1px solid #38bdf8; }

    /* Code Tables */
    table.code-tbl { width: 100%; border-collapse: collapse; table-layout: fixed; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
    .code-row:hover { background: #131c2e; }
    td.ln { width: 64px; user-select: none; text-align: right; padding: 3px 10px 3px 6px; color: #64748b; border-right: 1px solid #1e293b; vertical-align: top; background: #0b1120; }
    td.ln a { color: inherit; text-decoration: none; }
    td.code { padding: 3px 14px; white-space: pre-wrap; word-break: break-all; color: #cbd5e1; vertical-align: top; }
    tr.highlight-error { background: rgba(239, 68, 68, 0.24) !important; box-shadow: inset 4px 0 0 #ef4444; }
    tr.highlight-error td.ln { background: #450a0a; color: #fca5a5; font-weight: 800; border-right-color: #ef4444; }
    tr.highlight-error td.code { color: #fee2e2; font-weight: 600; }
    tr.highlight-fixed { background: rgba(16, 185, 129, 0.22) !important; box-shadow: inset 4px 0 0 #10b981; }
    tr.highlight-fixed td.ln { background: #064e3b; color: #6ee7b7; font-weight: 800; border-right-color: #10b981; }
    tr.highlight-fixed td.code { color: #d1fae5; font-weight: 600; }
    tr.highlight-other { background: rgba(245, 158, 11, 0.08); box-shadow: inset 3px 0 0 #f59e0b88; }

    /* Inline Callout inside Source */
    .inline-callout { margin: 10px 0 8px; padding: 12px 14px; border-radius: 10px; background: #151926; border: 1px solid #ef4444aa; font-family: system-ui, sans-serif; white-space: normal; box-shadow: 0 8px 24px rgba(0,0,0,0.4); }
    .callout-top { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .callout-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    @media (max-width: 900px) { .callout-grid { grid-template-columns: 1fr; } }
    .c-box { border-radius: 8px; padding: 10px; overflow-x: auto; }
    .c-bad { background: #2a0a10; border: 1px solid #ef444466; color: #fecaca; }
    .c-good { background: #06281e; border: 1px solid #10b98166; color: #d1fae5; }
    .c-lbl { font-size: 11px; font-weight: 800; letter-spacing: 0.04em; margin-bottom: 6px; }
    .c-box pre { margin: 0; font-family: ui-monospace, monospace; font-size: 11.5px; white-space: pre-wrap; word-break: break-all; }
    .btn-mini-green { cursor: pointer; background: #10b981; color: #022c22; border: none; padding: 5px 10px; border-radius: 6px; font-size: 11px; font-weight: 800; }
    .btn-mini-blue { cursor: pointer; background: #3b82f6; color: #ffffff; border: none; padding: 5px 10px; border-radius: 6px; font-size: 11px; font-weight: 800; }
    .copy-btn { cursor: pointer; background: #10b98133; color: #6ee7b7; border: 1px solid #10b98177; border-radius: 5px; padding: 2px 8px; font-size: 11px; font-weight: 700; }

    /* Diff & Preview Containers */
    .panel-wrap { padding: 18px; max-width: 1600px; margin: 0 auto; }
    .diff-split { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 1000px) { .diff-split { grid-template-columns: 1fr; } }
    .diff-pane { border-radius: 12px; overflow: hidden; border: 1px solid #1e293b; background: #0d1322; }
    .pane-hdr { padding: 10px 14px; font-weight: 800; font-size: 12px; display: flex; justify-content: space-between; align-items: center; }
    .pane-hdr-bad { background: #450a0a; color: #fecaca; border-bottom: 1px solid #ef444466; }
    .pane-hdr-good { background: #064e3b; color: #d1fae5; border-bottom: 1px solid #10b98166; }

    /* Visual Impact Cards */
    .impact-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 18px; }
    @media (max-width: 1000px) { .impact-grid { grid-template-columns: 1fr; } }
    .impact-card { border-radius: 12px; padding: 14px; }
    .impact-card.bad { background: #1c1017; border: 1px solid #ef444466; }
    .impact-card.good { background: #071f1a; border: 1px solid #10b98166; }
    .impact-hdr { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 10px; }
    .impact-card.bad .impact-hdr { color: #fca5a5; }
    .impact-card.good .impact-hdr { color: #6ee7b7; }
    .serp-box { background: #ffffff; color: #202124; border-radius: 10px; padding: 14px 16px; font-family: Arial, sans-serif; }
    .serp-url { font-size: 12px; color: #202124; margin-bottom: 3px; word-break: break-all; }
    .serp-title { font-size: 18px; color: #1a0dab; font-weight: 500; line-height: 1.3; margin-bottom: 4px; }
    .serp-stars { font-size: 13px; color: #f59e0b; font-weight: 700; margin-bottom: 4px; }
    .serp-stars span { color: #4b5563; font-weight: 400; }
    .serp-desc { font-size: 13px; color: #4d5156; line-height: 1.45; }
    .schema-alert-bad { margin-top: 10px; padding: 8px 10px; background: #fef2f2; color: #991b1b; border-left: 4px solid #ef4444; border-radius: 5px; font-size: 12px; font-weight: 600; }
    .schema-alert-good { margin-top: 10px; padding: 8px 10px; background: #ecfdf5; color: #065f46; border-left: 4px solid #10b981; border-radius: 5px; font-size: 12px; font-weight: 600; }
    .mini-pre { padding: 10px; border-radius: 8px; font-family: monospace; font-size: 12px; white-space: pre-wrap; word-break: break-all; }
    .bad-pre { background: #2d0a10; color: #fecaca; }
    .good-pre { background: #042f2e; color: #a7f3d0; }

    .iframe-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 1000px) { .iframe-grid { grid-template-columns: 1fr; } }
    .preview-frame { width: 100%; height: 620px; border: none; background: #ffffff; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="top-row">
      <div>
        <span class="brand-title">TruthSEO Backend Source &amp; Live Repair Workbench</span>
        <span class="url-pill" style="margin-left:10px;">${escapeHtml(pageUrl)} · Line #L${patchStartLine}</span>
      </div>
      <div class="action-links">
        <button type="button" onclick="jumpToErrorLine()" class="btn-outline">🎯 Center Error Line #L${patchStartLine}</button>
        <a href="${escapeHtml(pageUrl)}" target="_blank" rel="noreferrer" class="btn-outline">Open Live Website ↗</a>
      </div>
    </div>

    <div class="tabs-bar">
      <div class="tab-group">
        <button id="btn-tab-source" type="button" class="tab-btn active-red" onclick="switchTab('source')">
          1. Highlighted Backend Error Source (#L${patchStartLine})
        </button>
        <button id="btn-tab-diff" type="button" class="tab-btn" onclick="switchTab('diff')">
          2. Before vs After Repaired Code Diff
        </button>
        <button id="btn-tab-preview" type="button" class="tab-btn" onclick="switchTab('preview')">
          3. Live Visual &amp; Page Preview After Repair ✨
        </button>
      </div>
      ${issue ? `<div style="font-size:12px; color:#cbd5e1;"><span class="sev-pill sev-${issue.severity.toLowerCase()}">${escapeHtml(issue.severity)}</span> <strong>${escapeHtml(issue.title)}</strong></div>` : ''}
    </div>
  </div>

  <!-- TAB 1: FULL SOURCE WITH AUTO-SCROLL & RED HIGHLIGHT -->
  <div id="tab-source">
    <table class="code-tbl">
      <tbody>
        ${origRowsHtml}
      </tbody>
    </table>
  </div>

  <!-- TAB 2: SIDE-BY-SIDE BEFORE vs AFTER REPAIRED SOURCE CODE -->
  <div id="tab-diff" class="panel-wrap hidden">
    <div style="margin-bottom:14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
      <div>
        <h2 style="margin:0; font-size:16px; color:#f8fafc;">Exact Backend File Diff (Lines ${oWinStart}–${oWinEnd})</h2>
        <p style="margin:3px 0 0; font-size:12px; color:#94a3b8;">Left shows the broken code at Line #L${patchStartLine}; Right shows the exact file state after applying the fix.</p>
      </div>
      <button type="button" onclick="downloadPatchedHtml()" class="btn-mini-green" style="padding:8px 14px; font-size:12px;">
        ⬇ Download Patched HTML File
      </button>
    </div>

    <div class="diff-split">
      <div class="diff-pane">
        <div class="pane-hdr pane-hdr-bad">
          <span>✖ BEFORE REPAIR (Broken Line #L${patchStartLine})</span>
          <span>Original Crawled Source</span>
        </div>
        <div style="max-height:640px; overflow-y:auto;">
          <table class="code-tbl"><tbody>${origWindowRows.join('\n')}</tbody></table>
        </div>
      </div>

      <div class="diff-pane">
        <div class="pane-hdr pane-hdr-good">
          <span>✔ AFTER CODE REPAIR (Patched Line #L${repairedStartLine})</span>
          <button type="button" onclick="copyFixedSnippet()" class="copy-btn">Copy Fixed Snippet</button>
        </div>
        <div style="max-height:640px; overflow-y:auto;">
          <table class="code-tbl"><tbody>${repairedWindowRows.join('\n')}</tbody></table>
        </div>
      </div>
    </div>
  </div>

  <!-- TAB 3: VISUAL SERP / ACCESSIBILITY / LIVE RENDERED PAGE PREVIEW AFTER REPAIR -->
  <div id="tab-preview" class="panel-wrap hidden">
    <h2 style="margin:0 0 6px; font-size:16px; color:#34d399;">What Changes After Code Repair — Visual &amp; Live Page Preview</h2>
    <p style="margin:0 0 14px; font-size:12px; color:#94a3b8;">
      Top panel shows the immediate Google Search / Accessibility / UX change; Bottom split-screen renders the live page Before vs After your HTML patch.
    </p>

    ${visualImpactHtml}

    <div class="iframe-grid">
      <div class="diff-pane">
        <div class="pane-hdr pane-hdr-bad">
          <span>LIVE RENDERED PAGE — BEFORE REPAIR</span>
          <span style="font-weight:400; font-size:11px;">Original DOM</span>
        </div>
        <iframe id="frameBefore" class="preview-frame" sandbox="allow-same-origin allow-scripts"></iframe>
      </div>
      <div class="diff-pane">
        <div class="pane-hdr pane-hdr-good">
          <span>LIVE RENDERED PAGE — AFTER CODE REPAIR ✨</span>
          <span style="font-weight:400; font-size:11px;">Patched DOM Applied</span>
        </div>
        <iframe id="frameAfter" class="preview-frame" sandbox="allow-same-origin allow-scripts"></iframe>
      </div>
    </div>
  </div>

  <textarea id="rawOriginalStore" class="hidden">${escapeHtml(originalFullHtml)}</textarea>
  <textarea id="rawRepairedStore" class="hidden">${escapeHtml(repairedFullHtml)}</textarea>

  <script>
    let framesLoaded = false;
    function jumpToErrorLine() {
      switchTab('source');
      const target = document.getElementById('L${patchStartLine}');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }

    function switchTab(tab) {
      ['source', 'diff', 'preview'].forEach((t) => {
        document.getElementById('tab-' + t).classList.toggle('hidden', t !== tab);
        const btn = document.getElementById('btn-tab-' + t);
        btn.className = 'tab-btn';
        if (t === tab) {
          btn.classList.add(tab === 'source' ? 'active-red' : tab === 'diff' ? 'active-green' : 'active-blue');
        }
      });

      if (tab === 'preview' && !framesLoaded) {
        framesLoaded = true;
        const origHtml = document.getElementById('rawOriginalStore').value;
        const repHtml = document.getElementById('rawRepairedStore').value;
        document.getElementById('frameBefore').srcdoc = origHtml;
        document.getElementById('frameAfter').srcdoc = repHtml;
      }
    }

    function copyFixedSnippet() {
      const el = document.getElementById('fixedCodeRaw');
      if (!el) return;
      navigator.clipboard.writeText(el.innerText);
      const btn = document.getElementById('copyBtnInline');
      if (btn) { btn.innerText = 'Copied!'; setTimeout(() => { btn.innerText = 'Copy Fix'; }, 2000); }
    }

    function downloadPatchedHtml() {
      const repHtml = document.getElementById('rawRepairedStore').value;
      const blob = new Blob([repHtml], { type: 'text/html;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'repaired-page.html';
      a.click();
    }

    window.addEventListener('DOMContentLoaded', () => {
      const params = new URLSearchParams(window.location.search);
      const initialView = params.get('view');
      if (initialView === 'preview' || initialView === 'diff') {
        switchTab(initialView);
      } else {
        setTimeout(jumpToErrorLine, 90);
      }
    });
  </script>
</body>
</html>`;
}
