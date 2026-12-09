import unittest
from datetime import datetime, timezone
from decimal import Decimal
from values import normalize


class ValueTests(unittest.TestCase):
    def test_precision(self):
        self.assertEqual(normalize(9007199254740993), "9007199254740993")
        self.assertEqual(normalize(-9007199254740993), "-9007199254740993")
        self.assertEqual(normalize(42), 42)
        self.assertIs(normalize(True), True)
        self.assertEqual(normalize(Decimal("12345678901234567890.123456789")), "12345678901234567890.123456789")
        self.assertEqual(normalize(datetime(2026, 2, 1, tzinfo=timezone.utc)), "2026-02-01T00:00:00+00:00")

    def test_reject_unknown_or_nonfinite(self):
        for value in (float("nan"), float("inf"), Decimal("NaN"), b"secret", object()):
            with self.assertRaises(ValueError):
                normalize(value)
        with self.assertRaises(ValueError):
            normalize({1: "ambiguous"})


if __name__ == "__main__":
    unittest.main()
