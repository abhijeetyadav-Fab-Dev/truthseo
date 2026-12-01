# TruthSEO — Website Truth Audit & Fix Dashboard (Complete Architecture & User Guide)

**TruthSEO** is a full-stack, evidence-based website crawler, technical & organic SEO audit engine, WCAG accessibility inspector, AI-content E-E-A-T reviewer, code-fix generator, and multi-format reporting suite located in `/home/user/truthseo`.

---

## 1. Product Overview
TruthSEO audits live websites over HTTP/HTTPS without fabricating scores or generic recommendations. Every issue generated is an **Error Truth Card** tied to an exact crawled URL, line number, HTTP status, red-highlighted problem snippet, green copy-ready fixed code snippet, step-by-step developer instructions, testing method, and expected SEO impact. Whenever a check cannot be verified (such as `robots.txt` blocks, 401/403 login gates, headless client-side JS hydration, or unconfigured third-party backlink/CrUX API keys), TruthSEO explicitly reports:
`Not verified — reason: [exact reason].`

---

## 2. Complete Project Folder Structure
```text
/home/user/truthseo/
├── index.html                        # Accessible HTML shell with Skip-to-Content landmark
├── package.json                      # Full-stack scripts (dev:api, dev:web, build, start, test)
├── vite.config.js                    # Vite + React + Tailwind v4 + relative /api proxy
├── data/
│   └── truthseo.db                   # Persistent SQLite WAL relational database
├── server/
│   ├── index.js                      # Express API, RBAC auth, Cron scheduler, Bulk & Gap routes
│   ├── db.js                         # Relational schema (9 tables) & RBAC demo role seeding
│   ├── security.js                   # SSRF private-IP/metadata blocker + robots.txt parser
│   ├── crawler.js                    # Respectful BFS crawler, redirect tracer, orphan & link prober
│   ├── auditEngine.js                # 8-pillar evidence rule engine, 502/404/AI/Schema/WCAG checks
│   ├── exporter.js                   # PDFKit generator, ExcelJS (.xlsx), CSV, & HTML/SMTP Emailer
│   └── demoTarget.js                 # Live multi-page testbed (/demo-target) with real-time patch toggles
├── src/
│   ├── main.jsx                      # React 19 root mount
│   ├── index.css                     # Tailwind CSS + prefers-reduced-motion + focus-visible rings
│   ├── App.jsx                       # Mobile-first Dark/Light Dashboard, 8 workspace tabs, RBAC UI
│   └── components/
│       ├── ErrorTruthCard.jsx        # Red problem code vs. Green fixed code + workflow assignment
│       └── TrendChart.jsx            # Historical SVG Truth Score chart & 4-quadrant delta breakdown
└── tests/
    └── truthseo.test.js              # Vitest suite covering SSRF, robots.txt, 502 cards, & scoring
```

---

## 3. Relational Database Schema (`server/db.js` / PostgreSQL-compatible DDL)
- **`users`**: `id`, `email`, `name`, `password_hash` (bcrypt), `role` (`owner` | `agency` | `developer`), `white_label_name`, `white_label_color`, `cookie_consent`, `created_at`
- **`sessions`**: `token`, `user_id`, `csrf_token`, `expires_at`, `created_at`
- **`websites`**: `id`, `owner_id`, `url`, `domain`, `allow_subdomains`, `allow_private_crawl`, `created_at`
- **`audits`**: `id`, `website_id`, `user_id`, `target_url`, `domain`, `status`, `render_mode`, `max_pages`, `max_depth`, `overall_score`, `score_status`, `technical_score`, `onpage_score`, `content_score`, `ux_score`, `accessibility_score`, `offpage_score`, `security_score`, `ai_risk_score`, `pages_crawled`, `pages_indexed`, `pages_not_indexed`, `pages_blocked`, `internal_links_checked`, `external_links_checked`, `broken_links_found`, `critical_count`, `high_count`, `medium_count`, `low_count`, `avg_response_ms`, `cwv_status`, `mobile_status`, `robots_txt_raw`, `sitemap_found`, `sitemap_in_robots`, `unverified_checks_json`, `offpage_signals_json`, `comparison_json`, `recipient_email`, `created_at`, `completed_at`
- **`crawled_pages`**: `id`, `audit_id`, `url`, `depth`, `http_status`, `error_type`, `redirect_chain_json`, `response_time_ms`, `title`, `title_length`, `meta_description`, `meta_description_length`, `canonical_url`, `robots_directive`, `lang`, `viewport`, `h1_count`, `h1_text`, `headings_json`, `word_count`, `content_hash`, `images_count`, `missing_alt_count`, `schema_types_json`, `og_tags_json`, `security_headers_json`, `indexable`, `is_orphan`, `ai_risk_label`
- **`crawled_links`**: `id`, `audit_id`, `source_url`, `target_url`, `anchor_text`, `is_internal`, `resource_type`, `http_status`, `is_broken`, `error_detail`, `line_number`, `raw_html`
- **`audit_issues`**: `id`, `audit_id`, `category`, `rule_code`, `title`, `affected_url`, `target_resource`, `http_status`, `severity`, `compliance_state`, `effort`, `seo_impact`, `user_impact`, `detected_value`, `expected_value`, `evidence`, `code_location`, `problem_code`, `fixed_code`, `fix_instructions_json`, `testing_method`, `expected_result`, `assigned_to`, `resolution_status`, `resolved_at`
- **`scheduled_audits`**: `id`, `user_id`, `target_url`, `frequency` (`daily` | `weekly` | `monthly`), `recipient_email`, `max_pages`, `active`, `last_run_at`, `next_run_at`
- **`email_reports`** & **`security_logs`**: Full email outbox history and immutable RBAC security action trail.

---

## 4. REST API Endpoints
- `POST /api/audits` — Crawl a live URL, run the 8-pillar audit engine, compute historical trend deltas, and dispatch the email report.
- `POST /api/audits/bulk` — Audit multiple domains in batch with isolated reports per domain.
- `GET /api/audits` — List historical audits with scores and issue counts.
- `GET /api/audits/:id` — Retrieve full audit telemetry, pages, links, Error Truth Cards, trend history, and emails.
- `PATCH /api/issues/:id` — Assign an Error Truth Card to a Developer or update status (`open`, `in_progress`, `fixed`, `ignored`).
- `POST /api/audits/:id/email` — Dispatch HTML + plain-text report to any recipient email address.
- `GET /api/audits/:id/export/pdf` — Stream formatted PDF audit report (`PDFKit`).
- `GET /api/audits/:id/export/excel` — Stream multi-worksheet `.xlsx` workbook (`ExcelJS`).
- `GET /api/audits/:id/export/csv` — Download CSV issue tracker export.
- `GET /api/competitor-gap?primaryId=X&competitorId=Y` — Compare two crawled domains across word depth, TTFB, scores, and missing JSON-LD schemas.
- `GET /api/schedules` / `POST /api/schedules` / `DELETE /api/schedules/:id` — Manage Daily/Weekly/Monthly recurring crawls.
- `POST /api/auth/register` / `POST /api/auth/login` / `POST /api/auth/switch-role` / `POST /api/auth/whitelabel` — RBAC authentication and Agency white-label branding.
- `POST /api/privacy/consent` & `DELETE /api/privacy/delete-data` — Cookie preference center and right-to-erasure domain purge.

---

## 5. Transparent Scoring Formula
```text
Overall Truth Score =
  (Technical SEO × 0.25)
+ (On-Page / Organic SEO × 0.25)
+ (Content Quality × 0.15)
+ (UX / Performance × 0.10)
+ (Accessibility × 0.10)
+ (Off-Page SEO × 0.10)
+ (Security & Privacy × 0.05)
```
Severity deductions per category: **Critical (-22)**, **High (-11)**, **Medium (-5)**, **Low (-2)**.

---

## 6. Deployment & Operations Guide
1. **Install dependencies**: `npm install`
2. **Run automated test suite**: `npm test`
3. **Build production frontend**: `npm run build`
4. **Start production server**: `PORT=4000 npm start`
5. **Configure live SMTP delivery (optional)**:
   Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` environment variables. When unset, all generated HTML & plain-text emails are captured in the in-app **Email Reports Outbox** for instant verification and preview.
6. **Production Scaling Notes**:
   For high-concurrency multi-tenant SaaS deployments, swap `better-sqlite3` connection strings to PostgreSQL (`pg` / Prisma), move crawl jobs onto Redis + BullMQ workers, and attach a Playwright worker pool for optional headless Chromium DOM rendering.

---

## 7. Security Checklist
- [x] **SSRF Protection**: Blocks loopback (`127.0.0.0/8`), RFC1918 private subnets (`10/8`, `172.16/12`, `192.168/16`), link-local/cloud metadata (`169.254.169.254`), and non-HTTP(S) protocols (`file://`, `ftp://`, `gopher://`).
- [x] **Password & Session Hardening**: `bcryptjs` salted password hashing + `HttpOnly`, `SameSite=Lax` session cookies + CSRF token generation.
- [x] **Respectful Crawling**: Parses and honors `robots.txt` `Disallow`, `Allow`, and `Crawl-delay` directives plus max-page caps.
- [x] **SQL Injection Prevention**: 100% parameterized prepared statements across all database queries.
- [x] **XSS Protection**: React automatic output escaping + HTML entity escaping in email templates + `X-Content-Type-Options: nosniff` and `Referrer-Policy` headers.
- [x] **Privacy & Data Deletion**: Essential-only cookie consent controls and `DELETE /api/privacy/delete-data` right-to-erasure endpoint.
