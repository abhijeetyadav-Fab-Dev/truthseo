import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import nodemailer from 'nodemailer';
import dns from 'dns/promises';
import fs from 'fs';
import path from 'path';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildEmailReportPayload(audit, issues, links, baseUrl = 'https://localhost:4000', brandName = 'TruthSEO') {
  const safeBaseUrl = baseUrl.includes('.e2b.app') ? baseUrl.replace(/^http:\/\//i, 'https://') : baseUrl;
  const comparison = JSON.parse(audit.comparison_json || '{}');
  const deltaText = typeof comparison.scoreDelta === 'number' && comparison.hasPrevious
    ? (comparison.scoreDelta > 0 ? `+${comparison.scoreDelta} pts since previous audit` : `${comparison.scoreDelta} pts since previous audit`)
    : 'Baseline (first recorded audit)';

  const subject = `${brandName} Audit: ${audit.domain} scored ${audit.overall_score}/100 — ${audit.critical_count} critical, ${audit.high_count} high issues found`;

  const top10 = issues.slice(0, 10);
  const brokenLinks = links.filter((l) => l.is_broken === 1);
  const serverErrors = issues.filter((i) => /^(HTTP_502|HTTP_500|HTTP_503|DNS_FAILURE|SSL_ERROR|TIMEOUT_ERROR|CONNECTION_REFUSED)/.test(i.rule_code));
  const missingMeta = issues.filter((i) => /TITLE|META_DESC|CANONICAL|SCHEMA|OPEN_GRAPH/i.test(i.rule_code));

  const dashboardLink = `${safeBaseUrl}/?audit=${audit.id}`;
  const pdfLink = `${safeBaseUrl}/api/audits/${audit.id}/export/pdf`;

  const textBody = `Your website (${audit.target_url}) was audited on ${audit.created_at} UTC.

Overall Truth Score: ${audit.overall_score}/100 — ${audit.score_status} (${deltaText})

We checked ${audit.pages_crawled} pages and ${audit.internal_links_checked + audit.external_links_checked} links.

Critical issues found: ${audit.critical_count}
High-priority issues: ${audit.high_count}
Medium issues: ${audit.medium_count}
Low issues: ${audit.low_count}
Broken links: ${audit.broken_links_found}
Missing metadata / schema items: ${missingMeta.length}
Accessibility issues: ${issues.filter((i) => i.category === 'Accessibility').length}
AI-content risk findings: ${issues.filter((i) => i.category === 'AI-Content Risk').length}

Top Urgent Fixes:
${top10.map((iss, idx) => `${idx + 1}. [${iss.severity} | ${iss.effort}] ${iss.title} — ${iss.affected_url}`).join('\n') || 'None — all checks healthy!'}

Open the full dashboard report:
${dashboardLink}

Download PDF report:
${pdfLink}
`;

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><title>${escapeHtml(subject)}</title></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#0f172a; color:#f8fafc; padding:24px; line-height:1.55;">
  <div style="max-width:740px; margin:0 auto; background:#1e293b; border:1px solid #334155; border-radius:12px; padding:28px;">
    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #334155; padding-bottom:16px;">
      <div>
        <span style="font-size:12px; text-transform:uppercase; letter-spacing:0.08em; color:#34d399; font-weight:700;">${escapeHtml(brandName)} Evidence Report</span>
        <h1 style="margin:4px 0 0; font-size:22px; color:#ffffff;">${escapeHtml(audit.target_url)}</h1>
        <p style="margin:4px 0 0; font-size:13px; color:#94a3b8;">Audited ${escapeHtml(audit.created_at)} UTC · ${escapeHtml(deltaText)}</p>
      </div>
      <div style="text-align:right;">
        <div style="font-size:34px; font-weight:800; color:${audit.overall_score >= 80 ? '#34d399' : audit.overall_score >= 60 ? '#facc15' : audit.overall_score >= 40 ? '#fb923c' : '#f87171'};">${audit.overall_score}/100</div>
        <div style="font-size:12px; color:#cbd5e1;">${escapeHtml(audit.score_status)}</div>
      </div>
    </div>

    <p style="margin-top:18px; color:#e2e8f0;">
      We crawled <strong>${audit.pages_crawled}</strong> pages and verified <strong>${audit.internal_links_checked + audit.external_links_checked}</strong> internal &amp; external links.
    </p>

    <table style="width:100%; border-collapse:collapse; margin:16px 0; font-size:13px;">
      <tr>
        <td style="padding:10px; background:#0f172a; border-radius:6px; color:#f87171;"><strong>Critical:</strong> ${audit.critical_count}</td>
        <td style="padding:10px; background:#0f172a; border-radius:6px; color:#fb923c;"><strong>High:</strong> ${audit.high_count}</td>
        <td style="padding:10px; background:#0f172a; border-radius:6px; color:#facc15;"><strong>Medium:</strong> ${audit.medium_count}</td>
        <td style="padding:10px; background:#0f172a; border-radius:6px; color:#94a3b8;"><strong>Low:</strong> ${audit.low_count}</td>
      </tr>
    </table>

    <h2 style="font-size:16px; color:#34d399; margin-top:24px;">Top 10 Urgent Evidence-Based Fixes</h2>
    ${top10.map((iss, idx) => {
      const ln = iss.line_number || 1;
      const sourceJumpLink = `${safeBaseUrl}/api/issues/${iss.id}/source#L${ln}`;
      return `
      <div style="background:#0f172a; border:1px solid #334155; border-radius:8px; padding:14px; margin-bottom:12px;">
        <div style="font-size:13px; font-weight:700; color:#f8fafc;">${idx + 1}. [${escapeHtml(iss.severity)} · ${escapeHtml(iss.effort)}] ${escapeHtml(iss.title)}</div>
        <div style="font-size:12px; color:#94a3b8; margin:4px 0;">
          Affected URL: <a href="${escapeHtml(iss.affected_url)}" style="color:#38bdf8;">${escapeHtml(iss.affected_url)}</a> ·
          Location: ${escapeHtml(iss.code_location)} ·
          <a href="${escapeHtml(sourceJumpLink)}" style="color:#fda4af; font-weight:700;">Jump &amp; Highlight Line #L${ln} &rarr;</a>
        </div>
        <div style="font-size:12px; background:#450a0a; color:#fecaca; padding:8px; border-radius:4px; font-family:monospace; margin-top:6px; white-space:pre-wrap;">- ${escapeHtml(iss.problem_code)}</div>
        <div style="font-size:12px; background:#064e3b; color:#d1fae5; padding:8px; border-radius:4px; font-family:monospace; margin-top:4px; white-space:pre-wrap;">+ ${escapeHtml(iss.fixed_code)}</div>
      </div>`;
    }).join('')}

    ${brokenLinks.length > 0 ? `
      <h3 style="font-size:15px; color:#f8fafc; margin-top:20px;">Broken Links (${brokenLinks.length})</h3>
      <ul style="font-size:12px; color:#cbd5e1;">
        ${brokenLinks.slice(0, 10).map((bl) => `<li>From <code>${escapeHtml(bl.source_url)}</code> &rarr; <code>${escapeHtml(bl.target_url)}</code> (HTTP ${bl.http_status || bl.error_detail})</li>`).join('')}
      </ul>
    ` : ''}

    ${serverErrors.length > 0 ? `
      <h3 style="font-size:15px; color:#f87171; margin-top:20px;">Server &amp; Gateway Errors (${serverErrors.length})</h3>
      <ul style="font-size:12px; color:#fecaca;">
        ${serverErrors.map((se) => `<li><strong>${escapeHtml(se.http_status)}</strong> on ${escapeHtml(se.affected_url)} — ${escapeHtml(se.title)}</li>`).join('')}
      </ul>
    ` : ''}

    <div style="margin-top:24px; padding-top:16px; border-top:1px solid #334155; display:flex; gap:12px;">
      <a href="${escapeHtml(dashboardLink)}" style="background:#10b981; color:#022c22; text-decoration:none; font-weight:700; padding:10px 16px; border-radius:6px; font-size:13px;">Open Full Dashboard Report</a>
      <a href="${escapeHtml(pdfLink)}" style="background:#334155; color:#f8fafc; text-decoration:none; font-weight:600; padding:10px 16px; border-radius:6px; font-size:13px; margin-left:8px;">Download PDF Report</a>
    </div>
  </div>
</body>
</html>`;

  return { subject, textBody, htmlBody };
}

/**
 * Generates a PDF Buffer so it can be streamed to HTTP responses, saved to /home/user/reports, AND attached to emails!
 */
export function generatePdfBuffer(audit, pages, issues, brandName = 'TruthSEO') {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 45, size: 'A4' });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).fillColor('#0f172a').text(`${brandName} — Website Truth Audit Report`);
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor('#475569').text(`Target URL: ${audit.target_url}`);
    doc.text(`Audit Timestamp: ${audit.created_at} UTC | Render Mode: ${audit.render_mode}`);
    doc.moveDown(0.8);

    doc.rect(45, doc.y, 505, 68).fill('#0f172a');
    const boxY = doc.y + 12;
    doc.fillColor('#10b981').fontSize(24).text(`${audit.overall_score}/100`, 60, boxY);
    doc.fillColor('#f8fafc').fontSize(12).text(`Status: ${audit.score_status}`, 175, boxY + 2);
    doc.fillColor('#94a3b8').fontSize(9).text(
      `Pages Crawled: ${audit.pages_crawled} | Broken Links: ${audit.broken_links_found} | Critical: ${audit.critical_count} | High: ${audit.high_count} | Medium: ${audit.medium_count} | Low: ${audit.low_count}`,
      175,
      boxY + 22,
      { width: 360 }
    );
    doc.y = boxY + 72;

    doc.fillColor('#0f172a').fontSize(13).text('Category Truth Scores (Weighted Formula)', { underline: true });
    doc.moveDown(0.4);
    doc.fontSize(10).fillColor('#1e293b');
    const cats = [
      ['Technical SEO (25%)', audit.technical_score],
      ['On-Page / Organic SEO (25%)', audit.onpage_score],
      ['Content Quality (15%)', audit.content_score],
      ['UX / Performance (10%)', audit.ux_score],
      ['Accessibility (10%)', audit.accessibility_score],
      ['Off-Page SEO (10%)', audit.offpage_score],
      ['Security & Privacy (5%)', audit.security_score],
      ['AI-Content Originality / Trust', audit.ai_risk_score]
    ];
    cats.forEach(([label, val]) => {
      doc.text(`${label}: ${val}/100`);
    });

    const unverified = JSON.parse(audit.unverified_checks_json || '[]');
    if (unverified.length > 0) {
      doc.moveDown(0.8);
      doc.fontSize(12).fillColor('#b45309').text('Honest Verification Disclosure');
      doc.fontSize(9).fillColor('#334155');
      unverified.forEach((u) => {
        doc.text(`• ${u.area}: ${u.status}`);
      });
    }

    doc.moveDown(1);
    doc.fontSize(13).fillColor('#0f172a').text(`Actionable Error Truth Cards (${issues.length})`, { underline: true });
    doc.moveDown(0.5);

    issues.forEach((iss, i) => {
      if (doc.y > 680) doc.addPage();
      const ln = iss.line_number || 1;
      const backendSourceLink = `/api/issues/${iss.id}/source#L${ln}`;
      doc.fontSize(11).fillColor(iss.severity === 'Critical' ? '#b91c1c' : iss.severity === 'High' ? '#c2410c' : '#0f172a')
        .text(`${i + 1}. [${iss.severity} | ${iss.category} | ${iss.effort}] ${iss.title}`);
      doc.fontSize(9).fillColor('#334155')
        .text(`Affected URL: ${iss.affected_url}`)
        .text(`Code Location: ${iss.code_location} (Line ${ln})`)
        .text(`Backend Line Highlighter Link: ${backendSourceLink}`)
        .text(`SEO Impact: ${iss.seo_impact}`)
        .text(`Problem Code: ${iss.problem_code}`)
        .text(`Fixed Code: ${iss.fixed_code}`);
      const steps = JSON.parse(iss.fix_instructions_json || '[]');
      if (steps.length) {
        doc.text(`Steps: ${steps.map((s, idx) => `(${idx + 1}) ${s}`).join(' ')}`);
      }
      doc.moveDown(0.7);
    });

    doc.end();
  });
}

export async function generateExcelBuffer(audit, pages, issues, links) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TruthSEO';

  const summary = wb.addWorksheet('Summary');
  summary.columns = [
    { header: 'Metric', key: 'metric', width: 34 },
    { header: 'Value', key: 'value', width: 60 }
  ];
  summary.addRows([
    { metric: 'Website URL', value: audit.target_url },
    { metric: 'Audit Date (UTC)', value: audit.created_at },
    { metric: 'Overall Truth Score', value: `${audit.overall_score}/100 (${audit.score_status})` },
    { metric: 'Technical SEO (25%)', value: audit.technical_score },
    { metric: 'On-Page SEO (25%)', value: audit.onpage_score },
    { metric: 'Content Quality (15%)', value: audit.content_score },
    { metric: 'UX / Performance (10%)', value: audit.ux_score },
    { metric: 'Accessibility (10%)', value: audit.accessibility_score },
    { metric: 'Off-Page SEO (10%)', value: audit.offpage_score },
    { metric: 'Security & Privacy (5%)', value: audit.security_score },
    { metric: 'AI-Content Trust Score', value: audit.ai_risk_score },
    { metric: 'Pages Crawled', value: audit.pages_crawled },
    { metric: 'Broken Links Found', value: audit.broken_links_found }
  ]);

  const issueSheet = wb.addWorksheet('Error Truth Cards');
  issueSheet.columns = [
    { header: 'Severity', key: 'severity', width: 12 },
    { header: 'Category', key: 'category', width: 22 },
    { header: 'Issue Title', key: 'title', width: 42 },
    { header: 'Affected URL', key: 'affected_url', width: 40 },
    { header: 'Line #', key: 'line_number', width: 10 },
    { header: 'Backend Line Link', key: 'backend_line_link', width: 34 },
    { header: 'Code Location', key: 'code_location', width: 30 },
    { header: 'Effort', key: 'effort', width: 18 },
    { header: 'Problem Code', key: 'problem_code', width: 45 },
    { header: 'Fixed Code', key: 'fixed_code', width: 45 },
    { header: 'SEO Impact', key: 'seo_impact', width: 45 },
    { header: 'Status', key: 'resolution_status', width: 14 }
  ];
  issues.forEach((i) => issueSheet.addRow({
    ...i,
    line_number: i.line_number || 1,
    backend_line_link: `/api/issues/${i.id}/source#L${i.line_number || 1}`
  }));

  const pageSheet = wb.addWorksheet('Crawled Pages');
  pageSheet.columns = [
    { header: 'URL', key: 'url', width: 44 },
    { header: 'HTTP Status', key: 'http_status', width: 14 },
    { header: 'Response (ms)', key: 'response_time_ms', width: 15 },
    { header: 'Title', key: 'title', width: 40 },
    { header: 'Words', key: 'word_count', width: 10 },
    { header: 'H1 Count', key: 'h1_count', width: 10 },
    { header: 'Orphan', key: 'is_orphan', width: 10 },
    { header: 'AI Review Label', key: 'ai_risk_label', width: 28 }
  ];
  pages.forEach((p) => pageSheet.addRow(p));

  const linkSheet = wb.addWorksheet('Links Checked');
  linkSheet.columns = [
    { header: 'Source URL', key: 'source_url', width: 40 },
    { header: 'Target URL', key: 'target_url', width: 40 },
    { header: 'Anchor / Type', key: 'anchor_text', width: 28 },
    { header: 'HTTP Status', key: 'http_status', width: 14 },
    { header: 'Broken', key: 'is_broken', width: 10 }
  ];
  links.forEach((l) => linkSheet.addRow(l));

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function generateCsvContent(issues) {
  const headers = [
    'ID', 'Severity', 'Category', 'Rule Code', 'Title', 'Affected URL',
    'Line Number', 'Backend Line Highlighter Link',
    'HTTP Status', 'Effort', 'Resolution Status', 'Code Location',
    'Detected Value', 'Expected Value', 'Problem Code', 'Fixed Code', 'Expected Result'
  ];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const rows = issues.map((i) => [
    i.id, i.severity, i.category, i.rule_code, i.title, i.affected_url,
    i.line_number || 1, `/api/issues/${i.id}/source#L${i.line_number || 1}`,
    i.http_status, i.effort, i.resolution_status, i.code_location,
    i.detected_value, i.expected_value, i.problem_code, i.fixed_code, i.expected_result
  ].map(esc).join(','));
  return [headers.map(esc).join(','), ...rows].join('\n');
}

/**
 * Saves PDF, Excel (.xlsx), and CSV deliverables automatically to /home/user/reports
 * so the user always has persistent workspace files even inside sandboxed preview iframes.
 */
export async function saveWorkspaceReportFiles(audit, pages, issues, links, brandName = 'TruthSEO') {
  const defaultReportsDir = fs.existsSync('/home/user') ? '/home/user/reports' : path.resolve(process.cwd(), 'reports');
  const reportsDir = process.env.TRUTHSEO_REPORTS_DIR || defaultReportsDir;
  if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir, { recursive: true });
  const slug = audit.domain.replace(/[^a-z0-9.-]/gi, '_');

  const pdfBuf = await generatePdfBuffer(audit, pages, issues, brandName);
  const xlsxBuf = await generateExcelBuffer(audit, pages, issues, links);
  const csvStr = generateCsvContent(issues);

  const pdfPath = path.join(reportsDir, `TruthSEO-Audit-${slug}-${audit.id}.pdf`);
  const xlsxPath = path.join(reportsDir, `TruthSEO-Audit-${slug}-${audit.id}.xlsx`);
  const csvPath = path.join(reportsDir, `TruthSEO-Issues-${slug}-${audit.id}.csv`);

  fs.writeFileSync(pdfPath, pdfBuf);
  fs.writeFileSync(xlsxPath, xlsxBuf);
  fs.writeFileSync(csvPath, csvStr, 'utf8');

  return { pdfBuf, xlsxBuf, csvStr, pdfPath, xlsxPath, csvPath };
}

/**
 * Dispatches Email Report via:
 * 1) Configured authenticated SMTP (SMTP_HOST / SMTP_USER / SMTP_PASS)
 * 2) Direct MX SMTP delivery when recipient is a live external domain (with honest fallback if blocked by SPF/PTR policy)
 */
export async function dispatchEmailReport({ recipientEmail, subject, textBody, htmlBody, pdfBuffer, pdfFilename, smtpConfig = null }) {
  const host = smtpConfig?.host || process.env.SMTP_HOST;
  const user = smtpConfig?.user || process.env.SMTP_USER;
  const pass = smtpConfig?.pass || process.env.SMTP_PASS;
  const port = Number(smtpConfig?.port || process.env.SMTP_PORT || 587);
  const fromAddr = smtpConfig?.from || process.env.SMTP_FROM || user || '"TruthSEO Audit" <audits@truthseo.io>';

  const attachments = pdfBuffer
    ? [{ filename: pdfFilename || 'TruthSEO-Report.pdf', content: pdfBuffer, contentType: 'application/pdf' }]
    : [];

  if (host && user && pass) {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass }
    });
    await transporter.sendMail({
      from: fromAddr,
      to: recipientEmail,
      subject,
      text: textBody,
      html: htmlBody,
      attachments
    });
    return { mode: 'smtp_authenticated_sent', error: null };
  }

  // Attempt direct MX delivery for real non-example domains
  const domainPart = (recipientEmail.split('@')[1] || '').toLowerCase();
  if (domainPart && domainPart !== 'example.com' && !domainPart.endsWith('.local')) {
    try {
      const mxRecords = await dns.resolveMx(domainPart);
      mxRecords.sort((a, b) => a.priority - b.priority);
      if (mxRecords.length > 0) {
        const directTransporter = nodemailer.createTransport({
          host: mxRecords[0].exchange,
          port: 25,
          secure: false,
          tls: { rejectUnauthorized: false },
          connectionTimeout: 6000,
          greetingTimeout: 6000
        });
        await directTransporter.sendMail({
          from: `audits@truthseo.org`,
          to: recipientEmail,
          subject,
          text: textBody,
          html: htmlBody,
          attachments
        });
        return { mode: `direct_mx_sent (${mxRecords[0].exchange})`, error: null };
      }
    } catch (mxErr) {
      return {
        mode: 'outbox_saved_smtp_needed',
        error: `Direct MX rejected unauthenticated cloud IP (${mxErr.responseCode || mxErr.code || 'SPF/DKIM required'}). Add SMTP/Gmail App Password in Email Settings for direct inbox delivery.`
      };
    }
  }

  return {
    mode: 'outbox_captured_ready',
    error: 'No SMTP credentials configured yet — saved to Outbox & Workspace /home/user/reports.'
  };
}

export async function streamPdfReport(res, audit, pages, issues, brandName = 'TruthSEO') {
  const buf = await generatePdfBuffer(audit, pages, issues, brandName);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.setHeader('Content-Disposition', `attachment; filename="TruthSEO-Audit-${audit.domain.replace(/[^a-z0-9.-]/gi, '_')}-${audit.id}.pdf"`);
  res.end(buf);
}

export async function streamExcelReport(res, audit, pages, issues, links) {
  const buf = await generateExcelBuffer(audit, pages, issues, links);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.setHeader('Content-Disposition', `attachment; filename="TruthSEO-Audit-${audit.domain.replace(/[^a-z0-9.-]/gi, '_')}-${audit.id}.xlsx"`);
  res.end(buf);
}
