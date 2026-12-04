#!/usr/bin/env python3
"""Lab only: lower Cormorant Cyrillic preload priority; preserve Jost and exact Pages fixture."""
import hashlib
import json
import os
import re
import shutil
import statistics
import subprocess
import time
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path.cwd()
SHA = os.environ["AUDIT_SHA"]
METHOD = os.environ["THROTTLING_METHOD"]
assert METHOD in ("simulate", "devtools")
BASE = Path(os.environ["RUNNER_TEMP"]) / "roll-cormorant-priority-ab"
OUT = BASE / "evidence"
FIXTURE = BASE / "fixture"
OUT.mkdir(parents=True, exist_ok=False)
shutil.copytree(ROOT / "_site", FIXTURE)
assert json.loads((FIXTURE / "release.json").read_text())["sha"] == SHA
page = FIXTURE / "meringue-roll/index.html"
original = page.read_bytes()
fonts = [
    "/fonts/cormorant-garamond-cyrillic-wght-normal.woff2",
    "/fonts/jost-cyrillic-wght-normal.woff2",
]
candidate = original
removed = []
for font in fonts[:1]:
    pattern = rb'<link\b(?=[^>]*\brel=["\x27]preload["\x27])(?=[^>]*\bas=["\x27]font["\x27])(?=[^>]*\bhref=["\x27]' + re.escape(font.encode()) + rb'["\x27])[^>]*>'
    matches = re.findall(pattern, candidate, flags=re.I)
    assert len(matches) == 1, (font, matches)
    removed.extend(matches)
    assert b"fetchpriority" not in matches[0]
    replacement = matches[0].replace(b" />", b' fetchpriority="low" />')
    assert replacement != matches[0]
    candidate = re.sub(pattern, lambda _: replacement, candidate, count=1, flags=re.I)
assert b"meringue_roll-hero-m.avif" in candidate
assert len(removed) == 1
assert candidate.count(fonts[1].encode()) == original.count(fonts[1].encode())
assert fonts[1].encode() in candidate
assert candidate == original.replace(removed[0], replacement, 1)
assert len(candidate) == len(original) + len(b' fetchpriority="low"')
(OUT / "baseline.html").write_bytes(original)
(OUT / "candidate.html").write_bytes(candidate)

def digest(b):
    return hashlib.sha256(b).hexdigest()

def inventory():
    return {p.relative_to(FIXTURE).as_posix():digest(p.read_bytes())
            for p in FIXTURE.rglob("*") if p.is_file()}
initial = inventory()
config = json.loads((ROOT / ".github/lighthouse-config.json").read_text())
settings = dict(config["ci"]["collect"]["settings"])
settings["throttlingMethod"] = METHOD
conf = OUT / "config.json"
conf.write_text(json.dumps({"extends":"lighthouse:default","settings":settings}, indent=2))
key = BASE / "key.pem"
crt = BASE / "cert.pem"
subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1",
                "-keyout",str(key),"-out",str(crt),"-subj","/CN=localhost",
                "-addext","subjectAltName=DNS:localhost,IP:127.0.0.1"],check=True,capture_output=True)
url = "https://127.0.0.1:4300/meringue-roll/"
def get(address):
    return subprocess.check_output(["curl","-fsS","--http2","--compressed","--cacert",
                                    str(crt),"--max-time","15",address])
rows = []
order = [("baseline",1),("candidate",1),("candidate",2),("baseline",2),
         ("baseline",3),("candidate",3),("candidate",4),("baseline",4),
         ("baseline",5),("candidate",5),("candidate",6),("baseline",6)]
with (OUT / "server.log").open("wb") as log:
    server = subprocess.Popen(["node","scripts/serve_pages_artifact_h2.mjs","--root",str(FIXTURE),
                               "--port","4300","--key",str(key),"--cert",str(crt)],stdout=log,stderr=log)
    try:
        for i in range(30):
            try:
                assert json.loads(get("https://127.0.0.1:4300/release.json"))["sha"] == SHA
                break
            except subprocess.CalledProcessError:
                if server.poll() is not None: raise
                time.sleep(1)
        else: raise RuntimeError("fixture not ready")
        for idx,(variant,pair) in enumerate(order,1):
            body = original if variant == "baseline" else candidate
            page.write_bytes(body)
            assert get(url) == body
            folder = OUT / f"{idx:02d}-{variant}-{pair}"
            folder.mkdir()
            report = folder / "report.json"
            subprocess.run(["npx","--yes","lighthouse@12.6.1",url,
                f"--config-path={conf}","--save-assets","--output=json",
                f"--output-path={report}","--quiet",
                "--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage --ignore-certificate-errors"],
                timeout=360,check=True)
            data = json.loads(report.read_text())
            assert data["lighthouseVersion"] == "12.6.1"
            assert data["configSettings"]["throttlingMethod"] == METHOD
            assert data["requestedUrl"] == url
            a = data["audits"]
            assert not data.get("runtimeError")
            hero = a["largest-contentful-paint-element"]["details"]["items"][0]["items"][0]["node"]
            assert "meringue_roll-hero-m.avif" in hero["snippet"], hero
            reqs = a["network-requests"]["details"]["items"]
            chosen = [r for r in reqs if "/img/meringue_roll-hero-m.avif" == urlparse(r["url"]).path]
            assert len(chosen)==1 and chosen[0]["statusCode"]==200, chosen
            assert chosen[0]["resourceSize"] == (FIXTURE / "img/meringue_roll-hero-m.avif").stat().st_size
            font_reqs = {}
            for f in fonts:
                matching = [r for r in reqs if urlparse(r["url"]).path == f]
                assert len(matching)==1 and matching[0]["statusCode"]==200, (f, matching)
                font_reqs[f] = matching[0]
            devlog = json.loads((folder / "report-0.devtoolslog.json").read_text())
            cormorant = [e["params"]["request"] for e in devlog if e.get("method") == "Network.requestWillBeSent" and urlparse(e["params"]["request"]["url"]).path == fonts[0]]
            assert len(cormorant) == 1 and cormorant[0].get("isLinkPreload") is True, cormorant
            initial_priority = cormorant[0]["initialPriority"]
            print("CORMORANT INITIAL PRIORITY", variant, pair, initial_priority, flush=True)
            if variant == "candidate":
                assert initial_priority in ("Low", "VeryLow", "Medium"), "Browser did not lower initial preload priority"
            m = a["metrics"]["details"]["items"][0]
            phases = a["largest-contentful-paint-element"]["details"]["items"][1]["items"]
            row = {"variant":variant,"pair":pair,"lcp":a["largest-contentful-paint"]["numericValue"],
                   "tbt":a["total-blocking-time"]["numericValue"],"cls":a["cumulative-layout-shift"]["numericValue"],
                   "fcp":a["first-contentful-paint"]["numericValue"],"observedLCP":m["observedLargestContentfulPaint"],
                   "performance":data["categories"]["performance"]["score"],
                   "accessibility":data["categories"]["accessibility"]["score"],
                   "bestPractices":data["categories"]["best-practices"]["score"],
                   "seo":data["categories"]["seo"]["score"],"phases":phases,"hero":chosen[0],"fonts":font_reqs,
                   "html_sha256":digest(body),"browser":data["userAgent"],"cormorant_initial_priority":initial_priority}
            rows.append(row)
            (OUT/"partial.json").write_text(json.dumps(rows,indent=2))
            print("CAPTURE",variant,pair,{k:row[k] for k in ("lcp","tbt","cls","fcp","observedLCP")},flush=True)
            assert get(url)==body
        assert inventory() == {**initial,"meringue-roll/index.html":digest(original)}
    finally:
        server.terminate()
        try: server.wait(timeout=10)
        except subprocess.TimeoutExpired: server.kill(); server.wait()
        page.write_bytes(original)
assert inventory()==initial
pairs = []
for pair in range(1,7):
    a,b = [next(x for x in rows if x["pair"]==pair and x["variant"]==v) for v in ("baseline","candidate")]
    pairs.append({"pair":pair,"baseline":a["lcp"],"candidate":b["lcp"],
                  "delta":b["lcp"]-a["lcp"],"tbtDelta":b["tbt"]-a["tbt"],"clsDelta":b["cls"]-a["cls"]})
summary = {"exact_source_sha":SHA,"lab_sha":os.environ["GITHUB_SHA"],"method":METHOD,
           "original_tag":removed[0].decode(),"candidate_tag":replacement.decode(),"unchanged_fixture_files":len(initial)-1,
           "baseline_html_sha256":digest(original),"candidate_html_sha256":digest(candidate),
           "pairs":pairs,"median_delta_ms":statistics.median(p["delta"] for p in pairs),
           "median_baseline":statistics.median(p["baseline"] for p in pairs),
           "median_candidate":statistics.median(p["candidate"] for p in pairs),
           "wins":sum(p["delta"]<0 for p in pairs),"rows":rows}
(OUT/"summary.json").write_text(json.dumps(summary,indent=2))
print("SUMMARY",json.dumps({k:v for k,v in summary.items() if k!="rows"}),flush=True)
with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:
    f.write("# Roll Cormorant low-priority preload A/B\n\n"+json.dumps({k:v for k,v in summary.items() if k!="rows"},indent=2)+"\n")
