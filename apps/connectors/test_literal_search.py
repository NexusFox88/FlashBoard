"""Literal text semantics on real engines, plus unverified dialect rejection."""
import os
import unittest
from sqlalchemy import create_engine, literal, select
from sqlalchemy.dialects import mysql
from literal_search import literal_contains
from runtime import connection, execute_select


def verify_search(engine):
    cases = [
        ('abc', '', True), ('', '', True), (None, '', None),
        ('AbC', 'b', True), ('AbC', 'B', False),
        ('a%b_c\\d', '%', True), ('abc', '%', False),
        ('a%b_c\\d', '_', True), ('abc', '_', False),
        ('a%b_c\\d', '\\', True), ('abc', '\\', False),
        ('你好世界', '好世', True), ('café', 'CAF', False),
        (None, 'a', None), (12345, '234', True),
        ('alpha', "a' OR 1=1 --", False),
    ]
    for target, needle, expected in cases:
        query = select(literal_contains(literal(target), needle).label('matched'))
        actual = execute_select(engine, query, {})['rows'][0]['matched']
        assert actual == expected, (engine.dialect.name, type(target).__name__, expected, actual)


class SearchTests(unittest.TestCase):
    def test_real_engines(self):
        for uri in ['sqlite:///:memory:', 'duckdb:///:memory:', *filter(None, [os.environ.get('TEST_DATABASE_URL'), os.environ.get('TEST_TRINO_URL')])]:
            with connection(uri) as (_, engine):
                verify_search(engine)

    def test_unverified_dialect_and_invalid_needles(self):
        with self.assertRaises(NotImplementedError):
            select(literal_contains(literal('x'), '%')).compile(dialect=mysql.dialect())
        for needle in ('\0', None, 123, []):
            with self.assertRaises(ValueError):
                literal_contains(literal('x'), needle)


if __name__ == '__main__':
    unittest.main()
