#!/usr/bin/env python3
"""Fail-closed static accessibility/conformance guards promoted from forensic findings."""
from __future__ import annotations

import html.parser
import sys
from pathlib import Path

if __package__:
    from .source_scope import LAB_ROOT, is_lab_source
else:
    from source_scope import LAB_ROOT, is_lab_source

ROOT = Path(__file__).resolve().parents[1]
# _mockups/: dev-only prototypes (gitignored, not deployed) — same convention as scripts/audit.py
EXCLUDED = {'.git', 'node_modules', '_site', '_mockups', 'playwright-report', 'test-results', 'audit'}


class GuardParser(html.parser.HTMLParser):
    def __init__(self, rel: str) -> None:
        super().__init__(convert_charrefs=True)
        self.rel = rel
        self.errors: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        data = dict(attrs)
        line = self.getpos()[0]
        if tag == 'input' and data.get('type', '').lower() == 'hidden':
            aria = sorted(name for name, _value in attrs if name and name.lower().startswith('aria-'))
            if aria:
                self.errors.append(f'{self.rel}:{line}: hidden input must not carry ARIA attributes: {aria}')

        if data.get('id') == 'cartDrawer':
            if 'inert' not in data or data.get('aria-hidden') != 'true':
                self.errors.append(f'{self.rel}:{line}: initially closed cart must be inert and aria-hidden')
            if data.get('role') != 'dialog' or data.get('aria-labelledby') != 'cartDrawerTitle':
                self.errors.append(f'{self.rel}:{line}: cart dialog must name its visible heading')

        classes = set((data.get('class') or '').split())
        if 'calc-result-collapsed-arrow' in classes and 'aria-label' in data:
            self.errors.append(f'{self.rel}:{line}: decorative calculator arrow must not use aria-label')
        if 'calc-approx-badge' in classes and 'aria-label' in data:
            self.errors.append(f'{self.rel}:{line}: decorative approximation badge must not use aria-label')

        # Lighthouse label-content-name-mismatch regression: the accessible name
        # must contain the same visible provider/rating text rendered by the badge.
        if 'map-badge-yandex' in classes and data.get('aria-label') != 'Яндекс Карты ★ 4.8':
            self.errors.append(f'{self.rel}:{line}: Yandex map badge accessible name must match visible text')
        if 'map-badge-google' in classes and data.get('aria-label') != 'Google Maps ★ 4.7':
            self.errors.append(f'{self.rel}:{line}: Google map badge accessible name must match visible text')

        # label-content-name-mismatch на /meringue-roll/: имя тега города не содержало
        # ни названия города, ни цены, то есть весь видимый текст был вне имени.
        if 'mr-city-tag' in classes:
            label = data.get('aria-label') or ''
            if not label:
                self.errors.append(f'{self.rel}:{line}: city tag must not drop its accessible name')


def require_text(path: str, needles: tuple[str, ...]) -> list[str]:
    text = (ROOT / path).read_text('utf-8', errors='replace')
    return [f'{path}: missing permanent accessibility contract {needle!r}' for needle in needles if needle not in text]


def main() -> int:
    errors: list[str] = []
    pages: list[Path] = []
    for path in ROOT.rglob('*.html'):
        rel_parts = path.relative_to(ROOT).parts
        if is_lab_source(path.relative_to(ROOT)) or any(part in EXCLUDED for part in rel_parts):
            continue
        pages.append(path)
        parser = GuardParser(path.relative_to(ROOT).as_posix())
        try:
            parser.feed(path.read_text('utf-8', errors='replace'))
        except Exception as exc:
            errors.append(f'{path.relative_to(ROOT)}: parser failure: {exc}')
        errors.extend(parser.errors)

    # Keep confirmed contrast fixes local instead of weakening global brand tokens.
    errors.extend(require_text('privacy/index.html', (
        '.privacy-page a{color:#8a5723}',
        '.privacy-page__lead{font-size:20px;max-width:760px;color:#725f50}',
        'html[data-theme="dark"] .privacy-page a{color:#e8b87a}',
    )))
    errors.extend(require_text('prigorody/_template.html', (
        ':root:not([data-theme="dark"]) .prigorody-page .calc-opt.selected{color:#2c1a10}',
        ':root:not([data-theme="dark"]) .prigorody-page .calc-stepper-val{color:#8a5723}',
        ':root:not([data-theme="dark"]) .prigorody-page .nearby-city-card__info{color:#725f50}',
    )))

    # Preserve the hub's working theme control without requiring its retired
    # independent toggle implementation. The shared prepaint authority must
    # expose the action, update the root, and keep the accessible label current.
    errors.extend(require_text('prigorody/index.html', (
        'id="themeToggleBtn"',
        'onclick="toggleTheme()"',
        'id="mc-theme-bootstrap"',
        "window.toggleTheme = function(){ window.setTheme(",
        "window.setTheme = function(theme){ applyTheme(theme, true); }",
        "root.setAttribute('data-theme', next)",
        "button.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему')",
        "meta.setAttribute('content', dark ? meta.dataset.dark : meta.dataset.light)",
    )))
    # /certificates/: палитра проходила по контрасту только на тёмном фоне.
    # Золото #c9934a на кремовом #f5f0e8 давало 2.39:1, приглушённый #9a7a62 — 3.47:1.
    errors.extend(require_text('certificates/index.html', (
        '--gold: #896029;',
        '--text-muted: #7d634f;',
        '.breadcrumb span:not([aria-current]) { opacity: 0.5; }',
        '.cert-footer .mc-consent-trigger { color: var(--text-muted); }',
    )))
    certificates = (ROOT / 'certificates/index.html').read_text('utf-8', errors='replace')
    if 'aria-label="Открыть сертификат' in certificates:
        errors.append('certificates/index.html: card accessible name must come from its content, not a shortened aria-label')

    # /meringue-roll/: приглушённый текст футера был 4.35:1 при пороге 4.5.
    errors.extend(require_text('meringue-roll/index.html', (
        '--muted:   rgba(237,224,204,0.56);',
    )))

    # Меню (r44) описано одним блоком в css/mc-2026.css — гард на фирменную
    # типографику пунктов переехал вместе с правилом.
    errors.extend(require_text('css/mc-2026.css', (
        '.mobile-menu-nav a{font-family:',
    )))
    errors.extend(require_text('css/style.css', (
        '.cart-close{background:transparent',
        'width:44px;height:44px',
        '[data-theme="dark"] .bridal-panel{',
        '[data-theme="dark"] .bento-seg{',
        '[data-theme="dark"] .about-compact-block h3{',
    )))
    suburb_template = (ROOT / 'prigorody/_template.html').read_text('utf-8', errors='replace')
    if '>закрыть</span>' in suburb_template:
        errors.append('prigorody/_template.html: cart close must remain icon-only; accessible name belongs in aria-label')

    if errors:
        print('Static accessibility/conformance guard FAILED:', file=sys.stderr)
        for error in errors:
            print(f'- {error}', file=sys.stderr)
        return 1
    print(f'Static accessibility/conformance guard OK: {len(pages)} HTML documents')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
