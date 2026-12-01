#!/usr/bin/env python3
"""Достать из артефакта Lighthouse CI те числа, которые видит раннер.

Зачем это существует
---------------------
Песочница, в которой идёт расследование, не открывает прод и не скачивает
артефакты GitHub Actions: `api.github.com` отвечает, а блоб-хост, куда
`gh run download` редиректит, обрывается на TLS (`SSL_ERROR_SYSCALL`).
Раннер Actions может и то, и другое. Поэтому разбор чисел раннера делается
там же (`.github/workflows/runner-lhr.yml`), а результат коммитится в ветку:
ветка — единственный канал, который виден с обеих сторон.

Скрипт читает каталог с LHR (так их раскладывает lighthouse-ci-action),
достаёт метрики, состояние машины, разбивку main-thread и длинные задачи,
и даёт диагностическую оценку TBT из опубликованных long-tasks. Это не
точный повтор Lantern: округлённые audit items не заменяют исходный trace.
Для бюджета используется только reported TBT самого Lighthouse.

Usage:
    python3 scripts/runner_lhr_extract.py <dir-with-lhr> --out <file.json>
    python3 scripts/runner_lhr_extract.py --self-test
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from collections import Counter
from pathlib import Path

# Порог, с которого задача считается длинной (как в Lighthouse).
LONG_TASK_MS = 50.0


def tbt_from_long_tasks(tasks: list[dict], window_start: float | None,
                        window_end: float | None) -> float:
    """Приближённый TBT из audit items по правилу обрезания длинных задач.

    Задача обрезается до окна [симулированный FCP, симулированный TTI],
    из обрезанной длины вычитается 50 мс; всё, что вне окна, не считается.
    """
    if window_start is None or window_end is None:
        return 0.0
    total = 0.0
    for task in tasks:
        # В LHR поле называется startTime; компактный вид ниже — start.
        start = float(task.get("startTime", task.get("start")) or 0.0)
        duration = float(task.get("duration") or 0.0)
        if duration < LONG_TASK_MS:
            continue
        begin = max(start, window_start)
        end = min(start + duration, window_end)
        total += max(0.0, max(0.0, end - begin) - LONG_TASK_MS)
    return round(total, 1)


def numeric(lhr: dict, audit_id: str, precision: int = 1) -> float | None:
    audit = (lhr.get("audits") or {}).get(audit_id) or {}
    value = audit.get("numericValue")
    return round(float(value), precision) if isinstance(value, (int, float)) else None


def audit_items(lhr: dict, audit_id: str) -> list[dict]:
    audit = (lhr.get("audits") or {}).get(audit_id) or {}
    details = audit.get("details") or {}
    items = details.get("items")
    return items if isinstance(items, list) else []


def lcp_element(lhr: dict) -> dict:
    """Keep legacy simulated phases separate from modern observed trace phases."""
    observed_node = ""
    observed_phases = {}
    for item in audit_items(lhr, "lcp-phases-insight"):
        if item.get("type") == "node" and not observed_node:
            observed_node = item.get("snippet") or ""
        if item.get("type") != "table":
            continue
        for row in item.get("items") or []:
            phase, duration = row.get("phase"), row.get("duration")
            if (isinstance(phase, str) and isinstance(duration, (int, float))
                    and not isinstance(duration, bool) and math.isfinite(duration) and duration >= 0):
                observed_phases[phase] = round(duration, 1)

    # Legacy phases are simulated; preserve their original keys and meaning.
    node = ""
    phases = {}
    for item in audit_items(lhr, "largest-contentful-paint-element"):
        for row in item.get("items") or []:
            if not node:
                node = (row.get("node") or {}).get("snippet") or ""
            phase, timing = row.get("phase"), row.get("timing")
            if (isinstance(phase, str) and isinstance(timing, (int, float))
                    and not isinstance(timing, bool) and math.isfinite(timing) and timing >= 0):
                phases[phase] = round(timing, 1)
    return {"snippet": node or observed_node, "phases": phases,
            "observed_phases": observed_phases}


def main_thread(lhr: dict) -> dict:
    """Куда ушёл главный поток: суммы по группам и итог."""
    groups: dict[str, float] = {}
    total = 0.0
    for item in audit_items(lhr, "mainthread-work-breakdown"):
        group = str(item.get("groupLabel") or item.get("group") or "other")
        value = float(item.get("duration") or 0.0)
        groups[group] = round(groups.get(group, 0.0) + value, 1)
        total += value
    return {"total_ms": round(total, 1), "by_group_ms": groups}


def observed_metrics(lhr: dict) -> dict:
    """Наблюдённые значения из trace — до всякой симуляции.

    В LHR они лежат не отдельными аудитами, а внутри audits.metrics,
    поэтому их нельзя читать через numeric(): numericValue там — это уже
    симулированное значение, и подмена одного другим искажает вывод.
    """
    items = audit_items(lhr, "metrics")
    if not items:
        return {}
    row = items[0]
    mapping = {
        "fcp": "observedFirstContentfulPaint",
        "lcp": "observedLargestContentfulPaint",
        "tbt": "observedTotalBlockingTime",
        "load": "observedLoad",
        "dom_content_loaded": "observedDomContentLoaded",
        "si": "observedSpeedIndex",
        "first_paint": "observedFirstPaint",
        "first_meaningful_paint": "observedFirstMeaningfulPaint",
    }
    result = {}
    for key, field in mapping.items():
        value = row.get(field)
        result[key] = round(float(value), 1) if isinstance(value, (int, float)) else None
    return result


def savings(lhr: dict, audit_id: str, key: str = "wastedMs") -> dict:
    """Сколько аудит обещает сэкономить — с числом затронутых ресурсов."""
    audit = (lhr.get("audits") or {}).get(audit_id) or {}
    items = audit_items(lhr, audit_id)
    total = 0.0
    for item in items:
        value = item.get(key)
        if isinstance(value, (int, float)):
            total += float(value)
    details = audit.get("details") or {}
    extra = details.get("overallSavingsMs", details.get("overallSavingsBytes"))
    return {
        "items": len(items),
        "sum": round(total, 1),
        "overall": round(float(extra), 1) if isinstance(extra, (int, float)) else None,
    }


def network_tail(lhr: dict, limit: int = 16) -> list[dict]:
    """Что приезжает последним.

    Нужно, чтобы отличить «страница долго не рисуется» от «ресурс долго едет»:
    без списка временных меток обе версии одинаково правдоподобны.
    """
    rows = []
    for item in audit_items(lhr, "network-requests"):
        end = item.get("networkEndTime")
        start = item.get("networkRequestTime")
        if not isinstance(end, (int, float)):
            continue
        url = str(item.get("url") or "")
        for prefix in ("https://milovicake.ru", "https://fonts.googleapis.com",
                       "https://fonts.gstatic.com"):
            url = url.replace(prefix, "")
        rows.append({
            "url": url[:90],
            "type": str(item.get("resourceType") or ""),
            "start": round(float(start or 0.0), 1),
            "end": round(float(end), 1),
            "bytes": item.get("transferSize"),
            "priority": item.get("priority"),
            "status": item.get("statusCode"),
        })
    rows.sort(key=lambda row: row["end"], reverse=True)
    return rows[:limit]


def transfer_by_resource_type(lhr: dict) -> dict:
    """Observed per-resource HTTP transfer, not the static concatenated gzip proxy.

    Lighthouse network-requests.transferSize may include HTTP overhead; cached
    requests need separate interpretation. Never equate this with source bytes.
    """
    buckets: dict[str, int] = {}
    counted = 0
    for request in audit_items(lhr, "network-requests"):
        size = request.get("transferSize")
        if not isinstance(size, (int, float)) or size < 0:
            continue
        kind = str(request.get("resourceType") or "Other")
        buckets[kind] = buckets.get(kind, 0) + round(size)
        counted += 1
    return {
        "total_transfer_bytes": sum(buckets.values()),
        "by_type_bytes": dict(sorted(buckets.items())),
        "measured_requests": counted,
    }


def extract(lhr: dict) -> dict:
    tasks = [
        {
            "start": round(float(item.get("startTime") or 0.0), 1),
            "duration": round(float(item.get("duration") or 0.0), 1),
            "url": (item.get("url") or "")[:120],
        }
        for item in audit_items(lhr, "long-tasks")
    ]
    tasks.sort(key=lambda item: item["duration"], reverse=True)

    sim_fcp = numeric(lhr, "first-contentful-paint")
    sim_tti = numeric(lhr, "interactive")
    reported_tbt = numeric(lhr, "total-blocking-time")

    environment = lhr.get("environment") or {}
    # Lighthouse serializes the effective collection settings as configSettings.
    # Keep the old key only for historical exports, never ahead of the real key.
    settings = lhr.get("configSettings") or lhr.get("settings") or {}

    return {
        "url": lhr.get("finalDisplayedUrl") or lhr.get("finalUrl") or lhr.get("requestedUrl"),
        "fetch_time": lhr.get("fetchTime"),
        "lighthouse_version": lhr.get("lighthouseVersion"),
        "chrome": environment.get("hostUserAgent"),
        "benchmark_index": environment.get("benchmarkIndex"),
        "cpu_slowdown": (settings.get("throttling") or {}).get("cpuSlowdownMultiplier"),
        "throttling_method": settings.get("throttlingMethod"),
        "run_warnings": lhr.get("runWarnings") or [],
        "metrics": {
            "fcp": sim_fcp,
            "lcp": numeric(lhr, "largest-contentful-paint"),
            "tbt": reported_tbt,
            "tti": sim_tti,
            "si": numeric(lhr, "speed-index"),
            "cls": numeric(lhr, "cumulative-layout-shift", 6),
            "max_potential_fid": numeric(lhr, "max-potential-fid"),
        },
        "observed": observed_metrics(lhr),
        "tbt_window": {
            "start": sim_fcp,
            "end": sim_tti,
            "recomputed": tbt_from_long_tasks(tasks, sim_fcp, sim_tti),
            "reported": reported_tbt,
        },
        "long_tasks": tasks[:12],
        "main_thread": main_thread(lhr),
        "lcp_element": lcp_element(lhr),
        "bytes": {
            "total": numeric(lhr, "total-byte-weight"),
            "requests": len(audit_items(lhr, "network-requests")),
            "observed_network_transfer": transfer_by_resource_type(lhr),
        },
        "network": network_tail(lhr),
        "blocking": {
            "render_blocking": savings(lhr, "render-blocking-resources", "wastedMs"),
            "unused_css": savings(lhr, "unused-css-rules", "wastedBytes"),
            "bootup_js_ms": numeric(lhr, "bootup-time"),
            "non_composited_animations": len(audit_items(lhr, "non-composited-animations")),
            "dom_elements": (audit_items(lhr, "dom-size") or [{}])[0].get("value")
            if audit_items(lhr, "dom-size") else None,
        },
    }


def is_lhr(payload: object) -> bool:
    return isinstance(payload, dict) and "audits" in payload and "lighthouseVersion" in payload


def extract_dir(root: Path) -> dict:
    reports, failures, duplicates = [], [], []
    seen = {}
    for path in sorted(root.rglob("*.json")):
        try:
            payload = json.loads(path.read_text("utf-8"))
        except (OSError, ValueError) as exc:
            failures.append({"file": str(path), "error": str(exc)})
            continue
        if not is_lhr(payload):
            continue
        try:
            if payload.get("runtimeError"):
                raise ValueError(f"Lighthouse runtime error: {payload['runtimeError']}")
            url = payload.get("finalDisplayedUrl") or payload.get("finalUrl") or payload.get("requestedUrl")
            identity = (url, payload.get("fetchTime"))
            if not all(isinstance(value, str) and value for value in identity):
                raise ValueError("LHR needs a URL and fetchTime to identify an independent run")
            if identity in seen:
                previous, source = seen[identity]
                if previous != payload:
                    raise ValueError(f"conflicting LHR copies for {identity!r}: {source}")
                duplicates.append({"file": str(path), "duplicate_of": source})
                continue
            settings = payload.get("configSettings") or payload.get("settings") or {}
            if not settings.get("throttlingMethod") or not (settings.get("throttling") or {}).get("cpuSlowdownMultiplier"):
                raise ValueError("LHR collection method and CPU multiplier are missing")
            reports.append(extract(payload))
            seen[identity] = (payload, str(path))
        except (KeyError, TypeError, ValueError) as exc:
            failures.append({"file": str(path), "error": f"{type(exc).__name__}: {exc}"})
    if not reports:
        failures.append({"file": str(root), "error": "no valid independent Lighthouse reports"})
    return {"reports": reports, "failures": failures, "duplicates": duplicates}



def expected_workflow_urls(path: Path) -> list[str]:
    workflow = path.read_text("utf-8")
    marker = "          urls: |\n"
    if workflow.count(marker) != 1:
        raise ValueError("expected exactly one Lighthouse workflow URL list")
    block = workflow.split(marker, 1)[1].split("          configPath:", 1)[0]
    urls = re.findall(r"^\s+(https://\S+)$", block, re.M)
    if not urls or len(set(urls)) != len(urls):
        raise ValueError("empty or duplicate Lighthouse workflow URLs")
    return urls


def validate_matrix(payload: dict, expected_urls: list[str], runs: int = 3) -> list[str]:
    """Fail closed on omitted routes, unexpected routes and invalid measurements."""
    errors = []
    counts = Counter(report["url"] for report in payload["reports"])
    expected = Counter({url: runs for url in expected_urls})
    for url in sorted(counts.keys() | expected.keys()):
        if counts[url] != expected[url]:
            errors.append(f"{url}: expected {expected[url]} independent reports, found {counts[url]}")
    for report in payload["reports"]:
        fields = {key: report["metrics"].get(key) for key in ("fcp", "lcp", "tbt", "cls")}
        fields["total-byte-weight"] = report["bytes"].get("total")
        for key, value in fields.items():
            if (not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value)
                    or value < 0 or (key in ("fcp", "lcp", "total-byte-weight") and value == 0)):
                errors.append(f"{report['url']} {report['fetch_time']}: missing/invalid {key}")
    return errors


def self_test() -> int:
    """Оба красных рана 306ec5b должны пересчитаться в те же миллисекунды."""
    svadebnye = {
        "audits": {
            "first-contentful-paint": {"numericValue": 1114.0},
            "interactive": {"numericValue": 2004.0},
            "total-blocking-time": {"numericValue": 690.0},
            "long-tasks": {"details": {"items": [
                {"startTime": 1622.0, "duration": 403.0},
                {"startTime": 1208.0, "duration": 215.0},
                {"startTime": 1423.0, "duration": 199.0},
                {"startTime": 1021.0, "duration": 187.0},
                {"startTime": 909.0, "duration": 112.0},
                {"startTime": 816.0, "duration": 72.0},
            ]}},
        },
    }
    bento = {
        "audits": {
            "first-contentful-paint": {"numericValue": 1114.0},
            "interactive": {"numericValue": 2143.0},
            "total-blocking-time": {"numericValue": 730.0},
            "long-tasks": {"details": {"items": [
                {"startTime": 1774.0, "duration": 382.0},
                {"startTime": 1485.0, "duration": 289.0},
                {"startTime": 1350.0, "duration": 135.0},
                {"startTime": 1221.0, "duration": 129.0},
                {"startTime": 865.0, "duration": 311.0},
            ]}},
        },
    }

    failures = 0
    legacy_lcp = {"details": {"items": [{"items": [
        {"node": {"snippet": "<img legacy>"}},
        {"phase": "TTFB", "timing": 12.34},
        {"phase": "missing"},
    ]}]}}
    modern_lcp = {"details": {"items": [
        {"type": "table", "items": [
            {"phase": "timeToFirstByte", "duration": 12.34},
            {"phase": "elementRenderDelay", "duration": 56.78},
            {"phase": "resourceLoadDelay", "duration": 0},
            {"phase": "missing"},
            {"phase": "invalid", "duration": float("nan")},
        ]},
        {"type": "node", "snippet": "<img modern>"},
    ]}}
    for name, audits, expected_lcp in (
        ("modern", {"lcp-phases-insight": modern_lcp},
         {"snippet": "<img modern>", "phases": {}, "observed_phases": {"timeToFirstByte": 12.3, "elementRenderDelay": 56.8, "resourceLoadDelay": 0}}),
        ("legacy", {"largest-contentful-paint-element": legacy_lcp},
         {"snippet": "<img legacy>", "phases": {"TTFB": 12.3}, "observed_phases": {}}),
        ("both separated", {"lcp-phases-insight": modern_lcp, "largest-contentful-paint-element": legacy_lcp},
         {"snippet": "<img legacy>", "phases": {"TTFB": 12.3}, "observed_phases": {"timeToFirstByte": 12.3, "elementRenderDelay": 56.8, "resourceLoadDelay": 0}}),
        ("missing", {}, {"snippet": "", "phases": {}, "observed_phases": {}}),
    ):
        ok = lcp_element({"audits": audits}) == expected_lcp
        failures += not ok
        print(f"  LCP {name}: {'PASS' if ok else 'FAIL'}")
    synthetic = {
        "audits": {"network-requests": {"details": {"items": [
            {"resourceType": "Script", "transferSize": 120},
            {"resourceType": "Script", "transferSize": 130},
            {"resourceType": "Stylesheet", "transferSize": 240},
            {"resourceType": "Image", "transferSize": None},
        ]}}}
    }
    transfer = transfer_by_resource_type(synthetic)
    if transfer != {
        "total_transfer_bytes": 490,
        "by_type_bytes": {"Script": 250, "Stylesheet": 240},
        "measured_requests": 3,
    }:
        failures += 1
        print("  resource transfer by type self-test FAIL", transfer)
    for name, lhr, expected, tolerance in (
        ("svadebnye", svadebnye, 690.0, 0.0),
        ("bento", bento, 730.0, 5.0),
    ):
        result = extract(lhr)
        got = result["tbt_window"]["recomputed"]
        delta = abs(got - expected)
        status = "ok" if delta <= tolerance else "FAIL"
        if status == "FAIL":
            failures += 1
        print(f"  {name:10s} recomputed {got:6.1f} | reported {expected:6.1f} | "
              f"delta {delta:4.1f} | {status}")

    import copy
    urls = ["https://example.test/", "https://example.test/meringue-roll/"]
    valid = {"reports": [
        {"url": url, "fetch_time": f"run-{i}", "metrics": {"fcp": 1000, "lcp": 2000, "tbt": 50, "cls": 0.01},
         "bytes": {"total": 123456}}
        for url in urls for i in range(3)
    ]}
    missing = {"reports": valid["reports"][:3]}
    extra = {"reports": valid["reports"] + [valid["reports"][0]]}
    wrong = copy.deepcopy(valid)
    wrong["reports"][0]["url"] = "https://example.test/wrong/"
    invalid = copy.deepcopy(valid)
    invalid["reports"][0]["metrics"]["lcp"] = None
    invalid["reports"][1]["metrics"]["tbt"] = float("nan")
    cases = [("complete", valid, False), ("missing route", missing, True),
             ("extra run", extra, True), ("unexpected route", wrong, True),
             ("invalid metrics", invalid, True), ("empty", {"reports": []}, True)]
    for name, payload, rejected in cases:
        got = bool(validate_matrix(payload, urls))
        if got != rejected:
            failures += 1
        print(f"  matrix {name}: {'PASS' if got == rejected else 'FAIL'}")
    print("self-test PASS" if not failures else "self-test FAIL")
    return 1 if failures else 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", nargs="?", help="каталог с LHR из lighthouse-results")
    parser.add_argument("--out", help="куда записать компактный JSON")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--expect-workflow", type=Path, help="require three independent valid reports for every exact URL in this workflow")
    args = parser.parse_args(argv)

    if args.self_test:
        return self_test()
    if not args.source:
        parser.error("нужен каталог с LHR или --self-test")

    root = Path(args.source)
    if not root.is_dir():
        print(f"нет каталога: {root}", file=sys.stderr)
        return 2

    payload = extract_dir(root)
    payload["source_dir"] = str(root)
    if args.expect_workflow:
        try:
            expected = expected_workflow_urls(args.expect_workflow)
            errors = validate_matrix(payload, expected)
        except (OSError, ValueError) as exc:
            errors = [str(exc)]
        for error in errors:
            payload["failures"].append({"file": str(args.expect_workflow), "error": error})
            print(f"Matrix validation: {error}", file=sys.stderr)
        if not errors and not payload["failures"]:
            print(f"Complete Lighthouse matrix: {len(expected)} URLs x 3 independent valid reports")
            from statistics import median
            for url in expected:
                rows = [r for r in payload["reports"] if r["url"] == url]
                def med_max(key):
                    values = [r["metrics"][key] for r in rows]
                    return f"{median(values):.1f}/{max(values):.1f}"
                print(f"{url} | LCP {med_max('lcp')} | TBT {med_max('tbt')} | CLS max {max(r['metrics']['cls'] for r in rows):.6f} | bytes max {max(r['bytes']['total'] for r in rows):.0f} (median/max ms)")
    # ensure_ascii: сам LHR иногда содержит U+FFFD — Chrome обрезает snippet
    # посередине многобайтового символа. Экранирование сохраняет значение
    # байт-в-байт (JSON escape — тот же кодпоинт), но не кладёт в файл
    # литеральный U+FFFD, который запрещён scripts/audit.py.
    text = json.dumps(payload, ensure_ascii=True, indent=1, sort_keys=True)

    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text + "\n", "utf-8")
        print(f"written {out} ({len(payload['reports'])} отчётов, "
              f"{len(payload['failures'])} ошибок разбора)")
    else:
        print(text)

    return 1 if payload["failures"] else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
