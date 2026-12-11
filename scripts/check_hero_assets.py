#!/usr/bin/env python3
"""
Milovi Cake — hero asset quality contract (zero dependencies).

Зачем: кремовый фон hero — это почти плоский светлый градиент, самый
дорогой для кодеков участок кадра. При агрессивном квантовании он
рассыпается на 8x8/16x16 «квадратики» и шероховатости, которые видны
на ретине и усиливаются Ken Burns-зумом до scale(1.12).
PSNR такие блоки не ловит (амплитуда ошибки маленькая), поэтому
контракт держит нижнюю границу бит на пиксель (bpp) для каждого
breakpoint-ассета и сверяет геометрию с разметкой.

Проверяется:
  1. Наличие avif+webp пары для каждого десктопного breakpoint.
  2. Реальные размеры кадра (парсятся из WebP RIFF и AVIF ispe).
  3. bpp-пол: avif >= 0.028, webp >= 0.050 (текущая сборка: 0.036-0.045 и 0.063-0.102).
  4. Совпадение ширины в srcset (`...1440w`) с реальной шириной файла.
  5. Равенство размеров avif и webp (иначе разъезд композиции при смене формата).
  6. Единый aspect ratio всех hero-ассетов (нет «съехавшего» кадра).

Usage: python3 scripts/check_hero_assets.py
Exit:  0 — всё сходится, 1 — нарушение контракта.
"""
from __future__ import annotations

import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

HERO_DIR = ROOT / "img"
HERO_STEM = "hero-desk-cream"
HTML_CANDIDATES = [ROOT / "index.html"]

# Пол по bpp: заведомо выше «блочного» режима и ниже текущей сборки,
# чтобы не мешать будущим кадрам с более плоским фоном.
MIN_BPP = {"avif": 0.028, "webp": 0.050}
# Допуск на соотношение сторон между breakpoint-ами.
ASPECT_TOLERANCE = 0.005


def webp_size(data: bytes) -> tuple[int, int] | None:
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    chunk = data[12:16]
    if chunk == b"VP8X":
        w = int.from_bytes(data[24:27], "little") + 1
        h = int.from_bytes(data[27:30], "little") + 1
        return w, h
    if chunk == b"VP8 ":
        if data[23:26] != b"\x9d\x01\x2a":
            return None
        w = int.from_bytes(data[26:28], "little") & 0x3FFF
        h = int.from_bytes(data[28:30], "little") & 0x3FFF
        return w, h
    if chunk == b"VP8L":
        bits = int.from_bytes(data[21:25], "little")
        w = (bits & 0x3FFF) + 1
        h = ((bits >> 14) & 0x3FFF) + 1
        return w, h
    return None


def _iter_boxes(data: bytes, start: int, end: int):
    pos = start
    while pos + 8 <= end:
        size, kind = struct.unpack(">I4s", data[pos:pos + 8])
        header = 8
        if size == 1:
            if pos + 16 > end:
                return
            size = struct.unpack(">Q", data[pos + 8:pos + 16])[0]
            header = 16
        elif size == 0:
            size = end - pos
        if size < header or pos + size > end:
            return
        yield kind, pos + header, pos + size
        pos += size


def avif_size(data: bytes) -> tuple[int, int] | None:
    """Ищем box `ispe` (ImageSpatialExtents) в ISO-BMFF-дереве AVIF."""
    if len(data) < 16 or data[4:8] != b"ftyp":
        return None

    def walk(start: int, end: int, depth: int = 0):
        if depth > 8:
            return None
        for kind, body, box_end in _iter_boxes(data, start, end):
            if kind == b"ispe":
                if body + 12 > len(data):
                    return None
                w, h = struct.unpack(">II", data[body + 4:body + 12])
                if w and h:
                    return w, h
            if kind in {b"meta", b"iprp", b"ipco", b"moov", b"trak", b"mdia", b"minf", b"stbl"}:
                inner = body + 4 if kind == b"meta" else body
                found = walk(inner, box_end, depth + 1)
                if found:
                    return found
            if kind == b"iprp":
                found = walk(body, box_end, depth + 1)
                if found:
                    return found
        return None

    return walk(0, len(data))


def dimensions(path: Path) -> tuple[int, int] | None:
    data = path.read_bytes()
    if path.suffix == ".webp":
        return webp_size(data)
    if path.suffix == ".avif":
        return avif_size(data)
    return None


def collect_breakpoints() -> list[int]:
    widths = set()
    for path in HERO_DIR.glob(f"{HERO_STEM}-*.*"):
        m = re.search(r"-(\d+)\.(avif|webp)$", path.name)
        if m:
            widths.add(int(m.group(1)))
    return sorted(widths)


def main() -> int:
    errors: list[str] = []
    notes: list[str] = []

    widths = collect_breakpoints()
    if not widths:
        print(f"FAIL: не найдено ни одного ассета {HERO_STEM}-<width>.{{avif,webp}} в img/")
        return 1

    frames: dict[int, dict[str, tuple[int, int]]] = {}
    for width in widths:
        frames[width] = {}
        for ext in ("avif", "webp"):
            path = HERO_DIR / f"{HERO_STEM}-{width}.{ext}"
            if not path.is_file():
                errors.append(f"{path.relative_to(ROOT)}: файл отсутствует (нужна пара avif+webp)")
                continue
            size = dimensions(path)
            if not size:
                errors.append(f"{path.relative_to(ROOT)}: не удалось прочитать размеры кадра")
                continue
            w, h = size
            if w != width:
                errors.append(f"{path.relative_to(ROOT)}: ширина {w}px не совпадает с именем/breakpoint {width}px")
            bpp = path.stat().st_size / float(w * h)
            floor = MIN_BPP[ext]
            if bpp < floor:
                errors.append(
                    f"{path.relative_to(ROOT)}: bpp {bpp:.4f} ниже пола {floor:.3f} — "
                    f"риск «квадратиков» на кремовом градиенте (файл {path.stat().st_size // 1024} KB)"
                )
            else:
                notes.append(f"{path.name}: {w}x{h}, {path.stat().st_size // 1024} KB, bpp {bpp:.4f} ok")
            frames[width][ext] = (w, h)

    for width, formats in frames.items():
        if len(formats) == 2 and formats["avif"] != formats["webp"]:
            errors.append(
                f"{HERO_STEM}-{width}: размеры avif {formats['avif']} и webp {formats['webp']} различаются"
            )

    completed = [v["avif"] for v in frames.values() if "avif" in v]
    if len(completed) > 1:
        base = completed[0][1] / completed[0][0]
        for w, h in completed[1:]:
            ratio = h / w
            if abs(ratio - base) / base > ASPECT_TOLERANCE:
                errors.append(
                    f"{HERO_STEM}: разные пропорции кадров ({base:.4f} vs {ratio:.4f}) — "
                    f"композиция «прыгнет» между breakpoint-ами"
                )

    html = next((p for p in HTML_CANDIDATES if p.is_file()), None)
    if html:
        text = html.read_text("utf-8", errors="replace")
        for ext in ("avif", "webp"):
            for width in widths:
                needle = f"{HERO_STEM}-{width}.{ext}"
                if needle not in text:
                    errors.append(f"index.html: {needle} не подключён в разметке")
        for match in re.finditer(rf"{HERO_STEM}-(\d+)\.(avif|webp)(?:\?v=[\w]+)?\s+(\d+)w", text):
            declared = int(match.group(3))
            actual = int(match.group(1))
            if declared != actual:
                errors.append(
                    f"index.html: дескриптор {declared}w у {HERO_STEM}-{actual}.{match.group(2)} "
                    f"не совпадает с реальной шириной {actual}px"
                )

    for note in notes:
        print(f"  · {note}")
    for error in errors:
        print(f"FAIL: {error}")
    if errors:
        print(f"\nHero asset contract: {len(errors)} нарушение(й).")
        return 1
    print(f"\nHero asset contract: {len(widths)} breakpoint(а), пол по bpp соблюдён.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
