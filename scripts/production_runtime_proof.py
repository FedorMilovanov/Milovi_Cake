#!/usr/bin/env python3
"""Bind live commercial pages and runtime assets to the exact uploaded Pages bytes."""
from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import sys
import time
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree as ET

ORIGIN = 'https://milovicake.ru'
REPOSITORY = 'FedorMilovanov/Milovi_Cake'
ASSETS = {'/js/main.js', '/js/nav.js', '/korporativnye-torty/corporate.js'}
FIXED = {'/release.json', '/sitemap.xml', '/llms.txt', '/sw.js'}
MAX_BYTES = 2_000_000


def digest(body):
    return hashlib.sha256(body).hexdigest()


def safe_target(target):
    parsed = urlsplit(target)
    return (re.fullmatch(r'/[A-Za-z0-9_./-]*', parsed.path) is not None
            and not parsed.scheme and not parsed.netloc and not parsed.fragment
            and '//' not in parsed.path
            and not any(part in ('.', '..') for part in parsed.path.split('/'))
            and (not parsed.query or re.fullmatch(r'[A-Za-z0-9_.=&%-]+', parsed.query)))


class ScriptRefs(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.refs = []

    def handle_starttag(self, tag, attrs):
        if tag == 'script':
            src = dict(attrs).get('src')
            if src:
                self.refs.append(src)


def artifact_bytes(site, target):
    if not safe_target(target):
        raise ValueError(f'unsafe runtime target: {target}')
    relative = urlsplit(target).path.lstrip('/')
    path = site / relative
    if target.split('?')[0].endswith('/'):
        path = path / 'index.html'
    body = path.read_bytes()
    if not body or len(body) > MAX_BYTES:
        raise ValueError(f'invalid runtime file size: {target}')
    return body


def make_manifest(site, sha):
    if not re.fullmatch(r'[0-9a-f]{40}', sha):
        raise ValueError('exact release SHA required')
    release = json.loads(artifact_bytes(site, '/release.json'))
    if release != {'repository': REPOSITORY, 'sha': sha}:
        raise ValueError('artifact release identity mismatch')
    sitemap = ET.fromstring(artifact_bytes(site, '/sitemap.xml'))
    routes = set()
    for node in sitemap.findall('{http://www.sitemaps.org/schemas/sitemap/0.9}url/{http://www.sitemaps.org/schemas/sitemap/0.9}loc'):
        parsed = urlsplit(node.text or '')
        if parsed.scheme != 'https' or parsed.netloc != 'milovicake.ru' or not parsed.path.endswith('/') or parsed.query or parsed.fragment:
            raise ValueError(f'invalid canonical route: {node.text}')
        if parsed.path in routes:
            raise ValueError(f'duplicate canonical route: {node.text}')
        routes.add(parsed.path)
    if not {'/', '/bento-torty/', '/meringue-roll/', '/korporativnye-torty/'}.issubset(routes):
        raise ValueError('missing commercial routes')
    targets = FIXED | routes
    asset_targets = set()
    for route in routes:
        parser = ScriptRefs()
        parser.feed(artifact_bytes(site, route).decode('utf-8'))
        for src in parser.refs:
            parsed = urlsplit(urljoin(ORIGIN + route, src))
            if parsed.scheme == 'https' and parsed.netloc == 'milovicake.ru' and parsed.path in ASSETS:
                if not parsed.query or parsed.fragment:
                    raise ValueError(f'unversioned runtime asset: {src}')
                asset_targets.add(parsed.path + '?' + parsed.query)
    if {urlsplit(target).path for target in asset_targets} != ASSETS:
        raise ValueError('missing commercial runtime assets')
    targets |= asset_targets
    return {'sha': sha, 'files': {target: digest(artifact_bytes(site, target)) for target in sorted(targets)}}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(target):
    if not safe_target(target):
        raise ValueError(f'unsafe runtime target: {target}')
    request = urllib.request.Request(ORIGIN + target, headers={
        'User-Agent': 'MiloviCakeRuntimeProof/1.0',
        'Cache-Control': 'no-cache',
        'Accept-Encoding': 'identity',
    })
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=20) as response:
        if response.status != 200 or response.geturl() != ORIGIN + target:
            raise ValueError(f'unexpected HTTP response: {response.status} {response.geturl()}')
        body = response.read(MAX_BYTES + 1)
        if not body or len(body) > MAX_BYTES:
            raise ValueError('invalid live runtime response size')
        return body


def verify_manifest(manifest, sha, getter=fetch):
    files = manifest.get('files')
    if manifest.get('sha') != sha or not re.fullmatch(r'[0-9a-f]{40}', sha) or not isinstance(files, dict):
        raise ValueError('invalid manifest release identity')
    required = FIXED | {'/', '/bento-torty/', '/meringue-roll/', '/korporativnye-torty/'}
    if not required.issubset(files) or not ASSETS.issubset({urlsplit(k).path for k in files}):
        raise ValueError('incomplete manifest')
    if len(files) > 200 or any(not safe_target(k) or not isinstance(v, str) or not re.fullmatch(r'[0-9a-f]{64}', v) for k, v in files.items()):
        raise ValueError('invalid manifest file entries')

    def check(target):
        try:
            if digest(getter(target)) != files[target]:
                return f'{target}: live bytes differ from uploaded artifact'
        except Exception as error:
            return f'{target}: {error}'
        return None

    # Check release identity before and after the batch to detect deploy races.
    first = check('/release.json')
    if first:
        return [first]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        errors = [error for error in pool.map(check, sorted(set(files) - {'/release.json'})) if error]
    last = check('/release.json')
    return errors + ([last] if last else [])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=('manifest', 'verify'))
    parser.add_argument('--site', type=Path, default=Path('_site'))
    parser.add_argument('--sha', required=True)
    parser.add_argument('--retries', type=int, default=1)
    parser.add_argument('--delay', type=int, default=10)
    args = parser.parse_args()
    if args.mode == 'manifest':
        print(json.dumps(make_manifest(args.site, args.sha), separators=(',', ':')))
        return 0
    manifest = json.loads(os.environ['RUNTIME_PROOF_MANIFEST'])
    for attempt in range(max(1, args.retries)):
        errors = verify_manifest(manifest, args.sha)
        if not errors:
            print(f'Live runtime proof PASS: {len(manifest["files"])} exact responses at {args.sha}')
            return 0
        print('\n'.join(errors), file=sys.stderr)
        if attempt + 1 < args.retries:
            time.sleep(args.delay)
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
