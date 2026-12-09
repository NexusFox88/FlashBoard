import unittest
import os
from base64 import b64decode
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

    def test_binary_values_are_lossless_base64(self):
        for source in (b"", b"\x00\xff\x80", bytes(range(256))):
            for value in (source, bytearray(source), memoryview(source)):
                self.assertEqual(b64decode(normalize(value), validate=True), source)
        self.assertEqual(normalize(memoryview(b"abcdef")[::2]), "YWNl")
        self.assertEqual(normalize({"blob": b"\x00"}), {"blob": "AA=="})

    def test_real_driver_binary_values(self):
        from sqlalchemy import literal, select, LargeBinary
        from runtime import connection, execute_select
        uris = ['sqlite:///:memory:', 'duckdb:///:memory:']
        uris.extend(filter(None, [os.environ.get('TEST_DATABASE_URL'), os.environ.get('TEST_TRINO_URL')]))
        for uri in uris:
            with connection(uri) as (_, engine):
                for value in (b"", b"\x00\xff\x80", bytes(range(256))):
                    result = execute_select(engine, select(literal(value, type_=LargeBinary()).label('payload')), {})
                    normalized = normalize(result)
                    self.assertEqual(b64decode(normalized['rows'][0]['payload'], validate=True), value)

    def test_reject_unknown_or_nonfinite(self):
        for value in (float("nan"), float("inf"), Decimal("NaN"), object()):
            with self.assertRaises(ValueError):
                normalize(value)
        with self.assertRaises(ValueError):
            normalize({1: "ambiguous"})


if __name__ == "__main__":
    unittest.main()
