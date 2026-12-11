"""Database-independent compiler for validated Flashboard query definitions.

Private library: public schema validation must run before calling. All exposed
fields are resolved against the registered dataset; policies are mandatory ANDs.
No user SQL fragments or function names are accepted.
"""
from sqlalchemy import (Date, DateTime, Float, String, values, and_, case, cast, column, false, func, literal, literal_column,
                        or_, select, table, true)

from literal_search import literal_contains

GRAINS = {"hour": "PT1H", "day": "P1D", "week": "P1W", "month": "P1M",
          "quarter": "P3M", "year": "P1Y"}


def relations(dataset):
    names = dataset["columns"]
    if len(names) != len(set(names)):
        raise ValueError("Duplicate dataset fields")
    joins = dataset.get("joins", [])
    fields = {}
    required = [set() for _ in range(len(joins) + 1)]
    for index, join in enumerate(joins, 1):
        for item in join["columns"]:
            name = item["as"]
            if name not in names or name in fields:
                raise ValueError("Invalid joined field")
            fields[name] = (index, item["field"])
        for key in join["on"]:
            required[0].add(key["base"])
            required[index].add(key["joined"])
    for name in names:
        fields.setdefault(name, (0, name))
    for index, name in fields.values():
        required[index].add(name)
    sources = [table(item["table"], *[column(name) for name in sorted(required[index])],
                     schema=item["schema"]).alias(f"source_{index}")
               for index, item in enumerate([dataset, *joins])]
    source = sources[0]
    for index, join in enumerate(joins, 1):
        if join["type"] not in ("left", "inner") or not join["on"]:
            raise ValueError("Invalid join")
        source = source.join(sources[index], and_(*[
            sources[0].c[key["base"]] == sources[index].c[key["joined"]]
            for key in join["on"]]), isouter=join["type"] == "left")
    return source, {name: sources[index].c[field] for name, (index, field) in fields.items()}


def predicate(item, fields):
    value = item["value"]
    target = fields[item["field"]]
    op = item["op"]
    if (op in ("in", "not_in")) != isinstance(value, list):
        raise ValueError("Invalid predicate value")
    if op in ("in", "not_in"):
        nonnull = [entry for entry in value if entry is not None]
        if op == "in":
            return or_(target.in_(nonnull) if nonnull else false(), target.is_(None) if None in value else false())
        if not value:
            return true()
        excluded = target.notin_(nonnull) if nonnull else true()
        return and_(excluded, target.isnot(None)) if None in value else or_(excluded, target.is_(None))
    if value is None:
        if op == "eq":
            return target.is_(None)
        if op == "neq":
            return target.isnot(None)
        raise ValueError("Invalid null comparison")
    if op == "contains":
        return literal_contains(target, value)
    operations = {"eq": lambda: target == value, "neq": lambda: target != value,
                  "gt": lambda: target > value, "gte": lambda: target >= value,
                  "lt": lambda: target < value, "lte": lambda: target <= value}
    return operations[op]()


def expression(item, fields, depth=0):
    if depth > 4:
        raise ValueError("Expression depth exceeded")
    if "field" in item:
        return predicate(item, fields)
    key = "all" if "all" in item else "any"
    if not item[key]:
        raise ValueError("Empty expression")
    return (and_ if key == "all" else or_)(*[expression(child, fields, depth + 1) for child in item[key]])


def validate_window_metrics(query):
    windows = query.get("windowMetrics", [])
    if not windows: return
    if not query.get("timeSeries"):
        raise ValueError("Window metrics require calendar fill")
    base = {m["as"]:m for m in query.get("metrics", [])}
    inputs = set(base) | {m["as"] for m in [*query.get("ratios", []), *query.get("calculations", [])]}
    outputs = set(inputs)
    for metric in windows:
        if metric["field"] not in inputs or metric["as"] in outputs:
            raise ValueError("Invalid window metric reference")
        if metric["op"] == "running_sum" and base.get(metric["field"], {}).get("op") not in ("sum", "count"):
            raise ValueError("Running sums require additive aggregates")
        if metric["op"] == "moving_average" and metric.get("minPeriods", 1) > metric["periods"]:
            raise ValueError("Invalid minimum observations")
        outputs.add(metric["as"])


def compile_query(query, dataset, authorization_filters, spec, time_range_bounds=None, additional_time_range_bounds=None, comparison_bounds=None, calendar_buckets=None):
    validate_window_metrics(query)
    source, fields = relations(dataset)
    # DuckDB FLOAT is binary32; request binary64 for analytic division.
    float_type = Float(53) if spec.engine == "duckdb" else Float
    range_conditions = []
    ranges = ([query["timeRange"]] if "timeRange" in query else []) + query.get("timeRanges", [])
    bounds_list = ([time_range_bounds] if "timeRange" in query else []) + (additional_time_range_bounds or [])
    if len(ranges) != len(bounds_list):
        raise ValueError("Missing range bounds")
    def range_predicate(range_input, bounds, expressions=False):
        if spec.engine not in ("postgresql", "duckdb"):
            from connector_errors import UnsupportedQuery
            raise UnsupportedQuery
        if bounds is None:
            raise ValueError("Date ranges require resolved calendar bounds")
        from datetime import date, datetime
        is_date = range_input["type"] == "date"
        parse = date.fromisoformat if is_date else datetime.fromisoformat
        start, end = (cast(bounds[key], Date if is_date else DateTime(timezone=True)) if expressions else parse(bounds[key]) for key in ("start", "end"))
        if not expressions and (start > end or (is_date and start == end) or (not is_date and (start.tzinfo is None or end.tzinfo is None))):
            raise ValueError("Invalid calendar bounds")
        target = cast(fields[range_input["field"]], Date if is_date else DateTime(timezone=True))
        return and_(target >= start, target < end)
    range_conditions = [range_predicate(item, bounds) for item, bounds in zip(ranges, bounds_list)]
    comparison = query.get("comparison")
    compare_predicates = None
    series = comparison_bounds.get("series") if comparison_bounds else calendar_buckets
    filled = bool(query.get("timeSeries"))
    if comparison:
        if not comparison_bounds or not query.get("metrics"):
            raise ValueError("Invalid comparison execution context")
        compare_predicates = {key: range_predicate(comparison["range"], comparison_bounds[key]) for key in ("current", "previous")}
    elif comparison_bounds is not None:
        raise ValueError("Unexpected comparison bounds")
    source_restrictions = [predicate(item, fields) for item in [*query.get("filters", []), *authorization_filters]] + range_conditions
    if comparison: source_restrictions.append(or_(*compare_predicates.values()))
    if "where" in query: source_restrictions.append(expression(query["where"], fields))
    domain = None
    if filled:
        if series is None: raise ValueError("Calendar fill requires resolved buckets")
        scoped = select(*[fields[name].label(name) for name in dataset["columns"]]).select_from(source)
        if source_restrictions: scoped = scoped.where(and_(*source_restrictions))
        scoped = scoped.cte("calendar_source")
        source = scoped.alias("calendar_rows")
        fields = {name:source.c[name] for name in dataset["columns"]}
        if query.get("dimensions"):
            domain = select(*[scoped.c[name] for name in query["dimensions"]]).distinct().cte("calendar_domain")
    bucket_table = None
    if series is not None:
        if (comparison and comparison.get("timeAlignment") != "position") or len(query.get("timeDimensions", [])) != 1:
            raise ValueError("Invalid comparison series context")
        names = [side + "_" + key for side in ("current", "previous") for key in ("key", "start", "end")]
        rows = [tuple(pair[side][key] if pair[side] else None for side in ("current", "previous") for key in ("key", "start", "end")) for pair in series] or [(None,) * 6]
        bucket_table = values(*[column(name, String) for name in names], name="comparison_buckets").data(rows)
        compare_predicates = {side: range_predicate(comparison["range"] if comparison else query["timeRange"], {key: bucket_table.c[side + "_" + key] for key in ("start", "end")}, True) for side in (["current", "previous"] if comparison else ["current"])}
        interval = or_(*compare_predicates.values())
        if filled:
            grid = bucket_table.join(domain, true()) if domain is not None else bucket_table
            matches = [fields[name].is_not_distinct_from(domain.c[name]) for name in query.get("dimensions", [])]
            source = grid.outerjoin(source, and_(interval, *matches))
        else: source = source.join(bucket_table, interval)
    comparison_names = [item["as"] for item in [*query.get("metrics", []), *query.get("ratios", []), *query.get("calculations", []), *query.get("windowMetrics", [])]] if comparison else []
    prior = lambda name: name + "__previous"
    dim_fields = domain.c if domain is not None else fields
    groups = [dim_fields[name] for name in query.get("dimensions", [])]
    outputs = [dim_fields[name].label(name) for name in query.get("dimensions", [])]
    for item in query.get("timeDimensions", []):
        if series is not None:
            groups.append(bucket_table.c.current_key)
            outputs.append(bucket_table.c.current_key.label(item["as"]))
            if comparison:
                groups.append(bucket_table.c.previous_key)
                outputs.append(bucket_table.c.previous_key.label(item["as"] + "__previous"))
            continue

        grain = GRAINS[item["grain"]]
        if item["grain"] == "week":
            from vendor.engine_specs.constants import TimeGrain
            # Prefer upstream's explicit Monday semantics over engine defaults.
            if TimeGrain.WEEK_STARTING_MONDAY in spec.get_time_grain_expressions():
                grain = TimeGrain.WEEK_STARTING_MONDAY
        zone = item.get("timezone", "UTC")
        week_start = item.get("weekStart", 1)
        if type(week_start) is not int or not 1 <= week_start <= 7 or ("weekStart" in item and item["grain"] != "week"):
            raise ValueError("Invalid week start")
        if zone != "UTC" or week_start != 1:
            if spec.engine not in ("postgresql", "duckdb"):
                from connector_errors import UnsupportedQuery
                raise UnsupportedQuery
            from zoneinfo import ZoneInfo
            ZoneInfo(zone)
            instant = cast(fields[item["field"]], DateTime(timezone=True))
            local = func.timezone(zone, instant)
            from datetime import timedelta
            shift = timedelta(days=week_start - 1)
            truncated = func.date_trunc(item["grain"], local - shift) + shift if week_start != 1 else func.date_trunc(item["grain"], local)
            bucket = instant - (local - truncated) if item["grain"] == "hour" else func.timezone(zone, truncated)
        else:
            bucket = spec.get_timestamp_expr(fields[item["field"]], None, grain)
        groups.append(bucket)
        outputs.append(bucket.label(item["as"]))
    metrics = query.get("metrics", [])
    if query.get("calculations") and not metrics:
        raise ValueError("Calculations require base aggregate metrics")
    for metric in metrics:
        op = metric["op"]
        if op not in ("count", "count_distinct", "sum", "avg", "min", "max"):
            raise ValueError("Invalid aggregate")
        if op != "count" and "field" not in metric:
            raise ValueError("Aggregate requires a field")
        for period in (["current", "previous"] if comparison else [None]):
            value = fields[metric["field"]] if "field" in metric else literal(1)
            conditions = [predicate(item, fields) for item in metric.get("filters", [])]
            if "where" in metric:
                conditions.append(expression(metric["where"], fields))
            if period:
                conditions.append(compare_predicates[period])
            elif filled: conditions.append(compare_predicates["current"])
            if conditions:
                value = case((and_(*conditions), value), else_=None)
            aggregate = func.count(value.distinct()) if op == "count_distinct" else getattr(func, op)(value)
            outputs.append(aggregate.label(prior(metric["as"]) if period == "previous" else metric["as"]))
    missing_names = []
    if filled:
        for side in (["current", "previous"] if comparison else ["current"]):
            name = query["timeDimensions"][0]["as"] + ("__missing" if side == "current" else "__previous_missing")
            missing_names.append(name)
            outputs.append((func.count(case((compare_predicates[side],literal(1)),else_=None)) == 0).label(name))
    if not outputs:
        outputs = [fields[name].label(name) for name in dataset["columns"]]
    base_names = [*query.get("dimensions", []), *[name for item in query.get("timeDimensions", []) for name in ([item["as"],item["as"] + "__previous"] if series is not None and comparison else [item["as"]])], *[item["as"] for item in [*metrics, *query.get("ratios", []), *query.get("calculations", []), *query.get("windowMetrics", [])]]]
    output_names = [*base_names, *[name + suffix for name in comparison_names for suffix in ("__previous", "__change", "__change_rate")]] if comparison else [item.name for item in outputs] + [item["as"] for item in [*query.get("ratios", []), *query.get("calculations", [])]]
    if filled:
        output_names = [*base_names,*[name + suffix for name in comparison_names for suffix in ("__previous","__change","__change_rate")],*missing_names]
    if len(output_names) != len(set(output_names)) or any(len(name) > 128 for name in output_names):
        raise ValueError("Invalid output fields")
    restrictions = [or_(bucket_table.c.current_key.is_not(None),bucket_table.c.previous_key.is_not(None))] if filled else [*source_restrictions]
    if comparison and not filled: restrictions.append(or_(*compare_predicates.values()))
    statement = select(*outputs).select_from(source)
    if restrictions:
        statement = statement.where(and_(*restrictions))
    if metrics and groups:
        # DuckDB treats repeated anonymous parameters in GROUP BY as different
        # expressions. Ordinals reference the already-bound projections exactly.
        statement = statement.group_by(*([literal_column(str(i + 1)) for i in range(len(groups))] if spec.engine == "duckdb" else groups))
    if query.get("ratios"):
        aggregated = statement.subquery("aggregates")
        metric_names = {item["as"] for item in metrics}
        ratios = []
        for ratio in query["ratios"]:
            if ratio["numerator"] not in metric_names or ratio["denominator"] not in metric_names:
                raise ValueError("Invalid ratio operands")
            for is_previous in ([False, True] if comparison else [False]):
                alias = prior if is_previous else lambda name: name
                ratios.append((cast(aggregated.c[alias(ratio["numerator"])], float_type) /
                               func.nullif(cast(aggregated.c[alias(ratio["denominator"])], float_type), 0) *
                               ratio.get("scale", 1)).label(alias(ratio["as"])))
        statement = select(*aggregated.c, *ratios)
    aggregate_names = {item["as"] for item in [*metrics, *query.get("ratios", [])]}
    for index, calculation in enumerate(query.get("calculations", [])):
        previous = statement.subquery(f"calculation_{index}")
        derived = []
        for is_previous in ([False, True] if comparison else [False]):
            alias = prior if is_previous else lambda name: name
            def operand(item):
                if "metric" in item:
                    if item["metric"] not in aggregate_names:
                        raise ValueError("Invalid calculation reference")
                    return previous.c[alias(item["metric"])]
                return literal(item["value"])
            left, right = operand(calculation["left"]), operand(calculation["right"])
            op = calculation["op"]
            if op == "divide":
                calculated = cast(left, float_type) / func.nullif(cast(right, float_type), 0)
            elif op == "add": calculated = left + right
            elif op == "subtract": calculated = left - right
            elif op == "multiply": calculated = left * right
            else: raise ValueError("Invalid calculation operator")
            derived.append((calculated * calculation.get("scale", 1)).label(alias(calculation["as"])))
        statement = select(*previous.c, *derived)
        aggregate_names.add(calculation["as"])
    if query.get("windowMetrics"):
        windowed = statement.subquery("window_input")
        windows = []
        for metric in query["windowMetrics"]:
            for is_previous in ([False, True] if comparison else [False]):
                alias = prior if is_previous else lambda name: name
                date = windowed.c[alias(query["timeDimensions"][0]["as"])]
                value = windowed.c[alias(metric["field"])]
                # Keep ORDER BY free of bound CASE constants: SQLAlchemy 1.4
                # registers frame binds before order binds on DuckDB's qmark path.
                # Both supported calendar engines implement NULLS LAST directly.
                frame = {"partition_by": [windowed.c[name] for name in query.get("dimensions", [])],
                         "order_by": [date.asc().nulls_last()],
                         "rows": (None if metric["op"] == "running_sum" else -(metric["periods"] - 1), 0)}
                condition = date.is_not(None)
                if metric["op"] == "moving_average":
                    condition = and_(condition, func.count(value).over(**frame) >= metric.get("minPeriods", 1))
                result = (func.sum(value) if metric["op"] == "running_sum" else func.avg(value)).over(**frame)
                windows.append(case((condition, result), else_=None).label(alias(metric["as"])))
        statement = select(*windowed.c, *windows)
        aggregate_names.update(metric["as"] for metric in query["windowMetrics"])
    if comparison:
        compared = statement.subquery("compared")
        changes = []
        for name in comparison_names:
            difference = compared.c[name] - compared.c[prior(name)]
            changes.extend([difference.label(name + "__change"),
                (cast(difference, float_type) / func.nullif(func.abs(cast(compared.c[prior(name)], float_type)), 0)).label(name + "__change_rate")])
        statement = select(*compared.c, *changes)
        aggregate_names.update(name + suffix for name in comparison_names for suffix in ("__previous", "__change", "__change_rate"))
    projected = statement.subquery("result")
    statement = select(*[projected.c[name] for name in output_names])
    aggregate_fields = {name: projected.c[name] for name in aggregate_names | set(missing_names)}
    conditions = [predicate(item, aggregate_fields) for item in query.get("aggregateFilters", [])]
    if "aggregateWhere" in query:
        conditions.append(expression(query["aggregateWhere"], aggregate_fields))
    if conditions:
        statement = statement.where(and_(*conditions))
    for item in query.get("orderBy", []):
        field = projected.c[item["field"]]
        if item.get("nulls"):
            null_first = item["nulls"] == "first"
            statement = statement.order_by(case((field.is_(None), 0 if null_first else 1), else_=1 if null_first else 0))
        statement = statement.order_by(field.desc() if item["direction"] == "desc" else field.asc())
    offset = query.get("offset", 0)
    if type(offset) is not int or not 0 <= offset <= 100000 or (offset and not query.get("orderBy")):
        raise ValueError("Invalid pagination")
    return statement.offset(offset)
