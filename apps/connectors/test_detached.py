"""The local connector package must run without the originating BI application."""
import ast
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest
from local_specs import get_engine_spec, inventory


class DetachedTests(unittest.TestCase):
    def test_application_packages_absent(self):
        for name in ("superset", "flask", "flask_appbuilder"):
            self.assertIsNone(importlib.util.find_spec(name), name)
        root = Path(__file__).parent
        for path in [*root.glob("*.py"), *root.joinpath("vendor").rglob("*.py")]:
            for node in ast.walk(ast.parse(path.read_text())):
                modules = [node.module or ""] if isinstance(node, ast.ImportFrom) else [item.name for item in node.names] if isinstance(node, ast.Import) else []
                self.assertFalse(any(module.split(".")[0] in {"superset", "flask", "flask_appbuilder"} for module in modules), str(path))

    def test_local_provenance_and_driver_routing(self):
        root = Path(__file__).parent / "vendor"
        manifest = json.loads((root / "PROVENANCE.json").read_text())
        self.assertEqual(len(manifest["engines"]), 84)
        for entry in manifest["engines"]:
            self.assertEqual(hashlib.sha256((root / "engine_specs" / (entry["module"] + ".py")).read_bytes()).hexdigest(), entry["localSha256"])
        self.assertTrue((root / "LICENSE.txt").is_file())
        self.assertTrue((root / "NOTICE").is_file())
        self.assertEqual(get_engine_spec("postgresql", "psycopg2").__name__, "PostgresEngineSpec")
        self.assertEqual(get_engine_spec("postgresql", "auroradataapi").__name__, "AuroraPostgresDataAPI")
        self.assertEqual(get_engine_spec("duckdb", "duckdb_engine").__name__, "DuckDBEngineSpec")
        self.assertTrue(all(item["upstreamClass"].startswith("vendor.") for item in inventory()))


if __name__ == "__main__":
    unittest.main()
