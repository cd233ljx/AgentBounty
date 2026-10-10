"""Fixed single-case protocol; this module only runs inside the candidate container."""

import importlib.util
import json
import sys


def main():
    payload = json.loads(sys.stdin.buffer.read())
    spec = importlib.util.spec_from_file_location("candidate", "/candidate/solution.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    result = module.solve(payload)
    # Candidate stdout is deliberately not hidden: additional text invalidates the protocol.
    sys.stdout.write(json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(",", ":")))
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
