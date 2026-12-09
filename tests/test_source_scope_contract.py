import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class DevelopmentLabScopeContract(unittest.TestCase):
    def test_lab_boundary_is_shared_and_production_remains_checked(self):
        # Use the same script imports as command-line execution; operate only
        # on a temporary fixture, never on a developer's real lab.
        code = """
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
sys.path.insert(0, str(Path.cwd() / 'scripts'))
import source_scope, analytics_contract, release_contract, ip_copy_contract
import audit_pages_artifact, build_pages_artifact
with TemporaryDirectory() as tmp:
    root = Path(tmp)
    rels = ('index.html', 'new-public/index.html', 'new-public/lab/index.html',
            'lab/concept/index.html', 'lab/concept/standalone.html',
            'prigorody/_template.html')
    for rel in rels:
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('<html></html>', encoding='utf-8')
    expected = sorted(r for r in rels if not r.startswith('lab/'))
    with patch.object(analytics_contract, 'ROOT', root):
        assert [p.relative_to(root).as_posix() for p in analytics_contract.collect_html()] == expected
    with patch.object(release_contract, 'ROOT', root):
        assert sorted(p.relative_to(root).as_posix() for p in release_contract.iter_html()) == expected
    with patch.object(ip_copy_contract, 'ROOT', root):
        assert not ip_copy_contract.is_public_source(root / 'lab/concept/index.html')
        assert ip_copy_contract.is_public_source(root / 'new-public/lab/index.html')
    assert audit_pages_artifact.runtime_source_html(root) == sorted(r for r in expected if not r.endswith('_template.html'))
    assert source_scope.LAB_ROOT in audit_pages_artifact.FORBIDDEN_PUBLIC_PATHS
    assert source_scope.LAB_ROOT not in build_pages_artifact.RUNTIME_DIRS
    assert not source_scope.is_lab_source(Path('new-public/lab/index.html'))
"""
        result = subprocess.run([sys.executable, '-c', code], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_runner_lhr_is_read_only_artifact_diagnostic(self):
        text = (ROOT / '.github/workflows/runner-lhr.yml').read_text('utf-8')
        for forbidden in ('contents: write', 'git push', 'git commit', '\n  push:'):
            self.assertNotIn(forbidden, text)
        self.assertIn('contents: read', text)
        self.assertIn('persist-credentials: false', text)
        self.assertIn('if-no-files-found: error', text)
        self.assertIn('actions/upload-artifact@', text)
