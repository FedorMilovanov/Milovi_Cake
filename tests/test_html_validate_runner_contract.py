"""Cross-platform HTML validation keeps the same files, config and exit code."""
import contextlib
import io
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import run_html_validate as runner


class HtmlValidateRunnerContract(unittest.TestCase):
    def test_node_cli_preserves_input_and_failure(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            cli = root / "node_modules/html-validate/bin/html-validate.mjs"
            cli.parent.mkdir(parents=True)
            cli.touch()
            for name in ("index.html", "sub page/index.html",
                         "new-public/lab/index.html", "new-public/audit/index.html",
                         "prigorody/_template.html",
                         "node_modules/package/test.html", ".git/test.html",
                         "lab/prototype/index.html", "_site/index.html",
                         "playwright-report/index.html", "playwright-report/trace/snapshot.html",
                         "test-results/browser/index.html", "audit/report.html",
                         ".audit/report.html", "coverage/index.html",
                         "_mockups/concept.html", "_review_screens/capture.html"):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.touch()
            expected = ["node", str(cli), "--config", ".htmlvalidate.json",
                        *sorted(str(Path(name)) for name in (
                            "index.html", "sub page/index.html",
                            "new-public/lab/index.html", "new-public/audit/index.html",
                            "prigorody/_template.html"))]
            with patch.object(runner, "ROOT", root), patch.object(runner, "BIN", cli):
                for code in (0, 7):
                    with self.subTest(code=code), patch.object(
                            runner.subprocess, "run",
                            return_value=subprocess.CompletedProcess(expected, code)) as run:
                        with contextlib.redirect_stdout(io.StringIO()):
                            self.assertEqual(runner.main(), code)
                        run.assert_called_once_with(expected, cwd=root)

    def test_missing_cli_fails_before_subprocess(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            with patch.object(runner, "ROOT", root), patch.object(
                    runner, "BIN", root / "missing.mjs"), patch.object(
                    runner.subprocess, "run") as run:
                with contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(runner.main(), 1)
                run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
