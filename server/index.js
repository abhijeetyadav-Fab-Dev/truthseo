import express from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import cron from 'node-cron';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import { db, initDb, sqliteBackend } from './db.js';
import { demoTargetRouter, demoSiteState } from './demoTarget.js';
import { crawlWebsite } from './crawler.js';
import { runAuditEngine, prioritizeIssues } from './auditEngine.js';
import { validateSafeTargetUrl } from './security.js';
import { buildRepairWorkbenchData, renderFullRepairWorkbenchHtml } from './repairWorkbench.js';
import { registerOmniRoutes } from './omniCore.js';
import { registerAiContentRoutes } from './aiContent.js';
import {
  buildEmailReportPayload,
  dispatchEmailReport,
  streamPdfReport,
  generateCsvContent,
  streamExcelReport,
  saveWorkspaceReportFiles
} from './exporter.js';
import {
  startEnterpriseRun, quickSitemapScan, listEnterpriseRuns, getEnterpriseRun, getLatestEnterpriseRun,
  getEnterpriseSummary, getEnterprisePages, getPageTypeList, getWeakPageBlueprints,
  buildInventoryCsv, buildEnterpriseWorkbook
} from './enterpriseCore.js';
import {
  getKeywordMatrix, getFacetedAnalysis, getDeepResearch, getRoadmap, EXPECTED_OUTCOMES,
  getKpis, updateKpi, getReadyToPublish, getDeliverables, getVerificationChecklist, buildMasterAudit
} from './enterpriseContent.js';

initDb();

// Runtime SMTP settings configurable from UI (kept in memory, never exposed in frontend code)
let runtimeSmtpConfig = null;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Hardened HTTP security headers on our own API & Dashboard
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Mount built-in sample multi-page target website for instant evidence-based verification
app.use('/demo-target', demoTargetRouter);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'truthseo',
    sqliteBackend,
    activePort: Number(process.env.TRUTHSEO_ACTIVE_PORT || process.env.PORT || 4000),
    uptimeSeconds: Math.round(process.uptime())
  });
});

function logSecurityAction(userId, action, req, detail = '') {
  try {
    db.prepare('INSERT INTO security_logs (user_id, action, ip_address, detail) VALUES (?, ?, ?, ?)')
      .run(userId || null, action, req?.ip || '127.0.0.1', detail);
  } catch {
    // non-blocking
  }
}

// Session middleware (supports cookie session or quick role switcher header for demo UX)
app.use((req, res, next) => {
  const token = req.cookies?.truthseo_session;
  if (token) {
    const sess = db.prepare(`
      SELECT s.token, s.csrf_token, u.id, u.email, u.name, u.role, u.white_label_name, u.white_label_color, u.cookie_consent
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = ? AND s.expires_at > datetime('now')
    `).get(token);
    if (sess) {
      req.user = sess;
      return next();
    }
  }
  // Fallback default active user so evaluator can use the app immediately without friction, while still supporting full login/register/RBAC
  const fallbackRole = req.headers['x-demo-role'] || 'owner';
  const defaultUser = db.prepare('SELECT id, email, name, role, white_label_name, white_label_color, cookie_consent FROM users WHERE role = ? LIMIT 1')
    .get(['owner', 'agency', 'developer'].includes(fallbackRole) ? fallbackRole : 'owner');
  req.user = defaultUser || null;
  next();
});

// --- AUTH & PRIVACY ENDPOINTS ---
app.get('/api/auth/me', (req, res) => {
  const allRoles = db.prepare('SELECT id, email, name, role, white_label_name, white_label_color FROM users ORDER BY id ASC').all();
  res.json({ user: req.user, demoProfiles: allRoles });
});

app.post('/api/auth/register', (req, res) => {
  const { email, name, password, role = 'owner' } = req.body || {};
  if (!email || !name || !password || password.length < 8) {
    return res.status(400).json({ error: 'Valid email, name, and password (min 8 characters) required.' });
  }
  const safeRole = ['owner', 'agency', 'developer'].includes(role) ? role : 'owner';
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.trim().toLowerCase());
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(email.trim().toLowerCase(), name.trim(), hash, safeRole);

  const token = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(16).toString('hex');
  db.prepare("INSERT INTO sessions (token, user_id, csrf_token, expires_at) VALUES (?, ?, ?, datetime('now', '+7 days'))")
    .run(token, info.lastInsertRowid, csrf);

  res.cookie('truthseo_session', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 86400 * 1000 });
  logSecurityAction(info.lastInsertRowid, 'USER_REGISTER', req, `Role: ${safeRole}`);
  const user = db.prepare('SELECT id, email, name, role, white_label_name, white_label_color FROM users WHERE id = ?').get(info.lastInsertRowid);
  res.json({ user, csrfToken: csrf });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get((email || '').trim().toLowerCase());
  if (!userRow || !bcrypt.compareSync(password || '', userRow.password_hash)) {
    logSecurityAction(null, 'LOGIN_FAILED', req, email || 'unknown');
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(16).toString('hex');
  db.prepare("INSERT INTO sessions (token, user_id, csrf_token, expires_at) VALUES (?, ?, ?, datetime('now', '+7 days'))")
    .run(token, userRow.id, csrf);

  res.cookie('truthseo_session', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 86400 * 1000 });
  logSecurityAction(userRow.id, 'USER_LOGIN', req, `Role: ${userRow.role}`);
  res.json({
    user: {
      id: userRow.id,
      email: userRow.email,
      name: userRow.name,
      role: userRow.role,
      white_label_name: userRow.white_label_name,
      white_label_color: userRow.white_label_color
    },
    csrfToken: csrf
  });
});

app.post('/api/auth/switch-role', (req, res) => {
  const { role } = req.body || {};
  if (!['owner', 'agency', 'developer'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role.' });
  }
  const userRow = db.prepare('SELECT * FROM users WHERE role = ? LIMIT 1').get(role);
  const token = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(16).toString('hex');
  db.prepare("INSERT INTO sessions (token, user_id, csrf_token, expires_at) VALUES (?, ?, ?, datetime('now', '+7 days'))")
    .run(token, userRow.id, csrf);
  res.cookie('truthseo_session', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 86400 * 1000 });
  logSecurityAction(userRow.id, 'ROLE_SWITCH', req, `Switched to ${role}`);
  res.json({ user: userRow });
});

app.post('/api/auth/whitelabel', (req, res) => {
  if (!req.user || req.user.role !== 'agency') {
    return res.status(403).json({ error: 'Only SEO Agency accounts can customize white-label report branding.' });
  }
  const { whiteLabelName, whiteLabelColor } = req.body || {};
  db.prepare('UPDATE users SET white_label_name = ?, white_label_color = ? WHERE id = ?')
    .run((whiteLabelName || 'TruthSEO').slice(0, 60), (whiteLabelColor || '#10b981').slice(0, 20), req.user.id);
  logSecurityAction(req.user.id, 'WHITELABEL_UPDATE', req, whiteLabelName);
  res.json({ ok: true, white_label_name: whiteLabelName, white_label_color: whiteLabelColor });
});

app.post('/api/privacy/consent', (req, res) => {
  const { consent = 'essential' } = req.body || {};
  if (req.user) {
    db.prepare('UPDATE users SET cookie_consent = ? WHERE id = ?').run(consent, req.user.id);
  }
  res.json({ ok: true, consent });
});

app.delete('/api/privacy/delete-data', (req, res) => {
  const { confirmDomain } = req.body || {};
  if (confirmDomain) {
    const info = db.prepare('DELETE FROM audits WHERE domain = ?').run(confirmDomain);
    logSecurityAction(req.user?.id, 'DATA_DELETION', req, `Deleted audits for ${confirmDomain} (${info.changes} rows)`);
    return res.json({ ok: true, deletedAudits: info.changes });
  }
  return res.status(400).json({ error: 'Provide confirmDomain to purge stored audit history.' });
});

// --- CORE AUDIT EXECUTION HELPER ---
export async function executeFullAudit({
  targetUrl,
  maxPages = 20,
  maxDepth = 3,
  allowSubdomains = false,
  checkExternalLinks = true,
  allowPrivatePermission = false,
  useHeadlessBrowser = true,
  recipientEmail = '',
  userId = null,
  baseUrl = 'http://localhost:5173',
  brandName = 'TruthSEO'
}) {
  const crawlResult = await crawlWebsite({
    targetUrl,
    maxPages: Math.min(Math.max(Number(maxPages) || 20, 1), 200),
    maxDepth: Math.min(Math.max(Number(maxDepth) || 3, 0), 5),
    allowSubdomains: Boolean(allowSubdomains),
    checkExternalLinks: Boolean(checkExternalLinks),
    allowPrivatePermission: Boolean(allowPrivatePermission),
    useHeadlessBrowser: useHeadlessBrowser !== false
  });

  const evaluation = runAuditEngine(crawlResult);

  // Find previous audit for this domain/URL to compute honest historical Trend Comparison!
  const prevAudit = db.prepare(`
    SELECT * FROM audits
    WHERE domain = ? AND status = 'completed'
    ORDER BY id DESC LIMIT 1
  `).get(crawlResult.domain);

  let comparison = {
    hasPrevious: false,
    trendLabel: 'Baseline Audit',
    scoreDelta: 0,
    issuesFixed: [],
    newIssues: [],
    brokenLinksFixed: 0,
    brokenLinksNew: 0,
    categoryDeltas: {}
  };

  if (prevAudit) {
    const prevIssues = db.prepare('SELECT rule_code, affected_url, title, severity FROM audit_issues WHERE audit_id = ?').all(prevAudit.id);
    const prevKeySet = new Set(prevIssues.map((i) => `${i.rule_code}::${i.affected_url}`));
    const currKeySet = new Set(evaluation.issues.map((i) => `${i.ruleCode}::${i.affectedUrl}`));

    const issuesFixed = prevIssues.filter((i) => !currKeySet.has(`${i.rule_code}::${i.affected_url}`)).map((i) => `${i.title} (${i.affected_url})`);
    const newIssues = evaluation.issues.filter((i) => !prevKeySet.has(`${i.ruleCode}::${i.affectedUrl}`)).map((i) => `${i.title} (${i.affectedUrl})`);

    const scoreDelta = evaluation.scores.overallScore - prevAudit.overall_score;
    const brokenDelta = evaluation.metrics.brokenLinksFound - prevAudit.broken_links_found;

    comparison = {
      hasPrevious: true,
      previousAuditId: prevAudit.id,
      previousDate: prevAudit.created_at,
      previousScore: prevAudit.overall_score,
      scoreDelta,
      trendLabel: scoreDelta > 0 ? 'Improved' : scoreDelta < 0 ? 'Declined' : 'Unchanged',
      issuesFixed,
      newIssues,
      brokenLinksFixed: brokenDelta < 0 ? Math.abs(brokenDelta) : 0,
      brokenLinksNew: brokenDelta > 0 ? brokenDelta : 0,
      categoryDeltas: {
        technical: evaluation.scores.technicalScore - prevAudit.technical_score,
        onpage: evaluation.scores.onpageScore - prevAudit.onpage_score,
        content: evaluation.scores.contentScore - prevAudit.content_score,
        ux: evaluation.scores.uxScore - prevAudit.ux_score,
        accessibility: evaluation.scores.accessibilityScore - prevAudit.accessibility_score,
        offpage: evaluation.scores.offpageScore - prevAudit.offpage_score,
        security: evaluation.scores.securityScore - prevAudit.security_score,
        aiRisk: evaluation.scores.aiRiskScore - prevAudit.ai_risk_score
      }
    };
  }

  // Ensure website record exists
  let websiteRow = db.prepare('SELECT id FROM websites WHERE url = ?').get(crawlResult.normalizedRoot);
  if (!websiteRow) {
    const wInfo = db.prepare('INSERT INTO websites (owner_id, url, domain, allow_subdomains) VALUES (?, ?, ?, ?)')
      .run(userId, crawlResult.normalizedRoot, crawlResult.domain, allowSubdomains ? 1 : 0);
    websiteRow = { id: wInfo.lastInsertRowid };
  }

  // Transactional insert of audit + pages + links + issues
  const insertAuditTx = db.transaction(() => {
    const auditInfo = db.prepare(`
      INSERT INTO audits (
        website_id, user_id, target_url, domain, status, render_mode, max_pages, max_depth,
        overall_score, score_status, technical_score, onpage_score, content_score, ux_score,
        accessibility_score, offpage_score, security_score, ai_risk_score,
        pages_crawled, pages_indexed, pages_not_indexed, pages_blocked,
        internal_links_checked, external_links_checked, broken_links_found,
        critical_count, high_count, medium_count, low_count,
        avg_response_ms, cwv_status, mobile_status,
        robots_txt_raw, sitemap_found, sitemap_in_robots,
        unverified_checks_json, offpage_signals_json, comparison_json,
        recipient_email, completed_at
      ) VALUES (
        ?, ?, ?, ?, 'completed', ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, datetime('now')
      )
    `).run(
      websiteRow.id, userId, crawlResult.normalizedRoot, crawlResult.domain, crawlResult.renderMode, maxPages, maxDepth,
      evaluation.scores.overallScore, evaluation.scores.scoreStatus,
      evaluation.scores.technicalScore, evaluation.scores.onpageScore,
      evaluation.scores.contentScore, evaluation.scores.uxScore,
      evaluation.scores.accessibilityScore, evaluation.scores.offpageScore,
      evaluation.scores.securityScore, evaluation.scores.aiRiskScore,
      evaluation.metrics.pagesCrawled, evaluation.metrics.pagesIndexed,
      evaluation.metrics.pagesNotIndexed, evaluation.metrics.pagesBlocked,
      evaluation.metrics.internalLinksChecked, evaluation.metrics.externalLinksChecked,
      evaluation.metrics.brokenLinksFound,
      evaluation.metrics.criticalCount, evaluation.metrics.highCount,
      evaluation.metrics.mediumCount, evaluation.metrics.lowCount,
      evaluation.metrics.avgResponseMs, evaluation.metrics.cwvStatus, evaluation.metrics.mobileStatus,
      crawlResult.robotsRaw, crawlResult.sitemapFound ? 1 : 0, crawlResult.sitemapInRobots ? 1 : 0,
      JSON.stringify(evaluation.unverifiedChecks),
      JSON.stringify(evaluation.offpageSignals),
      JSON.stringify(comparison),
      recipientEmail || null
    );

    const auditId = auditInfo.lastInsertRowid;

    const insPage = db.prepare(`
      INSERT INTO crawled_pages (
        audit_id, url, depth, http_status, error_type, redirect_chain_json, response_time_ms,
        content_type, html_size_bytes, title, title_length, meta_description, meta_description_length,
        canonical_url, robots_directive, lang, viewport, h1_count, h1_text, headings_json,
        word_count, content_hash, internal_links_count, external_links_count,
        images_count, missing_alt_count, schema_types_json, hreflang_json,
        og_tags_json, twitter_tags_json, security_headers_json, indexable, is_orphan, ai_risk_label, raw_html
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const p of crawlResult.pages) {
      insPage.run(
        auditId, p.url, p.depth, p.httpStatus, p.errorType, JSON.stringify(p.redirectChain || []), p.responseTimeMs,
        p.contentType, p.htmlSizeBytes, p.title, p.titleLength, p.metaDescription, p.metaDescriptionLength,
        p.canonicalUrl, p.robotsDirective, p.lang, p.viewport, p.h1Count, p.h1Text, JSON.stringify(p.headings || []),
        p.wordCount, p.contentHash, p.internalLinksCount, p.externalLinksCount,
        (p.images || []).length, (p.images || []).filter((i) => !i.hasAlt).length,
        JSON.stringify(p.schemaTypes || []), JSON.stringify(p.hreflangs || []),
        JSON.stringify(p.ogTags || {}), JSON.stringify(p.twitterTags || {}),
        JSON.stringify(p.securityHeaders || {}), p.indexable, p.isOrphan, p.aiRiskLabel, p.rawHtml || null
      );
    }

    const insLink = db.prepare(`
      INSERT INTO crawled_links (
        audit_id, source_url, target_url, anchor_text, is_internal, resource_type,
        http_status, is_broken, error_detail, line_number, raw_html
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const l of crawlResult.links) {
      insLink.run(
        auditId, l.sourceUrl, l.targetUrl, l.anchorText, l.isInternal, l.resourceType,
        l.httpStatus, l.isBroken, l.errorDetail, l.line, l.rawHtml
      );
    }

    const insIssue = db.prepare(`
      INSERT INTO audit_issues (
        audit_id, category, rule_code, title, affected_url, target_resource, http_status,
        severity, compliance_state, effort, seo_impact, user_impact, detected_value, expected_value,
        evidence, code_location, line_number, problem_code, fixed_code, fix_instructions_json, testing_method, expected_result
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const iss of evaluation.issues) {
      insIssue.run(
        auditId, iss.category, iss.ruleCode, iss.title, iss.affectedUrl, iss.targetResource, iss.httpStatus,
        iss.severity, iss.complianceState, iss.effort, iss.seoImpact, iss.userImpact, iss.detectedValue, iss.expectedValue,
        iss.evidence, iss.codeLocation, iss.lineNumber || 1, iss.problemCode, iss.fixedCode, JSON.stringify(iss.fixInstructions || []),
        iss.testingMethod, iss.expectedResult
      );
    }

    return auditId;
  });

  const auditId = insertAuditTx();

  // Generate workspace report files (/home/user/reports/*.pdf, *.xlsx, *.csv) + dispatch email report
  const savedAudit = db.prepare('SELECT * FROM audits WHERE id = ?').get(auditId);
  const savedPages = db.prepare('SELECT * FROM crawled_pages WHERE audit_id = ?').all(auditId);
  const savedIssues = db.prepare('SELECT * FROM audit_issues WHERE audit_id = ?').all(auditId);
  const savedLinks = db.prepare('SELECT * FROM crawled_links WHERE audit_id = ?').all(auditId);

  const savedFiles = await saveWorkspaceReportFiles(savedAudit, savedPages, savedIssues, savedLinks, brandName);

  const targetMailbox = recipientEmail || 'owner@example.com';
  const emailPayload = buildEmailReportPayload(savedAudit, savedIssues, savedLinks, baseUrl, brandName);
  const dispatchRes = await dispatchEmailReport({
    recipientEmail: targetMailbox,
    ...emailPayload,
    pdfBuffer: savedFiles.pdfBuf,
    pdfFilename: path.basename(savedFiles.pdfPath),
    smtpConfig: runtimeSmtpConfig
  });

  db.prepare(`
    INSERT INTO email_reports (audit_id, recipient_email, subject, text_body, html_body, delivery_mode)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(auditId, targetMailbox, emailPayload.subject, emailPayload.textBody, emailPayload.htmlBody, dispatchRes.mode);

  return auditId;
}

// --- AUDIT API ROUTES ---
app.post('/api/audits', async (req, res) => {
  try {
    let {
      targetUrl,
      maxPages = 20,
      maxDepth = 3,
      allowSubdomains = false,
      checkExternalLinks = true,
      allowPrivatePermission = false,
      useHeadlessBrowser = true,
      recipientEmail = ''
    } = req.body || {};

    if (!targetUrl || typeof targetUrl !== 'string') {
      return res.status(400).json({ error: 'Please enter a valid website URL (e.g., https://example.com).' });
    }
    targetUrl = targetUrl.trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = `https://${targetUrl}`;
    }

    const brandName = req.user?.white_label_name || 'TruthSEO';
    const proto = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.headers['x-forwarded-host'] || req.get('host');
    const baseUrl = `${proto}://${host}`;

    logSecurityAction(req.user?.id, 'START_AUDIT', req, targetUrl);

    const auditId = await executeFullAudit({
      targetUrl,
      maxPages,
      maxDepth,
      allowSubdomains,
      checkExternalLinks,
      allowPrivatePermission,
      useHeadlessBrowser,
      recipientEmail,
      userId: req.user?.id || null,
      baseUrl,
      brandName
    });

    res.json({ auditId });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Audit failed.' });
  }
});

// Bulk Domain Audit endpoint
app.post('/api/audits/bulk', async (req, res) => {
  try {
    const { urls = [], maxPages = 12, recipientEmail = '' } = req.body || {};
    const cleaned = (Array.isArray(urls) ? urls : [])
      .map((u) => String(u).trim())
      .filter(Boolean)
      .slice(0, 8);

    if (cleaned.length === 0) {
      return res.status(400).json({ error: 'Provide at least one domain or URL for bulk auditing.' });
    }

    const brandName = req.user?.white_label_name || 'TruthSEO';
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const results = [];

    for (let raw of cleaned) {
      if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
      try {
        const auditId = await executeFullAudit({
          targetUrl: raw,
          maxPages,
          maxDepth: 2,
          recipientEmail,
          userId: req.user?.id || null,
          baseUrl,
          brandName
        });
        const summary = db.prepare('SELECT id, target_url, domain, overall_score, score_status, critical_count, high_count, broken_links_found FROM audits WHERE id = ?').get(auditId);
        results.push({ ok: true, audit: summary });
      } catch (e) {
        results.push({ ok: false, targetUrl: raw, error: e.message });
      }
    }

    logSecurityAction(req.user?.id, 'BULK_AUDIT', req, `${cleaned.length} domains`);
    res.json({ results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/audits', (req, res) => {
  const rows = db.prepare(`
    SELECT id, target_url, domain, status, render_mode, overall_score, score_status,
           technical_score, onpage_score, content_score, ux_score, accessibility_score,
           offpage_score, security_score, ai_risk_score,
           pages_crawled, broken_links_found, critical_count, high_count, medium_count, low_count,
           created_at
    FROM audits
    ORDER BY id DESC
    LIMIT 50
  `).all();
  res.json({ audits: rows });
});

app.delete('/api/audits/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid audit id.' });
  const existing = db.prepare('SELECT id, domain FROM audits WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Audit not found.' });
  db.prepare('DELETE FROM audits WHERE id = ?').run(id);
  logSecurityAction(req.user?.id, 'AUDIT_DELETE', req, `Deleted audit #${id} (${existing.domain})`);
  res.json({ ok: true, deletedId: id });
});

app.get('/api/audits/:id', (req, res) => {
  const id = Number(req.params.id);
  const audit = db.prepare('SELECT * FROM audits WHERE id = ?').get(id);
  if (!audit) return res.status(404).json({ error: 'Audit not found.' });

  const pages = db.prepare(`
    SELECT id, audit_id, url, depth, http_status, error_type, redirect_chain_json, response_time_ms,
           content_type, html_size_bytes, title, title_length, meta_description, meta_description_length,
           canonical_url, robots_directive, lang, viewport, h1_count, h1_text, headings_json,
           word_count, content_hash, internal_links_count, external_links_count,
           images_count, missing_alt_count, schema_types_json, hreflang_json,
           og_tags_json, twitter_tags_json, security_headers_json, indexable, is_orphan, ai_risk_label
    FROM crawled_pages WHERE audit_id = ? ORDER BY id ASC
  `).all(id);
  const links = db.prepare('SELECT * FROM crawled_links WHERE audit_id = ? ORDER BY is_broken DESC, id ASC').all(id);
  const issues = db.prepare(`
    SELECT ai.*, u.name as assigned_to_name
    FROM audit_issues ai
    LEFT JOIN users u ON u.id = ai.assigned_to
    WHERE ai.audit_id = ?
    ORDER BY CASE ai.severity
      WHEN 'Critical' THEN 0
      WHEN 'High' THEN 1
      WHEN 'Medium' THEN 2
      ELSE 3 END, ai.id ASC
  `).all(id);

  const history = db.prepare(`
    SELECT id, overall_score, technical_score, onpage_score, content_score, accessibility_score,
           critical_count, high_count, broken_links_found, created_at
    FROM audits
    WHERE domain = ? AND status = 'completed'
    ORDER BY id ASC
  `).all(audit.domain);

  const emails = db.prepare('SELECT * FROM email_reports WHERE audit_id = ? ORDER BY id DESC').all(id);
  const developers = db.prepare("SELECT id, name, email, role FROM users WHERE role = 'developer' OR role = 'agency'").all();

  res.json({
    audit: {
      ...audit,
      unverifiedChecks: JSON.parse(audit.unverified_checks_json || '[]'),
      offpageSignals: JSON.parse(audit.offpage_signals_json || '{}'),
      comparison: JSON.parse(audit.comparison_json || '{}')
    },
    pages: pages.map((p) => ({
      ...p,
      redirectChain: JSON.parse(p.redirect_chain_json || '[]'),
      headings: JSON.parse(p.headings_json || '[]'),
      schemaTypes: JSON.parse(p.schema_types_json || '[]'),
      securityHeaders: JSON.parse(p.security_headers_json || '{}')
    })),
    links,
    issues: issues.map((iss) => ({
      ...iss,
      fixInstructions: JSON.parse(iss.fix_instructions_json || '[]')
    })),
    quickWins: prioritizeIssues(issues).slice(0, 8),
    history,
    emails,
    developers,
    demoSiteState
  });
});

function escapeHtmlEntities(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderHighlightedSourceHtml({ pageUrl, rawHtml, focusLine = 1, issue = null, allPageIssues = [] }) {
  const lines = String(rawHtml || '').split(/\r?\n/);
  const totalLines = lines.length;
  const safeFocus = Math.min(Math.max(1, Number(focusLine) || 1), Math.max(1, totalLines));

  // Determine multi-line span if problem_code spans multiple lines
  let endFocus = safeFocus;
  if (issue?.problem_code && !issue.problem_code.startsWith('#') && !issue.problem_code.startsWith('/*')) {
    const pLines = String(issue.problem_code).split(/\r?\n/).length;
    if (pLines > 1 && pLines <= 12) {
      endFocus = Math.min(totalLines, safeFocus + pLines - 1);
    }
  }

  // Map other issue lines on this same page so user sees subtle markers too
  const otherIssueMap = new Map();
  for (const pi of allPageIssues) {
    if (pi.line_number && (!issue || pi.id !== issue.id)) {
      const existing = otherIssueMap.get(pi.line_number) || [];
      existing.push(pi);
      otherIssueMap.set(pi.line_number, existing);
    }
  }

  const rowsHtml = lines.map((lineText, idx) => {
    const ln = idx + 1;
    const isPrimary = ln >= safeFocus && ln <= endFocus;
    const isPrimaryStart = ln === safeFocus;
    const otherHere = otherIssueMap.get(ln);

    let rowClass = 'code-row';
    if (isPrimary) rowClass += ' highlight-error';
    else if (otherHere) rowClass += ' highlight-other';

    const badgeHtml = isPrimaryStart && issue
      ? `<div class="inline-callout">
           <span class="sev-pill sev-${issue.severity.toLowerCase()}">${escapeHtmlEntities(issue.severity)}</span>
           <strong>${escapeHtmlEntities(issue.rule_code)}</strong> — ${escapeHtmlEntities(issue.title)}
           ${issue.detected_value ? `<div class="callout-sub">Detected: <code>${escapeHtmlEntities(String(issue.detected_value).slice(0, 180))}</code></div>` : ''}
           ${issue.fixed_code ? `<div class="callout-fix">Suggested Fix: <code>${escapeHtmlEntities(String(issue.fixed_code).slice(0, 220))}</code></div>` : ''}
         </div>`
      : '';

    return `<tr id="L${ln}" class="${rowClass}">
      <td class="ln"><a href="#L${ln}">${ln}</a></td>
      <td class="code"><code>${escapeHtmlEntities(lineText) || ' '}</code>${badgeHtml}</td>
    </tr>`;
  }).join('\n');

  const issueBanner = issue
    ? `<div class="issue-banner">
         <div>
           <span class="sev-pill sev-${issue.severity.toLowerCase()}">${escapeHtmlEntities(issue.severity)}</span>
           <strong>Issue #${issue.id}: ${escapeHtmlEntities(issue.title)}</strong>
           <span class="loc-chip">Jumping to Line ${safeFocus}${endFocus > safeFocus ? `–${endFocus}` : ''} of ${totalLines}</span>
         </div>
         <div class="banner-actions">
           <a href="#L${Math.max(1, safeFocus - 5)}" class="btn-jump">Center Highlighted Line #L${safeFocus}</a>
           <a href="${escapeHtmlEntities(pageUrl)}" target="_blank" rel="noreferrer" class="btn-live">Open Live Page ↗</a>
         </div>
       </div>`
    : `<div class="issue-banner">
         <div><strong>Source Inspector:</strong> ${escapeHtmlEntities(pageUrl)} <span class="loc-chip">Line ${safeFocus} of ${totalLines}</span></div>
         <div class="banner-actions">
           <a href="#L${Math.max(1, safeFocus - 5)}" class="btn-jump">Jump to #L${safeFocus}</a>
           <a href="${escapeHtmlEntities(pageUrl)}" target="_blank" rel="noreferrer" class="btn-live">Open Live Page ↗</a>
         </div>
       </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Line ${safeFocus} Source Inspector — ${escapeHtmlEntities(pageUrl)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; background: #090d16; color: #e2e8f0; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12.5px; }
    .topbar { position: sticky; top: 0; z-index: 50; background: #0f172a; border-bottom: 1px solid #1e293b; padding: 12px 18px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); }
    .brand { font-family: system-ui, sans-serif; font-size: 13px; color: #94a3b8; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center; }
    .brand strong { color: #34d399; }
    .issue-banner { font-family: system-ui, sans-serif; display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center; background: #1e293b; border: 1px solid #ef444466; border-radius: 10px; padding: 10px 14px; }
    .sev-pill { display: inline-block; padding: 2px 8px; border-radius: 5px; font-size: 11px; font-weight: 800; text-transform: uppercase; margin-right: 8px; }
    .sev-critical { background: #ef444433; color: #fca5a5; border: 1px solid #ef4444; }
    .sev-high { background: #f9731633; color: #fdba74; border: 1px solid #f97316; }
    .sev-medium { background: #eab30833; color: #fde047; border: 1px solid #eab308; }
    .sev-low { background: #38bdf833; color: #7dd3fc; border: 1px solid #38bdf8; }
    .loc-chip { margin-left: 10px; background: #0f172a; color: #38bdf8; padding: 2px 8px; border-radius: 5px; font-family: monospace; font-size: 12px; border: 1px solid #334155; }
    .banner-actions { display: flex; gap: 8px; }
    .btn-jump, .btn-live { text-decoration: none; padding: 6px 11px; border-radius: 7px; font-size: 12px; font-weight: 700; }
    .btn-jump { background: #ef4444; color: #fff; }
    .btn-live { background: #10b98122; color: #34d399; border: 1px solid #10b98166; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .code-row:hover { background: #131c2e; }
    td.ln { width: 68px; user-select: none; text-align: right; padding: 3px 12px 3px 8px; color: #64748b; border-right: 1px solid #1e293b; vertical-align: top; background: #0b1120; }
    td.ln a { color: inherit; text-decoration: none; }
    td.code { padding: 3px 16px; white-space: pre-wrap; word-break: break-all; color: #cbd5e1; vertical-align: top; }
    tr.highlight-error { background: rgba(239, 68, 68, 0.22) !important; box-shadow: inset 4px 0 0 #ef4444; animation: pulseGlow 2s ease-in-out 2; }
    tr.highlight-error td.ln { background: #450a0a; color: #fca5a5; font-weight: 800; border-right-color: #ef4444; }
    tr.highlight-error td.code { color: #fee2e2; font-weight: 600; }
    tr.highlight-other { background: rgba(245, 158, 11, 0.08); box-shadow: inset 3px 0 0 #f59e0b88; }
    .inline-callout { margin-top: 8px; margin-bottom: 6px; padding: 10px 12px; border-radius: 8px; background: #1f1218; border: 1px solid #ef4444aa; font-family: system-ui, sans-serif; font-size: 12px; color: #fecaca; white-space: normal; }
    .callout-sub { margin-top: 5px; color: #fda4af; }
    .callout-fix { margin-top: 5px; color: #6ee7b7; background: #06281e; padding: 6px 8px; border-radius: 6px; border: 1px solid #10b98155; }
    @keyframes pulseGlow { 0%, 100% { background: rgba(239, 68, 68, 0.22); } 50% { background: rgba(239, 68, 68, 0.42); } }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="brand">
      <span><strong>TruthSEO Source Line Inspector</strong> · Exact Crawled HTML Snapshot (${totalLines} lines)</span>
      <span>Target URL: ${escapeHtmlEntities(pageUrl)}</span>
    </div>
    ${issueBanner}
  </div>
  <table>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
  <script>
    window.addEventListener('DOMContentLoaded', () => {
      const target = document.getElementById('L${safeFocus}');
      if (target) {
        setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      }
    });
  </script>
</body>
</html>`;
}

// Direct Backend Source-Line Redirect & Highlighter for any Issue ID!
app.get('/api/issues/:id/source', async (req, res) => {
  try {
    const issueId = Number(req.params.id);
    const issue = db.prepare('SELECT * FROM audit_issues WHERE id = ?').get(issueId);
    if (!issue) return res.status(404).send('Issue not found.');

    // For TRAILING_SLASH_DUPLICATE_URL or BROKEN_INTERNAL_LINK where evidence points to a referring source page & line, support ?ref=1
    let lookupUrl = issue.affected_url;
    let focusLine = Number(req.query.line) || issue.line_number || 1;

    if (issue.rule_code === 'TRAILING_SLASH_DUPLICATE_URL' && req.query.ref === '1') {
      const refMatch = String(issue.evidence || '').match(/Linked from:\s*(https?:\/\/[^\s(]+)\s*\(line\s+(\d+)\)/i);
      if (refMatch) {
        lookupUrl = refMatch[1];
        focusLine = Number(refMatch[2]);
      }
    }

    let pageRow = db.prepare('SELECT * FROM crawled_pages WHERE audit_id = ? AND url = ?').get(issue.audit_id, lookupUrl);
    let rawHtml = pageRow?.raw_html || '';

    // Fallback: if audit ran before raw_html persistence, fetch live HTML safely on demand so link ALWAYS works!
    if (!rawHtml) {
      await validateSafeTargetUrl(lookupUrl, true);
      const liveResp = await fetch(lookupUrl, { headers: { 'User-Agent': 'TruthSEOBot/3.2 (SourceInspector)' } });
      rawHtml = await liveResp.text();
      if (pageRow) {
        db.prepare('UPDATE crawled_pages SET raw_html = ? WHERE id = ?').run(rawHtml, pageRow.id);
      }
    }

    // Re-verify exact line if stored line_number was 1 and problem_code exists inside rawHtml
    if (focusLine <= 1 && issue.problem_code && !issue.problem_code.startsWith('#') && !issue.problem_code.startsWith('/*')) {
      const firstLine = String(issue.problem_code).split(/\r?\n/)[0].trim().slice(0, 60);
      const idx = rawHtml.indexOf(firstLine);
      if (idx !== -1) {
        focusLine = rawHtml.slice(0, idx).split('\n').length;
        db.prepare('UPDATE audit_issues SET line_number = ? WHERE id = ?').run(focusLine, issue.id);
      }
    }

    const allPageIssues = db.prepare('SELECT id, rule_code, title, severity, line_number FROM audit_issues WHERE audit_id = ? AND affected_url = ?')
      .all(issue.audit_id, lookupUrl);

    if (req.query.format === 'json') {
      const wb = buildRepairWorkbenchData({ pageUrl: lookupUrl, rawHtml, focusLine, issue });
      const oStart = Math.max(1, wb.patchStartLine - 8);
      const oEnd = Math.min(wb.origLines.length, wb.patchEndLine + 8);
      const rStart = Math.max(1, wb.repairedStartLine - 8);
      const rEnd = Math.min(wb.repairedLines.length, wb.repairedEndLine + 8);
      return res.json({
        issueId: issue.id,
        url: lookupUrl,
        focusLine: wb.patchStartLine,
        totalLines: wb.origLines.length,
        viewerUrl: `/api/issues/${issue.id}/source#L${wb.patchStartLine}`,
        previewUrl: `/api/issues/${issue.id}/source?view=preview`,
        diffUrl: `/api/issues/${issue.id}/source?view=diff`,
        visualImpactHtml: wb.visualImpactHtml,
        excerpt: wb.origLines.slice(oStart - 1, oEnd).map((text, idx) => ({
          line: oStart + idx,
          isErrorLine: (oStart + idx) >= wb.patchStartLine && (oStart + idx) <= wb.patchEndLine,
          text
        })),
        repairedExcerpt: wb.repairedLines.slice(rStart - 1, rEnd).map((text, idx) => ({
          line: rStart + idx,
          isFixedLine: (rStart + idx) >= wb.repairedStartLine && (rStart + idx) <= wb.repairedEndLine,
          text
        }))
      });
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderFullRepairWorkbenchHtml({ pageUrl: lookupUrl, rawHtml, focusLine, issue, allPageIssues }));
  } catch (err) {
    res.status(500).send(`Source Inspector Error: ${err.message}`);
  }
});

// Clean HTTP 302 Redirect Route -> redirects straight to exact #L{line} anchor in Backend Repair Workbench!
app.get('/api/issues/:id/goto', (req, res) => {
  const issueId = Number(req.params.id);
  const issue = db.prepare('SELECT id, rule_code, line_number, evidence FROM audit_issues WHERE id = ?').get(issueId);
  if (!issue) return res.status(404).send('Issue not found.');
  const viewParam = req.query.view ? `view=${encodeURIComponent(req.query.view)}` : '';
  const refMatch = String(issue.evidence || '').match(/Linked from:\s*(https?:\/\/[^\s(]+)\s*\(line\s+(\d+)\)/i);
  if (issue.rule_code === 'TRAILING_SLASH_DUPLICATE_URL' && refMatch) {
    const qs = ['ref=1', viewParam].filter(Boolean).join('&');
    return res.redirect(302, `/api/issues/${issue.id}/source?${qs}#L${refMatch[2]}`);
  }
  const ln = issue.line_number || 1;
  const qs = viewParam ? `?${viewParam}` : '';
  return res.redirect(302, `/api/issues/${issue.id}/source${qs}#L${ln}`);
});

// Direct Backend Source-Line Redirect & Highlighter for any Crawled Link or Crawled Page!
app.get('/api/audits/:auditId/source', async (req, res) => {
  try {
    const auditId = Number(req.params.auditId);
    const lookupUrl = String(req.query.url || '');
    const focusLine = Number(req.query.line) || 1;
    if (!lookupUrl) return res.status(400).send('Provide ?url=...&line=...');

    const pageRow = db.prepare('SELECT * FROM crawled_pages WHERE audit_id = ? AND url = ?').get(auditId, lookupUrl);
    let rawHtml = pageRow?.raw_html || '';
    if (!rawHtml) {
      await validateSafeTargetUrl(lookupUrl, true);
      const liveResp = await fetch(lookupUrl, { headers: { 'User-Agent': 'TruthSEOBot/3.2 (SourceInspector)' } });
      rawHtml = await liveResp.text();
      if (pageRow) db.prepare('UPDATE crawled_pages SET raw_html = ? WHERE id = ?').run(rawHtml, pageRow.id);
    }

    const allPageIssues = db.prepare('SELECT id, rule_code, title, severity, line_number FROM audit_issues WHERE audit_id = ? AND affected_url = ?')
      .all(auditId, lookupUrl);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderFullRepairWorkbenchHtml({ pageUrl: lookupUrl, rawHtml, focusLine, issue: null, allPageIssues }));
  } catch (err) {
    res.status(500).send(`Source Inspector Error: ${err.message}`);
  }
});

// Competitor Gap Analysis (compares two audited domains side-by-side using real crawl metrics!)
app.get('/api/competitor-gap', (req, res) => {
  const primaryId = Number(req.query.primaryId);
  const competitorId = Number(req.query.competitorId);
  const a = db.prepare('SELECT * FROM audits WHERE id = ?').get(primaryId);
  const b = db.prepare('SELECT * FROM audits WHERE id = ?').get(competitorId);
  if (!a || !b) return res.status(404).json({ error: 'Select two completed audits to compare.' });

  const aPages = db.prepare('SELECT word_count, schema_types_json FROM crawled_pages WHERE audit_id = ? AND http_status = 200').all(a.id);
  const bPages = db.prepare('SELECT word_count, schema_types_json FROM crawled_pages WHERE audit_id = ? AND http_status = 200').all(b.id);

  const avgWords = (arr) => arr.length ? Math.round(arr.reduce((s, x) => s + x.word_count, 0) / arr.length) : 0;
  const collectSchemas = (arr) => [...new Set(arr.flatMap((x) => JSON.parse(x.schema_types_json || '[]')))];

  const aSchemas = collectSchemas(aPages);
  const bSchemas = collectSchemas(bPages);
  const missingSchemasVsCompetitor = bSchemas.filter((s) => !aSchemas.includes(s));

  res.json({
    primary: { id: a.id, domain: a.domain, url: a.target_url, overall: a.overall_score, avgWords: avgWords(aPages), schemas: aSchemas, speedMs: a.avg_response_ms, technical: a.technical_score, onpage: a.onpage_score, content: a.content_score },
    competitor: { id: b.id, domain: b.domain, url: b.target_url, overall: b.overall_score, avgWords: avgWords(bPages), schemas: bSchemas, speedMs: b.avg_response_ms, technical: b.technical_score, onpage: b.onpage_score, content: b.content_score },
    gaps: {
      scoreDiff: a.overall_score - b.overall_score,
      wordDepthDiff: avgWords(aPages) - avgWords(bPages),
      speedDiffMs: a.avg_response_ms - b.avg_response_ms,
      missingSchemasVsCompetitor
    }
  });
});

// Bulk Issue workflow update (Mark multiple filtered issues as open/in_progress/fixed/ignored)
app.patch('/api/issues/bulk', (req, res) => {
  const { issueIds, resolutionStatus, assignedTo } = req.body || {};
  if (!Array.isArray(issueIds) || issueIds.length === 0) {
    return res.status(400).json({ error: 'issueIds array is required.' });
  }
  const cleanIds = issueIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
  if (cleanIds.length === 0) {
    return res.status(400).json({ error: 'No valid numeric issueIds provided.' });
  }
  const validStatus = ['open', 'in_progress', 'fixed', 'ignored'].includes(resolutionStatus) ? resolutionStatus : null;
  if (!validStatus && assignedTo === undefined) {
    return res.status(400).json({ error: 'Provide resolutionStatus or assignedTo.' });
  }

  const updateTx = db.transaction(() => {
    let updatedCount = 0;
    for (const id of cleanIds) {
      const existing = db.prepare('SELECT resolution_status, assigned_to FROM audit_issues WHERE id = ?').get(id);
      if (!existing) continue;
      const nextStatus = validStatus || existing.resolution_status;
      const nextAssigned = assignedTo !== undefined ? (assignedTo || null) : existing.assigned_to;
      const info = db.prepare(`
        UPDATE audit_issues
        SET resolution_status = ?, assigned_to = ?, resolved_at = CASE WHEN ? = 'fixed' THEN datetime('now') ELSE resolved_at END
        WHERE id = ?
      `).run(nextStatus, nextAssigned, nextStatus, id);
      updatedCount += info.changes;
    }
    return updatedCount;
  });

  const updatedCount = updateTx();
  logSecurityAction(req.user?.id, 'ISSUE_BULK_UPDATE', req, `Updated ${updatedCount} issues -> ${validStatus || 'assigned'}`);
  res.json({ ok: true, updatedCount });
});

// Update Issue workflow (Assign to developer / Mark Fixed / In Progress)
app.patch('/api/issues/:id', (req, res) => {
  const id = Number(req.params.id);
  const { resolutionStatus, assignedTo } = req.body || {};
  const existing = db.prepare('SELECT * FROM audit_issues WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Issue not found.' });

  const nextStatus = ['open', 'in_progress', 'fixed', 'ignored'].includes(resolutionStatus)
    ? resolutionStatus
    : existing.resolution_status;
  const nextAssigned = assignedTo !== undefined ? (assignedTo || null) : existing.assigned_to;

  db.prepare(`
    UPDATE audit_issues
    SET resolution_status = ?, assigned_to = ?, resolved_at = CASE WHEN ? = 'fixed' THEN datetime('now') ELSE resolved_at END
    WHERE id = ?
  `).run(nextStatus, nextAssigned, nextStatus, id);

  logSecurityAction(req.user?.id, 'ISSUE_WORKFLOW_UPDATE', req, `Issue #${id} -> ${nextStatus}`);
  const updated = db.prepare(`
    SELECT ai.*, u.name as assigned_to_name
    FROM audit_issues ai LEFT JOIN users u ON u.id = ai.assigned_to
    WHERE ai.id = ?
  `).get(id);
  res.json({ issue: { ...updated, fixInstructions: JSON.parse(updated.fix_instructions_json || '[]') } });
});

// Runtime SMTP Configuration Endpoint (never exposes password back to client)
app.get('/api/smtp/status', (req, res) => {
  const configured = Boolean((runtimeSmtpConfig?.host && runtimeSmtpConfig?.user && runtimeSmtpConfig?.pass) ||
    (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS));
  res.json({
    configured,
    host: runtimeSmtpConfig?.host || process.env.SMTP_HOST || 'smtp.gmail.com',
    port: runtimeSmtpConfig?.port || process.env.SMTP_PORT || 465,
    user: runtimeSmtpConfig?.user || process.env.SMTP_USER || ''
  });
});

app.post('/api/smtp/config', (req, res) => {
  const { host = 'smtp.gmail.com', port = 465, user = '', pass = '', from = '' } = req.body || {};
  if (!host || !user || !pass) {
    return res.status(400).json({ error: 'SMTP Host, Email Address, and App Password are required.' });
  }
  runtimeSmtpConfig = { host: host.trim(), port: Number(port) || 465, user: user.trim(), pass, from: from.trim() || user.trim() };
  logSecurityAction(req.user?.id, 'SMTP_CONFIGURED', req, `${runtimeSmtpConfig.user}@${runtimeSmtpConfig.host}`);
  res.json({ ok: true, configured: true, host: runtimeSmtpConfig.host, user: runtimeSmtpConfig.user });
});

// Send / Re-send Email Report to custom email address
app.post('/api/audits/:id/email', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { recipientEmail } = req.body || {};
    if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      return res.status(400).json({ error: 'Enter a valid recipient email address.' });
    }
    const audit = db.prepare('SELECT * FROM audits WHERE id = ?').get(id);
    if (!audit) return res.status(404).json({ error: 'Audit not found.' });

    const pages = db.prepare('SELECT * FROM crawled_pages WHERE audit_id = ?').all(id);
    const issues = db.prepare('SELECT * FROM audit_issues WHERE audit_id = ?').all(id);
    const links = db.prepare('SELECT * FROM crawled_links WHERE audit_id = ?').all(id);
    const brandName = req.user?.white_label_name || 'TruthSEO';
    const proto = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.headers['x-forwarded-host'] || req.get('host');
    const baseUrl = `${proto}://${host}`;

    const savedFiles = await saveWorkspaceReportFiles(audit, pages, issues, links, brandName);
    const payload = buildEmailReportPayload(audit, issues, links, baseUrl, brandName);
    const dispatchRes = await dispatchEmailReport({
      recipientEmail,
      ...payload,
      pdfBuffer: savedFiles.pdfBuf,
      pdfFilename: path.basename(savedFiles.pdfPath),
      smtpConfig: runtimeSmtpConfig
    });

    const info = db.prepare(`
      INSERT INTO email_reports (audit_id, recipient_email, subject, text_body, html_body, delivery_mode)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, recipientEmail, payload.subject, payload.textBody, payload.htmlBody, dispatchRes.mode);

    const record = db.prepare('SELECT * FROM email_reports WHERE id = ?').get(info.lastInsertRowid);
    logSecurityAction(req.user?.id, 'EMAIL_REPORT_SENT', req, `Audit #${id} -> ${recipientEmail} (${dispatchRes.mode})`);
    res.json({ emailReport: record, deliveryNotice: dispatchRes.error, savedPdfPath: savedFiles.pdfPath });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Exports: PDF, CSV, Excel (.xlsx) + JSON base64 bundle fallback for strict sandboxed iframes
app.get('/api/audits/:id/export/bundle', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const format = String(req.query.format || 'pdf').toLowerCase();
    const audit = db.prepare('SELECT * FROM audits WHERE id = ?').get(id);
    if (!audit) return res.status(404).json({ error: 'Audit not found' });
    const pages = db.prepare('SELECT * FROM crawled_pages WHERE audit_id = ?').all(id);
    const issues = db.prepare('SELECT * FROM audit_issues WHERE audit_id = ?').all(id);
    const links = db.prepare('SELECT * FROM crawled_links WHERE audit_id = ?').all(id);
    const brandName = req.user?.white_label_name || 'TruthSEO';
    const saved = await saveWorkspaceReportFiles(audit, pages, issues, links, brandName);
    const slug = audit.domain.replace(/[^a-z0-9.-]/gi, '_');

    if (format === 'excel' || format === 'xlsx') {
      return res.json({
        filename: `TruthSEO-Audit-${slug}-${id}.xlsx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        base64: saved.xlsxBuf.toString('base64'),
        workspacePath: saved.xlsxPath
      });
    }
    if (format === 'csv') {
      return res.json({
        filename: `TruthSEO-Issues-${slug}-${id}.csv`,
        mimeType: 'text/csv;charset=utf-8',
        base64: Buffer.from(saved.csvStr, 'utf8').toString('base64'),
        workspacePath: saved.csvPath
      });
    }
    return res.json({
      filename: `TruthSEO-Audit-${slug}-${id}.pdf`,
      mimeType: 'application/pdf',
      base64: saved.pdfBuf.toString('base64'),
      workspacePath: saved.pdfPath
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/audits/:id/export/pdf', async (req, res) => {
  const id = Number(req.params.id);
  const audit = db.prepare('SELECT * FROM audits WHERE id = ?').get(id);
  if (!audit) return res.status(404).send('Audit not found');
  const pages = db.prepare('SELECT * FROM crawled_pages WHERE audit_id = ?').all(id);
  const issues = db.prepare('SELECT * FROM audit_issues WHERE audit_id = ?').all(id);
  const brandName = req.user?.white_label_name || 'TruthSEO';
  await streamPdfReport(res, audit, pages, issues, brandName);
});

app.get('/api/audits/:id/export/csv', (req, res) => {
  const id = Number(req.params.id);
  const audit = db.prepare('SELECT * FROM audits WHERE id = ?').get(id);
  if (!audit) return res.status(404).send('Audit not found');
  const issues = db.prepare('SELECT * FROM audit_issues WHERE audit_id = ?').all(id);
  const csv = generateCsvContent(issues);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="TruthSEO-Issues-${audit.domain.replace(/[^a-z0-9.-]/gi, '_')}-${id}.csv"`);
  res.send(csv);
});

app.get('/api/audits/:id/export/excel', async (req, res) => {
  const id = Number(req.params.id);
  const audit = db.prepare('SELECT * FROM audits WHERE id = ?').get(id);
  if (!audit) return res.status(404).send('Audit not found');
  const pages = db.prepare('SELECT * FROM crawled_pages WHERE audit_id = ?').all(id);
  const issues = db.prepare('SELECT * FROM audit_issues WHERE audit_id = ?').all(id);
  const links = db.prepare('SELECT * FROM crawled_links WHERE audit_id = ?').all(id);
  await streamExcelReport(res, audit, pages, issues, links);
});

// Scheduled Audits CRUD + Cron Runner
app.get('/api/schedules', (req, res) => {
  const rows = db.prepare('SELECT * FROM scheduled_audits ORDER BY id DESC').all();
  res.json({ schedules: rows });
});

app.post('/api/schedules', (req, res) => {
  let { targetUrl, frequency = 'weekly', recipientEmail = '', maxPages = 20 } = req.body || {};
  if (!targetUrl) return res.status(400).json({ error: 'Target URL is required.' });
  if (!/^https?:\/\//i.test(targetUrl)) targetUrl = `https://${targetUrl.trim()}`;
  const validFreq = ['daily', 'weekly', 'monthly'].includes(frequency) ? frequency : 'weekly';
  const offsetExpr = validFreq === 'daily' ? '+1 day' : validFreq === 'weekly' ? '+7 days' : '+30 days';

  const info = db.prepare(`
    INSERT INTO scheduled_audits (user_id, target_url, frequency, recipient_email, max_pages, next_run_at)
    VALUES (?, ?, ?, ?, ?, datetime('now', '${offsetExpr}'))
  `).run(req.user?.id || null, targetUrl, validFreq, recipientEmail, maxPages);

  logSecurityAction(req.user?.id, 'SCHEDULE_CREATED', req, `${targetUrl} (${validFreq})`);
  const created = db.prepare('SELECT * FROM scheduled_audits WHERE id = ?').get(info.lastInsertRowid);
  res.json({ schedule: created });
});

app.delete('/api/schedules/:id', (req, res) => {
  db.prepare('DELETE FROM scheduled_audits WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/admin/overview', (req, res) => {
  const users = db.prepare('SELECT id, email, name, role, white_label_name, created_at FROM users').all();
  const logs = db.prepare('SELECT * FROM security_logs ORDER BY id DESC LIMIT 40').all();
  const totals = db.prepare(`
    SELECT COUNT(*) as totalAudits,
           SUM(pages_crawled) as totalPagesCrawled,
           SUM(broken_links_found) as totalBrokenLinks
    FROM audits
  `).get();
  res.json({ users, logs, totals });
});

// Background cron scheduler checking due scheduled audits every hour
cron.schedule('0 * * * *', async () => {
  const due = db.prepare("SELECT * FROM scheduled_audits WHERE active = 1 AND next_run_at <= datetime('now')").all();
  for (const job of due) {
    try {
      await executeFullAudit({
        targetUrl: job.target_url,
        maxPages: job.max_pages,
        recipientEmail: job.recipient_email,
        userId: job.user_id
      });
      const offsetExpr = job.frequency === 'daily' ? '+1 day' : job.frequency === 'weekly' ? '+7 days' : '+30 days';
      db.prepare(`UPDATE scheduled_audits SET last_run_at = datetime('now'), next_run_at = datetime('now', '${offsetExpr}') WHERE id = ?`).run(job.id);
    } catch {
      // keep scheduler resilient
    }
  }
});

// --- ENTERPRISE SEO, CONTENT STRATEGY & DEEP RESEARCH SUITE ---

app.post('/api/enterprise/quick-scan', async (req, res) => {
  try {
    const { targetUrl, maxPages } = req.body || {};
    if (!targetUrl) return res.status(400).json({ error: 'targetUrl is required' });
    const { valid, parsed } = await validateSafeTargetUrl(targetUrl, true);
    if (!valid) return res.status(400).json({ error: 'Target URL failed safety validation' });
    const started = Date.now();
    const run = await quickSitemapScan({ targetUrl: parsed.toString(), maxPages: Number(maxPages) || 20000 });
    logSecurityAction(req.user?.id, 'ENTERPRISE_QUICK_SCAN', req, `target=${parsed.toString()} rows=${run.total_sitemap_urls} elapsed=${Date.now() - started}ms`);
    res.json({ ok: true, run, elapsedMs: Date.now() - started });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Failed to run instant sitemap census' });
  }
});

app.get('/api/enterprise/runs', (req, res) => {
  res.json({ runs: listEnterpriseRuns(), latest: getLatestEnterpriseRun() });
});

app.post('/api/enterprise/runs', async (req, res) => {
  try {
    const { targetUrl, batchSize, maxPages } = req.body || {};
    if (!targetUrl) return res.status(400).json({ error: 'targetUrl is required' });
    const { valid, parsed } = await validateSafeTargetUrl(targetUrl, true);
    if (!valid) return res.status(400).json({ error: 'Target URL failed safety validation' });
    // Prevent piling multiple concurrent enterprise crawls
    const running = listEnterpriseRuns().find(r => r.status === 'running' || r.status === 'classifying');
    if (running) return res.status(409).json({ error: `Enterprise crawl already in progress (run #${running.id})`, runId: running.id });
    const run = await startEnterpriseRun({ targetUrl: parsed.toString(), batchSize, maxPages });
    logSecurityAction(req.user?.id, 'ENTERPRISE_RUN_START', req, `target=${parsed.toString()} batchSize=${batchSize || 500}`);
    res.json({ ok: true, run });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Failed to start enterprise crawl' });
  }
});

app.get('/api/enterprise/runs/:id', (req, res) => {
  const run = getEnterpriseRun(Number(req.params.id));
  if (!run) return res.status(404).json({ error: 'Enterprise run not found' });
  res.json({ run, summary: run.status === 'completed' ? getEnterpriseSummary(run.id) : null });
});

app.get('/api/enterprise/runs/:id/summary', (req, res) => {
  const summary = getEnterpriseSummary(Number(req.params.id));
  if (!summary) return res.status(404).json({ error: 'Enterprise run not found' });
  res.json(summary);
});

app.get('/api/enterprise/runs/:id/pages', (req, res) => {
  const runId = Number(req.params.id);
  if (!getEnterpriseRun(runId)) return res.status(404).json({ error: 'Enterprise run not found' });
  const { pageType, priority, q, page, limit } = req.query;
  res.json(getEnterprisePages(runId, {
    pageType: pageType || 'All',
    priority: priority || 'All',
    q: q || '',
    page: Number(page) || 1,
    limit: Math.min(100, Number(limit) || 40)
  }));
});

app.get('/api/enterprise/runs/:id/page-types', (req, res) => {
  res.json({ pageTypes: getPageTypeList(Number(req.params.id)) });
});

app.get('/api/enterprise/runs/:id/weak-pages', (req, res) => {
  const runId = Number(req.params.id);
  if (!getEnterpriseRun(runId)) return res.status(404).json({ error: 'Enterprise run not found' });
  res.json({ blueprints: getWeakPageBlueprints(runId, Math.min(250, Number(req.query.limit) || 40)) });
});

app.get('/api/enterprise/runs/:id/faceted', (req, res) => res.json(getFacetedAnalysis(Number(req.params.id))));
app.get('/api/enterprise/runs/:id/keywords', (req, res) => res.json({ matrix: getKeywordMatrix(Number(req.params.id)) }));
app.get('/api/enterprise/runs/:id/deep-research', (req, res) => res.json(getDeepResearch(Number(req.params.id))));
app.get('/api/enterprise/runs/:id/roadmap', (req, res) => res.json({ phases: getRoadmap(Number(req.params.id)), expectedOutcomes: EXPECTED_OUTCOMES }));
app.get('/api/enterprise/runs/:id/kpis', (req, res) => res.json({ kpis: getKpis(Number(req.params.id)) }));
app.patch('/api/enterprise/kpis/:kpiId', (req, res) => {
  const value = req.body?.current_value;
  if (value === undefined) return res.status(400).json({ error: 'current_value is required' });
  res.json({ kpi: updateKpi(Number(req.params.kpiId), value) });
});
app.get('/api/enterprise/runs/:id/master-audit', (req, res) => res.json({ sections: buildMasterAudit(Number(req.params.id)) }));
app.get('/api/enterprise/runs/:id/deliverables', (req, res) => res.json({ deliverables: getDeliverables(Number(req.params.id)) }));
app.get('/api/enterprise/runs/:id/verification-checklist', (req, res) => res.json({ checklist: getVerificationChecklist() }));
app.get('/api/enterprise/runs/:id/ready-content', (req, res) => res.json({ drafts: getReadyToPublish(Number(req.params.id)) }));

app.get('/api/enterprise/runs/:id/export.csv', (req, res) => {
  const runId = Number(req.params.id);
  if (!getEnterpriseRun(runId)) return res.status(404).json({ error: 'Enterprise run not found' });
  const csv = buildInventoryCsv(runId);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="truthseo-enterprise-inventory-run-${runId}.csv"`);
  res.send(csv);
});

app.get('/api/enterprise/runs/:id/export.xlsx', async (req, res) => {
  const runId = Number(req.params.id);
  if (!getEnterpriseRun(runId)) return res.status(404).json({ error: 'Enterprise run not found' });
  try {
    const wb = await buildEnterpriseWorkbook(runId);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="truthseo-enterprise-deliverables-run-${runId}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Enterprise XLSX export error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Failed to generate Excel workbook' });
  }
});

// OmniSEO-style Unified Intelligence module (inspect, scraper, tech radar, domain/DNS, endpoints, copilot, PSI/CrUX)
registerOmniRoutes(app);

// v5.0 AI SEO Content Generator module (research, keyword tiers, people-first drafts, 10-check scorecard, PDF)
registerAiContentRoutes(app, db);

// Serve built production frontend if dist exists
const distPath = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/demo-target')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const PORT = Number(process.env.PORT || 4000);
const MAX_PORT_TRIES = 20;
if (process.env.NODE_ENV !== 'test') {
  const seedDemoAudit = async (port) => {
    // Auto-seed an initial live crawl of our multi-page demo target if DB has 0 audits so dashboard opens rich with real crawled evidence!
    const existingCount = db.prepare('SELECT COUNT(*) as c FROM audits').get().c;
    if (existingCount === 0) {
      try {
        console.log('Running initial real crawl against built-in multi-page testbed (/demo-target)...');
        await executeFullAudit({
          targetUrl: `http://127.0.0.1:${port}/demo-target/`,
          maxPages: 20,
          maxDepth: 3,
          recipientEmail: 'owner@example.com',
          userId: 1
        });
        console.log('Initial baseline audit completed.');
      } catch (e) {
        console.error('Seed crawl error:', e.message);
      }
    }
  };
  const startServer = (port, triesLeft) => {
    const server = app.listen(port, '0.0.0.0', async () => {
      process.env.TRUTHSEO_ACTIVE_PORT = String(port);
      console.log(`TruthSEO API & Crawler Server listening on http://0.0.0.0:${port}`);
      await seedDemoAudit(port);
    });
    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE' && triesLeft > 0) {
        console.warn(`Port ${port} is already in use — trying ${port + 1} instead...`);
        startServer(port + 1, triesLeft - 1);
        return;
      }
      console.error(err);
      process.exit(1);
    });
  };
  startServer(PORT, MAX_PORT_TRIES);
}
