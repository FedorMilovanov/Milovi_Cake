"""Keep the trace analyzer synthetic regressions in the ordinary QA gate."""
import contextlib
import io
import unittest

from scripts.analyze_first_paint_gap import self_test


class TraceNetworkContract(unittest.TestCase):
    def test_trace_self_test(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            result = self_test()
        self.assertEqual(result, 0, output.getvalue())


if __name__ == "__main__":
    unittest.main()
