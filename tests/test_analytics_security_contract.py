import json
from pathlib import Path
import unittest

from scripts.analytics_contract import check_security_scripts


class AnalyticsSecurityContract(unittest.TestCase):
    def setUp(self):
        self.scripts = json.loads((Path(__file__).resolve().parents[1] / 'package.json').read_text('utf-8'))['scripts']

    def errors(self, **overrides):
        errors = []
        check_security_scripts({**self.scripts, **overrides}, errors)
        return errors

    def test_real_chain(self):
        self.assertEqual(self.errors(), [])

    def test_missing_or_downgraded_security(self):
        for overrides in ({'audit:all': 'npm run audit'}, {'audit:security': 'npm audit --audit-level=critical'}):
            with self.subTest(overrides=overrides):
                self.assertTrue(self.errors(**overrides))

    def test_fail_open_or_fake_security(self):
        for chain in ('echo npm run audit:security', 'npm run audit:security || true',
                      'npm run audit:security && npm run audit:security',
                      'npm run missing && npm run audit:security', 'npm run audit:all && npm run audit:security'):
            with self.subTest(chain=chain):
                self.assertTrue(self.errors(**{'audit:all': chain}))

    def test_qa_cannot_bypass_chain(self):
        for qa in ('npm run test:playwright', 'npm run audit:all || npm run test:playwright',
                   'npm run test:playwright && npm run audit:all'):
            with self.subTest(qa=qa):
                self.assertTrue(self.errors(qa=qa))
