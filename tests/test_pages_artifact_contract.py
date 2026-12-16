import subprocess
import tempfile
import json
from unittest.mock import patch
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class PagesArtifactCliContractTest(unittest.TestCase):
    def test_generated_witnesses_are_lf_even_on_crlf_host(self):
        # Exercise main against a tiny isolated source tree. Simulate Windows
        # default newline translation even when CI itself runs on Linux.
        original_write = Path.write_text
        def windows_write(path, data, encoding=None, errors=None, newline=None):
            return original_write(path, data, encoding, errors,
                                  '\r\n' if newline is None else newline)

        with patch.object(sys, 'path', [str(ROOT / 'scripts'), *sys.path]):
            from scripts import build_pages_artifact as build

        sha = 'a' * 40
        source = b'<html>\n<head>\n</head>\n<body>cake</body>\n</html>\n'
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'index.html').write_bytes(source)
            (root / 'bento-torty').mkdir()
            (root / 'bento-torty/index.html').write_bytes(source)
            out = root / '_site'
            with patch.object(build, 'ROOT', root), patch.object(build, 'OUT', out), \
                 patch.object(build, 'release_sha', return_value=sha), \
                 patch.object(build.subprocess, 'run'), patch.object(sys, 'argv', ['build']), \
                 patch.object(Path, 'write_text', windows_write):
                self.assertEqual(build.main(), 0)
            expected = source.replace(b'</head>',
                f'  <meta name="milovi-release-sha" content="{sha}">\n</head>'.encode())
            for route in ('index.html', 'bento-torty/index.html'):
                self.assertEqual((out / route).read_bytes(), expected)
            release = (json.dumps({'repository': 'FedorMilovanov/Milovi_Cake', 'sha': sha},
                                  separators=(',', ':')) + '\n').encode()
            self.assertEqual((out / 'release.json').read_bytes(), release)

    def test_scripts_reject_ignored_positional_output_paths(self):
        # Both scripts intentionally use the fixed repository _site directory.
        # Reject unexpected paths instead of silently auditing a different location.
        for script in ('build_pages_artifact.py', 'audit_pages_artifact.py'):
            with self.subTest(script=script):
                result = subprocess.run(
                    [sys.executable, str(ROOT / 'scripts' / script), 'unexpected-output-path'],
                    cwd=ROOT, text=True, capture_output=True, check=False,
                )
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertIn('unrecognized arguments', result.stderr)


if __name__ == '__main__':
    unittest.main()
