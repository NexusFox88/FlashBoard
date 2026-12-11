"""Private SQLGlot compiler. No database access, credentials or parameter values.

One JSON request/response per disposable process. Node owns admission, timeout
and output budgets. Parsing is a structural check, not a database authorization
sandbox: authors and database SELECT/function grants remain trusted boundaries.
"""
import json
import re
import sys
import uuid

import sqlglot
from sqlglot import exp

DIALECTS = {
    "postgres": "postgres", "sqlite": "sqlite", "duckdb": "duckdb",
    "mysql": "mysql", "mariadb": "mysql", "tidb": "mysql",
    "starrocks": "starrocks", "doris": "doris",
    "clickhouse": "clickhouse", "trino": "trino", "mssql": "tsql",
}
FUNCTIONS = set("""
    and or not exists
    sum avg count min max abs round floor ceil coalesce nullif cast trycast
    upper lower length trim ltrim rtrim substring concat concatws replace
    date datetrunc timestamptrunc extract year month day dayofmonth dayofweek
    dayofyear week quarter hour minute second datediff dateadd datesub
    timestampdiff timestampadd timestampsub timetostr strtotime strtodate
    strftime rownumber rank denserank lag lead firstvalue lastvalue nthvalue
    percentrank cumedist ntile greatest least power sqrt log ln exp mod
    if case currentdate currenttimestamp currenttime
""".split())
FORBIDDEN = set("""
    insert update delete merge create drop alter truncate command transaction
    commit rollback grant revoke copy execute set use pragma attach detach
    loaddata export into lock propertyeq parameter sessionparameter
    hint queryoption settingsproperty
""".split())


class Rejected(Exception):
    def __init__(self, code):
        self.code = code


def compile_sql(request):
    if not isinstance(request, dict) or request.get("version") != 1:
        raise Rejected("INVALID_REQUEST")
    dialect = DIALECTS.get(request.get("dialect"))
    text = request.get("text")
    names = request.get("parameters")
    limit = request.get("limit")
    if (not dialect or not isinstance(text, str) or not 0 < len(text.encode("utf-8")) <= 32768
            or "\0" in text or not isinstance(names, list) or len(names) > 50
            or any(not isinstance(n, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,63}", n) for n in names)
            or len(set(names)) != len(names)
            or (limit is not None and (type(limit) is not int or not 1 <= limit <= 100))):
        raise Rejected("INVALID_REQUEST")
    statements = sqlglot.parse(text, read=dialect, error_level=sqlglot.ErrorLevel.RAISE)
    if len(statements) != 1 or not isinstance(statements[0], (exp.Select, exp.Union, exp.Intersect, exp.Except)):
        raise Rejected("SQL_READ_ONLY_REQUIRED")
    tree = statements[0]
    explicit = [name for name in tree.named_selects if name and name != "*"]
    if len(set(explicit)) != len(explicit):
        raise Rejected("SQL_OUTPUT_FIELDS")
    parameters = []
    references = []
    count = 0
    for node in tree.walk():
        count += 1
        if count > 5000:
            raise Rejected("SQL_TOO_COMPLEX")
        if isinstance(node, exp.Query) and any(node.args.get(key) for key in ("settings", "format", "options", "operation_modifiers", "hint", "into", "locks")):
            raise Rejected("SQL_READ_ONLY_REQUIRED")
        if node.key in FORBIDDEN or isinstance(node, (exp.DDL, exp.DML)):
            raise Rejected("SQL_READ_ONLY_REQUIRED")
        if isinstance(node, exp.Func) and node.key not in FUNCTIONS:
            raise Rejected("SQL_FUNCTION_UNSUPPORTED")
        if isinstance(node, exp.DataType) and node.args.get("kind"):
            raise Rejected("SQL_TYPE_UNSUPPORTED")
        if isinstance(node, exp.Table):
            if not isinstance(node.this, exp.Identifier):
                raise Rejected("SQL_RELATION_UNSUPPORTED")
            ref = {"catalog": node.catalog or None, "schema": node.db or None, "table": node.name}
            if ref not in references:
                references.append(ref)
        if isinstance(node, exp.Placeholder):
            if node.name not in names:
                raise Rejected("SQL_PARAMETER_MISMATCH")
            parameters.append(node)
    if set(n.name for n in parameters) != set(names):
        raise Rejected("SQL_PARAMETER_MISMATCH")
    # Replace only AST placeholder nodes with fresh opaque markers. Values never
    # enter Python or SQL generation; the caller binds each returned slot.
    prefix = "fbparam_" + uuid.uuid4().hex + "_"
    while prefix in text:
        prefix = "fbparam_" + uuid.uuid4().hex + "_"
    slots = {}
    for index, node in enumerate(parameters):
        marker = prefix + str(index)
        slots[marker] = node.name
        node.replace(exp.Var(this=marker))
    if limit is not None:
        tree = exp.select("*").from_(tree.subquery("flashboard_sql")).limit(limit + 1)
    generated = tree.sql(dialect=dialect, comments=False, unsupported_level=sqlglot.ErrorLevel.RAISE)
    pieces = re.split(r"\b(" + prefix + r"\d+)\b", generated)
    ordered = []
    segments = [pieces[0]]
    for index in range(1, len(pieces), 2):
        ordered.append(slots[pieces[index]])
        segments.append(pieces[index + 1])
    if set(ordered) != set(names):
        raise Rejected("SQL_PARAMETER_MISMATCH")
    return {"segments": segments, "parameters": ordered, "references": references}


def main():
    try:
        raw = sys.stdin.buffer.read(262145)
        if len(raw) > 262144:
            raise Rejected("INVALID_REQUEST")
        result = compile_sql(json.loads(raw))
        response = {"version": 1, "result": result}
    except Rejected as error:
        response = {"version": 1, "error": {"code": error.code}}
    except Exception:
        # Parser exception messages contain SQL/literals. Never transport them.
        response = {"version": 1, "error": {"code": "SQL_INVALID"}}
    sys.stdout.write(json.dumps(response, separators=(",", ":")))


if __name__ == "__main__":
    main()
