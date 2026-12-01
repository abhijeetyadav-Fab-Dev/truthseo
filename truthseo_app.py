#!/usr/bin/env python3
"""
====================================================================================
TruthSEO Standalone Local Edition (Zero-Dependency Single Python File!)
====================================================================================
Runs 100% natively in Python 3.8+ using ONLY the Python Standard Library!
- NO Node.js required
- NO npm install or C++ build tools required
- NO external pip packages required (uses built-in sqlite3, http.server, urllib, html.parser)

HOW TO RUN LOCALLY ON WINDOWS / MACOS / LINUX:
    python truthseo_app.py

Then your browser automatically opens:
    http://localhost:4000
====================================================================================
"""

import argparse
import concurrent.futures
import csv
import datetime
import html
import io
import ipaddress
import json
import os
import re
import socket
import sqlite3
import ssl
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from collections import deque
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "truthseo_local_data"
REPORTS_DIR = BASE_DIR / "truthseo_reports"
DATA_DIR.mkdir(parents=True, exist_ok=True)
REPORTS_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "truthseo_standalone.db"

SSL_CTX = ssl.create_default_context()

RHETORICAL_PATTERNS = [
    re.compile(r"^why\s+choose\b", re.I),
    re.compile(r"^what\s+our\s+(pilgrims|customers|clients|guests|users|travelers)\s+say\??$", re.I),
    re.compile(r"^planning\s+(for|a|your)\b", re.I),
    re.compile(r"^ready\s+to\b", re.I),
    re.compile(r"^looking\s+for\b", re.I),
    re.compile(r"^need\s+help\b", re.I),
]

AI_FILLER_PATTERNS = [
    (re.compile(r"in today['’]s fast-paced world", re.I), "Generic AI cliché ('In today\\'s fast-paced world')"),
    (re.compile(r"unlock the power of", re.I), "Generic AI filler ('Unlock the power of')"),
    (re.compile(r"\bdelve\b", re.I), "LLM filler ('delve')"),
    (re.compile(r"as an ai", re.I), "AI self-reference ('As an AI')"),
]

VAGUE_ANCHORS = {"click here", "read more", "learn more", "here", "more", "link"}


# ====================================================================================
# 1. SQLITE DATABASE INITIALIZATION
# ====================================================================================
def get_db():
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS audits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            target_url TEXT NOT NULL,
            domain TEXT NOT NULL,
            overall_score INTEGER DEFAULT 0,
            score_status TEXT DEFAULT 'Good',
            technical_score INTEGER DEFAULT 100,
            onpage_score INTEGER DEFAULT 100,
            content_score INTEGER DEFAULT 100,
            ux_score INTEGER DEFAULT 100,
            accessibility_score INTEGER DEFAULT 100,
            offpage_score INTEGER DEFAULT 85,
            security_score INTEGER DEFAULT 100,
            pages_crawled INTEGER DEFAULT 0,
            links_checked INTEGER DEFAULT 0,
            broken_links_found INTEGER DEFAULT 0,
            critical_count INTEGER DEFAULT 0,
            high_count INTEGER DEFAULT 0,
            medium_count INTEGER DEFAULT 0,
            low_count INTEGER DEFAULT 0,
            avg_response_ms INTEGER DEFAULT 0,
            robots_found INTEGER DEFAULT 0,
            sitemap_found INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS crawled_pages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            audit_id INTEGER NOT NULL,
            url TEXT NOT NULL,
            http_status INTEGER DEFAULT 0,
            response_time_ms INTEGER DEFAULT 0,
            title TEXT DEFAULT '',
            meta_description TEXT DEFAULT '',
            canonical_url TEXT DEFAULT '',
            word_count INTEGER DEFAULT 0,
            h1_count INTEGER DEFAULT 0,
            schema_types TEXT DEFAULT '',
            raw_html TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS audit_issues (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            audit_id INTEGER NOT NULL,
            category TEXT NOT NULL,
            rule_code TEXT NOT NULL,
            severity TEXT NOT NULL,
            effort TEXT DEFAULT 'Quick fix',
            title TEXT NOT NULL,
            affected_url TEXT NOT NULL,
            line_number INTEGER DEFAULT 1,
            code_location TEXT DEFAULT '',
            seo_impact TEXT DEFAULT '',
            user_impact TEXT DEFAULT '',
            detected_value TEXT DEFAULT '',
            expected_value TEXT DEFAULT '',
            evidence TEXT DEFAULT '',
            problem_code TEXT DEFAULT '',
            fixed_code TEXT DEFAULT '',
            fix_steps_json TEXT DEFAULT '[]',
            status TEXT DEFAULT 'open'
        );
        """
    )
    conn.commit()
    conn.close()


# ====================================================================================
# 2. SSRF SECURITY & ROBOTS.TXT PARSER (RFC 9309 WILDCARD + $ SUPPORT)
# ====================================================================================
def validate_safe_url(url_str: str, allow_local_demo: bool = True) -> str:
    parsed = urllib.parse.urlparse(url_str.strip())
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Only http:// and https:// URLs are supported.")
    host = (parsed.hostname or "").lower()
    if not host:
        raise ValueError("Invalid hostname.")

    if allow_local_demo and host in ("127.0.0.1", "localhost") and parsed.path.startswith("/demo-target"):
        return url_str

    try:
        infos = socket.getaddrinfo(host, None)
        for info in infos:
            ip_obj = ipaddress.ip_address(info[4][0])
            if ip_obj.is_loopback or ip_obj.is_private or ip_obj.is_link_local or ip_obj.is_reserved:
                raise ValueError(f"SSRF Protection blocked private/internal IP ({ip_obj}) for {host}.")
    except socket.gaierror as exc:
        raise ValueError(f"DNS lookup failed for {host}: {exc}") from exc
    return url_str


def parse_robots_txt(raw_txt: str):
    allows, disallows, sitemaps = [], [], []
    applies = False
    for raw_line in (raw_txt or "").splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line or ":" not in line:
            continue
        k, v = [x.strip() for x in line.split(":", 1)]
        kl = k.lower()
        if kl == "sitemap" and v:
            sitemaps.append(v)
            continue
        if kl == "user-agent":
            ua = v.lower()
            applies = ua in ("*", "truthseobot")
        elif applies and kl == "disallow" and v:
            disallows.append(v)
        elif applies and kl == "allow" and v:
            allows.append(v)
    return {"allows": allows, "disallows": disallows, "sitemaps": sitemaps}


def robots_pattern_matches(url_path: str, pattern: str) -> bool:
    if not pattern:
        return False
    has_end = pattern.endswith("$")
    body = pattern[:-1] if has_end else pattern
    escaped = "".join(".*" if ch == "*" else re.escape(ch) for ch in body)
    rx = re.compile(f"^{escaped}{'$' if has_end else ''}")
    return bool(rx.search(url_path))


def is_allowed_by_robots(url_path: str, rules: dict) -> bool:
    best_allow = max((len(p) for p in rules.get("allows", []) if robots_pattern_matches(url_path, p)), default=-1)
    best_disallow = max((len(p) for p in rules.get("disallows", []) if robots_pattern_matches(url_path, p)), default=-1)
    if best_disallow == -1:
        return True
    return best_allow >= best_disallow


# ====================================================================================
# 3. EXACT LINE-NUMBER HTML PARSER & JSON-LD SANITIZER
# ====================================================================================
def sanitize_broken_json_ld(raw_json: str, err_pos: int):
    in_str = False
    esc = False
    cleaned_chars = []
    for ch in raw_json:
        if in_str:
            if esc:
                esc = False
                cleaned_chars.append(ch)
            elif ch == "\\":
                esc = True
                cleaned_chars.append(ch)
            elif ch == '"':
                in_str = False
                cleaned_chars.append(ch)
            elif ch in ("\n", "\r", "\t"):
                cleaned_chars.append(" ")
            else:
                cleaned_chars.append(ch)
        else:
            if ch == '"':
                in_str = True
            cleaned_chars.append(ch)

    cleaned = re.sub(r'\s+"\s*,', '",', "".join(cleaned_chars))
    start_pos = max(0, raw_json.rfind("\n", 0, max(0, err_pos - 70)) + 1)
    end_pos = raw_json.find("\n", min(len(raw_json), err_pos + 70))
    if end_pos == -1:
        end_pos = min(len(raw_json), err_pos + 130)

    c_start = max(0, cleaned.rfind("\n", 0, max(0, err_pos - 70)) + 1)
    c_end = cleaned.find("\n", min(len(cleaned), err_pos + 70))
    if c_end == -1:
        c_end = min(len(cleaned), err_pos + 130)

    return raw_json[start_pos:end_pos].strip(), cleaned[c_start:c_end].strip()


class PageForensicParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_title = False
        self.title_parts = []
        self.title_line = 1
        self.meta_desc = ""
        self.meta_desc_line = 1
        self.canonical = ""
        self.canonical_line = 1
        self.html_lang = ""
        self.viewport = ""
        self.og_count = 0

        self.current_heading = None
        self.headings = []  # (tag, text, line)

        self.in_json_ld = False
        self.json_ld_line = 1
        self.json_ld_buf = []
        self.json_ld_blocks = []  # (line, raw_text)

        self.in_skip_text = 0
        self.body_words = []

        self.current_anchor = None
        self.anchors = []  # dict

        self.label_fors = set()
        self.in_label = 0

        self.images = []
        self.inputs = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        ad = {k.lower(): (v if v is not None else "") for k, v in attrs}
        ln = self.getpos()[0]
        raw_tag = self.get_starttag_text() or f"<{t}>"

        if t == "html":
            self.html_lang = ad.get("lang", "").strip()
        elif t == "title":
            self.in_title = True
            self.title_line = ln
        elif t == "meta":
            name = ad.get("name", "").lower()
            prop = ad.get("property", "").lower()
            if name == "description":
                self.meta_desc = ad.get("content", "").strip()
                self.meta_desc_line = ln
            elif name == "viewport":
                self.viewport = ad.get("content", "").strip()
            if prop.startswith("og:"):
                self.og_count += 1
        elif t == "link":
            rels = ad.get("rel", "").lower().split()
            if "canonical" in rels:
                self.canonical = ad.get("href", "").strip()
                self.canonical_line = ln
        elif t in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.current_heading = {"tag": t, "line": ln, "buf": []}
        elif t == "script":
            self.in_skip_text += 1
            if "ld+json" in ad.get("type", "").lower():
                self.in_json_ld = True
                self.json_ld_line = ln
                self.json_ld_buf = []
        elif t in ("style", "noscript"):
            self.in_skip_text += 1
        elif t == "label":
            self.in_label += 1
            if ad.get("for"):
                self.label_fors.add(ad["for"])
        elif t == "a":
            self.current_anchor = {
                "href": ad.get("href", "").strip(),
                "aria": ad.get("aria-label", "").strip(),
                "line": ln,
                "raw": raw_tag,
                "buf": [],
            }
        elif t == "img":
            has_alt_attr = "alt" in ad
            alt_val = ad.get("alt", "")
            in_labeled_anchor = bool(self.current_anchor and (self.current_anchor["aria"] or "".join(self.current_anchor["buf"]).strip()))
            w = int(ad["width"]) if ad.get("width", "").isdigit() else 0
            h = int(ad["height"]) if ad.get("height", "").isdigit() else 0
            src = ad.get("src", "").strip()
            is_decor = (
                ad.get("aria-hidden") == "true"
                or ad.get("role") == "presentation"
                or (has_alt_attr and alt_val.strip() == "" and (in_labeled_anchor or bool(re.search(r"icon|arrow|chevron|bg|decor|badge|star", src, re.I)) or (0 < w <= 48 and 0 < h <= 48)))
            )
            self.images.append({
                "src": src,
                "has_alt": is_decor or bool(alt_val.strip()),
                "line": ln,
                "raw": raw_tag,
            })
        elif t in ("input", "select", "textarea"):
            inp_type = ad.get("type", "text").lower() if t == "input" else t
            if inp_type in ("hidden", "submit", "reset", "button", "image"):
                return
            name = ad.get("name", "") or ad.get("id", "") or inp_type
            style = ad.get("style", "").lower()
            if re.match(r"^(hideit|honeypot|hp_)", name, re.I) or "display:none" in style.replace(" ", ""):
                return
            self.inputs.append({
                "tag": t,
                "name": name,
                "id": ad.get("id", ""),
                "placeholder": ad.get("placeholder", ""),
                "has_inline_label": self.in_label > 0 or bool(ad.get("aria-label") or ad.get("aria-labelledby") or ad.get("title")),
                "line": ln,
                "raw": raw_tag,
            })

    def handle_endtag(self, tag):
        t = tag.lower()
        if t == "title":
            self.in_title = False
        elif t in ("h1", "h2", "h3", "h4", "h5", "h6") and self.current_heading:
            txt = re.sub(r"\s+", " ", "".join(self.current_heading["buf"])).strip()
            if txt:
                self.headings.append((self.current_heading["tag"], txt, self.current_heading["line"]))
            self.current_heading = None
        elif t == "script":
            self.in_skip_text = max(0, self.in_skip_text - 1)
            if self.in_json_ld:
                self.json_ld_blocks.append((self.json_ld_line, "".join(self.json_ld_buf)))
                self.in_json_ld = False
        elif t in ("style", "noscript"):
            self.in_skip_text = max(0, self.in_skip_text - 1)
        elif t == "label":
            self.in_label = max(0, self.in_label - 1)
        elif t == "a" and self.current_anchor:
            self.current_anchor["text"] = re.sub(r"\s+", " ", "".join(self.current_anchor["buf"])).strip()
            self.anchors.append(self.current_anchor)
            self.current_anchor = None

    def handle_data(self, data):
        if self.in_title:
            self.title_parts.append(data)
        if self.current_heading is not None:
            self.current_heading["buf"].append(data)
        if self.in_json_ld:
            self.json_ld_buf.append(data)
        if self.current_anchor is not None:
            self.current_anchor["buf"].append(data)
        if self.in_skip_text == 0:
            words = data.split()
            if words:
                self.body_words.extend(words)


# ====================================================================================
# 4. CRAWLER & FORENSIC AUDIT ENGINE
# ====================================================================================
def fetch_url(url: str, timeout: int = 10):
    t0 = time.time()
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; TruthSEOBot/3.2; +http://localhost:4000)",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
            raw_bytes = resp.read(2_500_000)
            charset = resp.headers.get_content_charset() or "utf-8"
            body = raw_bytes.decode(charset, errors="replace")
            return {
                "status": resp.status,
                "final_url": resp.geturl(),
                "ms": int((time.time() - t0) * 1000),
                "headers": {k.lower(): v for k, v in resp.headers.items()},
                "body": body,
            }
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read(200_000).decode("utf-8", errors="replace")
        except Exception:
            pass
        return {
            "status": e.code,
            "final_url": url,
            "ms": int((time.time() - t0) * 1000),
            "headers": {k.lower(): v for k, v in (e.headers.items() if e.headers else [])},
            "body": body,
        }
    except Exception as e:
        return {"status": 0, "final_url": url, "ms": int((time.time() - t0) * 1000), "headers": {}, "body": "", "error": str(e)}


def slug_topic_hint(url: str, domain: str) -> str:
    p = urllib.parse.urlparse(url).path.strip("/")
    if not p or p == "demo-target":
        return f"{domain} Official Stays & Services"
    segs = [re.sub(r"\.(html|htm|php)$", "", s, flags=re.I).replace("-", " ").replace("_", " ").title() for s in p.split("/") if s and s != "demo-target"]
    return " — ".join(segs[-2:]) if segs else domain


def execute_audit(target_url: str, max_pages: int = 15) -> int:
    if not re.match(r"^https?://", target_url, re.I):
        target_url = "https://" + target_url
    validate_safe_url(target_url)

    parsed_root = urllib.parse.urlparse(target_url)
    origin = f"{parsed_root.scheme}://{parsed_root.netloc}"
    domain = parsed_root.netloc
    is_demo = "/demo-target" in parsed_root.path

    # 1. robots.txt & sitemap.xml
    robots_url = f"{origin}/demo-target/robots.txt" if is_demo else f"{origin}/robots.txt"
    r_resp = fetch_url(robots_url, 5)
    robots_found = 200 <= r_resp["status"] < 300 and "<html" not in r_resp["body"].lower()
    robots_rules = parse_robots_txt(r_resp["body"] if robots_found else "")

    sm_url = robots_rules["sitemaps"][0] if robots_rules["sitemaps"] else (f"{origin}/demo-target/sitemap.xml" if is_demo else f"{origin}/sitemap.xml")
    sm_resp = fetch_url(sm_url, 5)
    sitemap_found = sm_resp["status"] == 200 and ("<urlset" in sm_resp["body"] or "<sitemapindex" in sm_resp["body"])

    visited = set()
    queue = deque([target_url])
    pages = []
    all_links = []

    while queue and len(pages) < max_pages:
        curr_url = queue.popleft()
        if curr_url in visited:
            continue
        u_parsed = urllib.parse.urlparse(curr_url)
        if not is_allowed_by_robots(u_parsed.path or "/", robots_rules):
            continue
        visited.add(curr_url)

        resp = fetch_url(curr_url, 12)
        parser = PageForensicParser()
        if resp["status"] == 200 and resp["body"]:
            try:
                parser.feed(resp["body"])
            except Exception:
                pass

        title = re.sub(r"\s+", " ", "".join(parser.title_parts)).strip()
        schema_types = []
        invalid_schemas = []
        for b_idx, (s_line, raw_j) in enumerate(parser.json_ld_blocks, 1):
            if not raw_j.strip():
                continue
            try:
                data = json.loads(raw_j)
                items = data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []
                for obj in items:
                    if isinstance(obj, dict) and "@type" in obj:
                        tp = obj["@type"]
                        schema_types.extend(tp if isinstance(tp, list) else [str(tp)])
            except json.JSONDecodeError as jerr:
                prob_ex, fix_ex = sanitize_broken_json_ld(raw_j, jerr.pos)
                exact_ln = s_line + raw_j[: jerr.pos].count("\n")
                invalid_schemas.append({
                    "index": b_idx,
                    "msg": f"{jerr.msg} (line {exact_ln})",
                    "line": exact_ln,
                    "problem": prob_ex,
                    "fixed": fix_ex,
                })

        for a in parser.anchors:
            href = a["href"]
            if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
                continue
            resolved = urllib.parse.urljoin(curr_url, href).split("#")[0]
            rp = urllib.parse.urlparse(resolved)
            if rp.scheme not in ("http", "https"):
                continue
            same_host = rp.netloc.lower() == domain.lower()
            if is_demo and not rp.path.startswith("/demo-target"):
                same_host = False
            all_links.append({
                "source": curr_url,
                "target": resolved,
                "text": a["text"],
                "internal": same_host,
                "line": a["line"],
                "raw": a["raw"],
            })
            if same_host and resolved not in visited and len(queue) < max_pages * 3:
                queue.append(resolved)

        pages.append({
            "url": curr_url,
            "status": resp["status"],
            "ms": resp["ms"],
            "headers": resp["headers"],
            "raw_html": resp["body"],
            "title": title,
            "title_line": parser.title_line,
            "meta_desc": parser.meta_desc,
            "meta_desc_line": parser.meta_desc_line,
            "canonical": parser.canonical,
            "canonical_line": parser.canonical_line,
            "lang": parser.html_lang,
            "viewport": parser.viewport,
            "og_count": parser.og_count,
            "headings": parser.headings,
            "words": parser.body_words,
            "word_count": len(parser.body_words),
            "schema_types": schema_types,
            "invalid_schemas": invalid_schemas,
            "images": parser.images,
            "inputs": [inp for inp in parser.inputs if not inp["has_inline_label"] and inp["id"] not in parser.label_fors],
        })

    # Probe up to 15 unique unvisited internal links in parallel to catch 404 / 502 broken links swiftly!
    known_status = {p["url"]: p["status"] for p in pages}
    broken_links_count = 0
    to_probe = []
    seen_probe = set(known_status.keys())
    for lnk in all_links:
        if lnk["internal"] and lnk["target"] not in seen_probe and len(to_probe) < 15:
            seen_probe.add(lnk["target"])
            to_probe.append(lnk["target"])
    if to_probe:
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            for u_tgt, pr in zip(to_probe, pool.map(lambda u: fetch_url(u, 5), to_probe)):
                known_status[u_tgt] = pr["status"]

    issues = []

    def add_issue(**kw):
        issues.append(kw)

    if not robots_found:
        add_issue(
            category="Technical SEO", rule_code="ROBOTS_TXT_MISSING", severity="Medium", effort="Quick fix",
            title="Missing robots.txt crawl policy file", affected_url=robots_url, line_number=1,
            code_location="/robots.txt", seo_impact="Crawlers lack explicit allow/disallow rules and XML sitemap pointer.",
            user_impact="Internal staging/utility routes may appear in search results.",
            detected_value=f"HTTP {r_resp['status']}", expected_value="HTTP 200 robots.txt with Sitemap directive",
            evidence=f"GET {robots_url} returned {r_resp['status']}.",
            problem_code="# Missing /robots.txt", fixed_code=f"User-agent: *\nAllow: /\nSitemap: {origin}/sitemap.xml",
            steps=["Create /public/robots.txt at domain root.", "Declare Sitemap URL and re-test."]
        )

    crawled_set = {p["url"] for p in pages if p["status"] == 200}
    seen_img_src = set()
    seen_input_sig = set()

    for p in pages:
        url = p["url"]
        topic = slug_topic_hint(url, domain.split(":")[0])
        stripped = url.rstrip("/")

        # Trailing-slash duplicate check
        is_ext_slash = bool(re.search(r"\.(html|htm|php)/$", url, re.I))
        canon_stripped = urllib.parse.urljoin(url, p["canonical"]).rstrip("/") if p["canonical"] else ""
        if p["status"] == 200 and url.endswith("/") and stripped != origin and (stripped in crawled_set or is_ext_slash or (canon_stripped == stripped and not p["canonical"].endswith("/"))):
            refs = [f"{l['source']} (line {l['line']})" for l in all_links if l["target"] == url][:3]
            fix_nginx = (
                "rewrite ^/(.+\\.(?:html|htm|php))/$ /$1 permanent;"
                if is_ext_slash else f"rewrite ^({urllib.parse.urlparse(stripped).path})/$ $1 permanent;"
            )
            add_issue(
                category="Technical SEO", rule_code="TRAILING_SLASH_DUPLICATE_URL", severity="High", effort="Developer required",
                title="Trailing-slash duplicate URL serves HTTP 200 instead of 301 redirecting to canonical URL",
                affected_url=url, line_number=1, code_location="Nginx / Router trailing-slash rule",
                seo_impact="Both slash and non-slash URLs return 200 OK, wasting 2x crawl budget and splitting link equity.",
                user_impact="Inconsistent URLs in browser bars and shared links.",
                detected_value=f"{url} -> HTTP 200 (canonical: {stripped})",
                expected_value=f"HTTP 301 Permanent Redirect -> {stripped}",
                evidence=f"Served 200 OK while canonical is {p['canonical'] or stripped}." + (f" Linked from: {'; '.join(refs)}." if refs else ""),
                problem_code=f"# Server returns HTTP 200 OK for {urllib.parse.urlparse(url).path}",
                fixed_code=fix_nginx,
                steps=[f"301 redirect {url} -> {stripped}.", "Update internal links pointing to the trailing-slash URL."]
            )
            if stripped in crawled_set:
                continue

        if p["status"] == 502:
            add_issue(
                category="Technical SEO", rule_code="HTTP_502_BAD_GATEWAY", severity="Critical", effort="Developer required",
                title="502 Bad Gateway — Upstream application server returned invalid response",
                affected_url=url, line_number=1, code_location="Nginx / Reverse Proxy upstream",
                seo_impact="5xx errors halt Googlebot crawling and risk rapid de-indexing of key pages.",
                user_impact="Visitors hit a dead error screen and cannot complete bookings.",
                detected_value="HTTP 502 Bad Gateway", expected_value="HTTP 200 OK",
                evidence=f"GET {url} returned HTTP 502.",
                problem_code="upstream backend { server 127.0.0.1:9000; # crashed }",
                fixed_code="# Restart healthy upstream service (PM2 / PHP-FPM / systemd) & verify healthcheck",
                steps=["Inspect upstream process logs.", "Restore service and verify HTTP 200."]
            )
            continue

        if p["status"] != 200:
            continue

        # Broken JSON-LD
        for bad in p["invalid_schemas"]:
            add_issue(
                category="Technical SEO", rule_code="INVALID_JSON_LD_SYNTAX", severity="Critical", effort="Developer required",
                title=f"Broken JSON-LD Structured Data (Block #{bad['index']}) — {bad['msg']}",
                affected_url=url, line_number=bad["line"], code_location=f"Line {bad['line']}, <script type=\"application/ld+json\"> #{bad['index']}",
                seo_impact="Google discards the entire @graph JSON-LD block when unescaped newlines exist inside strings — wiping out Hotel, Rating & Price rich snippets.",
                user_impact="Search listings lose star ratings and pricing rich results in Google.",
                detected_value=bad["msg"], expected_value="Valid RFC 8259 JSON via json_encode() / JSON.stringify()",
                evidence=f"JSON parser failed at line {bad['line']} on {url}.",
                problem_code=bad["problem"], fixed_code=bad["fixed"],
                steps=["Never interpolate raw multiline DB fields directly into JSON templates.", "Serialize with json_encode($data, JSON_UNESCAPED_SLASHES) or JSON.stringify()."]
            )

        # Title checks
        t_len = len(p["title"])
        if t_len == 0:
            add_issue(
                category="On-Page / Organic SEO", rule_code="TITLE_MISSING", severity="Critical", effort="Quick fix",
                title="Missing <title> tag on indexable page", affected_url=url, line_number=1, code_location="<head>",
                seo_impact="Missing primary topical relevance and SERP headline.", user_impact="Raw URL shown in browser tab.",
                detected_value="Empty <title>", expected_value="50–60 char descriptive <title>",
                evidence=f"0 <title> characters on {url}.", problem_code="<head></head>",
                fixed_code=f"<title>{topic} | {domain.split(':')[0]}</title>",
                steps=["Add a unique 50–60 character <title> inside <head>."]
            )
        elif t_len < 20 or t_len > 65:
            if t_len > 65:
                trimmed = re.sub(r"\s*[-|»:]?\s*Dharamshala Booking$", "", p["title"], flags=re.I).strip()
                fitted = trimmed if len(trimmed) <= 60 else re.sub(r"\s+\S*$", "", trimmed[:60])
                fitted = re.sub(r"\s+(and|or|of|for|in|with|at|to|the|[-|&:])$", "", fitted, flags=re.I).strip()
                fix_t = f"<title>{fitted}</title>"
            else:
                base_p = f"{topic} Booking & Guide" if p["title"].lower() in topic.lower() else f"{p['title']} — {topic}"
                fix_t = f"<title>{(base_p + ' | ' + domain.split(':')[0])[:60]}</title>"

            add_issue(
                category="On-Page / Organic SEO",
                rule_code="TITLE_TOO_SHORT" if t_len < 20 else "TITLE_TOO_LONG",
                severity="High" if t_len < 15 else "Medium", effort="Quick fix",
                title=f"Page <title> {'is too short' if t_len < 20 else 'exceeds 65-char SERP limit'} ({t_len} chars)",
                affected_url=url, line_number=p["title_line"], code_location=f"Line {p['title_line']}, <head>",
                seo_impact="Sub-optimal SERP click-through rate or mid-word title truncation (...).",
                user_impact="Searchers cannot read full page value proposition.",
                detected_value=f'"{p["title"]}" ({t_len} chars)', expected_value="50–60 characters",
                evidence=f"Line {p['title_line']} on {url}.",
                problem_code=f"<title>{p['title']}</title>", fixed_code=fix_t,
                steps=["Update <title> to stay cleanly between 50 and 60 characters."]
            )

        # Meta description
        if not p["meta_desc"]:
            add_issue(
                category="On-Page / Organic SEO", rule_code="META_DESCRIPTION_MISSING", severity="Medium", effort="Quick fix",
                title="Missing <meta name=\"description\"> summary", affected_url=url, line_number=p["title_line"],
                code_location=f"Line {p['title_line']}, <head>",
                seo_impact="Google extracts random nav/footer fragments as your search snippet.",
                user_impact="Lower organic search click-through rate.",
                detected_value="Missing", expected_value="140–160 char compelling summary",
                evidence=f"No meta description found on {url}.",
                problem_code=f"<title>{p['title']}</title>",
                fixed_code=f'<meta name="description" content="Explore verified {topic} options, transparent pricing, timings, and instant booking on {domain.split(":")[0]}." />',
                steps=["Add a unique 140–160 char <meta name=\"description\"> inside <head>."]
            )

        # Heading hierarchy skip
        for idx in range(1, len(p["headings"])):
            prev_tag, prev_txt, _ = p["headings"][idx - 1]
            curr_tag, curr_txt, curr_ln = p["headings"][idx]
            if int(curr_tag[1]) - int(prev_tag[1]) > 1:
                next_lvl = int(prev_tag[1]) + 1
                add_issue(
                    category="Accessibility", rule_code="HEADING_SKIP", severity="Low", effort="Quick fix",
                    title=f"Skipped heading hierarchy (<{prev_tag}> jumped directly to <{curr_tag}>)",
                    affected_url=url, line_number=curr_ln, code_location=f"Line {curr_ln}",
                    seo_impact="Weakens clean semantic document outline.",
                    user_impact="Screen-reader heading navigation skips levels.",
                    detected_value=f"<{prev_tag}>{prev_txt}</{prev_tag}> -> <{curr_tag}>{curr_txt}</{curr_tag}>",
                    expected_value=f"Use <h{next_lvl}>",
                    evidence=f"Line {curr_ln} on {url}.",
                    problem_code=f"<{curr_tag}>{curr_txt}</{curr_tag}>",
                    fixed_code=f'<h{next_lvl} class="section-subheading">{curr_txt}</h{next_lvl}>',
                    steps=[f"Change <{curr_tag}> to <h{next_lvl}> and control font size via CSS."]
                )
                break

        # Images missing alt
        for img in p["images"]:
            if not img["has_alt"]:
                sig = img["src"] or img["raw"]
                if sig in seen_img_src:
                    continue
                seen_img_src.add(sig)
                fname = (img["src"].split("/")[-1] or "image").split("?")[0]
                clean_alt = f"{re.sub(r'[-_]+', ' ', re.sub(r'\\.[a-z0-9]+$', '', fname, flags=re.I)).strip()} — {topic}"
                fixed_img = (
                    re.sub(r'\balt\s*=\s*["\'][^"\']*["\']', f'alt="{clean_alt}"', img["raw"], flags=re.I)
                    if re.search(r"\balt\s*=", img["raw"], re.I)
                    else re.sub(r"<img\b", f'<img alt="{clean_alt}"', img["raw"], flags=re.I)
                )
                add_issue(
                    category="Accessibility", rule_code="IMG_ALT_MISSING", severity="Medium", effort="Quick fix",
                    title=f"Image missing descriptive alt text ({fname})",
                    affected_url=url, line_number=img["line"], code_location=f"Line {img['line']}",
                    seo_impact="Loses Google Images indexing and visual topic relevance.",
                    user_impact="Screen readers cannot describe the image (WCAG 1.1.1).",
                    detected_value=img["raw"], expected_value=f'alt="{clean_alt}"',
                    evidence=f"Line {img['line']} on {url}.",
                    problem_code=img["raw"], fixed_code=fixed_img,
                    steps=[f"Add descriptive alt text to {fname} at line {img['line']}."]
                )

        # Form inputs missing label
        for inp in p["inputs"]:
            if inp["raw"] in seen_input_sig:
                continue
            seen_input_sig.add(inp["raw"])
            target_id = inp["id"] or f"field-{re.sub(r'[^a-z0-9]', '', inp['name'].lower()) or 'input'}"
            lbl = inp["placeholder"].rstrip(".") or ("Search Stays & Destinations" if inp["name"].lower() == "q" else inp["name"].replace("_", " ").replace("-", " ").title())
            fixed_tag = inp["raw"] if inp["id"] else re.sub(r"^<(input|select|textarea)\b", f'<\\1 id="{target_id}"', inp["raw"], flags=re.I)
            add_issue(
                category="Accessibility", rule_code="FORM_LABEL_MISSING", severity="Medium", effort="Quick fix",
                title=f"Form control \"{inp['name']}\" missing programmatic <label> (WCAG 1.3.1)",
                affected_url=url, line_number=inp["line"], code_location=f"Line {inp['line']}",
                seo_impact="Hurts mobile form completion and booking UX.",
                user_impact="Screen readers announce an unlabeled input; placeholders vanish when typing.",
                detected_value=inp["raw"], expected_value=f'<label for="{target_id}">{lbl}</label>',
                evidence=f"Line {inp['line']} on {url}.",
                problem_code=inp["raw"],
                fixed_code=f'<label for="{target_id}" class="form-label">{lbl}</label>\n{fixed_tag}',
                steps=[f"Pair <label for=\"{target_id}\"> with id=\"{target_id}\" at line {inp['line']}."]
            )

        # FAQ Schema opportunity (filtered against rhetorical headings!)
        faq_qs = [
            (htxt, hln) for _, htxt, hln in p["headings"]
            if htxt.endswith("?") and 15 < len(htxt) < 170 and not any(rx.search(htxt) for rx in RHETORICAL_PATTERNS)
        ]
        if len(faq_qs) >= 3 and "FAQPage" not in p["schema_types"]:
            faq_schema = {
                "@context": "https://schema.org",
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q_txt, "acceptedAnswer": {"@type": "Answer", "text": "Insert exact visible answer from page."}}
                    for q_txt, _ in faq_qs[:3]
                ],
            }
            add_issue(
                category="Technical SEO", rule_code="MISSING_FAQ_SCHEMA", severity="Medium", effort="Quick fix",
                title=f"Detected {len(faq_qs)} FAQ questions without FAQPage JSON-LD schema",
                affected_url=url, line_number=faq_qs[0][1], code_location=f"Line {faq_qs[0][1]}",
                seo_impact="Structured FAQPage JSON-LD helps Google & AI engines extract verified Q&A entities.",
                user_impact="Richer Q&A answers in search.",
                detected_value="; ".join(q for q, _ in faq_qs[:4]), expected_value="FAQPage JSON-LD block",
                evidence=f"First FAQ heading at line {faq_qs[0][1]} on {url}.",
                problem_code=f"<h3>{faq_qs[0][0]}</h3>",
                fixed_code=f"<script type=\"application/ld+json\">\n{json.dumps(faq_schema, indent=2)}\n</script>",
                steps=["Add FAQPage JSON-LD matching the exact visible answers on the page."]
            )

        # Slow TTFB
        if p["ms"] > 1400:
            add_issue(
                category="UX / Performance", rule_code="SLOW_SERVER_TTFB", severity="High" if p["ms"] > 2500 else "Medium",
                effort="Developer required", title=f"Slow server response time ({p['ms']}ms TTFB)",
                affected_url=url, line_number=1, code_location="Server / CDN Cache Layer",
                seo_impact="Slow TTFB degrades Largest Contentful Paint (LCP) and crawl rate.",
                user_impact="Delayed initial render on mobile networks.",
                detected_value=f"{p['ms']}ms", expected_value="< 500ms TTFB",
                evidence=f"Measured {p['ms']}ms HTTP response on {url}.",
                problem_code=f"Cache-Control: {p['headers'].get('cache-control', 'none')} ({p['ms']}ms)",
                fixed_code="Cache-Control: public, s-maxage=300, stale-while-revalidate=3600",
                steps=["Enable CDN page caching and optimize slow database queries."]
            )

        # AI Filler Check
        full_text = " ".join(p["words"])
        matched_ai = [lbl for rx, lbl in AI_FILLER_PATTERNS if rx.search(full_text)]
        if len(matched_ai) >= 2:
            add_issue(
                category="Content Quality", rule_code="AI_GENERIC_LANGUAGE_RISK", severity="Medium", effort="Medium",
                title="Generic AI-style filler phrases detected — Needs human E-E-A-T review",
                affected_url=url, line_number=1, code_location="Body copy",
                seo_impact="Unoriginal templated copy underperforms under Google Helpful Content systems.",
                user_impact="Weakens authentic brand trust.",
                detected_value="; ".join(matched_ai), expected_value="Original first-hand details & verified facts",
                evidence=f"Matched {len(matched_ai)} clichés on {url}.",
                problem_code="In today's fast-paced world, unlock the power of...",
                fixed_code="Verified on-ground details, distances from temple gates, check-in timings, and real photos.",
                steps=["Replace generic clichés with concrete first-hand pilgrim information."]
            )

    # Broken internal links
    for lnk in all_links:
        st = known_status.get(lnk["target"])
        if st is not None and (st == 0 or st >= 400):
            broken_links_count += 1
            add_issue(
                category="On-Page / Organic SEO", rule_code="BROKEN_INTERNAL_LINK", severity="High", effort="Quick fix",
                title=f"Broken link ({st or 'Unreachable'}) -> {lnk['target']}",
                affected_url=lnk["source"], line_number=lnk["line"], code_location=f"Line {lnk['line']}",
                seo_impact="Leaks internal PageRank and wastes crawl budget.",
                user_impact="Visitors clicking this link hit a dead error page.",
                detected_value=f"{lnk['target']} (HTTP {st})", expected_value="HTTP 200 live destination",
                evidence=f"Line {lnk['line']} on {lnk['source']}.",
                problem_code=lnk["raw"],
                fixed_code=re.sub(r'href=["\'][^"\']*["\']', 'href="/"', lnk["raw"], flags=re.I),
                steps=[f"Update or remove broken href at line {lnk['line']} on {lnk['source']}."]
            )

    # Transparent Weighted Scoring
    sev_weights = {"Critical": 20, "High": 10, "Medium": 5, "Low": 2}
    scale = max(1.0, (max(1, len(pages)) / 3.0) ** 0.5)

    def cat_score(cat_name, base=100):
        c_issues = [i for i in issues if i["category"] == cat_name]
        by_rule = {}
        for i in c_issues:
            cap = 55 if i["rule_code"] == "HTTP_502_BAD_GATEWAY" else (32 if i["severity"] == "Critical" else 26)
            by_rule[i["rule_code"]] = min(cap, by_rule.get(i["rule_code"], 0) + sev_weights.get(i["severity"], 3))
        raw_pen = sum(by_rule.values())
        norm_pen = max(18, raw_pen / min(scale, 1.8)) if any(i["severity"] == "Critical" for i in c_issues) else raw_pen / scale
        return max(0, min(100, round(base - norm_pen)))

    tech_s = cat_score("Technical SEO")
    onp_s = cat_score("On-Page / Organic SEO")
    cnt_s = cat_score("Content Quality")
    ux_s = cat_score("UX / Performance")
    a11y_s = cat_score("Accessibility")
    off_s = 85
    sec_s = 100 if parsed_root.scheme == "https" or is_demo else 55

    overall = round(tech_s * 0.25 + onp_s * 0.25 + cnt_s * 0.15 + ux_s * 0.10 + a11y_s * 0.10 + off_s * 0.10 + sec_s * 0.05)
    status_lbl = "Excellent" if overall >= 80 else "Good" if overall >= 60 else "Needs Improvement" if overall >= 40 else "Critical"

    rank = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
    issues.sort(key=lambda x: rank.get(x["severity"], 4))

    avg_ms = round(sum(p["ms"] for p in pages) / max(1, len(pages)))
    now_str = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO audits (
            target_url, domain, overall_score, score_status,
            technical_score, onpage_score, content_score, ux_score, accessibility_score, offpage_score, security_score,
            pages_crawled, links_checked, broken_links_found,
            critical_count, high_count, medium_count, low_count,
            avg_response_ms, robots_found, sitemap_found, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            target_url, domain, overall, status_lbl,
            tech_s, onp_s, cnt_s, ux_s, a11y_s, off_s, sec_s,
            len(pages), len(all_links), broken_links_count,
            sum(1 for i in issues if i["severity"] == "Critical"),
            sum(1 for i in issues if i["severity"] == "High"),
            sum(1 for i in issues if i["severity"] == "Medium"),
            sum(1 for i in issues if i["severity"] == "Low"),
            avg_ms, 1 if robots_found else 0, 1 if sitemap_found else 0, now_str,
        ),
    )
    audit_id = cur.lastrowid

    for p in pages:
        cur.execute(
            """
            INSERT INTO crawled_pages (audit_id, url, http_status, response_time_ms, title, meta_description, canonical_url, word_count, h1_count, schema_types, raw_html)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                audit_id, p["url"], p["status"], p["ms"], p["title"], p["meta_desc"], p["canonical"],
                p["word_count"], sum(1 for t, _, _ in p["headings"] if t == "h1"),
                ", ".join(sorted(set(p["schema_types"]))), p["raw_html"],
            ),
        )

    for iss in issues:
        cur.execute(
            """
            INSERT INTO audit_issues (
                audit_id, category, rule_code, severity, effort, title, affected_url, line_number, code_location,
                seo_impact, user_impact, detected_value, expected_value, evidence, problem_code, fixed_code, fix_steps_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                audit_id, iss["category"], iss["rule_code"], iss["severity"], iss["effort"], iss["title"],
                iss["affected_url"], iss["line_number"], iss["code_location"], iss["seo_impact"], iss["user_impact"],
                iss["detected_value"], iss["expected_value"], iss["evidence"], iss["problem_code"], iss["fixed_code"],
                json.dumps(iss["steps"]),
            ),
        )

    conn.commit()
    conn.close()
    return audit_id


# ====================================================================================
# 5. BACKEND SOURCE LINE HIGHLIGHTER & LIVE AFTER-REPAIR WORKBENCH HTML
# ====================================================================================
def render_repair_workbench(issue: dict, raw_html: str) -> str:
    orig_lines = (raw_html or "").splitlines() or ["<!-- Empty response body -->"]
    total = len(orig_lines)
    focus = min(max(1, int(issue.get("line_number") or 1)), total)
    rc = issue.get("rule_code", "")
    fix_code = issue.get("fixed_code", "")
    prob_code = issue.get("problem_code", "")
    page_url = issue.get("affected_url", "")

    repaired_lines = list(orig_lines)
    patch_end = focus
    rep_end = focus

    if rc == "INVALID_JSON_LD_SYNTAX" and focus < total and orig_lines[focus].strip().startswith('",'):
        patch_end = focus + 1
        repaired_lines[focus - 1 : focus + 1] = [orig_lines[focus - 1].rstrip() + '",']
    elif rc.startswith("TITLE_"):
        repaired_lines[focus - 1 : focus] = ["  " + fix_code]
    elif prob_code and not prob_code.startswith("#"):
        span = min(max(1, len(prob_code.splitlines())), 8)
        patch_end = min(total, focus + span - 1)
        indent = re.match(r"^\s*", orig_lines[focus - 1]).group(0)
        fix_arr = [indent + l for l in fix_code.splitlines()]
        repaired_lines[focus - 1 : focus - 1 + span] = fix_arr
        rep_end = focus + len(fix_arr) - 1

    u_parsed = urllib.parse.urlparse(page_url)
    base_tag = f'<base href="{html.escape(u_parsed.scheme + "://" + u_parsed.netloc + "/")}">'
    orig_doc = re.sub(r"<head([^>]*)>", f"<head\\1>{base_tag}", "\n".join(orig_lines), count=1, flags=re.I)
    rep_doc = re.sub(r"<head([^>]*)>", f"<head\\1>{base_tag}", "\n".join(repaired_lines), count=1, flags=re.I)

    source_rows = []
    for idx, line_txt in enumerate(orig_lines, 1):
        is_err = focus <= idx <= patch_end
        callout = ""
        if idx == focus:
            callout = f"""
            <div class="callout">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                <div><span class="pill">{html.escape(issue['severity'])}</span> <strong>{html.escape(rc)}</strong> — {html.escape(issue['title'])}</div>
                <div>
                  <button onclick="showTab('diff')" class="btn-g">2. Side-by-Side Patched Code →</button>
                  <button onclick="showTab('preview')" class="btn-b">3. Live After-Repair Preview ✨</button>
                </div>
              </div>
              <div class="grid2">
                <div class="box-bad"><div class="lbl">✖ BROKEN CODE (LINE #{focus})</div><pre>{html.escape(prob_code)}</pre></div>
                <div class="box-good"><div class="lbl">✔ PROPER FIXED CODE <button onclick="navigator.clipboard.writeText(document.getElementById('fx').innerText);this.innerText='Copied!'" class="cp">Copy Fix</button></div><pre id="fx">{html.escape(fix_code)}</pre></div>
              </div>
            </div>"""
        cls = "err-row" if is_err else ""
        source_rows.append(f'<tr id="L{idx}" class="{cls}"><td class="ln"><a href="#L{idx}">{idx}</a></td><td class="cd"><code>{html.escape(line_txt) or " "}</code>{callout}</td></tr>')

    w_start, w_end = max(1, focus - 18), min(len(orig_lines), patch_end + 18)
    left_diff = "".join(
        f'<tr class="{"err-row" if focus <= ln <= patch_end else ""}"><td class="ln">{ln}</td><td class="cd"><code>{html.escape(orig_lines[ln-1])}</code></td></tr>'
        for ln in range(w_start, w_end + 1)
    )
    rw_end = min(len(repaired_lines), rep_end + 18)
    right_diff = "".join(
        f'<tr class="{"fix-row" if focus <= ln <= rep_end else ""}"><td class="ln">{ln}</td><td class="cd"><code>{html.escape(repaired_lines[ln-1])}</code></td></tr>'
        for ln in range(w_start, rw_end + 1)
    )

    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>Line #{focus} Inspector — {html.escape(page_url)}</title>
<style>
  *{{box-sizing:border-box}} body{{margin:0;background:#090d16;color:#e2e8f0;font-family:system-ui,sans-serif;font-size:13px}}
  .top{{position:sticky;top:0;z-index:99;background:#0f172a;border-bottom:1px solid #1e293b;padding:12px 18px;box-shadow:0 8px 24px rgba(0,0,0,.5)}}
  .tabs{{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}}
  .tbtn{{cursor:pointer;border:1px solid #334155;background:#1e293b;color:#cbd5e1;padding:7px 14px;border-radius:8px;font-weight:700;font-size:12px}}
  .tbtn.active{{background:#dc2626;border-color:#f87171;color:#fff}}
  .tbtn.active-g{{background:#059669;border-color:#34d399;color:#fff}}
  .tbtn.active-b{{background:#2563eb;border-color:#60a5fa;color:#fff}}
  table{{width:100%;border-collapse:collapse;table-layout:fixed;font-family:ui-monospace,Consolas,monospace;font-size:12px}}
  td.ln{{width:62px;text-align:right;padding:3px 10px;color:#64748b;background:#0b1120;border-right:1px solid #1e293b;vertical-align:top;user-select:none}}
  td.ln a{{color:inherit;text-decoration:none}}
  td.cd{{padding:3px 14px;white-space:pre-wrap;word-break:break-all;vertical-align:top}}
  tr.err-row{{background:rgba(239,68,68,.24)!important;box-shadow:inset 4px 0 0 #ef4444}}
  tr.err-row td.ln{{background:#450a0a;color:#fca5a5;font-weight:800}}
  tr.fix-row{{background:rgba(16,185,129,.22)!important;box-shadow:inset 4px 0 0 #10b981}}
  tr.fix-row td.ln{{background:#064e3b;color:#6ee7b7;font-weight:800}}
  .callout{{margin:10px 0;padding:12px;border-radius:10px;background:#151926;border:1px solid #ef4444aa;font-family:system-ui,sans-serif;white-space:normal}}
  .pill{{background:#ef444433;color:#fca5a5;border:1px solid #ef4444;padding:2px 8px;border-radius:5px;font-size:11px;font-weight:800}}
  .grid2{{display:grid;grid-template-columns:1fr 1fr;gap:12px}} @media(max-width:900px){{.grid2{{grid-template-columns:1fr}}}}
  .box-bad{{background:#2a0a10;border:1px solid #ef444466;padding:10px;border-radius:8px;color:#fecaca}}
  .box-good{{background:#06281e;border:1px solid #10b98166;padding:10px;border-radius:8px;color:#d1fae5}}
  .lbl{{font-size:11px;font-weight:800;margin-bottom:6px;display:flex;justify-content:space-between}}
  pre{{margin:0;white-space:pre-wrap;word-break:break-all;font-family:monospace;font-size:11.5px}}
  .btn-g{{cursor:pointer;background:#10b981;color:#022c22;border:none;padding:5px 10px;border-radius:6px;font-weight:800;font-size:11px}}
  .btn-b{{cursor:pointer;background:#3b82f6;color:#fff;border:none;padding:5px 10px;border-radius:6px;font-weight:800;font-size:11px;margin-left:4px}}
  .cp{{cursor:pointer;background:#10b98133;color:#6ee7b7;border:1px solid #10b981;border-radius:4px;padding:1px 7px;font-size:11px}}
  .wrap{{padding:18px}} .pane{{border:1px solid #1e293b;border-radius:10px;overflow:hidden;background:#0d1322}}
  .phdr-b{{background:#450a0a;color:#fecaca;padding:10px 14px;font-weight:800}}
  .phdr-g{{background:#064e3b;color:#d1fae5;padding:10px 14px;font-weight:800}}
  iframe{{width:100%;height:600px;border:none;background:#fff}} .hide{{display:none!important}}
</style></head>
<body>
  <div class="top">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <div><strong style="color:#34d399;font-size:15px;">TruthSEO Backend Error Highlighter &amp; Live Repair Workbench</strong> · <code style="color:#94a3b8">{html.escape(page_url)} (#L{focus})</code></div>
      <div style="display:flex;gap:8px;">
        <button onclick="jumpErr()" class="tbtn">🎯 Center Error Line #L{focus}</button>
        <a href="{html.escape(page_url)}" target="_blank" class="tbtn" style="text-decoration:none;color:#38bdf8;">Open Live Website ↗</a>
      </div>
    </div>
    <div class="tabs">
      <button id="tb-source" class="tbtn active" onclick="showTab('source')">1. Highlighted Backend Error Source (#L{focus})</button>
      <button id="tb-diff" class="tbtn" onclick="showTab('diff')">2. Before vs After Repaired Code Diff</button>
      <button id="tb-preview" class="tbtn" onclick="showTab('preview')">3. Live Page Preview After Repair ✨</button>
    </div>
  </div>
  <div id="p-source"><table><tbody>{"".join(source_rows)}</tbody></table></div>
  <div id="p-diff" class="wrap hide">
    <div class="grid2">
      <div class="pane"><div class="phdr-b">✖ BEFORE REPAIR (Line #{focus})</div><table><tbody>{left_diff}</tbody></table></div>
      <div class="pane"><div class="phdr-g">✔ AFTER CODE REPAIR (Patched)</div><table><tbody>{right_diff}</tbody></table></div>
    </div>
  </div>
  <div id="p-preview" class="wrap hide">
    <div style="margin-bottom:14px;" class="grid2">
      <div class="box-bad"><div class="lbl">BEFORE REPAIR — DETECTED ISSUE</div><div>{html.escape(issue['detected_value'])}</div><div style="margin-top:6px;color:#fda4af;">✖ {html.escape(issue['user_impact'])}</div></div>
      <div class="box-good"><div class="lbl">AFTER REPAIR — TARGET OUTCOME</div><div>{html.escape(issue['expected_value'])}</div><div style="margin-top:6px;color:#6ee7b7;">✔ Fixed Code Applied Below!</div></div>
    </div>
    <div class="grid2">
      <div class="pane"><div class="phdr-b">LIVE RENDERED PAGE — BEFORE REPAIR</div><iframe id="fb"></iframe></div>
      <div class="pane"><div class="phdr-g">LIVE RENDERED PAGE — AFTER CODE REPAIR ✨</div><iframe id="fa"></iframe></div>
    </div>
  </div>
  <textarea id="rawB" class="hide">{html.escape(orig_doc)}</textarea>
  <textarea id="rawA" class="hide">{html.escape(rep_doc)}</textarea>
  <script>
    let loaded=false;
    function jumpErr(){{showTab('source');const el=document.getElementById('L{focus}');if(el)el.scrollIntoView({{behavior:'smooth',block:'center'}});}}
    function showTab(t){{
      ['source','diff','preview'].forEach(x=>{{
        document.getElementById('p-'+x).classList.toggle('hide',x!==t);
        const b=document.getElementById('tb-'+x); b.className='tbtn';
        if(x===t) b.classList.add(t==='source'?'active':t==='diff'?'active-g':'active-b');
      }});
      if(t==='preview'&&!loaded){{
        loaded=true;
        document.getElementById('fb').srcdoc=document.getElementById('rawB').value;
        document.getElementById('fa').srcdoc=document.getElementById('rawA').value;
      }}
    }}
    window.addEventListener('DOMContentLoaded',()=>{{
      const v=new URLSearchParams(location.search).get('view');
      if(v==='preview'||v==='diff') showTab(v); else setTimeout(jumpErr,80);
    }});
  </script>
</body></html>"""


# ====================================================================================
# 6. DASHBOARD FRONTEND UI (SINGLE-PAGE INTERACTIVE HTML/JS)
# ====================================================================================
DASHBOARD_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TruthSEO Standalone — Local Website Truth Audit & Line Highlighter</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; background: #070b14; color: #f1f5f9; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
    header { background: #0f172a; border-bottom: 1px solid #1e293b; padding: 14px 24px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; position: sticky; top: 0; z-index: 50; }
    .logo { font-size: 18px; font-weight: 900; color: #34d399; display: flex; align-items: center; gap: 8px; }
    .badge-local { background: #10b98122; color: #34d399; border: 1px solid #10b98155; font-size: 11px; padding: 3px 8px; border-radius: 6px; }
    .container { max-width: 1340px; margin: 0 auto; padding: 22px; }
    .panel { background: #0f172a; border: 1px solid #1e293b; border-radius: 14px; padding: 18px; margin-bottom: 20px; }
    .crawl-bar { display: grid; grid-template-columns: 1fr 140px 210px; gap: 12px; align-items: end; }
    @media (max-width: 820px) { .crawl-bar { grid-template-columns: 1fr; } }
    label { display: block; font-size: 11px; font-weight: 800; text-transform: uppercase; color: #94a3b8; margin-bottom: 6px; letter-spacing: 0.05em; }
    input, select { width: 100%; background: #090d16; border: 1px solid #334155; color: #f8fafc; padding: 10px 12px; border-radius: 9px; font-size: 13.5px; }
    .btn-primary { cursor: pointer; background: #10b981; hover: #059669; color: #022c22; border: none; padding: 11px 18px; border-radius: 9px; font-weight: 800; font-size: 13.5px; width: 100%; }
    .btn-primary:disabled { opacity: 0.6; cursor: wait; }
    .btn-sec { cursor: pointer; background: #1e293b; color: #e2e8f0; border: 1px solid #334155; padding: 7px 12px; border-radius: 8px; font-size: 12px; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 5px; }
    .preset-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-top: 12px; font-size: 12px; }
    .score-grid { display: grid; grid-template-columns: 290px 1fr; gap: 18px; }
    @media (max-width: 900px) { .score-grid { grid-template-columns: 1fr; } }
    .big-score { font-size: 54px; font-weight: 900; line-height: 1; color: #34d399; }
    .stat-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 12px; }
    .stat { background: #090d16; border: 1px solid #1e293b; border-radius: 11px; padding: 13px; }
    .stat .k { font-size: 11px; color: #94a3b8; font-weight: 700; }
    .stat .v { font-size: 23px; font-weight: 900; margin-top: 5px; }
    .filters { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
    .card { background: #0f172a; border: 1px solid #1e293b; border-radius: 14px; padding: 18px; margin-bottom: 14px; }
    .sev { display: inline-block; padding: 3px 9px; border-radius: 6px; font-size: 11px; font-weight: 800; text-transform: uppercase; }
    .sev-Critical { background: #ef444433; color: #fca5a5; border: 1px solid #ef4444; }
    .sev-High { background: #f9731633; color: #fdba74; border: 1px solid #f97316; }
    .sev-Medium { background: #eab30833; color: #fde047; border: 1px solid #eab308; }
    .sev-Low { background: #38bdf833; color: #7dd3fc; border: 1px solid #38bdf8; }
    .jump-red { background: #dc262633; color: #fecaca; border: 1px solid #ef4444; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 800; text-decoration: none; font-family: monospace; }
    .jump-green { background: #05966933; color: #a7f3d0; border: 1px solid #10b981; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 800; text-decoration: none; }
    .code-split { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 12px; }
    @media (max-width: 900px) { .code-split { grid-template-columns: 1fr; } }
    .c-bad { background: #260a10; border: 1px solid #ef444466; border-left: 4px solid #ef4444; border-radius: 8px; padding: 10px; }
    .c-good { background: #06241c; border: 1px solid #10b98166; border-left: 4px solid #10b981; border-radius: 8px; padding: 10px; }
    pre { margin: 6px 0 0; white-space: pre-wrap; word-break: break-all; font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
  </style>
</head>
<body>
  <header>
    <div class="logo">🛡️ TruthSEO v3.2 <span class="badge-local">100% Pure Python Local Engine</span></div>
    <div style="display:flex; gap:8px; align-items:center;" id="exportBar"></div>
  </header>

  <div class="container">
    <div class="panel">
      <form id="auditForm" class="crawl-bar">
        <div>
          <label>Website URL to Crawl &amp; Audit</label>
          <input id="urlInput" type="text" value="https://yatradham.org/" placeholder="https://example.com" required />
        </div>
        <div>
          <label>Max Pages (1–40)</label>
          <input id="maxPagesInput" type="number" min="1" max="40" value="15" />
        </div>
        <div>
          <button id="runBtn" type="submit" class="btn-primary">🚀 Run Truth Audit</button>
        </div>
      </form>
      <div class="preset-row">
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <span style="color:#94a3b8;">Quick Targets:</span>
          <button type="button" class="btn-sec" onclick="quickRun('https://yatradham.org/')">https://yatradham.org/</button>
          <button type="button" class="btn-sec" onclick="quickRun(location.origin + '/demo-target/')">Built-in 502 &amp; Broken-Link Testbed</button>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <span style="color:#94a3b8; font-weight:700;">Audit History:</span>
          <select id="historySelect" style="width:auto; padding:6px 10px; font-size:12px;" onchange="loadAudit(this.value)"></select>
        </div>
      </div>
      <div id="errBox" style="display:none; margin-top:12px; padding:10px; border-radius:8px; background:#450a0a; border:1px solid #ef4444; color:#fecaca; font-size:12.5px;"></div>
    </div>

    <div id="summarySection" style="display:none;">
      <div class="panel score-grid">
        <div style="border-right:1px solid #1e293b; padding-right:16px;">
          <div style="font-size:12px; color:#94a3b8; font-weight:800; text-transform:uppercase;">Overall Website Truth Score</div>
          <div style="display:flex; align-items:baseline; gap:8px; margin:10px 0;">
            <span id="sOverall" class="big-score">0</span><span style="color:#64748b; font-size:20px; font-weight:800;">/ 100</span>
          </div>
          <div id="sStatus" style="font-weight:800; color:#34d399; margin-bottom:10px;"></div>
          <div id="sFormula" style="font-size:11.5px; color:#94a3b8; font-family:monospace; line-height:1.5;"></div>
        </div>
        <div class="stat-cards" id="statGrid"></div>
      </div>

      <div class="filters">
        <select id="sevFilter" style="width:180px;" onchange="renderIssues()">
          <option value="ALL">All Severities</option>
          <option value="Critical">Critical Only</option>
          <option value="High">High Only</option>
          <option value="Medium">Medium Only</option>
          <option value="Low">Low Only</option>
        </select>
        <input id="qFilter" type="text" style="max-width:340px;" placeholder="Filter by URL, rule, or keyword..." oninput="renderIssues()" />
      </div>

      <div id="issuesList"></div>
    </div>
  </div>

  <script>
    let currentBundle = null;

    function esc(s) {
      const d = document.createElement('div');
      d.textContent = s == null ? '' : String(s);
      return d.innerHTML;
    }

    async function loadHistory(selectLatest = true) {
      const res = await fetch('/api/audits');
      const data = await res.json();
      const sel = document.getElementById('historySelect');
      sel.innerHTML = data.audits.map(a => `<option value="${a.id}">#${a.id} · ${esc(a.domain)} · ${a.overall_score}/100 (${a.created_at})</option>`).join('');
      if (selectLatest && data.audits.length > 0) {
        await loadAudit(data.audits[0].id);
      }
    }

    async function loadAudit(id) {
      if (!id) return;
      const res = await fetch('/api/audits/' + id);
      currentBundle = await res.json();
      const a = currentBundle.audit;
      document.getElementById('summarySection').style.display = 'block';
      document.getElementById('sOverall').textContent = a.overall_score;
      document.getElementById('sStatus').textContent = `${a.score_status} · ${a.target_url}`;
      document.getElementById('sFormula').textContent =
        `Tech:${a.technical_score} | OnPage:${a.onpage_score} | Content:${a.content_score} | UX:${a.ux_score} | A11y:${a.accessibility_score} | OffPage:${a.offpage_score} | Sec:${a.security_score}`;

      document.getElementById('exportBar').innerHTML = `
        <a class="btn-sec" href="/api/audits/${a.id}/export.csv">⬇ Download CSV Report</a>
        <a class="btn-sec" href="/api/audits/${a.id}/export.html" target="_blank">🖨️ Printable Full Report</a>
      `;

      const stats = [
        ['Critical Issues', a.critical_count, '#f87171'],
        ['High Issues', a.high_count, '#fb923c'],
        ['Medium Issues', a.medium_count, '#facc15'],
        ['Low Issues', a.low_count, '#38bdf8'],
        ['Pages Crawled', a.pages_crawled, '#34d399'],
        ['Links Checked', a.links_checked, '#e2e8f0'],
        ['Broken Links', a.broken_links_found, a.broken_links_found > 0 ? '#f87171' : '#34d399'],
        ['Avg TTFB Speed', a.avg_response_ms + ' ms', '#a78bfa']
      ];
      document.getElementById('statGrid').innerHTML = stats.map(([k, v, c]) =>
        `<div class="stat"><div class="k">${k}</div><div class="v" style="color:${c}">${v}</div></div>`
      ).join('');

      renderIssues();
    }

    function renderIssues() {
      if (!currentBundle) return;
      const sev = document.getElementById('sevFilter').value;
      const q = document.getElementById('qFilter').value.toLowerCase().trim();
      const list = currentBundle.issues.filter(i => {
        if (sev !== 'ALL' && i.severity !== sev) return false;
        if (q && !(i.title + ' ' + i.affected_url + ' ' + i.rule_code).toLowerCase().includes(q)) return false;
        return true;
      });

      document.getElementById('issuesList').innerHTML = list.map(iss => `
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:start; flex-wrap:wrap; gap:10px;">
            <div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:6px;">
                <span class="sev sev-${esc(iss.severity)}">${esc(iss.severity)}</span>
                <span class="btn-sec" style="padding:2px 8px;">${esc(iss.category)}</span>
                <a class="jump-red" href="/api/issues/${iss.id}/goto" target="_blank">🎯 Open Backend &amp; Highlight Line #L${iss.line_number} ↗</a>
                <a class="jump-green" href="/api/issues/${iss.id}/goto?view=preview" target="_blank">✨ Live After-Repair Preview ↗</a>
              </div>
              <div style="font-size:16px; font-weight:800;">${esc(iss.title)}</div>
              <div style="font-size:12px; color:#94a3b8; margin-top:4px; font-family:monospace;">
                Affected URL: <a href="${esc(iss.affected_url)}" target="_blank" style="color:#34d399;">${esc(iss.affected_url)}</a>
                · Location: ${esc(iss.code_location)}
              </div>
            </div>
          </div>
          <div style="font-size:12.5px; color:#cbd5e1; margin-top:10px;">
            <strong>Evidence:</strong> ${esc(iss.evidence)} · <strong>SEO Impact:</strong> ${esc(iss.seo_impact)}
          </div>
          <div class="code-split">
            <div class="c-bad">
              <div style="font-size:11px; font-weight:800; color:#fca5a5; display:flex; justify-content:space-between;">
                <span>✖ BROKEN CODE (LINE #L${iss.line_number})</span>
                <a href="/api/issues/${iss.id}/goto" target="_blank" style="color:#fda4af;">Go to Error Line ↗</a>
              </div>
              <pre style="color:#fecaca;">${esc(iss.problem_code)}</pre>
            </div>
            <div class="c-good">
              <div style="font-size:11px; font-weight:800; color:#6ee7b7; display:flex; justify-content:space-between;">
                <span>✔ PROPER FIXED CODE</span>
                <button class="btn-sec" style="padding:1px 8px; font-size:11px;" onclick="navigator.clipboard.writeText(this.parentElement.nextElementSibling.innerText);this.innerText='Copied!'">Copy Fix</button>
              </div>
              <pre style="color:#d1fae5;">${esc(iss.fixed_code)}</pre>
            </div>
          </div>
        </div>
      `).join('') || '<div class="panel">No issues match your filter.</div>';
    }

    async function runCrawl(url) {
      const btn = document.getElementById('runBtn');
      const errBox = document.getElementById('errBox');
      errBox.style.display = 'none';
      btn.disabled = true;
      btn.textContent = '⏳ Crawling & Verifying...';
      try {
        const maxPages = Number(document.getElementById('maxPagesInput').value) || 15;
        const res = await fetch('/api/audits', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetUrl: url, maxPages })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Audit failed');
        await loadHistory(false);
        document.getElementById('historySelect').value = data.auditId;
        await loadAudit(data.auditId);
      } catch (e) {
        errBox.textContent = e.message;
        errBox.style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = '🚀 Run Truth Audit';
      }
    }

    function quickRun(u) {
      document.getElementById('urlInput').value = u;
      runCrawl(u);
    }

    document.getElementById('auditForm').addEventListener('submit', (e) => {
      e.preventDefault();
      runCrawl(document.getElementById('urlInput').value);
    });

    loadHistory(true);
  </script>
</body>
</html>"""


# ====================================================================================
# 7. HTTP SERVER + BUILT-IN DEMO TESTBED (/demo-target/)
# ====================================================================================
class TruthSEOHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return  # Keep terminal output clean

    def send_json(self, payload: dict, status: int = 200):
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def send_html(self, html_str: str, status: int = 200):
        raw = html_str.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        p = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if p == "/":
            return self.send_html(DASHBOARD_HTML)

        # Built-in Demo Testbed so user can test offline or online immediately
        if p in ("/demo-target", "/demo-target/"):
            demo_html = """<!DOCTYPE html><html><head><title>Home</title>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Hotel","name":"Demo Stay","streetAddress":"Line 1
Broken Newline"}
</script></head><body>
<h1>Demo Stay</h1>
<h3>Skipped H2 Heading</h3>
<img src="/demo-banner.jpg">
<form><input type="search" id="main-search" name="q" placeholder="Search rooms..."></form>
<a href="/demo-target/checkout-502">Checkout Gateway</a>
<a href="/demo-target/missing-404">Old Pricing Link</a>
</body></html>"""
            return self.send_html(demo_html, 200)
        if p == "/demo-target/checkout-502":
            return self.send_html("<h1>502 Bad Gateway</h1>", 502)
        if p == "/demo-target/missing-404":
            return self.send_html("<h1>404 Not Found</h1>", 404)

        if p == "/api/audits":
            conn = get_db()
            rows = [dict(r) for r in conn.execute("SELECT * FROM audits ORDER BY id DESC LIMIT 40").fetchall()]
            conn.close()
            return self.send_json({"audits": rows})

        m_audit = re.match(r"^/api/audits/(\d+)$", p)
        if m_audit:
            aid = int(m_audit.group(1))
            conn = get_db()
            audit = conn.execute("SELECT * FROM audits WHERE id = ?", (aid,)).fetchone()
            if not audit:
                conn.close()
                return self.send_json({"error": "Audit not found"}, 404)
            pages = [dict(r) for r in conn.execute("SELECT id, url, http_status, response_time_ms, title, word_count, h1_count, schema_types FROM crawled_pages WHERE audit_id = ?", (aid,)).fetchall()]
            issues = [dict(r) for r in conn.execute("SELECT * FROM audit_issues WHERE audit_id = ?", (aid,)).fetchall()]
            conn.close()
            return self.send_json({"audit": dict(audit), "pages": pages, "issues": issues})

        m_goto = re.match(r"^/api/issues/(\d+)/goto$", p)
        if m_goto:
            iid = int(m_goto.group(1))
            conn = get_db()
            iss = conn.execute("SELECT id, line_number FROM audit_issues WHERE id = ?", (iid,)).fetchone()
            conn.close()
            if not iss:
                return self.send_html("Issue not found", 404)
            view_q = f"?view={qs['view'][0]}" if "view" in qs else ""
            self.send_response(302)
            self.send_header("Location", f"/api/issues/{iid}/source{view_q}#L{iss['line_number'] or 1}")
            self.end_headers()
            return

        m_src = re.match(r"^/api/issues/(\d+)/source$", p)
        if m_src:
            iid = int(m_src.group(1))
            conn = get_db()
            iss = conn.execute("SELECT * FROM audit_issues WHERE id = ?", (iid,)).fetchone()
            if not iss:
                conn.close()
                return self.send_html("Issue not found", 404)
            pg = conn.execute("SELECT raw_html FROM crawled_pages WHERE audit_id = ? AND url = ?", (iss["audit_id"], iss["affected_url"])).fetchone()
            conn.close()
            raw_html = pg["raw_html"] if pg and pg["raw_html"] else fetch_url(iss["affected_url"], 10)["body"]
            return self.send_html(render_repair_workbench(dict(iss), raw_html))

        m_csv = re.match(r"^/api/audits/(\d+)/export\.csv$", p)
        if m_csv:
            aid = int(m_csv.group(1))
            conn = get_db()
            issues = [dict(r) for r in conn.execute("SELECT * FROM audit_issues WHERE audit_id = ?", (aid,)).fetchall()]
            conn.close()
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow(["ID", "Severity", "Category", "Rule", "Title", "Affected URL", "Line #", "Backend Redirect Link", "Problem Code", "Fixed Code"])
            for i in issues:
                writer.writerow([i["id"], i["severity"], i["category"], i["rule_code"], i["title"], i["affected_url"], i["line_number"], f"/api/issues/{i['id']}/goto", i["problem_code"], i["fixed_code"]])
            raw = buf.getvalue().encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/csv; charset=utf-8")
            self.send_header("Content-Disposition", f'attachment; filename="TruthSEO-Audit-{aid}.csv"')
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return

        m_html = re.match(r"^/api/audits/(\d+)/export\.html$", p)
        if m_html:
            aid = int(m_html.group(1))
            conn = get_db()
            audit = dict(conn.execute("SELECT * FROM audits WHERE id = ?", (aid,)).fetchone())
            issues = [dict(r) for r in conn.execute("SELECT * FROM audit_issues WHERE audit_id = ?", (aid,)).fetchall()]
            conn.close()
            cards = "".join(
                f"<div style='border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin-bottom:12px;'>"
                f"<strong>[{html.escape(i['severity'])}] {html.escape(i['title'])}</strong><br>"
                f"<small>URL: {html.escape(i['affected_url'])} · Line #{i['line_number']}</small>"
                f"<pre style='background:#fef2f2;padding:8px;'>- {html.escape(i['problem_code'])}</pre>"
                f"<pre style='background:#ecfdf5;padding:8px;'>+ {html.escape(i['fixed_code'])}</pre></div>"
                for i in issues
            )
            return self.send_html(f"<html><body style='font-family:sans-serif;max-width:960px;margin:24px auto;'><h1>TruthSEO Report — {html.escape(audit['target_url'])} ({audit['overall_score']}/100)</h1>{cards}</body></html>")

        return self.send_html("Not Found", 404)

    def do_POST(self):
        if self.path == "/api/audits":
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            target = str(body.get("targetUrl", "")).strip()
            max_p = min(max(int(body.get("maxPages", 15)), 1), 40)
            try:
                aid = execute_audit(target, max_p)
                return self.send_json({"auditId": aid})
            except Exception as exc:
                return self.send_json({"error": str(exc)}, 400)
        return self.send_json({"error": "Unknown endpoint"}, 404)


def find_free_port(start_port: int) -> int:
    port = start_port
    while True:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                return port
            port += 1


def main():
    parser = argparse.ArgumentParser(description="Run Standalone Pure-Python TruthSEO Server locally.")
    parser.add_argument("--port", type=int, default=4000, help="Port to run on (default: 4000)")
    parser.add_argument("--no-browser", action="store_true", help="Do not auto-open browser")
    args = parser.parse_args()

    init_db()
    port = find_free_port(args.port)
    url = f"http://localhost:{port}"

    # Seed an initial instant demo audit on first run so the dashboard opens populated immediately!
    conn = get_db()
    cnt = conn.execute("SELECT COUNT(*) FROM audits").fetchone()[0]
    conn.close()

    server = ThreadingHTTPServer(("0.0.0.0", port), TruthSEOHandler)

    print("\n" + "=" * 70)
    print("  TruthSEO Standalone Python Edition — RUNNING LOCALLY!")
    print(f"  Dashboard URL : {url}")
    print(f"  Database Path : {DB_PATH}")
    print("  Zero Node.js / Zero pip installs required — Press Ctrl+C to stop.")
    print("=" * 70 + "\n")

    if cnt == 0:
        def seed_initial():
            time.sleep(0.4)
            try:
                execute_audit(f"http://127.0.0.1:{port}/demo-target/", 5)
            except Exception:
                pass
        threading.Thread(target=seed_initial, daemon=True).start()

    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[✓] Stopping TruthSEO server cleanly...")
        server.server_close()


if __name__ == "__main__":
    main()
