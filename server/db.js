import bcrypt from 'bcryptjs';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.TRUTHSEO_DATA_DIR ? path.resolve(process.env.TRUTHSEO_DATA_DIR) : path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

function normalizeSqlParams(params) {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

function wrapNodeSqlite(rawDb) {
  const wrapStatement = (stmt) => ({
    run(...params) {
      const result = stmt.run(...normalizeSqlParams(params));
      return { changes: Number(result?.changes ?? 0), lastInsertRowid: Number(result?.lastInsertRowid ?? 0) };
    },
    get(...params) {
      return stmt.get(...normalizeSqlParams(params));
    },
    all(...params) {
      return stmt.all(...normalizeSqlParams(params));
    }
  });
  const api = {
    exec(sql) {
      rawDb.exec(sql);
      return api;
    },
    prepare(sql) {
      return wrapStatement(rawDb.prepare(sql));
    },
    pragma(statement) {
      rawDb.exec(`PRAGMA ${String(statement).trim().replace(/;$/, '')}`);
      return api;
    },
    transaction(fn) {
      return (...args) => {
        rawDb.exec('BEGIN');
        try {
          const result = fn(...args);
          rawDb.exec('COMMIT');
          return result;
        } catch (err) {
          rawDb.exec('ROLLBACK');
          throw err;
        }
      };
    },
    close() {
      rawDb.close();
    }
  };
  return api;
}

let DatabaseImpl;
export let sqliteBackend = 'unknown';
try {
  const { DatabaseSync } = await import('node:sqlite');
  DatabaseImpl = (filename) => wrapNodeSqlite(new DatabaseSync(filename));
  sqliteBackend = 'node:sqlite (built-in)';
} catch {
  const betterSqlite3 = (await import('better-sqlite3')).default;
  DatabaseImpl = (filename) => new betterSqlite3(filename);
  sqliteBackend = 'better-sqlite3';
}

export const db = DatabaseImpl(path.join(dataDir, 'truthseo.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
console.log(`TruthSEO SQLite backend: ${sqliteBackend}`);

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner', 'agency', 'developer')),
      white_label_name TEXT DEFAULT 'TruthSEO',
      white_label_color TEXT DEFAULT '#10b981',
      cookie_consent TEXT DEFAULT 'essential',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS websites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      domain TEXT NOT NULL,
      allow_subdomains INTEGER DEFAULT 0,
      allow_private_crawl INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      website_id INTEGER REFERENCES websites(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      target_url TEXT NOT NULL,
      domain TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      render_mode TEXT NOT NULL DEFAULT 'static_html',
      max_pages INTEGER DEFAULT 25,
      max_depth INTEGER DEFAULT 3,
      overall_score INTEGER DEFAULT 0,
      score_status TEXT DEFAULT 'Pending',
      technical_score INTEGER DEFAULT 0,
      onpage_score INTEGER DEFAULT 0,
      content_score INTEGER DEFAULT 0,
      ux_score INTEGER DEFAULT 0,
      accessibility_score INTEGER DEFAULT 0,
      offpage_score INTEGER DEFAULT 0,
      security_score INTEGER DEFAULT 0,
      ai_risk_score INTEGER DEFAULT 0,
      pages_crawled INTEGER DEFAULT 0,
      pages_indexed INTEGER DEFAULT 0,
      pages_not_indexed INTEGER DEFAULT 0,
      pages_blocked INTEGER DEFAULT 0,
      internal_links_checked INTEGER DEFAULT 0,
      external_links_checked INTEGER DEFAULT 0,
      broken_links_found INTEGER DEFAULT 0,
      critical_count INTEGER DEFAULT 0,
      high_count INTEGER DEFAULT 0,
      medium_count INTEGER DEFAULT 0,
      low_count INTEGER DEFAULT 0,
      avg_response_ms INTEGER DEFAULT 0,
      cwv_status TEXT DEFAULT 'Not verified',
      mobile_status TEXT DEFAULT 'Good',
      robots_txt_raw TEXT,
      sitemap_found INTEGER DEFAULT 0,
      sitemap_in_robots INTEGER DEFAULT 0,
      unverified_checks_json TEXT DEFAULT '[]',
      offpage_signals_json TEXT DEFAULT '{}',
      comparison_json TEXT DEFAULT '{}',
      recipient_email TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS crawled_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_id INTEGER NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      depth INTEGER DEFAULT 0,
      http_status INTEGER,
      error_type TEXT,
      redirect_chain_json TEXT DEFAULT '[]',
      response_time_ms INTEGER DEFAULT 0,
      content_type TEXT,
      html_size_bytes INTEGER DEFAULT 0,
      title TEXT,
      title_length INTEGER DEFAULT 0,
      meta_description TEXT,
      meta_description_length INTEGER DEFAULT 0,
      canonical_url TEXT,
      robots_directive TEXT,
      lang TEXT,
      viewport TEXT,
      h1_count INTEGER DEFAULT 0,
      h1_text TEXT,
      headings_json TEXT DEFAULT '[]',
      word_count INTEGER DEFAULT 0,
      content_hash TEXT,
      internal_links_count INTEGER DEFAULT 0,
      external_links_count INTEGER DEFAULT 0,
      images_count INTEGER DEFAULT 0,
      missing_alt_count INTEGER DEFAULT 0,
      schema_types_json TEXT DEFAULT '[]',
      hreflang_json TEXT DEFAULT '[]',
      og_tags_json TEXT DEFAULT '{}',
      twitter_tags_json TEXT DEFAULT '{}',
      security_headers_json TEXT DEFAULT '{}',
      indexable INTEGER DEFAULT 1,
      is_orphan INTEGER DEFAULT 0,
      ai_risk_label TEXT DEFAULT 'Low originality risk',
      raw_html TEXT
    );

    CREATE TABLE IF NOT EXISTS crawled_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_id INTEGER NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
      source_url TEXT NOT NULL,
      target_url TEXT NOT NULL,
      anchor_text TEXT,
      is_internal INTEGER DEFAULT 1,
      resource_type TEXT DEFAULT 'anchor',
      http_status INTEGER,
      is_broken INTEGER DEFAULT 0,
      error_detail TEXT,
      line_number INTEGER DEFAULT 1,
      raw_html TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_id INTEGER NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      rule_code TEXT NOT NULL,
      title TEXT NOT NULL,
      affected_url TEXT NOT NULL,
      target_resource TEXT,
      http_status TEXT,
      severity TEXT NOT NULL CHECK(severity IN ('Critical', 'High', 'Medium', 'Low')),
      compliance_state TEXT DEFAULT 'Confirmed issue',
      effort TEXT DEFAULT 'Quick fix',
      seo_impact TEXT NOT NULL,
      user_impact TEXT NOT NULL,
      detected_value TEXT,
      expected_value TEXT,
      evidence TEXT NOT NULL,
      code_location TEXT NOT NULL,
      problem_code TEXT NOT NULL,
      fixed_code TEXT NOT NULL,
      fix_instructions_json TEXT NOT NULL,
      testing_method TEXT NOT NULL,
      expected_result TEXT NOT NULL,
      assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      resolution_status TEXT DEFAULT 'open' CHECK(resolution_status IN ('open', 'in_progress', 'fixed', 'ignored')),
      resolved_at TEXT,
      line_number INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS scheduled_audits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      target_url TEXT NOT NULL,
      frequency TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly')),
      recipient_email TEXT,
      max_pages INTEGER DEFAULT 20,
      active INTEGER DEFAULT 1,
      last_run_at TEXT,
      next_run_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_id INTEGER REFERENCES audits(id) ON DELETE CASCADE,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      text_body TEXT NOT NULL,
      html_body TEXT NOT NULL,
      delivery_mode TEXT NOT NULL,
      sent_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS security_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      ip_address TEXT,
      detail TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS enterprise_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'failed', 'classifying')),
      batch_size INTEGER DEFAULT 500,
      max_pages INTEGER DEFAULT 10000,
      total_sitemap_urls INTEGER DEFAULT 0,
      processed_count INTEGER DEFAULT 0,
      fetched_count INTEGER DEFAULT 0,
      skipped_count INTEGER DEFAULT 0,
      current_batch INTEGER DEFAULT 0,
      total_batches INTEGER DEFAULT 0,
      sitemap_found INTEGER DEFAULT 0,
      robots_txt_raw TEXT,
      robots_sitemap TEXT,
      phase_json TEXT DEFAULT '{}',
      error_message TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS enterprise_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES enterprise_runs(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      page_type TEXT DEFAULT 'Unknown',
      crawl_depth INTEGER DEFAULT 2,
      http_status INTEGER DEFAULT 0,
      indexable INTEGER DEFAULT 1,
      indexability_reason TEXT DEFAULT '',
      canonical_url TEXT,
      robots_directive TEXT,
      title TEXT,
      title_length INTEGER DEFAULT 0,
      meta_description TEXT,
      meta_description_length INTEGER DEFAULT 0,
      h1_text TEXT,
      h1_count INTEGER DEFAULT 0,
      headings_json TEXT DEFAULT '[]',
      word_count INTEGER DEFAULT 0,
      quality_score INTEGER DEFAULT 0,
      duplicate_status TEXT DEFAULT 'Unique',
      content_hash TEXT,
      inbound_links INTEGER DEFAULT 0,
      outbound_links INTEGER DEFAULT 0,
      external_links INTEGER DEFAULT 0,
      images_count INTEGER DEFAULT 0,
      missing_alt_count INTEGER DEFAULT 0,
      schema_types_json TEXT DEFAULT '[]',
      cwv_status TEXT DEFAULT 'Not verified',
      mobile_status TEXT DEFAULT 'Not verified',
      primary_keyword TEXT DEFAULT '',
      search_intent TEXT DEFAULT 'Informational',
      content_gap TEXT DEFAULT '',
      action_required TEXT DEFAULT '',
      priority TEXT DEFAULT 'Low',
      internal_links_json TEXT DEFAULT '[]',
      response_time_ms INTEGER DEFAULT 0,
      fetch_status TEXT DEFAULT 'pending',
      error_type TEXT,
      redirect_chain_json TEXT DEFAULT '[]'
    );
    CREATE INDEX IF NOT EXISTS idx_enterprise_pages_run ON enterprise_pages(run_id);
    CREATE INDEX IF NOT EXISTS idx_enterprise_pages_type ON enterprise_pages(run_id, page_type);
    CREATE INDEX IF NOT EXISTS idx_enterprise_pages_hash ON enterprise_pages(run_id, content_hash);

    CREATE TABLE IF NOT EXISTS enterprise_kpis (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER REFERENCES enterprise_runs(id) ON DELETE CASCADE,
      kpi TEXT NOT NULL,
      baseline TEXT NOT NULL,
      current_value TEXT NOT NULL,
      target TEXT NOT NULL,
      source TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Seed default demo users for the 3 RBAC roles if empty
  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (userCount === 0) {
    const hash = bcrypt.hashSync('TruthSEO!2026', 10);
    const insertUser = db.prepare(`
      INSERT INTO users (email, name, password_hash, role, white_label_name, white_label_color)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertUser.run('owner@example.com', 'Aarav Patel (Website Owner)', hash, 'owner', 'TruthSEO', '#10b981');
    insertUser.run('agency@truthseo.io', 'Maya Lin (SEO Agency Lead)', hash, 'agency', 'NorthStar Search Partners', '#6366f1');
    insertUser.run('dev@example.com', 'Liam Chen (Lead Developer)', hash, 'developer', 'TruthSEO', '#10b981');
  }

  // Safe schema migrations for existing SQLite databases (v3.2 Source Line Inspector)
  const pageCols = db.prepare("PRAGMA table_info(crawled_pages)").all().map((c) => c.name);
  if (!pageCols.includes('raw_html')) {
    db.exec('ALTER TABLE crawled_pages ADD COLUMN raw_html TEXT');
  }
  const issueCols = db.prepare("PRAGMA table_info(audit_issues)").all().map((c) => c.name);
  if (!issueCols.includes('line_number')) {
    db.exec('ALTER TABLE audit_issues ADD COLUMN line_number INTEGER DEFAULT 1');
  }
}
