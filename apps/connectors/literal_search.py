"""Case-sensitive literal substring predicate for verified SQLAlchemy dialects."""
from sqlalchemy import Boolean, String, cast
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.sql.functions import FunctionElement


class LiteralContains(FunctionElement):
    type = Boolean()
    inherit_cache = True


def literal_contains(target, needle):
    if not isinstance(needle, str) or "\0" in needle:
        raise ValueError('Literal search requires a string without NUL')
    return LiteralContains(cast(target, String()), needle)


@compiles(LiteralContains)
def unsupported(element, compiler, **kwargs):
    raise NotImplementedError('Literal substring search is not verified for this dialect')


@compiles(LiteralContains, 'postgresql')
@compiles(LiteralContains, 'duckdb')
@compiles(LiteralContains, 'trino')
def position_search(element, compiler, **kwargs):
    target, needle = element.clauses
    return '(strpos(' + compiler.process(target, **kwargs) + ', ' + compiler.process(needle, **kwargs) + ') > 0)'


@compiles(LiteralContains, 'sqlite')
def sqlite_search(element, compiler, **kwargs):
    target, needle = element.clauses
    return '(instr(' + compiler.process(target, **kwargs) + ', ' + compiler.process(needle, **kwargs) + ') > 0)'
