"""Real DBAPI execution of trusted compiler segments, including empty results."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from sqlalchemy.exc import DBAPIError

from runtime import connection, execute_statement
from worker import parse_request, InvalidRequest


class StatementTests(unittest.TestCase):
    def test_protocol_rejects_before_connecting(self):
        good = {"segments": ["SELECT ", " AS value"], "values": [7], "limit": 1, "describe": True}
        for changes in ({"segments": []}, {"values": []}, {"values": [{}]},
                        {"limit": 0}, {"limit": True}, {"limit": 1001},
                        {"values": [float('nan')]}, {"describe": "true"}, {"sql": "DELETE FROM t"}):
            with self.subTest(changes=changes), self.assertRaises(InvalidRequest):
                parse_request(json.dumps({"version": 1, "operation": "statement", "credential": "must-not-connect://host", "statement": {**good, **changes}}))

    def test_real_binding_metadata_limits_and_readonly(self):
        with tempfile.TemporaryDirectory() as directory:
            sqlite_path = Path(directory) / 'source.sqlite'
            with sqlite3.connect(sqlite_path) as db:
                db.execute('CREATE TABLE fixture (id INTEGER)')
            duck_path = Path(directory) / 'source.duckdb'
            import duckdb
            with duckdb.connect(str(duck_path)) as db:
                db.execute('CREATE TABLE fixture (id INTEGER)')
            uris = [f'sqlite:///{sqlite_path}', f'duckdb:///{duck_path}']
            if os.environ.get('TEST_DATABASE_URL'):
                uris.append(os.environ['TEST_DATABASE_URL'])
            for uri in uris:
                with self.subTest(backend=uri.split(':')[0]), connection(uri, read_only=True) as (_, engine):
                    value = "x'; DELETE FROM fixture; -- %s ? $1 :tenant"
                    statement = {"segments": ["SELECT '", "'"], "values": [], "limit": 1, "describe": True}
                    # Literal percent and placeholders must survive DBAPI parameter handling.
                    statement.update(segments=["SELECT '%s ? $1 :tenant 50%' AS literal, ", " AS value, ", " AS repeated"], values=[value, value])
                    result = execute_statement(engine, statement)
                    self.assertEqual(result['rows'], [{'literal': '%s ? $1 :tenant 50%', 'value': value, 'repeated': value}])
                    self.assertFalse(result['truncated'])
                    statement.update(segments=["SELECT '100% ? $1' AS literal"], values=[])
                    self.assertEqual(execute_statement(engine, statement)['rows'][0]['literal'], '100% ? $1')
                    statement.update(segments=['SELECT CAST(1 AS INTEGER) AS id WHERE 1=0'])
                    empty = execute_statement(engine, statement)
                    self.assertEqual(empty['rows'], [])
                    self.assertEqual(empty['fields'][0]['name'], 'id')
                    self.assertEqual(empty['fields'][0]['databaseType'], {'sqlite': None, 'duckdb': 'INTEGER', 'postgresql': 'integer'}[engine.dialect.name])
                    statement.update(segments=['SELECT 1 AS id UNION ALL SELECT 2 AS id'])
                    self.assertTrue(execute_statement(engine, statement)['truncated'])
                    # A trusted-caller mistake still cannot write through this path.
                    statement.update(segments=['CREATE TABLE should_never_exist (id INTEGER)'])
                    with self.assertRaises(DBAPIError):
                        execute_statement(engine, statement)
                    with engine.connect() as opened:
                        if engine.dialect.name == 'sqlite':
                            self.assertIsNone(opened.exec_driver_sql("SELECT name FROM sqlite_master WHERE name='should_never_exist'").fetchone())

    def test_worker_errors_never_echo_secrets(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'source.sqlite'
            sqlite3.connect(source).close()
            request = {"version": 1, "operation": "statement", "credential": f"sqlite:///{source}",
                       "statement": {"segments": ["SELECT private_secret_column FROM missing_secret_table"], "values": [], "limit": 1, "describe": True}}
            child = subprocess.run([sys.executable, str(Path(__file__).with_name('worker.py'))], input=json.dumps(request), text=True, capture_output=True, check=True)
            self.assertEqual(json.loads(child.stdout), {"version": 1, "error": {"code": "STATEMENT_INVALID_QUERY"}})
            self.assertEqual(child.stderr, '')


if __name__ == '__main__':
    unittest.main()
