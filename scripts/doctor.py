#!/usr/bin/env python3
"""Read-only prerequisites check. Infrastructure readiness is checked separately."""
import hashlib
import json
from pathlib import Path
import socket
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
failures = []


def check(label, okay, detail=""):
    print(f"{'PASS' if okay else 'FAIL'} {label}" + (": " + detail if detail else ""))
    if not okay:
        failures.append(label)


def command(label, args, expected=None, cwd=ROOT):
    try:
        result = subprocess.run(args, cwd=cwd, text=True, capture_output=True, timeout=20)
        output = result.stdout.strip()
        check(label, result.returncode == 0 and (expected is None or expected in output), output.splitlines()[0] if output else ("verified" if result.returncode == 0 else "unavailable"))
    except (OSError, subprocess.TimeoutExpired):
        check(label, False, "unavailable")


def main():
    command("Node", ["node", "--version"], "v22.23.2")
    command("npm", ["npm", "--version"], "10.9.8")
    command("Python utilities", ["python", "--version"], "3.11.15")
    command("Foundry", ["forge", "--version"], "1.8.5")
    command("solc", [str(ROOT / ".tools/solc/0.8.28/solc"), "--version"], "0.8.28+commit.7893614a")
    command("Docker Engine", ["docker", "info", "--format", "{{.ServerVersion}}"])
    command("Docker Compose", ["docker", "compose", "version", "--short"])
    metadata = json.loads((ROOT / "contracts-dependencies.json").read_text())
    for binary, digest in metadata["foundry"]["binarySha256"].items():
        path = ROOT / metadata["foundry"]["path"] / binary
        check("Foundry binary " + binary, path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == digest)
    compiler = ROOT / metadata["compiler"]["path"]
    check("solc binary SHA256", compiler.is_file() and hashlib.sha256(compiler.read_bytes()).hexdigest() == metadata["compiler"]["sha256"])
    for dep in metadata["dependencies"]:
        command(dep["name"], ["git", "rev-parse", "HEAD"], dep["commit"], ROOT / dep["path"])
        try:
            dirty = subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT / dep["path"], text=True).strip()
            check(dep["name"] + " clean working tree", not dirty)
        except (OSError, subprocess.CalledProcessError):
            check(dep["name"] + " clean working tree", False)
    for module in ["frontend", "plugin", "relay"]:
        check(module + " dependencies", (ROOT / module / "node_modules/typescript/bin/tsc").is_file())
    command("Wrangler", [str(ROOT / "relay/node_modules/.bin/wrangler"), "--version"], "4.73.0")
    for label, ref in json.loads((ROOT / "infra/images.json").read_text()).items():
        command(label + " immutable image", ["docker", "image", "inspect", ref, "--format", "{{.Id}}"])
    command("Compose syntax", ["docker", "compose", "-f", "infra/compose.local.yaml", "config", "--quiet"])
    version_file = ROOT / "versions.json"
    check("Version manifest", version_file.is_file())
    if version_file.is_file():
        versions = json.loads(version_file.read_text())
        for path, expected in versions.get("lockedFileSha256", {}).items():
            target = ROOT / path
            check("Pinned " + path, target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == expected)
    for port in [3000, 8545, 8787, 5001, 18081]:
        with socket.socket() as connection:
            connection.settimeout(0.2)
            occupied = connection.connect_ex(("127.0.0.1", port)) == 0
        print(f"INFO 127.0.0.1:{port}: {'listening; may belong to project services' if occupied else 'available'}")
    deployment = ROOT / "deployments/course-local.json"
    print("INFO M1 deployment: " + ("present; validate with future deployment checks" if deployment.exists() else "not yet implemented"))
    print(f"Environment doctor: {'FAIL' if failures else 'PASS'} ({len(failures)} failed checks)")
    return bool(failures)


if __name__ == "__main__":
    sys.exit(main())
