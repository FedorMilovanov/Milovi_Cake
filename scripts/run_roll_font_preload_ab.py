#!/usr/bin/env python3
"""Lab only: baseline vs Cormorant removal vs removal plus existing inline CSS minification."""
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
BASE = Path(os.environ["RUNNER_TEMP"]) / "roll-inline-minify-ab"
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
    candidate = re.sub(pattern, b"", candidate, count=1, flags=re.I)
assert b"meringue_roll-hero-m.avif" in candidate
assert len(removed) == 1
assert candidate.count(fonts[1].encode()) == original.count(fonts[1].encode())
assert fonts[1].encode() in candidate
assert len(candidate) == len(original) - sum(map(len, removed))
(OUT / "baseline.html").write_bytes(original)
(OUT / "candidate.html").write_bytes(candidate)
# Preserve every style/link tag, scope, and position. Only transform the one
# existing large inline style body using the already pinned Pages CSS minifier.
matches = [m for m in re.finditer(rb"<style\b[^>]*>(.*?)</style\s*>", candidate, re.I|re.S)
           if len(m.group(1)) > 60000]
assert len(matches) == 1, len(matches)
match = matches[0]
original_css = match.group(1)
minifier = r"""
const fs=require('node:fs');
const {transformSync}=require('esbuild');
const input=fs.readFileSync(0,'utf8');
const out=transformSync(input,{
 loader:'css',minify:true,charset:'utf8',sourcefile:'meringue-roll-inline.css',
 target:['chrome100','firefox100','safari15'],legalComments:'none',
});
if(out.warnings.length) throw Error(JSON.stringify(out.warnings));
const countBackdrop = s => (s.match(/(?<!-webkit-)backdrop-filter\s*:/g)||[]).length;
if(countBackdrop(out.code)<countBackdrop(input)) throw Error('standard backdrop-filter lost');
process.stdout.write(out.code);
"""
minified_css=subprocess.check_output(["node","-e",minifier],input=original_css,cwd=ROOT)
assert 1000 < len(minified_css) < len(original_css)
assert b"</style" not in minified_css.lower()
combined=candidate[:match.start(1)] + minified_css + candidate[match.end(1):]
assert combined.replace(minified_css,original_css,1)==candidate
(OUT/"combined.html").write_bytes(combined)
(OUT/"original-inline.css").write_bytes(original_css)
(OUT/"minified-inline.css").write_bytes(minified_css)
import gzip
print("INLINE CSS RAW BYTES",len(original_css),len(minified_css),flush=True)
print("HTML GZIP ESTIMATE",*[len(gzip.compress(v,compresslevel=6)) for v in (original,candidate,combined)],flush=True)
styles=["premium-overrides.css","v20-dark-and-fixes.css","v20-fixes.css","final-fixes.css"]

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
# All six permutations; every arm equally often in every position.
import itertools
order = [(variant,i) for i,perm in enumerate(itertools.permutations(("baseline","candidate","combined")),1) for variant in perm]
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
            body = {"baseline":original,"candidate":candidate,"combined":combined}[variant]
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
            style_paths = [urlparse(r["url"]).path for r in reqs if r.get("statusCode")==200]
            assert all(style_paths.count("/css/"+n)==1 for n in styles)
            font_reqs = {}
            for f in fonts:
                matching = [r for r in reqs if urlparse(r["url"]).path == f]
                assert len(matching)==1 and matching[0]["statusCode"]==200, (f, matching)
                font_reqs[f] = matching[0]
            m = a["metrics"]["details"]["items"][0]
            phases = a["largest-contentful-paint-element"]["details"]["items"][1]["items"]
            row = {"variant":variant,"pair":pair,"lcp":a["largest-contentful-paint"]["numericValue"],
                   "tbt":a["total-blocking-time"]["numericValue"],"cls":a["cumulative-layout-shift"]["numericValue"],
                   "fcp":a["first-contentful-paint"]["numericValue"],"observedLCP":m["observedLargestContentfulPaint"],
                   "performance":data["categories"]["performance"]["score"],
                   "accessibility":data["categories"]["accessibility"]["score"],
                   "bestPractices":data["categories"]["best-practices"]["score"],
                   "seo":data["categories"]["seo"]["score"],"phases":phases,"hero":chosen[0],"fonts":font_reqs,
                   "html_sha256":digest(body),"browser":data["userAgent"]}
            rows.append(row)
            (OUT/"partial.json").write_text(json.dumps(rows,indent=2))
            print("CAPTURE",variant,pair,{k:row[k] for k in ("lcp","tbt","cls","fcp","observedLCP")},flush=True)
            assert get(url)==body
        assert inventory() == {**initial,"meringue-roll/index.html":digest(body)}
    finally:
        server.terminate()
        try: server.wait(timeout=10)
        except subprocess.TimeoutExpired: server.kill(); server.wait()
        page.write_bytes(original)
assert inventory()==initial
pairs = []
for pair in range(1,7):
    a,b,c = [next(x for x in rows if x["pair"]==pair and x["variant"]==v) for v in ("baseline","candidate","combined")]
    pairs.append({"pair":pair,"baseline":a["lcp"],"candidate":b["lcp"],"combined":c["lcp"],
                  "candidate_delta":b["lcp"]-a["lcp"],"combined_delta":c["lcp"]-a["lcp"],
                  "incremental_delta":c["lcp"]-b["lcp"]})
arms = {}
for variant in ("baseline","candidate","combined"):
    subset=[r for r in rows if r["variant"]==variant]
    arms[variant]={"median_lcp":statistics.median(r["lcp"] for r in subset),
                   "lcp_pass":sum(r["lcp"]<=2500 for r in subset),
                   "median_tbt":statistics.median(r["tbt"] for r in subset),
                   "max_cls":max(r["cls"] for r in subset),
                   "min_a11y":min(r["accessibility"] for r in subset),
                   "min_bp":min(r["bestPractices"] for r in subset),
                   "min_seo":min(r["seo"] for r in subset)}
summary={"exact_source_sha":SHA,"lab_sha":os.environ["GITHUB_SHA"],"method":METHOD,
         "removed_font_tag":removed[0].decode(),"unchanged_css_parts":styles,
         "original_inline_sha256":digest(original_css),"minified_inline_sha256":digest(minified_css),
         "inline_raw_bytes":[len(original_css),len(minified_css)],
         "html_gzip_bytes":[len(gzip.compress(v,compresslevel=6)) for v in (original,candidate,combined)],
         "original_html_sha256":digest(original),"candidate_html_sha256":digest(candidate),
         "combined_html_sha256":digest(combined),"pairs":pairs,"arms":arms,
         "median_incremental_delta":statistics.median(r["incremental_delta"] for r in pairs),
         "median_combined_delta":statistics.median(r["combined_delta"] for r in pairs),
         "rows":rows}
(OUT/"summary.json").write_text(json.dumps(summary,indent=2))
print("SUMMARY",json.dumps({k:v for k,v in summary.items() if k!="rows"}),flush=True)
with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:
    f.write("# Roll inline CSS minification three-arm comparison\n\n"+json.dumps({k:v for k,v in summary.items() if k!="rows"},indent=2)+"\n")
