#!/usr/bin/env python3
"""Read-only M0 evidence review; optionally save a new result with --result."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
OLD = ROOT / "evidence/m0-20261009-environment"
CHECKS = []
PARSER = argparse.ArgumentParser(description=__doc__)
PARSER.add_argument("--result", type=Path, help="Explicit output path for a new review result; default writes nothing")
ARGS = PARSER.parse_args()


def read_json(path):
    return json.loads(path.read_text())


def run(args, cwd=ROOT):
    return subprocess.check_output(args, cwd=cwd, text=True).strip()


def check(label, action):
    try:
        detail = action()
        CHECKS.append({"check": label, "status": "PASS", "detail": detail})
        print("PASS " + label)
    except Exception as error:
        CHECKS.append({"check": label, "status": "FAIL", "detail": str(error)})
        print("FAIL " + label + ": " + str(error))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def source_hashes():
    rows = (OUT / "SOURCE_SHA256SUMS").read_text().splitlines()
    for row in rows:
        digest, name = row.split("  ", 1)
        path = ROOT / name
        require(hashlib.sha256(path.read_bytes()).hexdigest() == digest, name)
    return {"verifiedFiles": len(rows)}


def baseline():
    base = read_json(ROOT / "docs/UPSTREAM_BASELINE.json")["repositories"][0]
    subprocess.run(["git", "merge-base", "--is-ancestor", base["commit"], "HEAD"], cwd=ROOT, check=True)
    for source in base["selectedFilesRead"]:
        require(run(["git", "rev-parse", base["commit"] + ":" + source["path"]]) == source["gitBlobSha"], source["path"])
        require(run(["git", "hash-object", source["path"]]) == source["gitBlobSha"], source["path"])
    paths = ["contracts/src", "contracts/test", "contracts/foundry.toml", "LICENSE",
             "frontend/package-lock.json", "plugin/package-lock.json", "relay/package-lock.json"]
    require(not run(["git", "diff", base["commit"], "--", *paths]), "Core sources or locks differ from upstream")
    return {"upstreamCommit": base["commit"], "selectedBlobs": len(base["selectedFilesRead"])}


def spec_bundle():
    require((ROOT / "docs/SPEC.md").read_bytes() == (ROOT / "docs/spec-bundle/AgentBounty_SPEC_v1.0.md").read_bytes(), "SPEC differs from original")
    return run(["sha256sum", "-c", "SHA256SUMS"], ROOT / "docs/spec-bundle")


def versions():
    for name, digest in read_json(ROOT / "versions.json")["lockedFileSha256"].items():
        require(hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == digest, name)
    for dep in read_json(ROOT / "contracts-dependencies.json")["dependencies"]:
        require(run(["git", "rev-parse", "HEAD"], ROOT / dep["path"]) == dep["commit"], dep["name"])
        require(not run(["git", "status", "--porcelain"], ROOT / dep["path"]), dep["name"] + " is dirty")
    return "Pinned hashes and actual dependency commits match"


def build_evidence():
    for name in ["contracts-build-result", "contracts-test-result"]:
        record = read_json(OLD / (name + ".json"))
        require(record["exitCode"] == 0 and record["status"] == "PASS", name)
        require(hashlib.sha256((ROOT / record["log"]).read_bytes()).hexdigest() == record["logSha256"], name + " log hash")
    require("Compiling 64 files" in (OLD / "contracts-build.log").read_text(), "Compilation count")
    require("101 tests passed, 0 failed, 0 skipped" in (OLD / "contracts-test.log").read_text(), "Contract test count")
    application = read_json(OLD / "application-results.json")["checks"]
    for name in ["plugin-build", "relay-typecheck", "frontend-typecheck-final", "frontend-lint-final", "frontend-build"]:
        record = read_json(OLD / ("application-" + name + ".command.json"))
        summary = application[name]
        require(all(value == summary.get(key) for key, value in record.items()), name + " command metadata")
        require(summary["status"] == "PASS" and record["exitCode"] == 0, name)
        require((OLD / ("application-" + name + ".exit-code")).read_text().strip() == "0", name + " exit code")
        require((ROOT / summary["log"]).is_file(), name + " log missing")
    for name in ["bootstrap", "make-checks"]:
        require((OLD / (name + ".exit-code")).read_text().strip() == "0", name)
        require((OLD / (name + ".log")).is_file(), name + " log missing")
    for name in ["frontend-npm-ci-initial", "plugin-npm-ci-initial", "relay-npm-ci-initial", "frontend-build-initial", "frontend-lint"]:
        require((OLD / ("application-" + name + ".exit-code")).read_text().strip() == "1", name + " failure not preserved")
        require((OLD / ("application-" + name + ".log")).is_file(), name + " failure log missing")
    return {"contractTests": 101, "applicationChecks": 5, "preservedFailures": 5}


def interfaces():
    http = read_json(OUT / "http-interface-inventory.json")
    mcp = read_json(OUT / "mcp-interface-inventory.json")
    spec = (ROOT / "docs/SPEC.md").read_text()
    required_http = set(re.findall(r"^\| `(GET|POST) (/[^`]+)` \|", spec, re.MULTILINE))
    require({(x["method"], x["path"]) for x in http["targetInterfaces"]} == required_http, "HTTP target coverage")
    counts = Counter(x["classification"] for x in http["targetInterfaces"])
    require(counts == {"修改": 7, "新增": 7}, "HTTP classification counts")
    declared = set()
    for path in (ROOT / "relay/src").rglob("*.ts"):
        declared.update((method.upper(), route) for method, route in re.findall(r'\b\w+\.(get|post)\(\s*["\x27](/[^"\x27]*)["\x27]', path.read_text()))
    mapped = set()
    for item in http["upstreamInterfaces"]:
        source = item["source"]
        path = ROOT / source["file"]
        line = path.read_text().splitlines()[source["line"] - 1]
        if path.parts[-1] == "route.ts":
            require("function GET" in line, item["path"])
        else:
            require('("' + item["path"] + '"' in line, item["path"])
            mapped.add((item["method"].split("/")[0], item["path"]))
        require(item["runtimeAcceptance"] == "NOT_RUN", "Unrun HTTP acceptance changed")
    require(mapped == declared and len(declared) == 18, "Upstream route inventory")
    require(len(list((ROOT / "frontend/src/app").rglob("route.ts"))) == 1, "Frontend handler inventory")
    tools = set()
    for path in (ROOT / "plugin/src/tools").glob("*.ts"):
        tools.update(re.findall(r'server\.tool\(\s*"([^"]+)"', path.read_text()))
    require(tools == {item["name"] for item in mcp["upstreamTools"]} and len(tools) == 22, "Upstream MCP inventory")
    required_mcp = set(re.findall(r"`([^`]+)`", spec.split("保留或适配：", 1)[1].split("\n", 1)[0]))
    require(required_mcp == {item["name"] for item in mcp["requiredTools"]} and len(required_mcp) == 13, "Required MCP coverage")
    for item in mcp["upstreamTools"]:
        source = item["source"]
        text = (ROOT / source["path"]).read_text()
        require(item["schemaSource"] in text, item["name"] + " schema")
        lines = text.splitlines()
        require('"' + item["name"] + '"' in lines[source["registrationLine"] - 1], item["name"] + " registration name line")
        require("server.tool(" in lines[source["registrationLine"] - 2], item["name"] + " registration call")
        require(item["plannedStatus"] == "NOT_IMPLEMENTED", item["name"] + " is not implemented")
    require(all(item["classification"] == "MODIFY" for item in mcp["requiredTools"]), "Required tools should retain names")
    return {"httpTargets": 14, "relayRoutes": 18, "frontendHandlers": 1, "upstreamMcpTools": 22, "requiredMcpTools": 13}


def acceptance():
    status = read_json(ROOT / "docs/ACCEPTANCE_STATUS.json")
    require(status == read_json(OUT / "acceptance-results.json"), "Acceptance archive differs")
    require(len(status["cases"]) == 40, "AC count")
    require(status["cases"][0]["id"] == "AC-01" and status["cases"][0]["status"] == "PASS", "AC-01")
    require(all(case["status"] == "NOT_RUN" for case in status["cases"][1:]), "Unrun business cases changed")
    require(status["summary"] == {"pass": 1, "fail": 0, "notRun": 39}, "Acceptance summary")
    for path in status["cases"][0]["evidencePaths"]:
        require((ROOT / path).is_file(), path)
    return status["summary"]


def closure_commands():
    for name in ["doctor", "stop"]:
        record = read_json(OUT / (name + ".command.json"))
        require(record["status"] == "PASS" and record["exitCode"] == 0, name)
        require(hashlib.sha256((ROOT / record["log"]).read_bytes()).hexdigest() == record["logSha256"], name + " log hash")
    require(run(["make", "-n", "down"]) == "docker compose -f infra/compose.local.yaml stop", "Down must only stop project containers")
    require(not run(["docker", "compose", "-f", "infra/compose.local.yaml", "ps", "--status", "running", "--quiet"]), "Project services are running")
    require(not (ROOT / "deployments/course-local.json").exists(), "M1 deployment unexpectedly exists")
    return "Doctor and stop logs match; project services stopped; no M1 deployment"


for label, action in [("Original evidence SHA256", source_hashes), ("Upstream history, blobs and core sources", baseline),
                      ("Original SPEC bundle", spec_bundle), ("Version/dependency pins", versions),
                      ("Build/test logs and preserved failures", build_evidence), ("HTTP/MCP mapping", interfaces),
                      ("AC-01 archive and 39 NOT_RUN cases", acceptance), ("Current command records and stop boundary", closure_commands),
                      ("Git whitespace check", lambda: run(["git", "diff", "--check"]))]:
    check(label, action)
failed = sum(item["status"] == "FAIL" for item in CHECKS)
result = {"schemaVersion": "agentbounty.m0-closure-check.v1", "measuredAtUtc": datetime.now(timezone.utc).isoformat(),
          "status": "FAIL" if failed else "PASS", "scope": "M0 static inventory and preserved evidence verification only",
          "checks": CHECKS, "summary": {"pass": len(CHECKS) - failed, "fail": failed}}
if ARGS.result:
    ARGS.result.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
print("M0 closure verification: " + result["status"])
sys.exit(bool(failed))
