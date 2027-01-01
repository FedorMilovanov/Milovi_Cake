#!/usr/bin/env python3
"""
╔══════════════════════════════════════════════════════════════════════════╗
║  MILOVI CAKE — Professional Audit System v1.0 (May 2026)              ║
║                                                                        ║
║  Zero-dependency Python 3.9+ audit for vanilla HTML/CSS/JS sites.     ║
║  Runs 19 checks covering SEO, PWA, structure, versions, a11y, etc.   ║
║                                                                        ║
║  Usage:  python3 scripts/audit.py                                      ║
║  CI:     Exit code 1 if any ERROR found, 0 otherwise                  ║
╚══════════════════════════════════════════════════════════════════════════╝
"""
from __future__ import annotations

import csv
import gzip
import json
import os
import re
import sys
import html.parser
import time
import xml.etree.ElementTree as ET
from pathlib import Path

if __package__:
    from .source_scope import LAB_ROOT, is_lab_source
else:
    from source_scope import LAB_ROOT, is_lab_source
from urllib.parse import urlparse, unquote
from urllib.robotparser import RobotFileParser
from datetime import datetime, timezone
from collections import Counter

from faq_contract import compare_faq
from audit_link_paths import internal_link_path

# ─── Configuration ────────────────────────────────────────────────────────

ROOT = Path(__file__).resolve().parents[1]
SITE_URL = "https://milovicake.ru"
REPORT_DIR = ROOT / "audit"

# Allowed CSS files (AGENTS.md §2 + AI_DO_NOT_TOUCH §9)
ALLOWED_CSS = {
    "css/style.css",
    "css/fonts.css",   # self-hosted Cormorant Garamond + Jost (was fonts.googleapis.com)
    "css/fonts-italic.css",  # курсив Cormorant — грузится после первой отрисовки
    "css/mc-2026.css",
    "css/premium-overrides.css",
    "css/v20-dark-and-fixes.css",
    "css/v20-fixes.css",
    "css/final-fixes.css",
    "css/gallery/gallery-2026.css",
    # /korporativnye-torty/ — route-scoped landing styles (precedent: css/gallery/).
    # Not shared with other routes: style.css is 212 KB and every page loads it.
    "korporativnye-torty/corporate.css",
}

# Allowed JS files (AI_DO_NOT_TOUCH §9: 6 files)
ALLOWED_JS = {
    "js/main.js",
    "js/nav.js",
    "js/mc-2026.js",
    "js/consent-analytics.js",
    "js/v20-faq-fix.js",
    "js/gallery/main.js",
    "js/gallery/data.js",
    # /korporativnye-torty/ — route-scoped controller (precedent: js/gallery/main.js).
    "korporativnye-torty/corporate.js",
}

# Size budgets (bytes)
# Raw CSS/JS in this project intentionally includes readable fallback/override layers.
# For a GitHub Pages static site, the deploy-relevant budget is compressed transfer size.
MAX_CSS_TOTAL = 300_000          # legacy raw reference, reported as info only
MAX_JS_TOTAL = 200_000           # legacy raw reference, reported as info only
MAX_SINGLE_CSS = 120_000         # legacy raw reference, reported as info only
MAX_SINGLE_JS = 200_000          # legacy raw reference, reported as info only
MAX_CSS_GZIP = 100_000
MAX_JS_GZIP = 80_000
MAX_TOTAL_GZIP = 180_000
MAX_HTML = 200_000

# SEO limits
MIN_DESC_LEN = 50
MAX_DESC_LEN = 160

# Dev/tooling directories are not part of the deployed GitHub Pages site.
# Keep runtime structure strict while allowing local Playwright/node tooling.
EXCLUDED_AUDIT_DIRS = {
    "node_modules",
    ".git",
    ".cache",
    ".pytest_cache",
    ".perf-lab",        # local perf/QA lab (gitignored, never deployed)
    "playwright-report",
    "test-results",
    "_site",           # generated Pages artifact; audited separately
    "_mockups",         # dev-only prototypes (not deployed, not indexable)
    "_review_screens",  # dev-only reference screenshots
}
DEV_TOOLING_JS = {
    "playwright.config.js",
    "tests/landing-smoke.spec.js",
    "tests/theme-smoke.spec.js",
    "tests/protected-interactions.spec.js",
    "tests/overlap-smoke.spec.js",
    "tests/layout-matrix.spec.js",
    "tests/bento-critical.spec.js",
    "tests/cart-accessibility.spec.js",
    "tests/lead-handoff.spec.js",
    "tests/corporate-enquiry.spec.js",
    "tests/analytics-origin.spec.js",
    "tests/lcp-consent.spec.js",
    "tests/video-posters.spec.js",
    "tests/contrast-regressions.spec.js",
    "tests/image-intrinsics.spec.js",
    "tests/fastinit-layout-skip.spec.js",
    "tests/cart-pricing.spec.js",
    "tests/back-to-top.spec.js",
    "tests/calc-result-layout.spec.js",
    "tests/a11y-catalog-nojs.spec.js",
    "tests/fillings-composition.spec.js",
    "tests/cart-biscuit-key.spec.js",
    "tests/tablet-header.spec.js",
    "tests/mobile-menu.spec.js",
    "tests/mobile-shell.spec.js",
    "tests/image-budget.spec.js",
    "tests/service-worker.spec.js",
    "tests/diagnostics/sw-https.spec.js",
    "tests/diagnostics/webkit-sw-diagnostics.spec.js",
    "scripts/lighthouse_tbt_window.js",
}

# Current !important debt is intentionally budgeted instead of blindly removed:
# many declarations protect fragile premium UI states. The audit fails only if
# future changes increase the baseline without an explicit budget update.
IMPORTANT_BUDGET = {
    "css/premium-overrides.css": 639,
    "css/v20-dark-and-fixes.css": 600,
    "css/mc-2026.css": 191,
    "css/style.css": 124,
    "css/final-fixes.css": 317,  # +11: mobile editorial hero (paper plate, photo fade, flat CTA, headline size/colour/leading)
    # +9 (2026-12-10): desktop cream hero — цвет подзаголовка, плашка «сертификаты»
    # и тумблер темы обязаны перебивать legacy !important из premium-overrides;
    # фон тёмной темы сделан через ::before, чтобы не добавлять ещё пять.
    "css/gallery/gallery-2026.css": 27,  # dark-theme active-chip override baseline
    "css/v20-fixes.css": 272,
}

LEAN_LANDING_PAGES = {
    "zakazat-tort-spb/index.html",
    "tort-s-dostavkoy/index.html",
    "tort-na-den-rozhdeniya/index.html",
    "bento-torty/index.html",
    "detskie-torty/index.html",
    "svadebnye-torty/index.html",
    "o-konditere/index.html",
    "dostavka-i-oplata/index.html",
    "otzyvy/index.html",
}


def relpath(p: Path) -> str:
    return str(p.relative_to(ROOT)).replace(os.sep, "/")


def is_excluded_path(p: Path) -> bool:
    try:
        rel_parts = p.relative_to(ROOT).parts
    except ValueError:
        rel_parts = p.parts
    return is_lab_source(Path(*rel_parts)) or any(part in EXCLUDED_AUDIT_DIRS for part in rel_parts)


# ─── Minimal HTML Parser ──────────────────────────────────────────────────

class TagCollector(html.parser.HTMLParser):
    """Extracts structured data from HTML — zero external deps."""
    def __init__(self):
        super().__init__()
        self.tags = []
        self.ids = []
        self.links = []
        self.stylesheets = []
        self.scripts = []
        self.images = []
        self.h1s = []
        self.metas = {}
        self.og_tags = {}
        self._in_json_ld = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        line = self.getpos()[0]
        self.tags.append((tag, a, line))

        if tag == "link":
            rel_val = a.get("rel", "")
            if rel_val == "stylesheet" or (isinstance(rel_val, str) and "stylesheet" in rel_val):
                self.stylesheets.append(a.get("href", ""))
            if rel_val == "canonical" or (isinstance(rel_val, str) and "canonical" in rel_val):
                self.links.append(("canonical", a.get("href", "")))
        elif tag == "a":
            self.links.append(("a", a.get("href", "")))
        elif tag == "script":
            src = a.get("src", "")
            if src:
                self.scripts.append(src)
            t = a.get("type", "")
            if t == "application/ld+json":
                self._in_json_ld = True
        elif tag == "img":
            self.images.append({
                "src": a.get("src", ""),
                "alt": a.get("alt"),
                "line": line,
            })
        elif tag == "h1":
            self.h1s.append({"line": line})
        elif tag == "meta":
            name = a.get("name", "").lower()
            prop = a.get("property", "").lower()
            content = a.get("content", "")
            charset = a.get("charset", "").lower()
            if charset:
                self.metas["charset"] = charset
            http_equiv = a.get("http-equiv", "").lower()
            if http_equiv == "content-type":
                self.metas["content-type"] = content
            if name:
                self.metas[name] = content
            if prop.startswith("og:"):
                self.og_tags[prop] = content

        if "id" in a:
            self.ids.append((a["id"], line))

    def handle_data(self, data):
        pass

    def handle_comment(self, data):
        pass

    def error(self, message):
        pass


def parse_html(path: Path) -> TagCollector:
    text = path.read_text(encoding="utf-8", errors="replace")
    p = TagCollector()
    try:
        p.feed(text)
    except Exception:
        pass
    return p


def extract_json_ld(text: str) -> list[str]:
    """Return raw JSON-LD script payloads from an HTML document."""
    return re.findall(
        r"<script[^>]+type=[\"']application/ld\+json[\"'][^>]*>\s*(.*?)\s*</script>",
        text,
        flags=re.I | re.S,
    )


def iter_schema_nodes(data):
    """Yield schema objects recursively, including Products nested in ItemLists."""
    if isinstance(data, dict):
        yield data
        for value in data.values():
            yield from iter_schema_nodes(value)
    elif isinstance(data, list):
        for value in data:
            yield from iter_schema_nodes(value)


# ─── Reporting ────────────────────────────────────────────────────────────

class AuditReport:
    def __init__(self):
        self.errors: list[str] = []
        self.warnings: list[str] = []
        self.passed: list[str] = []
        self.info: list[str] = []
        self.section_times: dict[str, float] = {}

    def err(self, msg: str):
        self.errors.append(msg)

    def warn(self, msg: str):
        self.warnings.append(msg)

    def ok(self, msg: str):
        self.passed.append(msg)

    def note(self, msg: str):
        self.info.append(msg)

    def section(self, name: str):
        class _Ctx:
            def __init__(self, report, n):
                self.report = report
                self.name = n
                self.t = 0.0
            def __enter__(self):
                self.t = time.monotonic()
                return self.report
            def __exit__(self, *a):
                self.report.section_times[self.name] = time.monotonic() - self.t
        return _Ctx(self, name)


R = AuditReport()

# ─── HTML Pages Discovery ────────────────────────────────────────────────

html_pages = []
for p in ROOT.rglob("*.html"):
    if is_excluded_path(p):
        continue
    rel = relpath(p)
    if rel == "prigorody/_template.html":
        continue
    html_pages.append((rel, p))

R.note(f"Discovered {len(html_pages)} HTML pages to audit")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 1: File Structure Guard
# ═══════════════════════════════════════════════════════════════════════════

with R.section("1. File Structure Guard"):
    # CSS files
    actual_css = set()
    for p in ROOT.rglob("*.css"):
        if is_excluded_path(p):
            continue
        rel = relpath(p)
        actual_css.add(rel)

    forbidden_css = actual_css - ALLOWED_CSS
    missing_css = ALLOWED_CSS - actual_css

    if forbidden_css:
        R.err(f"Forbidden CSS files ({len(forbidden_css)}): {sorted(forbidden_css)}")
    if missing_css:
        R.err(f"Missing required CSS files ({len(missing_css)}): {sorted(missing_css)}")
    if not forbidden_css and not missing_css:
        R.ok(f"CSS structure: exactly {len(ALLOWED_CSS)} files as specified in AGENTS.md")

    # JS files
    actual_js = set()
    for p in ROOT.rglob("*.js"):
        if is_excluded_path(p):
            continue
        if p.name == "sw.js":
            continue
        rel = relpath(p)
        actual_js.add(rel)

    forbidden_js = actual_js - ALLOWED_JS - DEV_TOOLING_JS
    missing_js = ALLOWED_JS - actual_js

    if forbidden_js:
        R.err(f"Forbidden JS files ({len(forbidden_js)}): {sorted(forbidden_js)}")
    if missing_js:
        R.err(f"Missing required JS files ({len(missing_js)}): {sorted(missing_js)}")
    if not forbidden_js and not missing_js:
        R.ok(f"JS structure: exactly {len(ALLOWED_JS)} files as specified in AGENTS.md")

    # Lean landing pages intentionally load only shared style.css plus the
    # font-face stylesheet. fonts.css contains nothing but @font-face rules with
    # unicode-range, so it costs ~4 KB and never blocks rendering; the trim this
    # guard protects is about component CSS, not font declarations.
    LEAN_ALLOWED_CSS = ["/css/fonts.css", "/css/style.css"]
    landing_css_issues = []
    for rel in sorted(LEAN_LANDING_PAGES):
        path = ROOT / rel
        if not path.exists():
            landing_css_issues.append(f"{rel}: missing page")
            continue
        parsed = parse_html(path)
        local_styles = sorted(
            href.split("?")[0]
            for href in parsed.stylesheets
            if href.startswith("/css/") or href.startswith("css/") or href.startswith("../css/")
        )
        if local_styles != LEAN_ALLOWED_CSS:
            landing_css_issues.append(
                f"{rel}: expected {LEAN_ALLOWED_CSS}, got {local_styles}")
    if landing_css_issues:
        for issue in landing_css_issues:
            R.err(f"Lean landing CSS: {issue}")
    else:
        R.ok(f"Lean landing CSS payload: {len(LEAN_LANDING_PAGES)} pages use only style.css + fonts.css")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 2: File Size Budget
# ═══════════════════════════════════════════════════════════════════════════

with R.section("2. File Size Budget"):
    css_total = 0
    js_total = 0

    large_raw_css = []
    large_raw_js = []

    for rel in sorted(ALLOWED_CSS):
        p = ROOT / rel
        if p.exists():
            sz = p.stat().st_size
            css_total += sz
            if sz > MAX_SINGLE_CSS:
                large_raw_css.append((rel, sz))

    for rel in sorted(ALLOWED_JS):
        p = ROOT / rel
        if p.exists():
            sz = p.stat().st_size
            js_total += sz
            if sz > MAX_SINGLE_JS:
                large_raw_js.append((rel, sz))

    # Legacy size proxy: one gzip stream for ALL allowlisted files.
    # This is NOT HTTP transfer: pages request separate resources.
    css_bytes = b"".join(
        (ROOT / rel).read_bytes() for rel in sorted(ALLOWED_CSS) if (ROOT / rel).exists()
    )
    js_bytes = b"".join(
        (ROOT / rel).read_bytes() for rel in sorted(ALLOWED_JS) if (ROOT / rel).exists()
    )
    gz_css = len(gzip.compress(css_bytes)) if css_bytes else 0
    gz_js = len(gzip.compress(js_bytes)) if js_bytes else 0
    gz_total = gz_css + gz_js
    # Better size estimate: each delivered HTTP resource is compressed separately.
    # This still includes files not requested by a given route and excludes headers/cache.
    gz_css_individual = sum(
        len(gzip.compress((ROOT / rel).read_bytes()))
        for rel in sorted(ALLOWED_CSS) if (ROOT / rel).exists()
    )
    gz_js_individual = sum(
        len(gzip.compress((ROOT / rel).read_bytes()))
        for rel in sorted(ALLOWED_JS) if (ROOT / rel).exists()
    )

    if gz_css > MAX_CSS_GZIP:
        R.warn(f"Gzip CSS exceeds budget: {gz_css:,} bytes (budget {MAX_CSS_GZIP:,})")
    else:
        R.ok(f"Gzip CSS size: {gz_css:,} bytes (within {MAX_CSS_GZIP:,} budget)")

    if gz_js > MAX_JS_GZIP:
        R.warn(f"Gzip JS exceeds budget: {gz_js:,} bytes (budget {MAX_JS_GZIP:,})")
    else:
        R.ok(f"Gzip JS size: {gz_js:,} bytes (within {MAX_JS_GZIP:,} budget)")

    if gz_total > MAX_TOTAL_GZIP:
        R.warn(f"Total gzip CSS+JS exceeds budget: {gz_total:,} bytes (budget {MAX_TOTAL_GZIP:,})")
    else:
        R.ok(f"Total gzip CSS+JS: {gz_total:,} bytes (within {MAX_TOTAL_GZIP:,} budget)")

    if large_raw_css:
        R.note("Raw CSS reference: " + ", ".join(f"{rel} {sz:,} bytes" for rel, sz in large_raw_css))
    if large_raw_js:
        R.note("Raw JS reference: " + ", ".join(f"{rel} {sz:,} bytes" for rel, sz in large_raw_js))
    R.note(f"Raw CSS/JS totals: CSS {css_total:,} bytes | JS {js_total:,} bytes")
    R.note(f"Legacy concatenated gzip proxy: CSS {gz_css:,} B | JS {gz_js:,} B | total {gz_total:,} B")
    R.note(
        f"Independent gzip estimate (all allowed files): CSS {gz_css_individual:,} B"
        f" | JS {gz_js_individual:,} B | total {gz_css_individual + gz_js_individual:,} B"
    )
    R.note("Actual per-route HTTP transfer and execution: use Lighthouse LHR resource and main-thread metrics")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 3: Version Sync (sw.js ↔ HTML ?v= cache-bust)
# ═══════════════════════════════════════════════════════════════════════════

with R.section("3. Version Sync (sw.js ↔ HTML)"):
    sw_path = ROOT / "sw.js"
    if sw_path.exists():
        sw_text = sw_path.read_text(encoding="utf-8", errors="replace")

        # Extract CACHE_NAME
        cache_match = re.search(r"const\s+CACHE_NAME\s*=\s*'([^']+)'", sw_text)
        if cache_match:
            cache_name = cache_match.group(1)
            R.ok(f"SW CACHE_NAME: {cache_name}")
            date_match = re.search(r"(\d{4}\.\d{2}\.\d{2})", cache_name)
            if date_match:
                R.note(f"SW version date: {date_match.group(1)}")
        else:
            R.err("Cannot find CACHE_NAME in sw.js")
            cache_name = ""

        # Extract PRECACHE URLs
        precache_match = re.search(r"const\s+PRECACHE\s*=\s*\[([^\]]+)\]", sw_text, re.DOTALL)
        precache_urls = []
        if precache_match:
            for m in re.finditer(r"'([^']+)'", precache_match.group(1)):
                precache_urls.append(m.group(1))
            R.ok(f"PWA precache: {len(precache_urls)} URLs")
        else:
            R.err("Cannot find PRECACHE array in sw.js")

        # Check precache URLs exist on disk
        for url in precache_urls:
            clean = unquote(url.split("?")[0].split("#")[0]).lstrip("/")
            if not clean or clean == "/":
                continue
            target = ROOT / clean
            if not target.exists() and not (target / "index.html").exists():
                R.err(f"PWA precache missing file: {url} → {clean}")

        # Collect ?v= versions from sw.js
        sw_versions = set()
        for url in precache_urls:
            v_match = re.search(r"\?v=([^'\"&]+)", url)
            if v_match:
                sw_versions.add(v_match.group(1))

        # Cross-check HTML files
        version_mismatches = []
        for rel, path in html_pages:
            html_text = path.read_text(encoding="utf-8", errors="replace")
            for asset_rel in list(ALLOWED_CSS) + list(ALLOWED_JS):
                pattern = re.escape(asset_rel) + r"\?v=([^'\"&\s]+)"
                for m in re.finditer(pattern, html_text):
                    html_ver = m.group(1)
                    if html_ver not in sw_versions:
                        version_mismatches.append(
                            f"{rel}: {asset_rel}?v={html_ver} NOT in sw.js"
                        )

        if version_mismatches:
            for mm in version_mismatches[:25]:
                R.err(f"Version mismatch: {mm}")
            if len(version_mismatches) > 25:
                R.err(f"... and {len(version_mismatches) - 25} more")
        else:
            R.ok("?v= cache-bust synchronized across all HTML ↔ sw.js")

        # ESM relative imports are a separate browser cache path: an HTML script
        # may be versioned while its imported module is not. This previously hit
        # js/gallery/data.js, so make it a permanent guardrail.
        esm_import_issues = []
        expected_versions = set(sw_versions)
        import_re = re.compile(
            r"\bimport\s+(?:[^;'\"]*?\s+from\s+)?['\"]([^'\"]+\.js(?:\?v=([^'\"]+))?)['\"]"
        )
        for asset_rel in sorted(ALLOWED_JS):
            js_path = ROOT / asset_rel
            if not js_path.exists():
                continue
            js_text = js_path.read_text(encoding="utf-8", errors="replace")
            for m in import_re.finditer(js_text):
                spec = m.group(1)
                import_ver = m.group(2)
                if not spec.startswith("."):
                    continue
                target_rel = spec.split("?", 1)[0]
                target_path = (js_path.parent / target_rel).resolve()
                try:
                    target_path.relative_to(ROOT)
                except ValueError:
                    continue
                if not target_path.exists():
                    continue
                if not import_ver:
                    esm_import_issues.append(f"{asset_rel}: relative import lacks ?v=: {spec}")
                elif expected_versions and import_ver not in expected_versions:
                    esm_import_issues.append(
                        f"{asset_rel}: import version {import_ver} not in sw.js: {spec}"
                    )

        if esm_import_issues:
            for issue in esm_import_issues[:25]:
                R.err(f"ESM cache-bust: {issue}")
            if len(esm_import_issues) > 25:
                R.err(f"... and {len(esm_import_issues) - 25} more ESM import issues")
        else:
            R.ok("ESM relative imports are cache-busted")
    else:
        R.err("sw.js not found in project root")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 4: SEO Validation
# ═══════════════════════════════════════════════════════════════════════════

with R.section("4. SEO Validation"):
    seo_issues = []

    # Skip technical files: 404, search-engine verification files
    SEO_SKIP_PREFIXES = ("404.html", "google", "yandex")
    for rel, path in html_pages:
        if any(rel.startswith(p) for p in SEO_SKIP_PREFIXES):
            continue

        parsed = parse_html(path)

        # Meta description
        desc = parsed.metas.get("description", "")
        if not desc:
            seo_issues.append(f"{rel}: missing <meta name='description'>")
        elif len(desc) < MIN_DESC_LEN:
            seo_issues.append(f"{rel}: description too short ({len(desc)} chars, min {MIN_DESC_LEN})")
        elif len(desc) > MAX_DESC_LEN:
            seo_issues.append(f"{rel}: description too long ({len(desc)} chars, max {MAX_DESC_LEN})")

        # Canonical
        canonicals = [h for k, h in parsed.links if k == "canonical"]
        if not canonicals and "noindex" not in parsed.metas.get("robots", "").lower():
            seo_issues.append(f"{rel}: missing <link rel='canonical'>")

        # Open Graph & Twitter Cards on indexable pages
        if "noindex" not in parsed.metas.get("robots", "").lower():
            if not parsed.og_tags:
                seo_issues.append(f"{rel}: no Open Graph tags")
            for og_key in ("og:title", "og:description", "og:image", "og:url", "og:type", "og:locale", "og:site_name"):
                if og_key not in parsed.og_tags:
                    seo_issues.append(f"{rel}: missing <meta property='{og_key}'>")
            if canonicals and parsed.og_tags.get("og:url") and canonicals[0] != parsed.og_tags.get("og:url"):
                seo_issues.append(f"{rel}: canonical ({canonicals[0]}) != og:url ({parsed.og_tags.get('og:url')})")
            for tw_key in ("twitter:card", "twitter:title", "twitter:description", "twitter:image"):
                if tw_key not in parsed.metas:
                    seo_issues.append(f"{rel}: missing <meta name='{tw_key}'>")

        # H1
        if not parsed.h1s:
            seo_issues.append(f"{rel}: missing <h1>")
        elif len(parsed.h1s) > 1:
            seo_issues.append(f"{rel}: multiple <h1> tags ({len(parsed.h1s)})")

        # lang attribute
        has_lang = any(t == "html" and "lang" in a for t, a, _ in parsed.tags)
        if not has_lang:
            seo_issues.append(f"{rel}: missing lang on <html>")

        # Viewport
        if "viewport" not in parsed.metas:
            seo_issues.append(f"{rel}: missing viewport meta")

        # Guard against meta-SEO prompt leaks and flavor tautology
        page_raw = path.read_text(encoding="utf-8", errors="replace")
        for leak in (
            "Страница усиливает",
            "Главная коммерческая точка входа",
            "Страница закрывает",
            "Контент помогает закрыть",
            "«Шоколадная карамель с арахисом» с арахисом",
        ):
            if leak in page_raw:
                seo_issues.append(f"{rel}: forbidden meta-SEO leak or tautology '{leak}'")

    # Explicit AI-bot groups are not required: verify effective access instead.
    llms_path = ROOT / "llms.txt"
    robots_path = ROOT / "robots.txt"
    if not llms_path.exists():
        seo_issues.append("llms.txt missing at root")
    else:
        llms_text = llms_path.read_text(encoding="utf-8", errors="replace")
        for required_llms in ("196158", "Исполнитель:", "french.milovicake.ru", "не являются коммерческим меню"):
            if required_llms not in llms_text:
                seo_issues.append(f"llms.txt missing required fact: {required_llms}")
    if not robots_path.exists():
        seo_issues.append("robots.txt missing at root")
    else:
        robot_rules = RobotFileParser()
        robot_rules.parse(robots_path.read_text(encoding="utf-8").splitlines())
        # The disallows precede Allow: / in robots.txt for robotparser's
        # first-match implementation; robots-compliant crawlers use specificity.
        for bot in ("Googlebot", "Yandex", "YandexAdditional", "OAI-SearchBot", "PerplexityBot"):
            for public_path in ("/", "/svadebnye-torty/", "/call/"):
                if not robot_rules.can_fetch(bot, public_path):
                    seo_issues.append(f"robots.txt blocks {bot} from public path {public_path}")
            for internal_path in ("/scripts/audit.py", "/audit/report.md", "/prigorody/_template.html"):
                if robot_rules.can_fetch(bot, internal_path):
                    seo_issues.append(f"robots.txt allows {bot} to crawl internal path {internal_path}")

    for issue in seo_issues:
        R.err(f"SEO: {issue}")

    if not seo_issues:
        R.ok(f"SEO & GEO validation passed for {len(html_pages)} pages + llms.txt + robots.txt")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 4b: Structured Data JSON-LD Integrity
# ═══════════════════════════════════════════════════════════════════════════

with R.section("4b. Structured Data JSON-LD Integrity"):
    schema_issues = []
    schema_pages = 0
    faq_pages = 0

    for rel, path in html_pages:
        if any(rel.startswith(p) for p in ("404.html", "google", "yandex")):
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        parsed = parse_html(path)
        robots_meta = parsed.metas.get("robots", "").lower()
        if "noindex" in robots_meta:
            continue

        blocks = extract_json_ld(text)
        if not blocks:
            schema_issues.append(f"{rel}: missing JSON-LD on indexable page")
            continue

        schema_pages += 1
        page_ids = []
        page_types = []
        faq_nodes = []

        for idx, block in enumerate(blocks, start=1):
            try:
                data = json.loads(block)
            except json.JSONDecodeError as exc:
                schema_issues.append(f"{rel}: invalid JSON-LD block {idx}: {exc.msg}")
                continue
            for node in iter_schema_nodes(data):
                node_type = node.get("@type")
                types_list = []
                if node_type:
                    if isinstance(node_type, list):
                        types_list = [str(t) for t in node_type]
                    else:
                        types_list = [str(node_type)]
                    page_types.extend(types_list)
                node_id = node.get("@id")
                if node_id and len(node.keys()) > 1:
                    page_ids.append(str(node_id))

                # LocalBusiness NAP & geo accuracy guard
                if "LocalBusiness" in types_list or "Bakery" in types_list:
                    addr = node.get("address")
                    if isinstance(addr, dict):
                        postal = addr.get("postalCode")
                        if postal and postal != "196158":
                            schema_issues.append(f"{rel}: LocalBusiness postalCode={postal}, expected 196158")
                    geo = node.get("geo")
                    if isinstance(geo, dict):
                        lat = geo.get("latitude")
                        lon = geo.get("longitude")
                        if lat != 59.83494 or lon != 30.350265:
                            schema_issues.append(f"{rel}: LocalBusiness geo=({lat}, {lon}), expected (59.83494, 30.350265)")
                    if not node.get("image"):
                        schema_issues.append(f"{rel}: LocalBusiness missing 'image'")
                    if not node.get("hasMap"):
                        schema_issues.append(f"{rel}: LocalBusiness missing 'hasMap'")
                    if node.get("@id") != f"{SITE_URL}/#business":
                        schema_issues.append(f"{rel}: LocalBusiness does not use the site's canonical business @id")
                    if isinstance(node.get("parentOrganization"), dict) and node["parentOrganization"].get("@id") == node.get("@id"):
                        schema_issues.append(f"{rel}: LocalBusiness cannot be its own parentOrganization")
                    if not node.get("sameAs"):
                        schema_issues.append(f"{rel}: LocalBusiness missing 'sameAs'")
                    if not node.get("priceRange"):
                        schema_issues.append(f"{rel}: LocalBusiness missing 'priceRange'")

                # Product schema completeness guard
                if "Product" in types_list:
                    prod_name = node.get("name", "unnamed")
                    for req_field in ("brand", "image", "description"):
                        if not node.get(req_field):
                            schema_issues.append(f"{rel}: Product '{prod_name}' missing '{req_field}'")
                    offers = node.get("offers")
                    if isinstance(offers, dict) and offers.get("priceValidUntil"):
                        try:
                            datetime.fromisoformat(str(offers["priceValidUntil"]))
                        except ValueError:
                            schema_issues.append(f"{rel}: Product '{prod_name}' has invalid priceValidUntil")

                if "FAQPage" in types_list:
                    faq_nodes.append(node)

        if faq_nodes:
            faq_pages += 1
        for issue in compare_faq(text, faq_nodes):
            schema_issues.append(f"{rel}: {issue}")

        duplicate_ids = sorted({sid for sid in page_ids if page_ids.count(sid) > 1})
        if duplicate_ids:
            schema_issues.append(f"{rel}: duplicate JSON-LD @id within page: {duplicate_ids[:5]}")

        # The homepage has no breadcrumb navigation; do not invent a hierarchy
        # between sibling sections such as catalog and calculator.
        if rel != "index.html" and "BreadcrumbList" not in page_types:
            schema_issues.append(f"{rel}: missing BreadcrumbList schema")
        if not any(pt in page_types for pt in ("WebPage", "CollectionPage", "AboutPage", "ProfilePage")):
            schema_issues.append(f"{rel}: missing page-level schema (WebPage/CollectionPage/AboutPage/ProfilePage)")

        if rel == "index.html":
            # Bakery/LocalBusiness are Organization subtypes. Requiring a second
            # Organization node would falsely imply a separate parent business.
            required = {"Person", "LocalBusiness", "Bakery", "WebSite", "WebPage", "ItemList", "FAQPage"}
            missing = sorted(required - set(page_types))
            if missing:
                schema_issues.append(f"index.html: homepage schema missing required types: {missing}")
            if len(blocks) != 1:
                schema_issues.append(f"index.html: homepage should use one consolidated JSON-LD @graph, found {len(blocks)} blocks")

    if schema_issues:
        for issue in schema_issues:
            R.err(f"Schema: {issue}")
    else:
        R.ok(f"JSON-LD validation passed for {schema_pages} indexable pages; FAQ question/answer parity checked on {faq_pages} pages")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 5: Accessibility (a11y) Basics
# ═══════════════════════════════════════════════════════════════════════════

with R.section("5. Accessibility (a11y)"):
    a11y_issues = []

    for rel, path in html_pages:
        parsed = parse_html(path)

        # Images without alt attribute
        for img in parsed.images:
            if img["alt"] is None:
                src = img["src"][:60]
                a11y_issues.append(f"{rel}:{img['line']} <img> missing alt (src={src})")

        # Buttons without accessible text
        html_text = path.read_text(encoding="utf-8", errors="replace")
        for m in re.finditer(r"<button([^>]*)>(.*?)</button>", html_text, re.DOTALL | re.IGNORECASE):
            attrs_str = m.group(1)
            content = m.group(2).strip()
            has_aria = "aria-label" in attrs_str.lower()
            has_title = "title=" in attrs_str.lower()
            has_img_alt = bool(re.search(r"<img[^>]+alt=['\"][^'\"]+['\"]", content, re.IGNORECASE))
            has_svg_title = bool(re.search(r"<title>", content, re.IGNORECASE))
            text_only = re.sub(r"<[^>]+>", "", content).strip()

            if not any([text_only, has_aria, has_title, has_img_alt, has_svg_title]):
                snippet = m.group(0)[:80]
                a11y_issues.append(f"{rel}: button without text: {snippet}...")

    for issue in a11y_issues[:30]:
        R.warn(f"a11y: {issue}")
    if len(a11y_issues) > 30:
        R.warn(f"a11y: ... and {len(a11y_issues) - 30} more")

    if not a11y_issues:
        R.ok(f"a11y checks passed for {len(html_pages)} pages")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 6: Duplicate IDs per Page
# ═══════════════════════════════════════════════════════════════════════════

with R.section("6. Duplicate IDs"):
    dup_count = 0
    for rel, path in html_pages:
        parsed = parse_html(path)
        id_counts = Counter(id_val for id_val, _ in parsed.ids)
        for id_val, count in id_counts.items():
            if count > 1:
                R.err(f"Duplicate ID: #{id_val} ×{count} in {rel}")
                dup_count += 1
    if dup_count == 0:
        R.ok("No duplicate IDs across all pages")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 7: Internal Link Integrity
# ═══════════════════════════════════════════════════════════════════════════

with R.section("7. Internal Link Integrity"):
    broken_links = []
    checked_hrefs = set()

    for rel, path in html_pages:
        parsed = parse_html(path)
        for kind, href in parsed.links:
            if kind == "canonical" or not href:
                continue
            clean = internal_link_path(rel, href)
            if not clean:
                continue

            key = (rel, clean)
            if key in checked_hrefs:
                continue
            checked_hrefs.add(key)

            target = ROOT / clean
            if target.exists():
                continue
            if (target / "index.html").exists():
                continue
            if target.suffix == "" and (ROOT / (clean + ".html")).exists():
                continue

            broken_links.append(f"{rel} → /{clean}")

    for bl in broken_links[:50]:
        R.warn(f"Broken link: {bl}")
    if len(broken_links) > 50:
        R.warn(f"... and {len(broken_links) - 50} more broken links")

    if not broken_links:
        R.ok(f"All internal links valid ({len(checked_hrefs)} checked)")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 8: PWA / Manifest Validation
# ═══════════════════════════════════════════════════════════════════════════

with R.section("8. PWA / Manifest"):
    manifest_path = ROOT / "manifest.json"
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            R.ok("manifest.json is valid JSON")

            required_fields = ["name", "short_name", "start_url", "display", "icons"]
            for field in required_fields:
                if field not in manifest:
                    R.err(f"manifest.json missing: {field}")

            if "icons" in manifest:
                for icon in manifest["icons"]:
                    src = icon.get("src", "").lstrip("/")
                    if src and not (ROOT / src).exists():
                        R.err(f"Manifest icon missing on disk: {src}")

            if "screenshots" in manifest:
                for sc in manifest["screenshots"]:
                    src = sc.get("src", "").lstrip("/")
                    if src and not (ROOT / src).exists():
                        R.warn(f"Manifest screenshot missing: {src}")

            R.note(f"PWA theme: {manifest.get('theme_color', 'N/A')} | bg: {manifest.get('background_color', 'N/A')}")

        except json.JSONDecodeError as e:
            R.err(f"manifest.json invalid JSON: {e}")
    else:
        R.err("manifest.json not found")

    # SW registration
    sw_reg_found = False
    for rel, path in html_pages[:5]:
        text = path.read_text(encoding="utf-8", errors="replace")
        if "serviceWorker" in text or "navigator.serviceWorker" in text:
            R.ok(f"SW registration in: {rel}")
            sw_reg_found = True
            break

    if not sw_reg_found:
        R.note("SW registration might be in main.js (check manually)")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 9: Prigorody Build Integrity
# ═══════════════════════════════════════════════════════════════════════════

with R.section("9. Prigorody Build Integrity"):
    csv_path = ROOT / "prigorody" / "_cities.csv"
    template_path = ROOT / "prigorody" / "_template.html"

    if csv_path.exists() and template_path.exists():
        city_slugs = []
        try:
            with open(csv_path, "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    slug = row.get("slug", "").strip()
                    if slug:
                        city_slugs.append(slug)
            R.ok(f"CSV defines {len(city_slugs)} cities")
        except Exception as e:
            R.err(f"Cannot parse _cities.csv: {e}")

        # All cities have generated pages?
        missing_cities = []
        for slug in city_slugs:
            city_dir = ROOT / "prigorody" / slug
            if not city_dir.exists() or not (city_dir / "index.html").exists():
                missing_cities.append(slug)

        if missing_cities:
            R.err(f"Missing city pages ({len(missing_cities)}): {missing_cities}")
        else:
            R.ok(f"All {len(city_slugs)} cities have generated pages")

        # No stale template variables
        template_text = template_path.read_text(encoding="utf-8", errors="replace")
        all_vars = set(re.findall(r"\{\{(\w+)\}\}", template_text))

        stale_vars = []
        for slug in city_slugs[:3]:
            city_html = ROOT / "prigorody" / slug / "index.html"
            if city_html.exists():
                text = city_html.read_text(encoding="utf-8", errors="replace")
                for var in all_vars:
                    if "{{" + var + "}}" in text:
                        stale_vars.append(f"{slug}: {{{{{var}}}}}")

        if stale_vars:
            for sv in stale_vars:
                R.err(f"Stale template variable in generated page: {sv}")
        else:
            R.ok(f"No stale template vars in generated pages (checked {min(3, len(city_slugs))} cities)")

    else:
        if not csv_path.exists():
            R.err("prigorody/_cities.csv not found")
        if not template_path.exists():
            R.err("prigorody/_template.html not found")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 10: Forbidden Patterns
# ═══════════════════════════════════════════════════════════════════════════

with R.section("10. Forbidden Patterns"):
    # !important budget guard. Existing debt is tracked as a baseline because
    # many declarations protect fragile premium UI states. New increases warn.
    important_counts = {}
    important_over_budget = []
    for rel in ALLOWED_CSS:
        p = ROOT / rel
        if p.exists():
            text = p.read_text(encoding="utf-8", errors="replace")
            count = text.count("!important")
            if count > 0:
                important_counts[rel] = count
            budget = IMPORTANT_BUDGET.get(rel, 0)
            if count > budget:
                important_over_budget.append(f"{rel}: {count} (budget {budget})")

    if important_over_budget:
        for item in important_over_budget:
            R.err(f"!important budget exceeded: {item}")
    else:
        R.ok("!important counts within protected baseline budget")

    if important_counts:
        R.note(f"!important counts: {dict(sorted(important_counts.items(), key=lambda x: -x[1]))}")
    else:
        R.ok("No !important in CSS")

    # console.log in production JS
    for rel in ALLOWED_JS:
        p = ROOT / rel
        if p.exists():
            text = p.read_text(encoding="utf-8", errors="replace")
            count = len(re.findall(r'console\.log\s*\(', text))
            if count > 0:
                R.warn(f"console.log in {rel}: {count} occurrences")

    # Protected UI contracts: static guard for elements that are historically fragile.
    protected_issues = []
    protected_files = {
        "index.html": (ROOT / "index.html").read_text(encoding="utf-8", errors="replace"),
        "prigorody/_template.html": (ROOT / "prigorody" / "_template.html").read_text(encoding="utf-8", errors="replace"),
        "css/premium-overrides.css": (ROOT / "css" / "premium-overrides.css").read_text(encoding="utf-8", errors="replace"),
        "css/final-fixes.css": (ROOT / "css" / "final-fixes.css").read_text(encoding="utf-8", errors="replace"),
        "js/main.js": (ROOT / "js" / "main.js").read_text(encoding="utf-8", errors="replace"),
    }

    def require_contains(rel, needle, label=None):
        if needle not in protected_files.get(rel, ""):
            protected_issues.append(f"{rel}: missing {label or needle}")

    def require_count(rel, needle, min_count, label=None):
        count = protected_files.get(rel, "").count(needle)
        if count < min_count:
            protected_issues.append(f"{rel}: {label or needle} count {count}, expected ≥ {min_count}")

    # Hero messengers: round SVG ring icons with flat label hover must remain intact.
    for needle in ("messenger-group--ring", "btn-hero-ring", "btn-hero-wa", "btn-hero-tg", "btn-hero-max"):
        require_contains("index.html", needle)
    # [r20] Владелец: подписи WhatsApp/Telegram/MAX внутри кольца убраны.
    # Теперь это круглые кольца с чистым глифом без текста, поэтому
    # контракт требует три кольца-иконки, а не три текстовых подписи.
    require_count("index.html", "btn-hero-ring", 3, "hero ring messenger icons")
    require_count('index.html', 'viewBox="0 0 24 24"', 3, "hero messenger glyph viewBox")
    require_contains("css/premium-overrides.css", "AI DO NOT TOUCH — R10 PROTECTED BLOCK", "R10 protected CSS marker")
    require_contains("css/premium-overrides.css", "PATCH R9", "R9/R10 protected CSS marker")
    require_contains("css/final-fixes.css", ".hero-actions .btn-hero-messenger:hover .hero-flat-text", "final hero messenger hover override")
    require_contains("css/final-fixes.css", ".hero-actions .btn-hero-messenger:hover .hero-ring-text", "final hero ring hover override")
    require_contains("js/main.js", ".hero-ring-text, [id^=\"ring-text-\"]", "class/id hero ring fallback")
    require_contains("js/main.js", ".hero-flat-text, [id^=\"flat-text-\"]", "class/id hero flat fallback")
    require_contains("js/main.js", "function initMessengerRings", "messenger ring JS initializer")

    # R10 "lift" animation guard (r61): the flat label MUST rise upward
    # on hover via translateY(-Npx). If a future refactor accidentally
    # zeroes the translate, the label sits in place and the premium
    # micro-interaction silently dies. Scan all CSS files for an
    # explicit hover rule on .hero-flat-text with negative translateY.
    lift_re = re.compile(
        r"\.hero-actions\s+\.btn-hero-messenger:hover\s+\.hero-flat-text[^{]*\{[^}]*"
        r"transform\s*:\s*translateY\(\s*-\d+(?:\.\d+)?px\s*\)",
        re.IGNORECASE | re.DOTALL,
    )
    lift_hits = 0
    for css_rel in ("css/premium-overrides.css", "css/final-fixes.css", "css/style.css", "css/mc-2026.css"):
        css_path = ROOT / css_rel
        if css_path.exists():
            css_text = css_path.read_text(encoding="utf-8", errors="replace")
            lift_hits += len(lift_re.findall(css_text))
    if lift_hits < 1:
        protected_issues.append(
            "R10 lift animation: no negative translateY on "
            ".hero-flat-text:hover found in any CSS file — premium "
            "'flat label flies up' micro-interaction is broken"
        )

    # r61: Gallery card hover micro-interactions (premium DSLR-like
    # zoom + overlay reveal). All three rules must be present in
    # css/gallery/gallery-2026.css. They are protected by name,
    # not by exact pixel transform, so the audit catches removal
    # but tolerates artistic tuning (e.g. scale 1.08 instead of 1.10).
    gallery_css_path = ROOT / "css" / "gallery" / "gallery-2026.css"
    if gallery_css_path.exists():
        gallery_css = gallery_css_path.read_text(encoding="utf-8", errors="replace")
        # 1) Zoom on card hover (must be > 1.0; tolerate any tuning above 1)
        zoom_match = re.search(
            r"\.card:hover\s+\.card-media\s*\{[^}]*transform\s*:\s*scale\(\s*([\d.]+)\s*\)",
            gallery_css,
        )
        zoom_ok = False
        if zoom_match:
            try:
                zoom_ok = float(zoom_match.group(1)) > 1.0
            except ValueError:
                zoom_ok = False
        if not zoom_ok:
            protected_issues.append(
                "Gallery card hover: missing '.card:hover .card-media { transform: scale(>1) }' — "
                "premium DSLR-like zoom effect on card hover is broken"
            )
        # 2) Overlay reveal on card hover
        if not re.search(
            r"\.card:hover\s+\.card-overlay\s*\{[^}]*opacity\s*:\s*1",
            gallery_css,
        ):
            protected_issues.append(
                "Gallery card hover: missing '.card:hover .card-overlay { opacity:1 }' — "
                "title overlay reveal is broken"
            )
        # 3) Title slide-in on card hover
        if not re.search(
            r"\.card:hover\s+\.card-title\s*\{[^}]*transform\s*:\s*translateY\(\s*0",
            gallery_css,
        ):
            protected_issues.append(
                "Gallery card hover: missing '.card:hover .card-title { transform: translateY(0) }' — "
                "title slide-in animation is broken"
            )
    else:
        protected_issues.append("css/gallery/gallery-2026.css missing — gallery styles absent")

    # r61: Theme toggle icon swap contract. The moon/sun icons must
    # switch via [data-theme="dark"] display rules in
    # premium-overrides.css. If both rules disappear, the toggle
    # button silently keeps the moon visible in dark mode (or vice
    # versa) — the protected R12-ish contract.
    premium_css_path = ROOT / "css" / "premium-overrides.css"
    if premium_css_path.exists():
        premium_css = premium_css_path.read_text(encoding="utf-8", errors="replace")
        if not re.search(
            r'\[data-theme="dark"\]\s+\.theme-icon--moon\s*\{[^}]*display\s*:\s*none',
            premium_css,
        ):
            protected_issues.append(
                "Theme toggle: missing [data-theme=\"dark\"] .theme-icon--moon { display:none } — "
                "moon icon will not hide in dark mode"
            )
        if not re.search(
            r'\[data-theme="dark"\]\s+\.theme-icon--sun\s*\{[^}]*display\s*:\s*block',
            premium_css,
        ):
            protected_issues.append(
                "Theme toggle: missing [data-theme=\"dark\"] .theme-icon--sun { display:block } — "
                "sun icon will not appear in dark mode"
            )

    # Premium reviews carousel and modals.
    for needle in ("id=\"reviews\"", "id=\"stage\"", "id=\"track\"", "id=\"btnPrev\"", "id=\"btnNext\"", "id=\"reviewsModal\""):
        require_contains("index.html", needle)
    for needle in ("function openReviewsModal", "window.openReviewsModal = openReviewsModal", "reviewsGoTo = goTo", "function startTypewriter"):
        require_contains("js/main.js", needle)

    # Prigorody lightbox and cart/theme protected contracts.
    require_contains("prigorody/_template.html", "class=\"lightbox\" id=\"lightbox\"", "prigorody catalog lightbox")
    for needle in ("function buildCartKey", "function parseCartKey"):
        require_contains("js/main.js", needle)
    for needle in ("theme-icon--moon", "theme-icon--sun"):
        require_contains("index.html", needle)

    if protected_issues:
        for issue in protected_issues:
            R.err(f"Protected UI contract: {issue}")
    else:
        R.ok("Protected UI contracts intact (hero messengers, reviews, cart, theme, prigorody lightbox)")

    # TODO / FIXME / HACK
    for rel in list(ALLOWED_CSS) + list(ALLOWED_JS):
        p = ROOT / rel
        if p.exists():
            text = p.read_text(encoding="utf-8", errors="replace")
            for m in re.finditer(r'(TODO|FIXME|HACK|XXX)\b', text, re.IGNORECASE):
                line = text[:m.start()].count("\n") + 1
                R.warn(f"{rel}:{line} {m.group(1)} found")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 11: Encoding (UTF-8)
# ═══════════════════════════════════════════════════════════════════════════

with R.section("11. Encoding (UTF-8)"):
    encoding_issues = []
    text_extensions = {".html", ".css", ".js", ".json", ".svg", ".txt", ".xml", ".webmanifest", ".md"}

    for p in ROOT.rglob("*"):
        if is_excluded_path(p):
            continue
        if p.is_file() and p.suffix.lower() in text_extensions:
            try:
                content = p.read_text(encoding="utf-8")
                if "\ufffd" in content:
                    encoding_issues.append(relpath(p))
            except UnicodeDecodeError:
                encoding_issues.append(relpath(p))

    if encoding_issues:
        for ei in encoding_issues[:20]:
            R.err(f"Broken UTF-8: {ei}")
    else:
        R.ok("All text files valid UTF-8")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 12: robots.txt & Sitemap
# ═══════════════════════════════════════════════════════════════════════════

with R.section("12. robots.txt & Sitemap"):
    robots_path = ROOT / "robots.txt"
    if robots_path.exists():
        R.ok("robots.txt found")
        robots_text = robots_path.read_text(encoding="utf-8", errors="replace")
        call_meta = parse_html(ROOT / "call/index.html").metas.get("robots", "").lower()
        if "noindex" not in call_meta:
            R.err("/call/ must have a noindex meta directive")
        elif re.search(r"(?im)^\s*Disallow:\s*/call(?:/|\s|$)", robots_text):
            R.err("/call/ is disallowed in robots.txt: crawlers cannot see its noindex")
        else:
            R.ok("/call/ is crawlable so bots can read its noindex")
        if "Sitemap:" in robots_text:
            sitemap_urls = re.findall(r"Sitemap:\s*(\S+)", robots_text)
            R.ok(f"Sitemaps: {sitemap_urls}")
        else:
            R.warn("robots.txt missing Sitemap reference")

        if "Host:" in robots_text:
            host_match = re.search(r"Host:\s*(\S+)", robots_text)
            if host_match:
                R.note(f"Host: {host_match.group(1)}")
    else:
        R.warn("robots.txt not found")

    sitemap_path = ROOT / "sitemap.xml"
    if sitemap_path.exists():
        R.ok("sitemap.xml found")
        sitemap_text = sitemap_path.read_text(encoding="utf-8", errors="replace")
        sitemap_locs = set(re.findall(r"<loc>(https://milovicake\.ru/[^<]*)</loc>", sitemap_text))

        def html_to_url(rel: str, path: Path):
            # Technical pages intentionally stay out of the public sitemap.
            if rel == "404.html" or rel.startswith(("google", "yandex")):
                return None
            parsed = parse_html(path)
            robots_meta = parsed.metas.get("robots", "").lower()
            if "noindex" in robots_meta:
                return None
            if rel == "index.html":
                return f"{SITE_URL}/"
            if rel.endswith("/index.html"):
                return f"{SITE_URL}/{rel[:-len('/index.html')]}/"
            return None

        expected_locs = {url for rel, path in html_pages for url in [html_to_url(rel, path)] if url}
        missing = sorted(expected_locs - sitemap_locs)
        extra = sorted(sitemap_locs - expected_locs)
        if missing:
            for url in missing[:20]:
                R.err(f"Sitemap missing indexable URL: {url}")
        if extra:
            for url in extra[:20]:
                R.warn(f"Sitemap has non-indexable/unknown URL: {url}")
        if not missing:
            R.ok(f"sitemap.xml covers all indexable pages ({len(expected_locs)} URLs)")

        # Image labels must describe the photographed work, not a rotating list of
        # SEO phrases. The gallery photo titles/descriptions are the reviewed source.
        gallery_data = (ROOT / "js/gallery/data.js").read_text(encoding="utf-8")
        photos = re.findall(
            r"\{ id: 'p\d+', type: 'photo', src: '/img/gallery/[^']+', "
            r"full: '(/img/gallery/[^']+-hd\.webp)', title: '([^']+)',\s*desc: '([^']+)'",
            gallery_data,
        )
        gallery_issues = []
        expected_images = {f"{SITE_URL}{path}": (title, desc) for path, title, desc in photos}
        # Two previously reviewed photos were withdrawn from public use after
        # an exact-object character-rights check; the verified manifest is 28.
        if len(photos) != 28 or len(expected_images) != 28:
            gallery_issues.append("Gallery photo manifest must contain 28 unique reviewed works")
        missing_photos = [path for path, _, _ in photos if not (ROOT / path.lstrip('/')).is_file()]
        if missing_photos:
            gallery_issues.append(f'Gallery HD photo files are missing: {missing_photos}')
        try:
            xml_root = ET.fromstring(sitemap_text)
            ns = {'s': 'http://www.sitemaps.org/schemas/sitemap/0.9',
                  'i': 'http://www.google.com/schemas/sitemap-image/1.1'}
            gallery_entries = [entry for entry in xml_root.findall('s:url', ns)
                               if entry.findtext('s:loc', namespaces=ns) == f'{SITE_URL}/gallery/']
            if len(gallery_entries) != 1:
                gallery_issues.append('Gallery must have exactly one sitemap URL entry')
            else:
                images = gallery_entries[0].findall('i:image', ns)
                actual = {image.findtext('i:loc', namespaces=ns):
                          (image.findtext('i:title', namespaces=ns), image.findtext('i:caption', namespaces=ns))
                          for image in images}
                if len(images) != len(expected_images) or actual != expected_images:
                    gallery_issues.append('Gallery sitemap photos/titles/captions drifted from the reviewed photo metadata')
                wedding_photos = [url for url, labels in actual.items()
                                  if any('свадеб' in (label or '').lower() for label in labels)]
                if wedding_photos != [f'{SITE_URL}/img/gallery/gallery-11-hd.webp']:
                    gallery_issues.append('Gallery sitemap mislabels a non-wedding photo as wedding work')
        except ET.ParseError as exc:
            gallery_issues.append(f'Invalid XML sitemap: {exc}')
        for issue in gallery_issues:
            R.err(issue)
        if not gallery_issues:
            R.ok('Gallery image sitemap labels and files match 30 reviewed photo records (one wedding work)')
    else:
        R.warn("sitemap.xml not found")

    # Business hours must be consistent across visible text and JSON-LD.
    hours_files = [ROOT / "index.html", ROOT / "llms.txt", ROOT / "prigorody" / "_template.html", ROOT / "prigorody" / "_cities.csv"]
    hours_files += [path for _, path in html_pages]
    forbidden_hours = (
        "Пн–Вс", "Пн-Вс", "Ежедневно", "ежедневно", "Sunday", "Mo-Su",
        # The former blanket schedule must not survive in any source page.
        "Пн–Сб, 10:00–21:00", "Mo-Sa 10:00-21:00",
        "понедельник–суббота, 10:00–21:00",
        "с понедельника по субботу с 10:00 до 21:00",
    )
    hours_issues = []
    hours_text = {}
    for hp in dict.fromkeys(hours_files):
        if not hp.exists() or is_excluded_path(hp):
            continue
        text = hp.read_text(encoding="utf-8", errors="replace")
        hours_text[hp] = text
        rel = relpath(hp)
        for bad in forbidden_hours:
            if bad in text:
                hours_issues.append(f"{rel}: forbidden hours marker '{bad}'")
                break
    # Check the required split in both visible copy and every schema variant,
    # rather than merely looking for a new 22:00 somewhere on the site.
    for hp in (ROOT / "index.html", ROOT / "llms.txt", ROOT / "prigorody" / "_template.html"):
        text = hours_text.get(hp, "")
        if "Пн, 10:00–22:00" not in text and "понедельник, 10:00–22:00" not in text:
            hours_issues.append(f"{relpath(hp)}: Monday 22:00 visible copy is missing")
        if "Вт–Сб, 10:00–21:00" not in text and "вторник–суббота, 10:00–21:00" not in text:
            hours_issues.append(f"{relpath(hp)}: Tuesday–Saturday 21:00 visible copy is missing")
    for hp, text in hours_text.items():
        if "OpeningHoursSpecification" not in text:
            continue
        if '"closes": "22:00"' not in text or '"closes": "21:00"' not in text:
            hours_issues.append(f"{relpath(hp)}: schema must contain separate 22:00 and 21:00 schedules")
        if "Mo-Sa 10:00-21:00" in text:
            hours_issues.append(f"{relpath(hp)}: legacy Mo-Sa openingHours remains")
    if hours_issues:
        for issue in hours_issues[:20]:
            R.err(f"Business hours: {issue}")
    else:
        R.ok("Business hours consistent: Monday 22:00 / Tuesday–Saturday 21:00")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 13: HTML Size Check
# ═══════════════════════════════════════════════════════════════════════════

with R.section("13. HTML Size"):
    oversized = []
    for rel, path in html_pages:
        sz = path.stat().st_size
        if sz > MAX_HTML:
            oversized.append((rel, sz))

    if oversized:
        for rel, sz in oversized:
            R.warn(f"Large HTML: {rel} ({sz:,} bytes, budget {MAX_HTML:,})")
    else:
        max_sz = max((path.stat().st_size for _, path in html_pages), default=0)
        R.ok(f"All HTML within budget (max: {max_sz:,} bytes)")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 14: Resource Reference Integrity
# ═══════════════════════════════════════════════════════════════════════════

with R.section("14. Resource Integrity"):
    missing_resources = []
    checked_resources = set()

    def _resolve_url(url, page_rel):
        """Resolve URL against page location. Absolute (/foo) → ROOT/foo;
        Relative (../foo, ./foo, foo) → ROOT/<page_dir>/foo (normalized)."""
        clean = unquote(url.split("?")[0].split("#")[0])
        if not clean:
            return None
        if clean.startswith("/"):
            target = ROOT / clean.lstrip("/")
        else:
            page_dir = (ROOT / page_rel).parent
            target = (page_dir / clean).resolve()
        # Normalize to detect duplicates
        try:
            key = str(target.relative_to(ROOT))
        except ValueError:
            key = str(target)
        return target, key

    for rel, path in html_pages[:10]:
        parsed = parse_html(path)

        for href in parsed.stylesheets:
            if href.startswith(("http://", "https://", "data:")):
                continue
            resolved = _resolve_url(href, rel)
            if not resolved:
                continue
            target, key = resolved
            if key in checked_resources:
                continue
            checked_resources.add(key)
            if not target.exists():
                missing_resources.append(f"{rel} → {href} (CSS)")

        for src in parsed.scripts:
            if src.startswith(("http://", "https://", "data:")):
                continue
            resolved = _resolve_url(src, rel)
            if not resolved:
                continue
            target, key = resolved
            if key in checked_resources:
                continue
            checked_resources.add(key)
            if not target.exists():
                missing_resources.append(f"{rel} → {src} (JS)")

        for img in parsed.images[:20]:
            src = img["src"]
            if src.startswith(("http://", "https://", "data:")):
                continue
            resolved = _resolve_url(src, rel)
            if not resolved:
                continue
            target, key = resolved
            if key in checked_resources:
                continue
            checked_resources.add(key)
            if not target.exists():
                missing_resources.append(f"{rel}:{img['line']} → {src} (img)")

    for mr in missing_resources[:30]:
        R.err(f"Missing resource: {mr}")

    if not missing_resources:
        R.ok(f"All resources found ({len(checked_resources)} checked)")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 15: Service Worker Strategy
# ═══════════════════════════════════════════════════════════════════════════

with R.section("15. SW Strategy"):
    sw_path = ROOT / "sw.js"
    if sw_path.exists():
        sw_text = sw_path.read_text(encoding="utf-8", errors="replace")

        checks = {
            "install handler": "addEventListener('install'" in sw_text,
            "activate handler": "addEventListener('activate'" in sw_text,
            "old cache cleanup": "caches.delete" in sw_text,
            "fetch handler": "addEventListener('fetch'" in sw_text,
            "skipWaiting": "skipWaiting" in sw_text,
            "clients.claim": "clients.claim" in sw_text,
            "network-first pattern": ("cache.match" in sw_text or "caches.match" in sw_text) and "fetch(" in sw_text,
            "video/range bypass": "headers.has('range')" in sw_text and "destination === 'video'" in sw_text,
        }

        for name, passed in checks.items():
            if passed:
                R.ok(f"SW {name}: ✓")
            else:
                R.warn(f"SW missing: {name}")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 16: HTML Validation Basics
# ═══════════════════════════════════════════════════════════════════════════

with R.section("16. HTML Validation"):
    html_issues = []
    for rel, path in html_pages[:15]:
        # Skip search-engine verification files
        if rel.startswith(("google", "yandex")):
            continue
        text = path.read_text(encoding="utf-8", errors="replace")

        if not text.strip().lower().startswith("<!doctype"):
            html_issues.append(f"{rel}: missing <!DOCTYPE>")

        parsed = parse_html(path)

        html_tags = [(t, a) for t, a, _ in parsed.tags if t == "html"]
        if not html_tags:
            html_issues.append(f"{rel}: missing <html> tag")
        elif "lang" not in html_tags[0][1]:
            html_issues.append(f"{rel}: <html> missing lang")

        has_charset = (
            "charset" in parsed.metas
            or 'charset="utf-8"' in text.lower()
            or "charset='utf-8'" in text.lower()
            or 'charset=utf-8' in text.lower()
        )
        if not has_charset:
            html_issues.append(f"{rel}: missing charset meta")

    for hi in html_issues:
        R.warn(f"HTML: {hi}")

    if not html_issues:
        R.ok(f"HTML validation passed for {min(15, len(html_pages))} pages")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 17: CNAME
# ═══════════════════════════════════════════════════════════════════════════

with R.section("17. CNAME"):
    cname_path = ROOT / "CNAME"
    if cname_path.exists():
        cname = cname_path.read_text(encoding="utf-8").strip()
        R.ok(f"CNAME: {cname}")
        if cname != "milovicake.ru":
            R.warn(f"CNAME is '{cname}', expected 'milovicake.ru'")
    else:
        R.note("No CNAME file (needed for GitHub Pages custom domain)")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 18: Repo Hygiene
# ═══════════════════════════════════════════════════════════════════════════

with R.section("18. Repo Hygiene"):
    gitignore = ROOT / ".gitignore"
    if gitignore.exists():
        R.ok(".gitignore found")
    else:
        R.warn(".gitignore not found")

    # Large files
    large_files = []
    for p in ROOT.rglob("*"):
        if is_excluded_path(p):
            continue
        if p.is_file():
            try:
                sz = p.stat().st_size
                if sz > 5_000_000:
                    large_files.append((relpath(p), sz))
            except OSError:
                pass

    if large_files:
        for lf, sz in sorted(large_files, key=lambda x: -x[1])[:10]:
            R.warn(f"Large file: {lf} ({sz / 1_000_000:.1f} MB)")
    else:
        R.ok("No files > 5 MB in repo")

# ═══════════════════════════════════════════════════════════════════════════
# CHECK 18b: File Hygiene Guards
#   - unreferenced media (img/* not mentioned anywhere)
#   - duplicate file content by SHA1 (with documented whitelist)
#   - stale patch/zip/bak artefacts in repo
#   - .gitignore drift: tracked files that match ignore rules
# ═══════════════════════════════════════════════════════════════════════════

with R.section("18b. File Hygiene Guards"):
    import hashlib
    import subprocess

    # ── Build a single haystack of all textual referenceable content ─────
    referenceable_exts = {
        ".html", ".css", ".js", ".cjs", ".mjs", ".json",
        ".xml", ".txt", ".py", ".svg", ".yml", ".yaml",
    }
    haystack_parts = []
    # Markdown-отчёты и материалы docs/ цитируют старые имена файлов.
    # Каталог audit/ может содержать наши же auto-generated отчёты,
    # которые цитируют имена файлов. Это даёт false-positive «файл
    # упоминается». Исключаем его явно.
    audit_dir = (ROOT / "audit").resolve()
    for p in ROOT.rglob("*"):
        if is_excluded_path(p) or not p.is_file() or (ROOT / "docs") in p.parents:
            continue
        try:
            if audit_dir in p.resolve().parents:
                continue
        except OSError:
            pass
        if p.suffix.lower() in referenceable_exts:
            try:
                haystack_parts.append(p.read_text(encoding="utf-8", errors="ignore"))
            except OSError:
                pass
    haystack = "\n".join(haystack_parts)

    # ── 1. Unreferenced media in img/ ─────────────────────────────────────
    # Documented exceptions (whitelist) — empty for now.
    unref_whitelist: set[str] = set()
    img_root = ROOT / "img"

    # JS-derived AVIF detection (r57): js/gallery/main.js contains a
    # `wrapInPictureWithAvif` helper that, at runtime, takes any
    # <img src="...webp"> and creates a <picture> with a sibling
    # <source srcset="...avif">. So every gallery webp that has a
    # binary-identical-name AVIF twin is *implicitly* consumed.
    # Mirror that pairing here to avoid false positives.
    gallery_js = ROOT / "js" / "gallery" / "main.js"
    gallery_js_text = (
        gallery_js.read_text(encoding="utf-8", errors="ignore")
        if gallery_js.exists()
        else ""
    )
    derived_avif_active = "wrapInPictureWithAvif" in gallery_js_text

    # Gallery phone cards are another intentional runtime derivative:
    # PHONE_CARD_IDS gates selected items and phoneCardAvifFor() rewrites
    # gallery-NN.webp -> gallery-NN-card.avif for the phone-only <source>.
    # Parse the runtime allowlist instead of hard-coding file exceptions so
    # audit behavior follows the actual gallery implementation automatically.
    phone_card_ids: set[str] = set()
    phone_card_match = re.search(
        r"const\s+PHONE_CARD_IDS\s*=\s*new Set\(\[([^\]]*)\]\)",
        gallery_js_text,
    )
    if phone_card_match:
        phone_card_ids = set(re.findall(r"['\"](p\d+)['\"]", phone_card_match.group(1)))
    phone_card_derivation_active = (
        bool(phone_card_ids)
        and "function phoneCardAvifFor(item)" in gallery_js_text
        and "PHONE_CARD_IDS.has(item.id)" in gallery_js_text
        and r"return item.src.replace(/\.webp(\?|$)/i, '-card.avif$1');" in gallery_js_text
    )

    unreferenced = []
    if img_root.exists():
        media_exts = {".webp", ".png", ".jpg", ".jpeg", ".svg",
                      ".avif", ".gif", ".webm", ".mp4", ".mov"}
        for p in img_root.rglob("*"):
            if not p.is_file() or p.suffix.lower() not in media_exts:
                continue
            rel = relpath(p)
            if rel in unref_whitelist:
                continue
            name = p.name
            if name in haystack:
                continue
            # Derived AVIF (paired with a referenced gallery webp)
            if (
                derived_avif_active
                and p.suffix.lower() == ".avif"
                and "gallery/" in rel
            ):
                webp_twin = p.with_suffix(".webp")
                if webp_twin.exists() and webp_twin.name in haystack:
                    continue
            # Phone-card AVIFs are selected dynamically by item id and use a
            # "-card.avif" suffix, so their exact filenames never appear in
            # source. Validate the same derivation contract as runtime JS.
            if (
                phone_card_derivation_active
                and p.suffix.lower() == ".avif"
                and "gallery/" in rel
            ):
                card_match = re.fullmatch(r"gallery-(\d+)-card\.avif", p.name)
                if card_match:
                    number = int(card_match.group(1))
                    item_id = f"p{number:02d}"
                    webp_twin = p.with_name(f"gallery-{number:02d}.webp")
                    if (
                        item_id in phone_card_ids
                        and webp_twin.exists()
                        and webp_twin.name in haystack
                    ):
                        continue
            unreferenced.append((rel, p.stat().st_size))

    if unreferenced:
        for rel, sz in sorted(unreferenced, key=lambda x: -x[1])[:10]:
            R.warn(f"Unreferenced media: {rel} ({sz:,} bytes)")
    else:
        R.ok("All img/ media files are referenced from runtime code")

    # ── 2. Duplicate file content by SHA1 inside img/ ─────────────────────
    # Documented exception: head.webp and head_desktop.webp are
    # intentionally kept as twins.
    #   - head.webp is referenced from indexed JSON-LD (schema.org image)
    #     and PWA manifest. Renaming would break already-indexed Google
    #     and Yandex image URLs and registered PWA installs.
    #   - head_desktop.webp is the <picture> source for the hero on the
    #     home page and is in the SW precache.
    # Cost of the duplicate: ~104 KB on disk, zero runtime impact
    # (each is fetched at most once and cached separately). Acceptable.
    dup_whitelist = frozenset({
        frozenset({"img/head.webp", "img/head_desktop.webp"}),
    })
    hashes: dict[str, list[str]] = {}
    if img_root.exists():
        for p in img_root.rglob("*"):
            if not p.is_file():
                continue
            try:
                h = hashlib.sha1(p.read_bytes()).hexdigest()
                hashes.setdefault(h, []).append(relpath(p))
            except OSError:
                pass
    unexpected_dups = []
    for h, files in hashes.items():
        if len(files) < 2:
            continue
        pair = frozenset(files)
        if pair not in dup_whitelist:
            unexpected_dups.append(tuple(sorted(files)))
    if unexpected_dups:
        for pair in unexpected_dups[:10]:
            R.warn(f"Duplicate file content: {' == '.join(pair)}")
    else:
        R.ok("No unexpected duplicate media (whitelist applied)")

    # ── 3. Stale patch / archive / backup artefacts ──────────────────────
    stale_patterns = (
        "*.patch", "*.diff", "*.zip", "*.tar", "*.tar.gz", "*.tgz",
        "*.bak", "*.orig", "*.old", "*~",
    )
    stale_found = []
    for pat in stale_patterns:
        for p in ROOT.rglob(pat):
            if is_excluded_path(p) or not p.is_file():
                continue
            stale_found.append(relpath(p))
    # uploads/ directory itself must not exist (it was used for one-off
    # patch dumps and reappeared once already — see commit 6adac35).
    uploads_dir = ROOT / "uploads"
    if uploads_dir.exists() and uploads_dir.is_dir():
        stale_found.append("uploads/ (entire directory)")
    if stale_found:
        for f in sorted(set(stale_found))[:10]:
            R.err(f"Stale artefact in repo: {f}")
    else:
        R.ok("No stale patch/archive/backup files in repo")

    # ── 4. .gitignore drift: tracked files that match an ignore rule ─────
    try:
        proc = subprocess.run(
            ["git", "ls-files", "--error-unmatch", "-i", "-c",
             "--exclude-standard"],
            cwd=str(ROOT), capture_output=True, text=True, timeout=10,
        )
        drift = [ln for ln in proc.stdout.splitlines() if ln.strip()]
    except (FileNotFoundError, subprocess.TimeoutExpired):
        drift = []
    if drift:
        for f in drift[:10]:
            R.warn(f".gitignore drift (tracked but ignored): {f}")
    else:
        R.ok("No .gitignore drift (no tracked-but-ignored files)")


# ═══════════════════════════════════════════════════════════════════════════
# CHECK 19: Mixed Content & Security Patterns
# ═══════════════════════════════════════════════════════════════════════════

with R.section("19. Security Patterns"):
    for rel, path in html_pages[:10]:
        text = path.read_text(encoding="utf-8", errors="replace")
        # Mixed content: http:// links (not localhost)
        for m in re.finditer(r'(?:href|src)=["\']http://(?!localhost|127\.0\.0\.1)([^"\']+)["\']', text):
            R.warn(f"Mixed content in {rel}: http://{m.group(1)[:50]}")

    R.ok("Security pattern scan complete")


# ═══════════════════════════════════════════════════════════════════════════
# TERMINAL OUTPUT
# ═══════════════════════════════════════════════════════════════════════════

now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
sep = "═" * 72

print()
print(f"\033[1;36m{sep}")
print(f"  MILOVI CAKE — AUDIT REPORT")
print(f"  {now}")
print(f"{sep}\033[0m")
print()

# Section timings
total_time = sum(R.section_times.values())
print("\033[2m  Section timings:\033[0m")
for name, elapsed in R.section_times.items():
    pct = (elapsed / total_time * 100) if total_time else 0
    bar = "█" * int(pct / 5) + "░" * (20 - int(pct / 5))
    print(f"\033[2m    {name:<28} {elapsed:>5.2f}s  {bar} {pct:>5.1f}%\033[0m")
print(f"\033[2m    {'TOTAL':<28} {total_time:>5.2f}s\033[0m")
print()

# Summary
print(f"\033[1m  Summary:\033[0m")
print(f"    ✅ Passed:   \033[32m{len(R.passed)}\033[0m")
print(f"    ⚠️  Warnings: \033[33m{len(R.warnings)}\033[0m")
print(f"    ❌ Errors:   \033[31m{len(R.errors)}\033[0m")
print(f"    ℹ️  Info:     {len(R.info)}")
print()

if R.passed:
    print(f"\033[32m  ── PASSED ──\033[0m")
    for msg in R.passed:
        print(f"\033[32m    ✅ {msg}\033[0m")
    print()

if R.warnings:
    print(f"\033[33m  ── WARNINGS ({len(R.warnings)}) ──\033[0m")
    for msg in R.warnings:
        print(f"\033[33m    ⚠️  {msg}\033[0m")
    print()

if R.errors:
    print(f"\033[31m  ── ERRORS ({len(R.errors)}) ──\033[0m")
    for msg in R.errors:
        print(f"\033[31m    ❌ {msg}\033[0m")
    print()

if R.info:
    print(f"\033[2m  ── INFO ──\033[0m")
    for msg in R.info:
        print(f"\033[2m    ℹ️  {msg}\033[0m")
    print()

# Verdict
if R.errors:
    print(f"\033[31m\033[1m  ❌ AUDIT FAILED — {len(R.errors)} error(s) must fix before deploy\033[0m")
else:
    print(f"\033[32m\033[1m  ✅ AUDIT PASSED — site ready for deploy\033[0m")

if R.warnings:
    print(f"\033[33m  ⚠️  {len(R.warnings)} warning(s) to review\033[0m")

print(f"\033[1;36m{sep}\033[0m")
print()

# ═══════════════════════════════════════════════════════════════════════════
# MARKDOWN REPORT
# ═══════════════════════════════════════════════════════════════════════════

REPORT_DIR.mkdir(exist_ok=True)
report_date = datetime.now(timezone.utc).strftime("%Y-%m-%d_%H%M")
report_path = REPORT_DIR / f"audit-{report_date}.md"

lines = [
    f"# Milovi Cake — Audit Report",
    f"",
    f"**Date:** {now}  ",
    f"**Result:** {'❌ FAILED' if R.errors else '✅ PASSED'} ({len(R.errors)} errors, {len(R.warnings)} warnings)  ",
    f"**Duration:** {total_time:.2f}s  ",
    f"",
    f"---",
    f"",
]

if R.passed:
    lines += [f"## ✅ Passed ({len(R.passed)})", ""]
    lines += [f"- {msg}" for msg in R.passed]
    lines.append("")

if R.warnings:
    lines += [f"## ⚠️ Warnings ({len(R.warnings)})", ""]
    lines += [f"- {msg}" for msg in R.warnings]
    lines.append("")

if R.errors:
    lines += [f"## ❌ Errors ({len(R.errors)})", ""]
    lines += [f"- {msg}" for msg in R.errors]
    lines.append("")

if R.info:
    lines += [f"## ℹ️ Info", ""]
    lines += [f"- {msg}" for msg in R.info]
    lines.append("")

lines += ["---", "", "**Section timings:**"]
for name, elapsed in R.section_times.items():
    lines.append(f"- {name}: {elapsed:.2f}s")
lines.append("")

report_path.write_text("\n".join(lines), encoding="utf-8")
print(f"  📄 Report saved: {report_path.relative_to(ROOT)}")
print()

# ─── Exit Code for CI ────────────────────────────────────────────────────

sys.exit(1 if R.errors else 0)
