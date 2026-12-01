/**
 * AI SEO Content Package — professional PDF builder (pdfkit).
 * Branded, printable, shareable. Not a replacement for editorial sign-off.
 */
import PDFDocument from 'pdfkit';

const MAROON = '#6d1a2d';
const SAFFRON = '#e8710a';
const INK = '#1f2430';
const GREY = '#5b6472';
const LINE = '#e2e5ea';

function sanitize(s) { return String(s || '').replace(/[“”‘’]/g, '"').replace(/[–—]/g, '-').replace(/₹/g, 'Rs ').replace(/…/g, '...').replace(/✓/g, 'YES').replace(/✗/g, 'NO'); }
function text(s) { return sanitize(String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()); }

export function streamContentPackagePdf(res, output, row) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 78, bottom: 64, left: 50, right: 50 }, bufferPages: true, info: { Title: `Content Package — ${output?.draft?.primaryKeyword || 'page'}`, Author: 'TruthSEO AI Content Generator' } });
  doc.pipe(res);

  const d = output?.draft || {};
  const research = output?.research || {};
  const generatedAt = output?.createdAt ? new Date(output.createdAt) : new Date();
  const brand = d.brand || row.brand || 'YatraDham';

  const footerText = `TruthSEO · AI-assisted draft — human editorial sign-off required before publish · ${generatedAt.toISOString().slice(0, 10)}`;
  const stampFooters = () => {
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.save();
      doc.rect(0, 0, doc.page.width, 0).fill(); // no-op keep save/restore balanced
      doc.restore();
      doc.fontSize(7).fillColor(GREY);
      doc.text(footerText, 50, doc.page.height - 40, { width: doc.page.width - 100, align: 'center', lineBreak: false });
      doc.text(`Page ${i + 1} of ${range.count}`, 50, doc.page.height - 28, { width: doc.page.width - 100, align: 'center', lineBreak: false });
    }
  };

  const section = (num, label) => {
    doc.moveDown(0.6);
    doc.x = 50;
    doc.fillColor(MAROON).font('Helvetica-Bold').fontSize(13).text(`${num}. ${label}`, { width: doc.page.width - 100 });
    doc.moveTo(50, doc.y + 2).lineTo(doc.page.width - 50, doc.y + 2).lineWidth(1.2).strokeColor(SAFFRON).stroke();
    doc.moveDown(0.35);
    doc.fillColor(INK).font('Helvetica').fontSize(9.5);
  };
  const kv = (label, value) => {
    const y = doc.y;
    const v = text(value) || '-';
    const w = doc.page.width - 235;
    doc.font('Helvetica').fontSize(9.5);
    const h = doc.heightOfString(v, { width: w });
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(GREY).text(label.toUpperCase(), 50, y, { width: 130 });
    doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(v, 185, y, { width: w });
    doc.y = y + Math.max(h, 11) + 5;
  };
  const p = (t) => { if (text(t)) doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(text(t), { width: doc.page.width - 100, lineGap: 2.2, align: 'left' }); doc.moveDown(0.25); };
  const h3 = (t) => { doc.moveDown(0.15); doc.font('Helvetica-Bold').fontSize(10.5).fillColor(MAROON).text(text(t), { width: doc.page.width - 100 }); doc.moveDown(0.1); };

  // ---------- Cover header band ----------
  doc.rect(0, 0, doc.page.width, 64).fill(MAROON);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text(`${brand} — AI SEO Content Package`, 50, 16, { width: doc.page.width - 100 });
  doc.font('Helvetica').fontSize(8.5).fillColor('#f6d9b8').text('Booking-intent, people-first page content · SEO package · Internal editorial document', 50, 42, { width: doc.page.width - 100 });
  doc.y = 84;

  // ---------- 1. Package summary ----------
  section(1, 'Package Summary');
  kv('Page URL', d.pageUrl || row.page_url || '(new page — not yet live)');
  kv('Primary keyword', d.primaryKeyword);
  kv('Secondary keywords', (d.secondaryKeywords || []).join(', ') || '-');
  kv('Page type / location', `${d.pageType || row.page_type}${d.location ? ' · ' + d.location : ''}`);
  kv('Generated', `${generatedAt.toISOString().slice(0, 10)} ${generatedAt.toISOString().slice(11, 16)} UTC · Mode: ${(d.mode || 'unknown').toUpperCase()}`);
  kv('Integrity', d.integrity || output?.integrity || '-');

  // Quality score panel
  const score = d.score?.qualityScore ?? 0;
  const panelY = doc.y + 6;
  doc.roundedRect(50, panelY, doc.page.width - 100, 46, 6).fill('#fdf3e7').stroke(LINE);
  doc.fillColor(MAROON).font('Helvetica-Bold').fontSize(26).text(`${score}/100`, 62, panelY + 8);
  doc.font('Helvetica-Bold').fontSize(9).fillColor(SAFFRON).text('CONTENT QUALITY SCORE', 185, panelY + 6, { width: 200 });
  doc.font('Helvetica').fontSize(8.5).fillColor(GREY).text(`${d.score?.wordCount ?? '-'} words · density ${d.score?.density ?? '-'}% · Flesch ${d.score?.flesch ?? '-'} · FAQs ${d.score?.faqCount ?? '-'}`, 185, panelY + 22, { width: doc.page.width - 235 });
  doc.y = panelY + 46 + 6;

  // ---------- 2. SEO meta ----------
  section(2, 'SEO Meta & On-Page Targets');
  kv('H1', d.h1);
  kv('SEO title', `${d.seoTitle || ''}  (${String(d.seoTitle || '').length}/60)`);
  kv('Meta description', `${d.metaDescription || ''}  (${String(d.metaDescription || '').length}/160)`);
  kv('URL slug', d.slug ? `/${d.slug}` : '-');
  kv('Word target', `${(d.wordTarget || ['?', '?']).join('–')} words (actual ${d.score?.wordCount ?? '-'})`);
  const presence = (needle) => (d.score?.checks || []).find(c => c.check.toLowerCase().includes(needle))?.status === 'pass';
  kv('Keyword in', [['title', 'title'], ['H1', 'h1'], ['intro', 'intro'], ['headings', 'heading']].map(([lab, key]) => `${lab} ${presence(key) ? '✓' : '✗'}`).join(' · '));

  // ---------- 3. Full page content ----------
  section(3, 'Full Page Content (ready for CMS after sign-off)');
  p(d.intro);
  for (const s of d.sections || []) h3(s.heading), p(s.body);
  if ((d.faqs || []).length) {
    h3('Frequently Asked Questions');
    for (const f of d.faqs) {
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(MAROON).text(`Q. ${text(f.q)}`, { width: doc.page.width - 100 });
      p(`A. ${text(f.a)}`);
    }
  }
  h3('Booking Call-to-Action');
  p(d.cta);

  // ---------- 4. Keyword research ----------
  section(4, `Keyword Research — ${research.integrity ? '' : ''}source: ${research.provider === 'dataforseo' ? 'DataForSEO (live)' : 'heuristic tiers (connect DataForSEO for true volumes)'}`);
  if (research.liveError) doc.font('Helvetica').fontSize(8).fillColor(SAFFRON).text(`Live volume lookup failed: ${research.liveError}`);
  const rows = (research.rows || []).slice(0, 14);
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#ffffff');
  const colX = [50, 262, 330, 380, 425, 470];
  doc.rect(50, doc.y, doc.page.width - 100, 16).fill(MAROON);
  const headerY = doc.y;
  ['Keyword', 'Tier', 'Mo', 'Wk', 'Day', 'Yr'].forEach((h, i) => doc.fillColor('#ffffff').text(h, colX[i] + 3, headerY + 4, { width: i === 0 ? 205 : 44, lineBreak: false }));
  doc.y = headerY + 16;
  doc.font('Helvetica').fontSize(7.5);
  rows.forEach((r, idx) => {
    if (doc.y > doc.page.height - 90) doc.addPage();
    if (idx % 2 === 0) doc.rect(50, doc.y, doc.page.width - 100, 13).fill('#faf7f2');
    doc.fillColor(INK).text(text(r.keyword).slice(0, 62), colX[0] + 3, doc.y + 3, { width: 205, lineBreak: false });
    doc.text(String(r.tier || '-'), colX[1] + 3, doc.y + 3, { width: 64, lineBreak: false });
    doc.text(r.monthly != null ? String(r.monthly) : '—', colX[2] + 3, doc.y + 3, { width: 46, lineBreak: false });
    doc.text(r.weekly != null ? String(r.weekly) : '—', colX[3] + 3, doc.y + 3, { width: 46, lineBreak: false });
    doc.text(r.daily != null ? String(r.daily) : '—', colX[4] + 3, doc.y + 3, { width: 46, lineBreak: false });
    doc.text(r.yearly != null ? String(r.yearly) : '—', colX[5] + 3, doc.y + 3, { width: 60, lineBreak: false });
    doc.y += 13;
  });
  doc.moveDown(0.4);
  doc.fontSize(7).fillColor(GREY).text('Daily = monthly/30.4 · weekly = monthly/4.33 · yearly = monthly×12 (derived). HEURISTIC rows intentionally show "—" — do not invent demand figures.', { width: doc.page.width - 100 });

  // ---------- 5. SEO checklist ----------
  section(5, 'SEO Checklist (deterministic gate)');
  for (const c of d.score?.checks || []) {
    if (doc.y > doc.page.height - 80) doc.addPage();
    const mark = c.status === 'pass' ? 'PASS' : c.status === 'fail' ? 'FAIL' : 'WARN';
    const col = c.status === 'pass' ? '#0f7a3d' : c.status === 'fail' ? '#b3261e' : '#a15c07';
    doc.font('Helvetica-Bold').fontSize(8).fillColor(col).text(mark, 50, doc.y, { width: 38, continued: true });
    doc.font('Helvetica').fillColor(INK).text(text(c.check), { width: doc.page.width - 145 });
    doc.moveDown(0.08);
  }

  // ---------- 6. Policy gate ----------
  section(6, 'Pre-Publish Policy Gate (Google Policy Link Hub)');
  const gate = d.policyGate || {};
  doc.roundedRect(50, doc.y, doc.page.width - 100, 22, 4).fill(gate.pass ? '#e8f5ec' : '#fdecec');
  doc.font('Helvetica-Bold').fontSize(9).fillColor(gate.pass ? '#0f7a3d' : '#b3261e').text(gate.pass ? 'MANDATORY GATE: PASS — proceed to Core sign-off & fact-check.' : `PUBLISH BLOCKED — ${gate.mandatoryFailures} Mandatory failure(s).`, 58, doc.y - 24, { width: doc.page.width - 116, lineBreak: false });
  doc.y += 6;
  doc.fontSize(7.5);
  for (const item of gate.items || []) {
    if (doc.y > doc.page.height - 80) doc.addPage();
    const col = item.status === 'pass' ? '#0f7a3d' : item.status === 'fail' ? '#b3261e' : '#a15c07';
    doc.font('Helvetica-Bold').fontSize(7).fillColor(GREY).text(`[${item.tier}]`, 50, doc.y, { width: 52, continued: true });
    doc.font('Helvetica-Bold').fillColor(col).text(` ${item.status === 'human-review' ? 'REVIEW' : item.status.toUpperCase()} `, { width: 46, continued: true });
    doc.font('Helvetica').fillColor(INK).text(text(item.item + (item.note ? ` — ${item.note}` : '')), { width: doc.page.width - 160 });
    doc.moveDown(0.06);
  }
  doc.moveDown(0.2);
  doc.font('Helvetica-Oblique').fontSize(7).fillColor(GREY).text(text(gate.note || ''), { width: doc.page.width - 100 });

  // ---------- 7. Internal links ----------
  section(7, 'Internal Link Recommendations');
  for (const l of output?.internalLinks || []) {
    if (doc.y > doc.page.height - 80) doc.addPage();
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(MAROON).text(text(l.anchor), { width: doc.page.width - 100 });
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text(`${l.url}  · ${text(l.reason)}  (${l.source})`, { width: doc.page.width - 100 });
    doc.moveDown(0.12);
  }

  // ---------- 8. Images ----------
  section(8, 'Image & Alt-Text Recommendations');
  for (const img of output?.images || []) {
    if (doc.y > doc.page.height - 80) doc.addPage();
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(INK).text(`${text(img.placement)} → ${text(img.fileHint)}`, { width: doc.page.width - 100 });
    doc.font('Helvetica-Oblique').fontSize(7.5).fillColor(GREY).text(`alt: ${text(img.alt)}`, { width: doc.page.width - 100 });
    doc.font('Helvetica').fontSize(7).fillColor(GREY).text(text(img.note), { width: doc.page.width - 100 });
    doc.moveDown(0.12);
  }

  // ---------- 9. Schema ----------
  section(9, 'Structured Data Recommendations (match visible content only)');
  doc.font('Helvetica-Oblique').fontSize(7.5).fillColor(GREY).text('JSON-LD must describe content actually on the page. Never fabricate ratings — include aggregateRating only from real review records. Validate in Rich Results Test after publish.', { width: doc.page.width - 100 });
  doc.moveDown(0.15);
  for (const s of output?.schema || []) {
    if (doc.y > doc.page.height - 120) doc.addPage();
    doc.font('Helvetica-Bold').fontSize(8).fillColor(MAROON).text(`@type: ${text(s.type)} — ${text(s.reason)}`);
    let jsonText;
    try { jsonText = text(typeof s.jsonLd === 'string' ? s.jsonLd : JSON.stringify(s.jsonLd, null, 2)).slice(0, 1400); } catch { jsonText = '(see app output)'; }
    doc.font('Courier').fontSize(6).fillColor('#123').text(jsonText, { width: doc.page.width - 100, lineGap: 1.5 });
    doc.moveDown(0.25);
    doc.font('Helvetica');
  }

  // ---------- 10. Old vs new comparison ----------
  if (output?.comparison) {
    section(10, 'Existing vs New — Side-by-Side Verdict');
    doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(text(output.comparison.summary), { width: doc.page.width - 100 });
    doc.moveDown(0.2);
    for (const r of output.comparison.rows || []) {
      if (doc.y > doc.page.height - 80) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(8).fillColor(MAROON).text(text(r.dimension), { width: doc.page.width - 100 });
      doc.font('Helvetica').fontSize(7.5).fillColor(INK).text(`Before: ${text(r.before)}  →  After: ${text(r.after)}  [${String(r.verdict).toUpperCase()}] — ${text(r.why)}`, { width: doc.page.width - 100 });
      doc.moveDown(0.1);
    }
  }

  // ---------- 11. Sign-off ----------
  section(11, 'Editorial Sign-Off Log (mandatory before publish)');
  const stages = ['Brief & intent — SEO strategist', 'Draft — writer', 'SEO pass — title/meta/schema/links', 'Fact check — property ops (prices·timings·policies)', 'Editorial sign-off — named editor + date', 'Post-publish — GSC inspection; monitor 14 days'];
  for (const s of stages) {
    doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(`☐  ${s}  —  Name/date: ____________________`, { width: doc.page.width - 100 });
    doc.moveDown(0.32);
  }
  doc.moveDown(0.3);
  doc.font('Helvetica-Oblique').fontSize(7).fillColor(GREY).text('TruthSEO AI Content Generator · YatraDham yatradham.org · This document is an AI-assisted draft under the SEO Content Writing & Publishing Policy (Google Policy Link Hub). Facts flagged as [Editor to verify] must be confirmed against property records. No review, rating, price or timing may be published without verification.', { width: doc.page.width - 100 });

  stampFooters();
  doc.end();
}
