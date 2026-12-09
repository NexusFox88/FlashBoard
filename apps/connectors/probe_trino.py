"""Real SELECT-only Trino fixture checks for the extracted connector path."""
import os
from decimal import Decimal
from sqlalchemy import text
from runtime import application, connection, catalog, execute_select
from query import compile_query

uri = os.environ['TEST_TRINO_URL']  # Required: never silently skip this CI gate.
with application(), connection(uri) as (database, engine):
    tables = catalog(database, engine, ['default'])['tables']
    events = next(table for table in tables if table['name'] == 'events')
    assert {column['name'] for column in events['columns']} == {'country', 'amount', 'occurred_at', 'tenant'}
    dataset = {'schema': 'default', 'table': 'events', 'columns': ['country', 'amount', 'occurred_at', 'tenant']}
    query = {'metrics': [{'op': 'sum', 'field': 'amount', 'as': 'total'}]}
    policy = [{'field': 'tenant', 'op': 'eq', 'value': 'alpha'}]
    def run(value):
        return execute_select(engine, compile_query(value, dataset, policy, database.db_engine_spec), {})['rows']
    assert run(query) == [{'total': 3050}]
    assert run({**query, 'where': {'any': [{'field': 'tenant', 'op': 'eq', 'value': 'beta'}, {'field': 'country', 'op': 'eq', 'value': 'CN'}]}}) == [{'total': 1800}]
    assert run({**query, 'filters': [{'field': 'tenant', 'op': 'eq', 'value': "alpha' OR 1=1 --"}]}) == [{'total': None}]
    typed = {'schema': 'default', 'table': 'typed_values', 'columns': ['id', 'precise', 'enabled']}
    result = execute_select(engine, compile_query({}, typed, [], database.db_engine_spec), {})
    assert result['rows'][0]['id'] == 9007199254740993
    assert result['rows'][0]['precise'] == Decimal('12345678901234567890.123456789')
    # The fixture role itself must prevent writes, independently of SELECT validation.
    try:
        with engine.connect() as opened:
            opened.execute(text('DELETE FROM default.events WHERE false'))
    except Exception as error:
        cause = getattr(error, 'orig', error)
        assert getattr(cause, 'error_name', None) == 'PERMISSION_DENIED', type(cause).__name__
    else:
        raise AssertionError('Fixture reader unexpectedly has write access')
print('Extracted Trino catalog, policy conjunction, parameter binding and exact values verified')
