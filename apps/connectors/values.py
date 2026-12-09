"""Lossless JSON-safe scalar normalization at the private wire boundary."""
from base64 import b64encode
from datetime import date, datetime, time
from decimal import Decimal
import math
from uuid import UUID


def normalize(value, depth=0):
    if depth > 20:
        raise ValueError("Result nesting exceeded")
    if value is None or isinstance(value, (str, bool)):
        return value
    if isinstance(value, (bytes, bytearray, memoryview)):
        return b64encode(bytes(value)).decode("ascii")
    if isinstance(value, int):
        return value if abs(value) <= 9007199254740991 else str(value)
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError("Non-finite result")
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Non-finite result")
        return value
    if isinstance(value, (date, datetime, time)):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, (list, tuple)):
        return [normalize(item, depth + 1) for item in value]
    if isinstance(value, dict) and all(isinstance(key, str) for key in value):
        return {key: normalize(item, depth + 1) for key, item in value.items()}
    # Do not stringify unknown objects (their repr may contain credentials).
    raise ValueError("Unsupported result type")
