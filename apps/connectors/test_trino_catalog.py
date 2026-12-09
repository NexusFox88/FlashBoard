"""Trino driver contract checks; no claim of live-server certification."""
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock
from sqlalchemy import types
from sqlalchemy.exc import NoSuchTableError
from trino.sqlalchemy.datatype import ROW, parse_sqltype
from trino.sqlalchemy.dialect import TrinoDialect
from vendor.engine_specs.base import Table
from vendor.engine_specs.trino_TrinoEngineSpec import TrinoEngineSpec as Spec


class TrinoCatalogTests(unittest.TestCase):
    def test_inspection_preserves_native_complex_types(self):
        kind = parse_sqltype('row(total decimal(18,2), labels array(varchar))')
        inspector = MagicMock()
        inspector.get_columns.return_value = [{'name': 'payload', 'type': kind, 'nullable': True}]
        columns = Spec.get_columns(inspector, Table('orders', 'reporting'))
        self.assertIs(columns[0]['type'], kind)
        inspector.get_columns.assert_called_once_with('orders', 'reporting')
        inspector.bind.connect.assert_not_called()

    def test_empty_table_fallback_quotes_and_parses_types(self):
        inspector = MagicMock()
        inspector.engine.dialect = TrinoDialect()
        inspector.get_columns.side_effect = NoSuchTableError('fixture')
        opened = inspector.bind.connect.return_value.__enter__.return_value
        result = opened.execute.return_value
        result.fetchall.return_value = [('total', 'decimal(18,2)'), ('payload', 'row(label varchar)')]
        columns = Spec.get_columns(inspector, Table('order"s', 'odd.schema', 'catalog'))
        self.assertEqual(str(opened.execute.call_args.args[0]), 'SHOW COLUMNS FROM "catalog"."odd.schema"."order""s"')
        self.assertIsInstance(columns[0]['type'], types.Numeric)
        self.assertIsInstance(columns[1]['type'], ROW)
        result.close.assert_called_once()
        inspector.bind.connect.return_value.__exit__.assert_called_once()

    def test_fallback_fetch_error_closes_resources(self):
        inspector = MagicMock()
        inspector.engine.dialect = TrinoDialect()
        inspector.get_columns.side_effect = NoSuchTableError('fixture')
        result = inspector.bind.connect.return_value.__enter__.return_value.execute.return_value
        result.fetchall.side_effect = RuntimeError('fixture')
        with self.assertRaises(RuntimeError):
            Spec.get_columns(inspector, Table('orders'))
        result.close.assert_called_once()
        inspector.bind.connect.return_value.__exit__.assert_called_once()

    def test_unrelated_reflection_error_is_not_hidden(self):
        inspector = MagicMock()
        inspector.get_columns.side_effect = PermissionError('fixture')
        with self.assertRaises(PermissionError):
            Spec.get_columns(inspector, Table('orders'))
        inspector.bind.connect.assert_not_called()

    def test_nested_fields_preserve_identifier_boundaries(self):
        kind = ROW([('a.b', ROW([('say"hi', types.String())])), ('items', types.ARRAY(types.String()))])
        inspector = SimpleNamespace(get_columns=lambda *args: [{'name': 'root.dot', 'type': kind}])
        columns = Spec.get_columns(inspector, Table('orders'), {'expand_rows': True})
        self.assertEqual(len(columns), 4)
        leaf = columns[2]
        self.assertEqual(leaf['query_as'], '"root.dot"."a.b"."say""hi" AS "root.dot.a.b.say""hi"')
        self.assertEqual(leaf['_field_path'], ['root.dot', 'a.b', 'say"hi'])
        self.assertIsInstance(columns[-1]['type'], types.ARRAY)


if __name__ == '__main__':
    unittest.main()
