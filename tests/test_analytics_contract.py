import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))

import analytics_contract as source_contract
import audit_pages_artifact as artifact_contract


class AnalyticsContractTest(unittest.TestCase):
    def test_published_js_inventory_includes_corporate_and_service_worker(self):
        paths = {path.relative_to(ROOT).as_posix() for path in source_contract.collect_runtime_js()}
        self.assertIn('js/consent-analytics.js', paths)
        self.assertIn('korporativnye-torty/corporate.js', paths)
        self.assertIn('sw.js', paths)

    def test_source_guard_catches_corporate_and_sw_provider_bypasses_only(self):
        files = [
            (ROOT / 'korporativnye-torty' / 'corporate.js',
             'script.src = "https://googletagmanager.com/gtag/js?id=bad";'),
            (ROOT / 'sw.js', 'const url = "https://mc.yandex.ru/metrika/tag.js";'),
            (ROOT / 'js' / 'consent-analytics.js',
             'script.src = "https://googletagmanager.com/gtag/js?id=approved";'),
        ]
        errors = []
        source_contract.check_runtime_analytics_tokens(files, errors)
        self.assertEqual(len(errors), 2)
        self.assertTrue(any('corporate.js' in error for error in errors))
        self.assertTrue(any('sw.js' in error for error in errors))


    def test_source_guard_rejects_direct_gtag_and_ym_calls(self):
        files = [
            (ROOT / 'korporativnye-torty' / 'corporate.js', "window.gtag('event', 'generate_lead')"),
            (ROOT / 'sw.js', "window.ym(106945185, 'hit')"),
            (ROOT / 'js' / 'consent-analytics.js', "window.gtag('event', 'allowed')"),
        ]
        errors = []
        source_contract.check_runtime_analytics_tokens(files, errors)
        self.assertEqual(len(errors), 3)
        self.assertTrue(any('direct analytics call' in error for error in errors))
        self.assertTrue(any('106945185' in error for error in errors))
        self.assertTrue(any('corporate.js' in error for error in errors))
        self.assertTrue(any('sw.js' in error for error in errors))


    def test_source_guard_catches_bare_calls_and_ignores_longer_identifiers(self):
        files = [
            (ROOT / 'korporativnye-torty' / 'corporate.js', "gtag('event', 'generate_lead')"),
            (ROOT / 'sw.js', "ym('counter', 'hit')"),
            (ROOT / 'js' / 'consent-analytics.js',
             "gtag('event', 'allowed'); ym('counter', 'hit')"),
            (ROOT / 'near-match.js',
             "mygtag('event', 'not a call'); myym('counter', 'not a call')"),
        ]
        errors = []
        source_contract.check_runtime_analytics_tokens(files, errors)
        self.assertEqual(len(errors), 2)
        self.assertTrue(any('corporate.js' in error and 'direct analytics call' in error for error in errors))
        self.assertTrue(any('sw.js' in error and 'direct analytics call' in error for error in errors))
        self.assertFalse(any('near-match.js' in error for error in errors))

        html_errors = []
        source_contract.check_runtime_analytics_tokens(
            [(ROOT / 'index.html', '<script>gtag("event"); ym("counter", "hit")</script>')],
            html_errors,
        )
        self.assertEqual(len(html_errors), 2)
        html_errors = []
        source_contract.check_runtime_analytics_tokens(
            [(ROOT / 'index.html', '<script>mygtag("event"); myym("counter")</script>')],
            html_errors,
        )
        self.assertEqual(html_errors, [])


    def test_source_guard_rejects_inline_html_analytics_calls_case_insensitively(self):
        errors = []
        source_contract.check_runtime_analytics_tokens(
            [(ROOT / 'korporativnye-torty' / 'index.html',
              '<script>window.ym(106945185, "hit")</script>')],
            errors,
        )
        self.assertEqual(len(errors), 2)
        self.assertTrue(any('direct analytics call' in error for error in errors))
        self.assertTrue(any('106945185' in error for error in errors))
        errors = []
        source_contract.check_runtime_analytics_tokens(
            [(ROOT / 'index.html',
              '<script src="https://GOOGLETAGMANAGER.COM/gtag/js?id=bad"></script>')],
            errors,
        )
        self.assertEqual(len(errors), 1)

    def test_corporate_private_fields_and_containers_are_masked(self):
        fields = (
            'briefQty', 'briefDate', 'briefGuests', 'briefWeight',
            'briefCompany', 'briefContact', 'briefComment',
        )
        controls = ''.join(
            f'<input id="{field}" class="ym-disable-keys">'
            if field != 'briefComment'
            else '<textarea id="briefComment" class="ym-disable-keys"></textarea>'
            for field in fields
        )
        markup = (
            '<fieldset id="briefForm" class="ym-hide-content">' + controls + '</fieldset>'
            '<pre id="briefPreview" class="ym-hide-content"></pre>'
            '<div id="printBriefBlock" class="ym-hide-content"></div>'
        )
        errors = []
        source_contract.check_private_fields(ROOT / 'korporativnye-torty' / 'index.html', markup, errors)
        self.assertEqual(errors, [])

    def test_corporate_private_field_mask_regression_is_detected(self):
        fields = (
            '<input id="briefQty" class="ym-disable-keys">',
            '<input id="briefDate" class="ym-disable-keys">',
            '<input id="briefGuests" class="ym-disable-keys">',
            '<input id="briefWeight" class="ym-disable-keys">',
            '<input id="briefCompany" class="ym-disable-keys">',
            '<input id="briefContact" class="ym-disable-keys">',
            '<textarea id="briefComment"></textarea>',
        )
        markup = (
            '<fieldset id="briefForm" class="ym-hide-content">' + ''.join(fields) + '</fieldset>'
            '<pre id="briefPreview" class="ym-hide-content"></pre>'
            '<div id="printBriefBlock" class="ym-hide-content"></div>'
        )
        errors = []
        source_contract.check_private_fields(ROOT / 'korporativnye-torty' / 'index.html', markup, errors)
        self.assertTrue(any('unmasked private field briefComment' in error for error in errors))

    def test_corporate_hidden_container_mask_regression_is_detected(self):
        markup = (
            '<fieldset id="briefForm" class="ym-hide-content">'
            '<input id="briefQty" class="ym-disable-keys">'
            '<input id="briefDate" class="ym-disable-keys">'
            '<input id="briefGuests" class="ym-disable-keys">'
            '<input id="briefWeight" class="ym-disable-keys">'
            '<input id="briefCompany" class="ym-disable-keys">'
            '<input id="briefContact" class="ym-disable-keys">'
            '<textarea id="briefComment" class="ym-disable-keys"></textarea></fieldset>'
            '<pre id="briefPreview"></pre>'
            '<div id="printBriefBlock" class="ym-hide-content"></div>'
        )
        errors = []
        source_contract.check_private_fields(ROOT / 'korporativnye-torty' / 'index.html', markup, errors)
        self.assertTrue(any('unmasked private container briefPreview' in error for error in errors))

    def test_dynamic_corporate_clipboard_textarea_keeps_both_replay_masks(self):
        errors = []
        source_contract.check_corporate_runtime_mask(
            "var ta = document.createElement('textarea'); "
            "ta.className = 'ym-hide-content ym-disable-keys';",
            errors,
        )
        self.assertEqual(errors, [])
        errors = []
        source_contract.check_corporate_runtime_mask(
            "var ta = document.createElement('textarea'); ta.className = 'ym-disable-keys';",
            errors,
        )
        self.assertTrue(any('generated clipboard textarea' in error for error in errors))



    def test_pages_artifact_html_guard_rejects_inline_analytics_bypasses(self):
        errors = []
        artifact_contract.check_html_analytics_text(
            'index.html', '<script>window.gtag("event", "generate_lead")</script>', errors)
        self.assertEqual(len(errors), 1)
        errors = []
        artifact_contract.check_html_analytics_text(
            'index.html',
            '<script src="https://GOOGLETAGMANAGER.COM/gtag/js?id=bad"></script>',
            errors,
        )
        self.assertEqual(len(errors), 1)

    def test_pages_artifact_guard_rejects_direct_provider_calls(self):
        with tempfile.TemporaryDirectory() as temporary:
            site = Path(temporary)
            (site / 'js').mkdir()
            (site / 'korporativnye-torty').mkdir()
            (site / 'js' / 'consent-analytics.js').write_text(
                "window.gtag('event', 'allowed')", encoding='utf-8')
            (site / 'korporativnye-torty' / 'corporate.js').write_text(
                "window.gtag('event', 'blocked')", encoding='utf-8')
            (site / 'sw.js').write_text(
                "window.ym(106945185, 'hit')", encoding='utf-8')
            errors = []
            artifact_contract.check_runtime_javascript(site, errors)
            self.assertEqual(len(errors), 3)
            self.assertTrue(any('direct analytics call' in error for error in errors))
            self.assertTrue(any('106945185' in error for error in errors))
            self.assertTrue(any('corporate.js' in error for error in errors))
            self.assertTrue(any('sw.js' in error for error in errors))

    def test_pages_artifact_guards_catch_bare_calls_and_ignore_longer_identifiers(self):
        with tempfile.TemporaryDirectory() as temporary:
            site = Path(temporary)
            (site / 'js').mkdir()
            (site / 'js' / 'consent-analytics.js').write_text(
                "gtag('event', 'allowed'); ym('counter', 'allowed')", encoding='utf-8')
            (site / 'corporate.js').write_text(
                "gtag('event', 'blocked')", encoding='utf-8')
            (site / 'sw.js').write_text(
                "ym('counter', 'hit')", encoding='utf-8')
            (site / 'near-match.js').write_text(
                "mygtag('event', 'not a call'); myym('counter', 'not a call')", encoding='utf-8')
            errors = []
            artifact_contract.check_runtime_javascript(site, errors)
            self.assertEqual(len(errors), 2)
            self.assertTrue(any('corporate.js' in error and 'direct analytics call' in error for error in errors))
            self.assertTrue(any('sw.js' in error and 'direct analytics call' in error for error in errors))
            self.assertFalse(any('near-match.js' in error for error in errors))

        html_errors = []
        artifact_contract.check_html_analytics_text(
            'index.html', '<script>gtag("event"); ym("counter", "hit")</script>', html_errors)
        self.assertEqual(len(html_errors), 2)
        html_errors = []
        artifact_contract.check_html_analytics_text(
            'index.html', '<script>mygtag("event"); myym("counter")</script>', html_errors)
        self.assertEqual(html_errors, [])


    def test_pages_artifact_guard_scans_published_js_and_exempts_only_loader(self):
        with tempfile.TemporaryDirectory() as temporary:
            site = Path(temporary)
            (site / 'js').mkdir()
            (site / 'korporativnye-torty').mkdir()
            (site / 'js' / 'consent-analytics.js').write_text(
                'googletagmanager.com/gtag/js', encoding='utf-8')
            (site / 'korporativnye-torty' / 'corporate.js').write_text(
                'googletagmanager.com/gtag/js', encoding='utf-8')
            (site / 'sw.js').write_text(
                'mc.yandex.ru/metrika/tag.js', encoding='utf-8')
            errors = []
            artifact_contract.check_runtime_javascript(site, errors)
            self.assertEqual(len(errors), 2)
            self.assertTrue(any('corporate.js' in error for error in errors))
            self.assertTrue(any('sw.js' in error for error in errors))


    def test_source_audit_checks_inline_html_direct_calls_end_to_end(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'privacy').mkdir()
            (root / 'privacy' / 'index.html').write_text('', encoding='utf-8')
            (root / 'js').mkdir()
            markers = (
                'milovi_analytics_consent_v1',
                "location.origin === 'https://milovicake.ru'",
                "!productionOrigin || loaded || state !== 'granted'",
                "!productionOrigin || state !== 'granted'",
                'googletagmanager.com/gtag/js',
                'mc.yandex.ru/metrika/tag.js',
                'window.MiloviConsent',
                'openDialog(true)',
                "sendGoal('generate_lead'",
            )
            (root / 'js' / 'consent-analytics.js').write_text(
                '\\n'.join(markers), encoding='utf-8')
            (root / 'korporativnye-torty').mkdir()
            (root / 'korporativnye-torty' / 'corporate.js').write_text('', encoding='utf-8')
            (root / 'scripts').mkdir()
            (root / 'scripts' / 'audit.py').write_text(
                '"js/consent-analytics.js"', encoding='utf-8')
            (root / 'sitemap.xml').write_text(
                'https://milovicake.ru/privacy/', encoding='utf-8')
            (root / 'package.json').write_text(
                '{"scripts":{}}', encoding='utf-8')
            html = root / 'index.html'
            html.write_text(
                '<script>gtag("event", "generate_lead")</script>\\n'
                '<script defer src="/js/consent-analytics.js"></script>',
                encoding='utf-8')

            with (
                patch.object(source_contract, 'ROOT', root),
                patch.object(source_contract, 'collect_html', return_value=[html]),
                patch.object(source_contract, 'collect_runtime_js', return_value=[]),
                patch.object(source_contract, 'collect_css', return_value=[]),
                patch.object(source_contract, 'check_corporate_runtime_mask'),
                patch.object(source_contract, 'check_security_scripts'),
                patch.object(source_contract, 'check_workflow_pins'),
            ):
                errors = source_contract.check()

            self.assertTrue(any(
                'index.html' in error and 'direct analytics call' in error
                for error in errors
            ))


    def test_landing_smoke_consent_grants_block_live_analytics_transport(self):
        source = (ROOT / "tests" / "landing-smoke.spec.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("milovi_analytics_consent_v1", source)
        self.assertIn("granted", source)
        self.assertIn("page.context().route", source)
        self.assertIn("route.abort('blockedbyclient')", source)
        for host in (
            r"googletagmanager\.com",
            r"google-analytics\.com",
            r"doubleclick\.net",
            r"mc\.yandex\.",
        ):
            self.assertIn(host, source)


if __name__ == '__main__':
    unittest.main()
