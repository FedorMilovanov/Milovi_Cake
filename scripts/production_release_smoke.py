#!/usr/bin/env python3
"""Verify exact deployed SHA plus permanent privacy and 404 contracts."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from html.parser import HTMLParser

HOST = 'https://milovicake.ru'
TIMEOUT = 20


def expected_sha() -> str:
    value = os.environ.get('EXPECTED_RELEASE_SHA', '').strip() or os.environ.get('GITHUB_SHA', '').strip()
    if value:
        return value
    try:
        return subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
    except Exception as exc:
        raise RuntimeError(f'cannot resolve expected release SHA: {exc}')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # The gate certifies the requested route, not a redirect destination.
        return None


def request(path: str) -> tuple[int, str]:
    req = urllib.request.Request(HOST + path, headers={'User-Agent': 'MiloviCakeReleaseSmoke/1.0', 'Cache-Control': 'no-cache'})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=TIMEOUT) as response:
            body = response.read(600_000).decode(response.headers.get_content_charset() or 'utf-8', errors='replace')
            return response.status, body
    except urllib.error.HTTPError as exc:
        with exc:
            body = exc.read(600_000).decode(exc.headers.get_content_charset() or 'utf-8', errors='replace')
            return exc.code, body


class MissingPageMetadata(HTMLParser):
    """Check real metadata, not substrings in comments or inert HTML."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.in_head = False
        self.inert: list[str] = []
        self.canonical = False
        self.noindex = False

    def handle_starttag(self, tag, attrs):
        if tag in ('template', 'noscript', 'title', 'textarea', 'script', 'style'):
            self.inert.append(tag)
            return
        if self.inert:
            return
        if tag == 'head':
            self.in_head = True
        elif tag == 'body':
            self.in_head = False
        # Browsers keep the first occurrence of duplicate HTML attributes.
        values = {}
        for name, value in attrs:
            values.setdefault(name, value or '')
        if tag == 'link' and 'canonical' in values.get('rel', '').lower().split():
            self.canonical = True
        if tag == 'meta' and self.in_head and values.get('name', '').lower() == 'robots':
            directives = {part.strip().lower() for part in values.get('content', '').split(',')}
            if directives.intersection({'noindex', 'none'}):
                self.noindex = True

    def handle_endtag(self, tag):
        if self.inert:
            if tag == self.inert[-1]:
                self.inert.pop()
            return
        if tag == 'head':
            self.in_head = False

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        # HTML void elements are unaffected by the optional slash.
        # Non-void HTML elements do not self-close in text/html.


def missing_page_errors(document: str) -> list[str]:
    metadata = MissingPageMetadata()
    metadata.feed(document)
    metadata.close()
    errors = []
    if metadata.canonical:
        errors.append('404 response must not emit canonical')
    if not metadata.noindex:
        errors.append('404 response must contain noindex')
    return errors


def run_once(expected: str) -> list[str]:
    errors: list[str] = []
    status, body = request('/release.json')
    if status != 200:
        errors.append(f'/release.json returned {status}')
    else:
        try:
            payload = json.loads(body)
        except Exception as exc:
            errors.append(f'/release.json invalid JSON: {exc}')
        else:
            if payload.get('repository') != 'FedorMilovanov/Milovi_Cake':
                errors.append(f'/release.json repository mismatch: {payload!r}')
            if payload.get('sha') != expected:
                errors.append(f'/release.json sha {payload.get("sha")} != expected {expected}')

    status, _body = request('/privacy/')
    if status != 200:
        errors.append(f'/privacy/ returned {status}')

    status, missing = request('/__milovi_release_smoke_missing__/')
    if status != 404:
        errors.append(f'unknown route must return 404, got {status}')
    errors.extend(missing_page_errors(missing))
    return errors


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--retries', type=int, default=1)
    parser.add_argument('--delay', type=int, default=30)
    args = parser.parse_args()
    expected = expected_sha()
    errors: list[str] = []
    for attempt in range(1, max(1, args.retries) + 1):
        try:
            errors = run_once(expected)
        except Exception as exc:
            errors = [repr(exc)]
        if not errors:
            print(f'Production release smoke OK: exact live SHA {expected}, privacy 200, true 404')
            return 0
        print(f'Production release smoke attempt {attempt} failed:', file=sys.stderr)
        for error in errors:
            print(f'- {error}', file=sys.stderr)
        if attempt < max(1, args.retries):
            time.sleep(args.delay)
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
