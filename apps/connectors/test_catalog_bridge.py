"""Connection ownership and extracted view discovery contracts (not engine certification)."""
from contextlib import contextmanager
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch
from sqlalchemy.engine import make_url
from runtime import ConnectorDatabase, connection
from vendor.engine_specs.hive_HiveEngineSpec import HiveEngineSpec
from vendor.engine_specs.spark_SparkEngineSpec import SparkEngineSpec
from vendor.engine_specs.databricks_DatabricksHiveEngineSpec import DatabricksHiveEngineSpec
from vendor.engine_specs.presto_PrestoEngineSpec import PrestoEngineSpec


class CatalogBridgeTests(unittest.TestCase):
    def test_real_sqlite_raw_connection(self):
        with connection('sqlite:///:memory:') as (database, engine):
            with database.get_raw_connection() as raw:
                cursor = raw.cursor()
                try:
                    cursor.execute('SELECT 42')
                    self.assertEqual(cursor.fetchone(), (42,))
                finally:
                    cursor.close()
            with self.assertRaises(Exception):
                raw.cursor()

    def test_scoped_connection_ownership_on_error(self):
        original = MagicMock()
        scoped = MagicMock()
        url = make_url('sqlite:///:memory:')
        spec = MagicMock()
        spec.adjust_engine_params.return_value = (url, {'example': True})
        database = ConnectorDatabase(url, spec, original)
        with patch('runtime.create_engine', return_value=scoped) as factory:
            with self.assertRaisesRegex(RuntimeError, 'fixture'):
                with database.get_raw_connection(catalog='catalog', schema='schema'):
                    raise RuntimeError('fixture')
            spec.adjust_engine_params.assert_called_once_with(url, {}, catalog='catalog', schema='schema')
            self.assertEqual(factory.call_args.kwargs['connect_args'], {'example': True})
            scoped.raw_connection.return_value.close.assert_called_once()
            scoped.dispose.assert_called_once()
            original.dispose.assert_not_called()

    def test_connect_failure_disposes_scoped_engine(self):
        scoped = MagicMock()
        scoped.raw_connection.side_effect = RuntimeError('fixture')
        spec = MagicMock()
        spec.adjust_engine_params.return_value = (make_url('sqlite://'), {})
        database = ConnectorDatabase(make_url('sqlite://'), spec, MagicMock())
        with patch('runtime.create_engine', return_value=scoped):
            with self.assertRaises(RuntimeError):
                with database.get_raw_connection(schema='schema'):
                    self.fail('connection should fail')
        scoped.dispose.assert_called_once()

    def test_extracted_view_queries_and_cursor_cleanup(self):
        for spec in (HiveEngineSpec, SparkEngineSpec, DatabricksHiveEngineSpec, PrestoEngineSpec):
            for schema in (None, "odd`schema' --"):
                for fail in (False, True):
                    with self.subTest(spec=spec.__name__, schema=schema, fail=fail):
                        cursor = MagicMock()
                        cursor.fetchall.return_value = [('view_a',), ('view_b',)]
                        if fail:
                            cursor.execute.side_effect = RuntimeError('fixture')
                        raw = SimpleNamespace(cursor=lambda: cursor)
                        @contextmanager
                        def get_raw_connection(**kwargs):
                            self.assertEqual(kwargs, {'schema': schema})
                            yield raw
                        database = SimpleNamespace(get_raw_connection=get_raw_connection)
                        if fail:
                            with self.assertRaises(RuntimeError):
                                spec.get_view_names(database, None, schema)
                        else:
                            self.assertEqual(spec.get_view_names(database, None, schema), {'view_a', 'view_b'})
                        args = cursor.execute.call_args.args
                        if spec is PrestoEngineSpec:
                            self.assertEqual(args[1], {'schema': schema} if schema else {})
                            if schema:
                                self.assertNotIn(schema, args[0])
                        else:
                            self.assertEqual(args[0], 'SHOW VIEWS' if schema is None else "SHOW VIEWS IN `odd``schema' --`")
                        cursor.close.assert_called_once()


if __name__ == '__main__':
    unittest.main()
