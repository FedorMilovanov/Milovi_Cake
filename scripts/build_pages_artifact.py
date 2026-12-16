#!/usr/bin/env python3
"""Build the exact GitHub Pages payload into `_site/`.

The artifact is allowlisted: source, tests, templates, reports and repository
control files never become public web paths. A release witness binds the live
site to the exact Git commit promoted by Actions.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

if __package__:
    from .source_scope import LAB_ROOT, is_lab_source
else:
    from source_scope import LAB_ROOT, is_lab_source
from release_identity import release_sha

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '_site'

ROOT_EXACT = {
    'CNAME',
    'sw.js',
    'manifest.json',
}
ROOT_SUFFIXES = {
    '.html', '.txt', '.xml', '.svg', '.png', '.ico', '.jpg', '.jpeg',
    '.webp', '.avif', '.webmanifest',
}
# [r38] Внутренние листы «до → после» по раундам лежат в корне репозитория для
# docs/MOBILE_AUDIT_2026-11-16.md, но ни одна страница на них не ссылается, а
# суммарно это ~18 MB. Публиковать их в Pages незачем: artifact несёт только
# рантайм. Исключение точечное, по имени файла, и не трогает иконки PWA.
ARTIFACT_EXCLUDE = re.compile(r'^sheet-[0-9a-z-]*\.png$')
RUNTIME_DIRS = {
    'korporativnye-torty',
    'css',
    'js',
    'img',
    'fonts',
    'assets',
    'gallery',
    'meringue-roll',
    'certificates',
    'call',
    'zakazat-tort-spb',
    'tort-s-dostavkoy',
    'tort-na-den-rozhdeniya',
    'bento-torty',
    'detskie-torty',
    'svadebnye-torty',
    'o-konditere',
    'dostavka-i-oplata',
    'otzyvy',
    'privacy',
    'prigorody',
}
FORBIDDEN_PARTS = {
    '.git', '.github', 'node_modules', '__pycache__', 'playwright-report',
    'test-results', '_mockups', '_review_screens', 'audit', '_site',
}
PRIGORODY_SOURCE_ONLY = {'_template.html', '_cities.csv', 'build.py'}
# Входные данные сборки, а не веб-файлы: полные шрифты для
# `scripts/subset_fonts.py` и манифест покрытия для тестов.
FONTS_SOURCE_ONLY = {'source', 'subset-manifest.json'}


def copy_file(source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)


def copy_runtime_dir(name: str) -> int:
    source_root = ROOT / name
    if not source_root.exists():
        return 0
    copied = 0
    for source in sorted(source_root.rglob('*')):
        if not source.is_file():
            continue
        relative = source.relative_to(ROOT)
        if any(part in FORBIDDEN_PARTS for part in relative.parts):
            continue
        if name == 'prigorody' and source.name in PRIGORODY_SOURCE_ONLY:
            continue
        if name == 'fonts' and relative.parts[1] in FONTS_SOURCE_ONLY:
            continue
        if source.suffix in {'.py', '.pyc', '.csv', '.md'}:
            continue
        copy_file(source, OUT / relative)
        copied += 1
    return copied


def main() -> int:
    argparse.ArgumentParser(description='Build the Pages artifact into the fixed _site/ directory.').parse_args()
    resolved_sha = release_sha()
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    copied = 0
    for source in sorted(ROOT.iterdir()):
        if not source.is_file():
            continue
        if ARTIFACT_EXCLUDE.match(source.name):
            continue
        if source.name in ROOT_EXACT or source.suffix.lower() in ROOT_SUFFIXES:
            copy_file(source, OUT / source.name)
            copied += 1

    if LAB_ROOT in RUNTIME_DIRS:
        raise ValueError('Development lab must never enter the public runtime allowlist')
    for directory in sorted(RUNTIME_DIRS):
        copied += copy_runtime_dir(directory)

    (OUT / '.nojekyll').touch()

    # One witness for the two opt-in LCP pages; the source of truth remains the
    # same release.json. Inject only into the sanitized payload, not source HTML.
    for route in ('index.html', 'bento-torty/index.html'):
        page = OUT / route
        html = page.read_text('utf-8')
        if html.count('</head>') != 1 or 'name="milovi-release-sha"' in html:
            raise ValueError(f'{route}: release meta injection is not unique')
        html = html.replace('</head>',
                            f'  <meta name="milovi-release-sha" content="{resolved_sha}">\n</head>', 1)
        page.write_bytes(html.encode('utf-8'))

    # Keep readable scripts in source; minify only the deployed Pages artifact.
    # Also derive the SW cache namespace and HTML script revisions from bytes.
    subprocess.run(['node', str(ROOT / 'scripts/minify_pages_js.cjs')],
                   cwd=ROOT, check=True)

    release = {
        'repository': 'FedorMilovanov/Milovi_Cake',
        'sha': resolved_sha,
    }
    # Generated witnesses are hashed by the SW and live byte proof. Never
    # translate their LF to the host platform's native line ending.
    (OUT / 'release.json').write_bytes(
        (json.dumps(release, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8'),
    )

    print(f'Pages artifact built: {copied} source files + .nojekyll + release.json')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
