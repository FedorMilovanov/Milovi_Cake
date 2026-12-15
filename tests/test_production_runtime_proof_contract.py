import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import production_runtime_proof as proof


class RuntimeProofContract(unittest.TestCase):
    sha = 'a' * 40

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.routes = ['/', '/bento-torty/', '/meringue-roll/', '/korporativnye-torty/', '/prigorody/pushkin/']
        self.write('release.json', json.dumps({'repository': proof.REPOSITORY, 'sha': self.sha}))
        self.write('sitemap.xml', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + ''.join(
            f'<url><loc>{proof.ORIGIN}{route}</loc></url>' for route in self.routes) + '</urlset>')
        self.write('llms.txt', 'commercial source')
        self.write('sw.js', 'worker')
        for asset in proof.ASSETS:
            self.write(asset.lstrip('/'), 'runtime ' + asset)
        for route in self.routes:
            scripts = '<script src="/js/main.js?v=1&amp;jsh=abc"></script><script src="/js/nav.js?v=1&amp;jsh=def"></script>'
            if route == '/korporativnye-torty/':
                scripts += '<script src="corporate.js?v=1"></script>'
            self.write(route.lstrip('/') + 'index.html', '<html>' + route + scripts + '</html>')
        self.manifest = proof.make_manifest(self.root, self.sha)

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')

    def get(self, target):
        return proof.artifact_bytes(self.root, target)

    def test_exact_complete_release(self):
        self.assertEqual(len(self.manifest['files']), 12)
        self.assertIn('/js/main.js?v=1&jsh=abc', self.manifest['files'])
        self.assertIn('/korporativnye-torty/corporate.js?v=1', self.manifest['files'])
        self.assertEqual(proof.verify_manifest(self.manifest, self.sha, self.get), [])

    def test_each_stale_response_is_detected(self):
        for target in self.manifest['files']:
            with self.subTest(target=target):
                def stale(path):
                    return b'old bytes' if path == target else self.get(path)
                errors = proof.verify_manifest(self.manifest, self.sha, stale)
                self.assertTrue(any(error.startswith(target + ':') for error in errors))

    def test_release_race_is_detected(self):
        reads = 0
        def race(target):
            nonlocal reads
            if target == '/release.json':
                reads += 1
                if reads == 2:
                    return b'new release'
            return self.get(target)
        self.assertIn('/release.json: live bytes differ from uploaded artifact', proof.verify_manifest(self.manifest, self.sha, race))
        self.assertEqual(reads, 2)

    def test_failed_fetch_does_not_pass(self):
        def failed(target):
            if target == '/bento-torty/':
                raise OSError('HTTP 503')
            return self.get(target)
        self.assertEqual(proof.verify_manifest(self.manifest, self.sha, failed), ['/bento-torty/: HTTP 503'])

    def test_invalid_or_incomplete_manifest(self):
        with self.assertRaises(ValueError):
            proof.verify_manifest(self.manifest, 'b' * 40, self.get)
        for missing in ('/release.json', '/bento-torty/', '/js/main.js?v=1&jsh=abc'):
            manifest = {'sha': self.sha, 'files': dict(self.manifest['files'])}
            del manifest['files'][missing]
            with self.assertRaises(ValueError):
                proof.verify_manifest(manifest, self.sha, self.get)
        for target in ('//elsewhere.test/', '/a/../b', '/%2e%2e/x', '/foo#bar', 'https://other.test/x'):
            manifest = {'sha': self.sha, 'files': dict(self.manifest['files'], **{target: 'a' * 64})}
            with self.assertRaises(ValueError):
                proof.verify_manifest(manifest, self.sha, self.get)

    def test_build_rejects_missing_or_unversioned_assets(self):
        self.write('korporativnye-torty/index.html', '<script src="corporate.js"></script>')
        with self.assertRaises(ValueError):
            proof.make_manifest(self.root, self.sha)
        self.write('korporativnye-torty/index.html', '<html></html>')
        with self.assertRaises(ValueError):
            proof.make_manifest(self.root, self.sha)

    def test_build_rejects_wrong_release_and_missing_page(self):
        with self.assertRaises(ValueError):
            proof.make_manifest(self.root, 'b' * 40)
        (self.root / 'bento-torty/index.html').unlink()
        with self.assertRaises(FileNotFoundError):
            proof.make_manifest(self.root, self.sha)


if __name__ == '__main__':
    unittest.main()
