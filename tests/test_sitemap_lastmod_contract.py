"""CLI regression for same-day content changes, isolated from the real sitemap."""
import json
from datetime import datetime, timezone
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[1] / "scripts" / "sync_sitemap_lastmod.py"
DAY = "2026-01-01"
NEXT = "2026-01-02"


class SitemapLastmodContract(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for directory in ("scripts", "gallery", "js/gallery", "prigorody"):
            (self.root / directory).mkdir(parents=True, exist_ok=True)
        self.script = self.root / "scripts/sync_sitemap_lastmod.py"
        shutil.copyfile(SOURCE, self.script)
        self.home = self.root / "index.html"
        self.home.write_text('<title>Original</title><link href="style.css?v=old">', encoding="utf-8")
        (self.root / "gallery/index.html").write_text("<title>Gallery</title>", encoding="utf-8")
        self.gallery = self.root / "js/gallery/data.js"
        self.gallery.write_text("const cards = [];", encoding="utf-8")
        self.xml = self.root / "sitemap.xml"
        self.xml.write_text("<urlset>" + "".join(
            f"<url><loc>https://milovicake.ru{route}</loc><lastmod>{DAY}</lastmod></url>"
            for route in ("/", "/gallery/")) + "</urlset>\n", encoding="utf-8", newline="\n")
        self.csv = self.root / "prigorody/_cities.csv"
        self.csv.write_text(f"slug,lastmod\nsample,{DAY}\n", encoding="utf-8", newline="\n")
        self.state = self.root / "data/sitemap-lastmod.json"
        self.cli(check=False)
        self.cli()

    def cli(self, check=True, day=DAY, failure=None):
        cmd = [sys.executable, "-X", "utf8", str(self.script), "--today", day]
        if check:
            cmd.append("--check")
        result = subprocess.run(cmd, cwd=self.root, capture_output=True, encoding="utf-8", timeout=15)
        output = result.stdout + result.stderr
        if failure is None:
            self.assertEqual(result.returncode, 0, output)
        else:
            self.assertNotEqual(result.returncode, 0, output)
            self.assertIn(failure, output)
        return output

    def pages(self):
        return json.loads(self.state.read_text(encoding="utf-8"))["pages"]

    def test_same_day_html_requires_new_hash_not_new_date(self):
        before = self.pages()
        xml, csv = self.xml.read_bytes(), self.csv.read_bytes()
        self.home.write_text("<title>Changed</title>", encoding="utf-8")
        self.cli(failure="/: fingerprint")
        self.assertEqual(self.pages(), before)
        self.cli(check=False)
        after = self.pages()
        self.assertNotEqual(after["/"]["hash"], before["/"]["hash"])
        self.assertEqual(after["/"]["date"], DAY)
        self.assertEqual(after["/gallery/"], before["/gallery/"])
        self.assertEqual(self.xml.read_bytes(), xml)
        self.assertEqual(self.csv.read_bytes(), csv)
        self.cli()

    def test_missing_same_day_record_rejected(self):
        raw = json.loads(self.state.read_text(encoding="utf-8"))
        del raw["pages"]["/"]
        self.state.write_text(json.dumps(raw), encoding="utf-8")
        self.cli(failure="/: fingerprint")

    def test_gallery_data_same_day_rejected(self):
        before = self.pages()
        self.gallery.write_text("const cards = [1];", encoding="utf-8")
        self.cli(failure="/gallery/: fingerprint")
        self.cli(check=False)
        after = self.pages()
        self.assertEqual(after["/"], before["/"])
        self.assertEqual(after["/gallery/"]["date"], DAY)
        self.assertNotEqual(after["/gallery/"]["gallery_data_hash"], before["/gallery/"]["gallery_data_hash"])
        self.cli()

    def test_revision_only_does_not_change_fingerprint(self):
        before = self.state.read_bytes()
        self.home.write_text(self.home.read_text(encoding="utf-8").replace("?v=old", "?v=new"), encoding="utf-8")
        self.cli(day=NEXT)
        self.cli(check=False, day=NEXT)
        self.assertEqual(self.state.read_bytes(), before)

    def test_next_day_updates_only_changed_page(self):
        before = self.pages()
        self.home.write_text("<title>Tomorrow</title>", encoding="utf-8")
        self.cli(day=NEXT, failure="/: в sitemap")
        self.cli(check=False, day=NEXT)
        after = self.pages()
        self.assertEqual(after["/"]["date"], NEXT)
        self.assertEqual(after["/gallery/"], before["/gallery/"])
        self.cli(day=NEXT)


class SitemapCalendarContract(unittest.TestCase):
    def test_both_scripts_share_moscow_midnight(self):
        from scripts.sync_sitemap_lastmod import site_today
        from scripts.sync_prigorody_sitemap import validate_lastmod

        before = datetime(2026, 12, 1, 20, 59, tzinfo=timezone.utc)
        after = datetime(2026, 12, 1, 21, 0, tzinfo=timezone.utc)
        self.assertEqual(site_today(before), "2026-12-01")
        self.assertEqual(site_today(after), "2026-12-02")
        with self.assertRaisesRegex(SystemExit, "in the future"):
            validate_lastmod("gatchina", "2026-12-02", now=before)
        self.assertEqual(validate_lastmod("gatchina", "2026-12-02", now=after), "2026-12-02")
        with self.assertRaisesRegex(SystemExit, "in the future"):
            validate_lastmod("gatchina", "2026-12-03", now=after)
        with self.assertRaisesRegex(SystemExit, "invalid lastmod"):
            validate_lastmod("gatchina", "2026-02-30", now=after)


if __name__ == "__main__":
    unittest.main()
