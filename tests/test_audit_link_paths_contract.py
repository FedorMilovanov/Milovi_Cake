import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from audit_link_paths import internal_link_path


class AuditLinkPathsContractTest(unittest.TestCase):
    def test_relative_certificate_link(self):
        self.assertEqual(internal_link_path('certificates/index.html', '../img/cert_tort_million.webp'),
                         'img/cert_tort_million.webp')

    def test_page_relative_links_are_not_root_relative(self):
        self.assertEqual(internal_link_path('prigorody/gatchina/index.html', 'missing.webp'),
                         'prigorody/gatchina/missing.webp')
        self.assertEqual(internal_link_path('prigorody/gatchina/index.html', '../../img/cake.webp'),
                         'img/cake.webp')
        self.assertEqual(internal_link_path('index.html', './img/cake.webp'), 'img/cake.webp')

    def test_root_relative_and_encoded_paths(self):
        self.assertEqual(internal_link_path('certificates/index.html', '/img/a%20b.webp?v=2#view'),
                         'img/a b.webp')
        self.assertEqual(internal_link_path('certificates/index.html', '/gallery/'), 'gallery')
        self.assertEqual(internal_link_path('certificates/index.html', '../../../img/cake.webp'),
                         'img/cake.webp')

    def test_non_file_references_are_skipped(self):
        for href in ('', '#top', '?v=2', '/', 'https://other.example/a', '//other.example/a',
                     'mailto:info@example.com', 'tel:+123', 'javascript:void(0)', 'data:text/plain,x'):
            with self.subTest(href=href):
                self.assertIsNone(internal_link_path('certificates/index.html', href))


if __name__ == '__main__':
    unittest.main()
