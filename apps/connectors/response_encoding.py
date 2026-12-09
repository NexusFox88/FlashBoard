"""Bound JSON encoding allocation without emitting partial protocol responses.

This does not bound the database driver's materialized result or normalization.
Strings are escaped in small pieces so even a huge scalar is not encoded at once.
"""
import json


class ResponseTooLarge(Exception):
    pass


def encode_response(value, max_bytes):
    if type(max_bytes) is not int or max_bytes < 1:
        raise ValueError('Invalid response bound')
    output = bytearray()

    def append(piece):
        if len(output) + len(piece) > max_bytes:
            raise ResponseTooLarge()
        output.extend(piece)

    def string(text):
        append(b'"')
        for offset in range(0, len(text), 1024):
            # ensure_ascii preserves the existing wire encoding including lone
            # surrogate escapes; slicing never splits a Python Unicode code point.
            escaped = json.dumps(text[offset:offset + 1024], ensure_ascii=True)[1:-1]
            append(escaped.encode('ascii'))
        append(b'"')

    def visit(item, depth=0):
        if depth > 32:
            raise ValueError('Response nesting exceeded')
        if isinstance(item, str):
            string(item)
        elif item is None or isinstance(item, (bool, int, float)):
            append(json.dumps(item, allow_nan=False, separators=(',', ':')).encode('ascii'))
        elif isinstance(item, list):
            append(b'[')
            for index, child in enumerate(item):
                if index:
                    append(b',')
                visit(child, depth + 1)
            append(b']')
        elif isinstance(item, dict):
            append(b'{')
            for index, (key, child) in enumerate(item.items()):
                if not isinstance(key, str):
                    raise ValueError('Response object keys must be strings')
                if index:
                    append(b',')
                string(key)
                append(b':')
                visit(child, depth + 1)
            append(b'}')
        else:
            raise ValueError('Unsupported response type')

    visit(value)
    return bytes(output)
