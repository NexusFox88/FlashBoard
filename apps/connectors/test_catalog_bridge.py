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
from vendor.engine_specs.singlestore_SingleStoreSpec import SingleStoreSpec


class CatalogBridgeTests(unittest.TestCase):
    def test_singlestore_connection_parameters_without_application(self):
        original = make_url('singlestoredb://reader:fixture@localhost/initial?ssl_verify_cert=true')
        for schema in (None, 'reporting', 'space / unicode 数据'):
            with self.subTest(schema=schema):
                args = {'ssl_ca': '/fixture/ca.pem'}
                url, adjusted = SingleStoreSpec.adjust_engine_params(original, args, schema=schema)
                self.assertEqual(adjusted['conn_attrs'], {'_connector_name': 'Flashboard'})
                self.assertEqual(adjusted['ssl_ca'], '/fixture/ca.pem')
                self.assertEqual(url.query, original.query)
                self.assertEqual(url.username, original.username)
                self.assertEqual(url.password, original.password)
                from urllib.parse import unquote
                self.assertEqual(unquote(url.database), schema or 'initial')
                self.assertEqual(original.database, 'initial')
        attrs = {'deployment': 'fixture'}
        _, adjusted = SingleStoreSpec.adjust_engine_params(original, {'conn_attrs': attrs})
        self.assertEqual(adjusted['conn_attrs'], attrs)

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
