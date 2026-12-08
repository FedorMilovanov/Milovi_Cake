"""Exercise the actual production smoke entry point with synthetic responses."""
import json
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from unittest.mock import patch

from scripts import production_release_smoke as smoke


class ProductionReleaseSmokeContract(unittest.TestCase):
    sha = 'a' * 40

    def run_smoke(self, document, *, status=404, release_sha=None, privacy=200):
        responses = {
            '/release.json': (200, json.dumps({
                'repository': 'FedorMilovanov/Milovi_Cake',
                'sha': self.sha if release_sha is None else release_sha,
            })),
            '/privacy/': (privacy, ''),
            '/__milovi_release_smoke_missing__/': (status, document),
        }
        with patch.object(smoke, 'request', side_effect=responses.__getitem__):
            return smoke.run_once(self.sha)

    def test_real_http_redirects_are_not_accepted(self):
        requests = []
        valid = b'<head><meta name="robots" content="noindex"></head>'
        release = json.dumps({'repository': 'FedorMilovanov/Milovi_Cake', 'sha': self.sha}).encode()

        class Handler(BaseHTTPRequestHandler):
            redirects = {}
            def log_message(self, *args):
                pass
            def do_GET(self):
                requests.append(self.path)
                if self.path in self.redirects:
                    self.send_response(302)
                    self.send_header('Location', self.redirects[self.path])
                    self.end_headers()
                    return
                status, body = {
                    '/release.json': (200, release), '/release-target': (200, release),
                    '/privacy/': (200, b'privacy'), '/privacy-target': (200, b'privacy'),
                    '/__milovi_release_smoke_missing__/': (404, valid), '/missing-target': (404, valid),
                }[self.path]
                self.send_response(status)
                self.end_headers()
                self.wfile.write(body)

        with HTTPServer(('127.0.0.1', 0), Handler) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with patch.object(smoke, 'HOST', f'http://127.0.0.1:{server.server_port}'):
                    self.assertEqual(smoke.run_once(self.sha), [])
                    for route, target in (
                        ('/release.json', '/release-target'),
                        ('/privacy/', '/privacy-target'),
                        ('/__milovi_release_smoke_missing__/', '/missing-target'),
                    ):
                        with self.subTest(route=route):
                            Handler.redirects = {route: target}
                            requests.clear()
                            self.assertTrue(smoke.run_once(self.sha))
                            self.assertNotIn(target, requests)
                            self.assertIn(route, requests)
            finally:
                server.shutdown()
                thread.join()

    def test_valid_robots_meta(self):
        for meta in ('<meta name="robots" content="noindex, follow">',
                     "<META CONTENT='NOINDEX, follow' NAME='ROBOTS' />",
                     '<meta name="robots" content="none">'):
            with self.subTest(meta=meta):
                self.assertEqual(self.run_smoke('<html><head>' + meta + '</head><body>404</body></html>'), [])

    def test_canonical_is_detected_regardless_of_attribute_order(self):
        for link in ('<link href="/" rel="canonical">',
                     '<LINK REL="alternate canonical" HREF="/">',
                     '<link rel=canonical href="/">',
                     '<link href="/" rel="CANONICAL" />'):
            with self.subTest(link=link):
                self.assertIn('404 response must not emit canonical', self.run_smoke(
                    '<head><meta name="robots" content="noindex">' + link + '</head>'))

    def test_noindex_must_be_an_active_robots_directive(self):
        for fake in ('<!-- <meta name="robots" content="noindex"> -->',
                     '<meta name="description" content="noindex">',
                     '<meta name="robots" content="not-noindex">',
                     '<script>const text = "noindex";</script>',
                     '<template><meta name="robots" content="noindex"></template>',
                     '<noscript><meta name="robots" content="noindex"></noscript>',
                     '<title><meta name="robots" content="noindex"></title>',
                     '<meta name="robots" content="index" content="noindex">'):
            with self.subTest(fake=fake):
                self.assertIn('404 response must contain noindex', self.run_smoke('<head>' + fake + '</head>'))
        self.assertIn('404 response must contain noindex', self.run_smoke(
            '<head></head><body><meta name="robots" content="noindex"></body>'))

    def test_inert_canonical_example_does_not_fail_valid_page(self):
        self.assertEqual(self.run_smoke('<head><meta name="robots" content="noindex">'
            '<!-- <link rel="canonical" href="/"> -->'
            '<template><link rel="canonical" href="/"></template></head>'), [])

    def test_other_release_gates_are_not_weakened(self):
        valid = '<head><meta name="robots" content="noindex"></head>'
        self.assertTrue(self.run_smoke(valid, status=200))
        self.assertTrue(self.run_smoke(valid, release_sha='b' * 40))
        self.assertTrue(self.run_smoke(valid, privacy=500))


if __name__ == '__main__':
    unittest.main()
