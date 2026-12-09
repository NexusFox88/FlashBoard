"""Wire equivalence, exact byte limits and bounded oversized-scalar encoding."""
import json
import tracemalloc
import unittest
from response_encoding import encode_response, ResponseTooLarge


class EncodingTests(unittest.TestCase):
    def test_matches_existing_wire_format(self):
        value = {'version': 1, 'result': {'rows': [None, True, False, 42, -9, 1.25, -0.0,
            'a"\\\n\t\b\f\r', '中文😀', '\ud800', 'x' * 1023 + '😀"' + 'y' * 1025,
            {'odd\"key': []}], 'columns': []}}
        expected = json.dumps(value, allow_nan=False, separators=(',', ':')).encode()
        self.assertEqual(encode_response(value, len(expected)), expected)
        with self.assertRaises(ResponseTooLarge):
            encode_response(value, len(expected) - 1)

    def test_escaped_bytes_count_toward_limit(self):
        for value in ('中' * 2048, '\\' * 2048, '\0' * 2048, {'中' * 2048: 1}):
            encoded = json.dumps(value, separators=(',', ':')).encode()
            self.assertEqual(encode_response(value, len(encoded)), encoded)
            with self.assertRaises(ResponseTooLarge):
                encode_response(value, len(encoded) - 1)

    def test_large_string_does_not_allocate_full_encoded_copy(self):
        value = '中' * (4 * 1024 * 1024)  # Allocated before measuring the encoder.
        tracemalloc.start()
        try:
            with self.assertRaises(ResponseTooLarge):
                encode_response({'result': value}, 64 * 1024)
            _, peak = tracemalloc.get_traced_memory()
            self.assertLess(peak, 1024 * 1024)
        finally:
            tracemalloc.stop()

    def test_rejects_non_json_results(self):
        for value in (float('nan'), float('inf'), object(), {1: 'invalid'}):
            with self.assertRaises(ValueError):
                encode_response(value, 1024)


if __name__ == '__main__':
    unittest.main()
