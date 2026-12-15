#!/usr/bin/env python3
"""Запускает html-validate по HTML проекта (без node_modules).

Правила и исключения стилевых проверок — в `.htmlvalidate.json`. Список файлов
собирается здесь, потому что html-validate v11 не умеет исключать каталоги
через конфиг: при запуске с каталогом он заходит в node_modules.

Run:
    python3 scripts/run_html_validate.py
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

if __package__:
    from .source_scope import LAB_ROOT, is_lab_source
else:
    from source_scope import LAB_ROOT, is_lab_source

ROOT = Path(__file__).resolve().parents[1]
# Run the pinned package's CLI with Node, rather than npm's platform-specific
# shell shim (.bin/html-validate is not an executable on Windows).
BIN = ROOT / "node_modules" / "html-validate" / "bin" / "html-validate.mjs"


# Generated evidence and Pages output are not authored source. Only
# root-level output directories are excluded; similarly named directories
# inside public routes still receive full HTML validation.
GENERATED_ROOTS = frozenset({
    '_site', 'playwright-report', 'test-results', 'audit',
    '.audit', 'coverage', '_mockups', '_review_screens',
})


def is_source_html(relative: Path) -> bool:
    parts = relative.parts
    return (bool(parts)
            and not is_lab_source(relative)
            and parts[0] not in GENERATED_ROOTS
            and not {'.git', 'node_modules'}.intersection(parts))


def main() -> int:
    if not BIN.exists():
        print("html-validate не установлен: выполните npm ci", file=sys.stderr)
        return 1
    files = sorted(
        str(path.relative_to(ROOT))
        for path in ROOT.rglob("*.html")
        if is_source_html(path.relative_to(ROOT))
    )
    if not files:
        print("HTML-файлы не найдены", file=sys.stderr)
        return 1
    result = subprocess.run(["node", str(BIN), "--config", ".htmlvalidate.json", *files], cwd=ROOT)
    if result.returncode == 0:
        print(f"html-validate OK: {len(files)} документов без нарушений")
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
