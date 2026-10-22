"""Run the existing executor suite without overwriting historical evidence."""
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "services/executor/tests"))
import test_runner

test_runner.EVIDENCE = Path(__file__).resolve().parents[1] / "executor"
suite = unittest.defaultTestLoader.loadTestsFromModule(test_runner)
result = unittest.TextTestRunner(verbosity=2).run(suite)
raise SystemExit(0 if result.wasSuccessful() and not result.skipped else 1)
