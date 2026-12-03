#!/usr/bin/env python3
"""Paired, same-runner Lighthouse A/B: deployed WebP hero vs q60 AVIF candidate."""
from __future__ import annotations

import gzip
import json
import os
import shutil
import statistics
import subprocess
import time
from pathlib import Path

import numpy as np
from PIL import Image
import pillow_avif
from skimage.metrics import peak_signal_noise_ratio, structural_similarity

ROOT = Path.cwd()
BUILD = ROOT / "_site"
TMP = Path("/tmp/avif-sim-ab")
BASE = TMP / "baseline"
CANDIDATE = TMP / "candidate"
RUNS = TMP / "runs"
SOURCE = BUILD / "img" / "hero-poster-cake.webp"
AVIF_REL = Path("img/hero-poster-cake.avif")
OLD_SOURCE = '<source type="image/webp" srcset="img/hero-poster-cake.webp?v=20261116r22" />'
NEW_SOURCE = '<source type="image/avif" srcset="img/hero-poster-cake.avif" />\n      ' + OLD_SOURCE
ORDER = [
    ("baseline", 1), ("candidate", 1),
    ("candidate", 2), ("baseline", 2),
    ("baseline", 3), ("candidate", 3),
    ("candidate", 4), ("baseline", 4),
]


def run(command: list[str], *, timeout: int = 300) -> str:
    print("+", " ".join(str(part) for part in command), flush=True)
    result = subprocess.run(command, cwd=ROOT, text=True, capture_output=True, timeout=timeout)
    if result.stdout:
        print(result.stdout[-5000:], flush=True)
    if result.stderr:
        print(result.stderr[-5000:], flush=True)
    result.check_returncode()
    return result.stdout.strip()


def make_candidate() -> dict:
    if not SOURCE.is_file() or not (BUILD / "index.html").is_file():
        raise SystemExit("Pages build is missing the home HTML or exact deployed WebP")
    if BASE.exists():
        shutil.rmtree(BASE)
    if CANDIDATE.exists():
        shutil.rmtree(CANDIDATE)
    shutil.copytree(BUILD, BASE)
    shutil.copytree(BUILD, CANDIDATE)

    source_image = BASE / "img" / "hero-poster-cake.webp"
    candidate_image = CANDIDATE / AVIF_REL
    with Image.open(source_image) as opened:
        original = opened.convert("RGB")
        original.save(candidate_image, format="AVIF", quality=60, speed=6)
    with Image.open(candidate_image) as opened:
        encoded = opened.convert("RGB")
    if encoded.size != original.size:
        raise SystemExit(f"AVIF dimensions changed: {encoded.size} != {original.size}")

    original_array = np.asarray(original)
    encoded_array = np.asarray(encoded)
    ssim = float(structural_similarity(original_array, encoded_array, channel_axis=2, data_range=255))
    psnr = float(peak_signal_noise_ratio(original_array, encoded_array, data_range=255))

    html_path = CANDIDATE / "index.html"
    html = html_path.read_text(encoding="utf-8")
    if html.count(OLD_SOURCE) != 1:
        raise SystemExit(f"Expected exactly one protected hero WebP source, found {html.count(OLD_SOURCE)}")
    html_path.write_text(html.replace(OLD_SOURCE, NEW_SOURCE, 1), encoding="utf-8")
    if NEW_SOURCE not in html_path.read_text(encoding="utf-8"):
        raise SystemExit("AVIF picture source was not inserted")

    base_release = json.loads((BASE / "release.json").read_text(encoding="utf-8"))
    candidate_release = json.loads((CANDIDATE / "release.json").read_text(encoding="utf-8"))
    expected_sha = os.environ["GITHUB_SHA"]
    if base_release.get("sha") != expected_sha or candidate_release != base_release:
        raise SystemExit("Baseline/candidate release witnesses do not match the exact same checkout SHA")

    result = {
        "source": "img/hero-poster-cake.webp",
        "candidate": str(AVIF_REL),
        "dimensions": list(original.size),
        "webp_bytes": source_image.stat().st_size,
        "avif_bytes": candidate_image.stat().st_size,
        "byte_reduction_percent": round((1 - candidate_image.stat().st_size / source_image.stat().st_size) * 100, 2),
        "ssim": round(ssim, 6),
        "psnr_db": round(psnr, 3),
        "release_sha": expected_sha,
    }
    print("ASSET CANDIDATE:", json.dumps(result, ensure_ascii=False), flush=True)
    return result


def start_servers() -> tuple[list[subprocess.Popen], list[object], Path]:
    TMP.mkdir(parents=True, exist_ok=True)
    cert = TMP / "localhost.crt"
    key = TMP / "localhost.key"
    run([
        "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
        "-keyout", str(key), "-out", str(cert), "-subj", "/CN=localhost",
        "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
    ], timeout=60)
    processes: list[subprocess.Popen] = []
    handles: list[object] = []
    for label, root, port in [
        ("baseline", BASE, 4300),
        ("candidate", CANDIDATE, 4301),
    ]:
        log = open(TMP / f"{label}-server.log", "wb")
        handles.append(log)
        process = subprocess.Popen([
            "node", "scripts/serve_pages_artifact_h2.mjs",
            "--port", str(port), "--root", str(root),
            "--cert", str(cert), "--key", str(key),
        ], cwd=ROOT, stdout=log, stderr=subprocess.STDOUT)
        processes.append(process)

    for label, port, root in [
        ("baseline", 4300, BASE),
        ("candidate", 4301, CANDIDATE),
    ]:
        url = f"https://127.0.0.1:{port}/"
        for _ in range(30):
            check = subprocess.run([
                "curl", "-fsS", "--http2", "--cacert", str(cert), url + "release.json"
            ], capture_output=True, text=True)
            if check.returncode == 0:
                break
            if processes[0 if label == "baseline" else 1].poll() is not None:
                raise SystemExit(f"{label} HTTP/2 server exited before becoming ready")
            time.sleep(1)
        else:
            raise SystemExit(f"{label} HTTP/2 server did not become ready: {check.stderr}")

        headers = TMP / f"{label}-headers.txt"
        compressed = TMP / f"{label}-index.gz"
        run([
            "curl", "--fail", "--silent", "--show-error", "--http2", "--cacert", str(cert),
            "-H", "Accept-Encoding: gzip", "-D", str(headers), "-o", str(compressed), url,
        ])
        if "content-encoding: gzip" not in headers.read_text(encoding="utf-8").lower():
            raise SystemExit(f"{label} fixture did not serve gzip HTML")
        if gzip.decompress(compressed.read_bytes()) != (root / "index.html").read_bytes():
            raise SystemExit(f"{label} served HTML differs from the exact artifact")
        protocol = run([
            "curl", "--fail", "--silent", "--show-error", "--http2", "--cacert", str(cert),
            "-o", "/dev/null", "-w", "%{http_version}", url,
        ])
        if protocol != "2":
            raise SystemExit(f"{label} fixture did not negotiate HTTP/2: {protocol}")

    avif_headers = run([
        "curl", "--fail", "--silent", "--show-error", "--http2", "--cacert", str(cert),
        "-I", "https://127.0.0.1:4301/img/hero-poster-cake.avif",
    ])
    if "image/avif" not in avif_headers.lower():
        raise SystemExit("Candidate server did not return image/avif")
    return processes, handles, cert


def lcp_summary(report_path: Path, variant: str, pair: int) -> dict:
    report = json.loads(report_path.read_text(encoding="utf-8"))
    audits = report["audits"]
    lcp = audits["largest-contentful-paint"]["numericValue"]
    fcp = audits["first-contentful-paint"]["numericValue"]
    tbt = audits["total-blocking-time"]["numericValue"]
    cls = audits.get("cumulative-layout-shift", {}).get("numericValue", 0)
    element_items = audits.get("largest-contentful-paint-element", {}).get("details", {}).get("items", [])
    node = element_items[0].get("items", [{}])[0].get("node", {}) if element_items else {}
    phase_names = {
        "TTFB": "timeToFirstByte",
        "Load Delay": "resourceLoadDelay",
        "Load Time": "resourceLoadDuration",
        "Render Delay": "elementRenderDelay",
    }
    phases: dict[str, float] = {}
    if len(element_items) > 1:
        for entry in element_items[1].get("items", []):
            key = phase_names.get(entry.get("phase"))
            if key:
                phases[key] = float(entry["timing"])
    if not phases:
        for item in audits.get("lcp-phases-insight", {}).get("details", {}).get("items", []):
            if item.get("type") == "table":
                phases = {entry["phase"]: float(entry["duration"]) for entry in item.get("items", [])}
                break
    network_items = audits.get("network-requests", {}).get("details", {}).get("items", [])
    suffix = ".avif" if variant == "candidate" else ".webp"
    hero_requests = [item for item in network_items if "hero-poster-cake" in item.get("url", "")]
    chosen = [item for item in hero_requests if item.get("url", "").split("?")[0].endswith(suffix)]
    if not chosen:
        raise SystemExit(f"{variant} run did not request the expected {suffix} LCP image")
    hero = chosen[0]
    result = {
        "variant": variant,
        "pair": pair,
        "lcp_ms": round(float(lcp), 1),
        "fcp_ms": round(float(fcp), 1),
        "tbt_ms": round(float(tbt), 1),
        "cls": round(float(cls), 5),
        "lcp_element": node.get("selector"),
        "lcp_snippet": node.get("snippet"),
        "hero_url": hero.get("url"),
        "hero_transfer_bytes": hero.get("transferSize"),
        "hero_resource_bytes": hero.get("resourceSize"),
        "phases_ms": {key: round(value, 1) for key, value in phases.items()},
        "report": str(report_path),
    }
    print("CAPTURE:", json.dumps(result, ensure_ascii=False), flush=True)
    return result


def main() -> int:
    TMP.mkdir(parents=True, exist_ok=True)
    RUNS.mkdir(parents=True, exist_ok=True)
    asset = make_candidate()

    config = json.loads((ROOT / ".github" / "lighthouse-config.json").read_text(encoding="utf-8"))
    settings = dict(config["ci"]["collect"]["settings"])
    settings["throttlingMethod"] = "simulate"
    cli_config = {"extends": "lighthouse:default", "settings": settings}
    config_path = TMP / "lighthouse-devtools.json"
    config_path.write_text(json.dumps(cli_config, indent=2), encoding="utf-8")
    print("LIGHTHOUSE SETTINGS:", json.dumps(settings, ensure_ascii=False), flush=True)

    processes, handles, cert = start_servers()
    captures: list[dict] = []
    try:
        for index, (variant, pair) in enumerate(ORDER, start=1):
            port = 4300 if variant == "baseline" else 4301
            url = f"https://127.0.0.1:{port}/"
            output_dir = RUNS / f"{index:02d}-{variant}-pair-{pair}"
            output_dir.mkdir(parents=True, exist_ok=True)
            report_path = output_dir / "report.json"
            command = [
                "npx", "--yes", "lighthouse@12.6.1", url,
                f"--config-path={config_path}", "--save-assets", "--output=json",
                f"--output-path={report_path}", "--quiet",
                "--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage --ignore-certificate-errors",
            ]
            run(command, timeout=360)
            captures.append(lcp_summary(report_path, variant, pair))

        pairs = []
        for pair in range(1, 5):
            baseline = next(row for row in captures if row["pair"] == pair and row["variant"] == "baseline")
            candidate = next(row for row in captures if row["pair"] == pair and row["variant"] == "candidate")
            pairs.append({
                "pair": pair,
                "baseline_lcp_ms": baseline["lcp_ms"],
                "candidate_lcp_ms": candidate["lcp_ms"],
                "delta_lcp_ms": round(candidate["lcp_ms"] - baseline["lcp_ms"], 1),
                "delta_resource_load_ms": round(
                    candidate["phases_ms"].get("resourceLoadDuration", 0)
                    - baseline["phases_ms"].get("resourceLoadDuration", 0), 1
                ),
                "delta_render_delay_ms": round(
                    candidate["phases_ms"].get("elementRenderDelay", 0)
                    - baseline["phases_ms"].get("elementRenderDelay", 0), 1
                ),
                "delta_tbt_ms": round(candidate["tbt_ms"] - baseline["tbt_ms"], 1),
                "delta_cls": round(candidate["cls"] - baseline["cls"], 5),
            })
        deltas = [row["delta_lcp_ms"] for row in pairs]
        summary = {
            "release_sha": os.environ["GITHUB_SHA"],
            "method": "same-runner simulated mobile throttling, 4 counterbalanced cold pairs",
            "asset": asset,
            "captures": captures,
            "pairs": pairs,
            "median_paired_lcp_delta_ms": round(statistics.median(deltas), 1),
            "candidate_wins": sum(delta < 0 for delta in deltas),
            "candidate_ties": sum(delta == 0 for delta in deltas),
        }
        summary_path = TMP / "summary.json"
        summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
        print("FINAL SUMMARY:", json.dumps(summary, ensure_ascii=False, indent=2), flush=True)

        summary_file = os.environ.get("GITHUB_STEP_SUMMARY")
        if summary_file:
            lines = [
                "# Home hero AVIF paired A/B",
                "",
                f"- Exact build SHA: {summary['release_sha']}",
                f"- WebP: {asset['webp_bytes']} bytes; AVIF q60: {asset['avif_bytes']} bytes",
                f"- AVIF reduction: {asset['byte_reduction_percent']}%; SSIM {asset['ssim']}; PSNR {asset['psnr_db']} dB",
                f"- Median paired LCP delta (candidate - baseline): **{summary['median_paired_lcp_delta_ms']} ms**",
                f"- Candidate wins: {summary['candidate_wins']}/4 pairs",
                "",
                "| Pair | Baseline LCP | AVIF LCP | Δ LCP | Δ resource load | Δ render delay | Δ TBT | Δ CLS |",
                "|---:|---:|---:|---:|---:|---:|---:|---:|",
            ]
            for row in pairs:
                lines.append(
                    f"| {row['pair']} | {row['baseline_lcp_ms']} | {row['candidate_lcp_ms']} | "
                    f"{row['delta_lcp_ms']} | {row['delta_resource_load_ms']} | "
                    f"{row['delta_render_delay_ms']} | {row['delta_tbt_ms']} | {row['delta_cls']} |"
                )
            with open(summary_file, "a", encoding="utf-8") as handle:
                handle.write("\n".join(lines) + "\n")
    finally:
        for process in processes:
            if process.poll() is None:
                process.terminate()
        for process in processes:
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
        for handle in handles:
            handle.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
