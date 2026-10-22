#!/usr/bin/env python3
"""Container-external verifier for the two frozen course-local Python templates."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import math
import re
import os
from pathlib import Path
import selectors
import signal
import stat
import subprocess
import sys
import tempfile
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
TEMPLATES = {"dedupe-stable-v1", "merge-intervals-v1"}
VERSION = "agentbounty.executor.v1"
DOCKER_ENV = {"PATH": os.environ.get("PATH", os.defpath), "HOME": "/nonexistent"}
LIMITS = {
    "cpus": 1,
    "memoryBytes": 536870912,
    "pids": 64,
    "tmpfsBytes": 33554432,
    "fileBytes": 1048576,
    "candidateBytes": 262144,
    "inputBytes": 65536,
    "stdoutBytes": 65536,
    "stderrBytes": 32768,
    "caseTimeoutMs": 3000,
}


class InfrastructureError(Exception):
    pass


class ReportArgumentParser(argparse.ArgumentParser):
    def error(self, message):
        raise InfrastructureError("invalid CLI arguments: " + message)


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def sha256(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()


def reject_constant(value):
    raise ValueError("non-finite JSON number: " + value)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON object key")
        result[key] = value
    return result


def check_json(value):
    if value is None or type(value) in (str, bool, int):
        return
    if type(value) is float and math.isfinite(value):
        return
    if type(value) is list:
        for item in value:
            check_json(item)
        return
    if type(value) is dict and all(type(key) is str for key in value):
        for item in value.values():
            check_json(item)
        return
    raise ValueError("non-JSON or non-finite value")


def strict_json(data):
    result = json.loads(data.decode("utf-8"), parse_constant=reject_constant,
                        object_pairs_hook=unique_object)
    check_json(result)
    return result


def canonical_json(value):
    check_json(value)
    return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True,
                      separators=(",", ":")).encode("utf-8")


def safe_regular_file(path, max_bytes):
    """Reject symlinks including ancestors, devices, FIFOs and oversized artifacts."""
    if not path.is_absolute() or ".." in path.parts:
        raise InfrastructureError("candidate path must be absolute without '..'")
    try:
        current = Path(path.anchor)
        for part in path.parts[1:]:
            current = current / part
            if stat.S_ISLNK(current.lstat().st_mode):
                raise InfrastructureError("symlinks are not allowed in candidate path")
        descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        try:
            info = os.fstat(descriptor)
            if not stat.S_ISREG(info.st_mode) or info.st_size > max_bytes:
                raise InfrastructureError("candidate must be a regular file within size limit")
            with os.fdopen(descriptor, "rb", closefd=False) as source:
                data = source.read(max_bytes + 1)
            if len(data) > max_bytes:
                raise InfrastructureError("candidate exceeds size limit")
        finally:
            os.close(descriptor)
    except OSError as error:
        raise InfrastructureError("candidate cannot be read as a regular file") from error
    if path.suffix != ".py":
        raise InfrastructureError("candidate must be a .py file")
    return data


def docker_command(arguments, timeout=10):
    try:
        result = subprocess.run(["docker", *arguments], env=DOCKER_ENV,
                                capture_output=True, timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise InfrastructureError("Docker command unavailable or timed out") from error
    if result.returncode != 0:
        message = result.stderr.decode("utf-8", errors="replace")[:2048]
        raise InfrastructureError("Docker command failed: " + message)
    return result.stdout


def load_template(template_id):
    custom = re.fullmatch(r"custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", template_id) is not None
    if template_id not in TEMPLATES and not custom:
        raise InfrastructureError("template is outside the fixed allowlist")
    directory = (ROOT / ".runtime" / "custom-tasks" if custom else ROOT / "fixtures" / "python-function-repair") / template_id
    try:
        policy_bytes = (directory / "policy.json").read_bytes()
        policy = strict_json(policy_bytes)
        wrapper_bytes = (ROOT / "services" / "executor" / "wrapper.py").read_bytes()
        versions = strict_json((ROOT / "versions.json").read_bytes())
        image = versions["images"]["pythonSandbox"]
        if not image.startswith("python@sha256:") or len(image.split(":")[-1]) != 64:
            raise InfrastructureError("pythonSandbox must use the pinned SHA256 digest")
        if (policy["schemaVersion"] != "agentbounty.policy.v1"
                or policy["templateId"] != template_id
                or policy["comparator"] != "canonical-json-exact-v1"
                or policy["limits"] != LIMITS
                or policy["imageDigest"] != image
                or policy["wrapperHash"] != sha256(wrapper_bytes)
                or (not custom and policy["referenceHash"] != sha256((directory / "reference.py").read_bytes()))):
            raise InfrastructureError("frozen policy does not match executor or runtime")
        suites = {}
        for suite in ("public", "private"):
            case_bytes = (directory / (suite + "-cases.json")).read_bytes()
            if sha256(case_bytes) != policy["caseHashes"][suite]:
                raise InfrastructureError("frozen case bundle hash mismatch")
            bundle = strict_json(case_bytes)
            if bundle["schemaVersion"] != "agentbounty.cases.v1" or bundle["templateId"] != template_id:
                raise InfrastructureError("case bundle schema mismatch")
            cases = bundle["cases"]
            if not cases or len(cases) > 32 or len({case["caseId"] for case in cases}) != len(cases):
                raise InfrastructureError("invalid case count or duplicate caseId")
            for case in cases:
                if set(case) != {"caseId", "input", "expected"} or type(case["caseId"]) is not str:
                    raise InfrastructureError("invalid frozen case schema")
                if len(canonical_json(case["input"])) > LIMITS["inputBytes"]:
                    raise InfrastructureError("case input exceeds size limit")
                canonical_json(case["expected"])
            suites[suite] = cases
    except (OSError, KeyError, TypeError, ValueError) as error:
        raise InfrastructureError("cannot load frozen template: " + str(error)) from error
    return policy, policy_bytes, image, wrapper_bytes.decode("utf-8"), suites


def build_run_command(name, candidate, image, wrapper):
    return [
        "docker", "run", "--pull", "never", "--name", name,
        "--interactive", "--network", "none", "--user", "65534:65534",
        "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", str(LIMITS["cpus"]), "--memory", str(LIMITS["memoryBytes"]),
        "--memory-swap", str(LIMITS["memoryBytes"]), "--pids-limit", str(LIMITS["pids"]),
        "--ulimit", "fsize=1048576:1048576", "--ulimit", "nofile=128:128",
        "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=33554432,mode=1777",
        "--workdir", "/tmp", "--log-driver", "none",
        "--mount", "type=bind,src=" + str(candidate) + ",dst=/candidate/solution.py,readonly",
        "--env", "PATH=/usr/local/bin:/usr/bin:/bin", "--env", "LANG=C.UTF-8",
        "--entrypoint", "/usr/local/bin/python", image, "-I", "-B", "-u", "-c", wrapper,
    ]


def bounded_run(command, payload):
    """Drain both pipes without unbounded communicate() buffers; watchdog is external."""
    started = time.monotonic()
    try:
        process = subprocess.Popen(command, env=DOCKER_ENV, stdin=subprocess.PIPE,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except OSError as error:
        raise InfrastructureError("could not start Docker CLI") from error
    buffers = {"stdout": bytearray(), "stderr": bytearray()}
    stop_reason = None
    selector = selectors.DefaultSelector()
    try:
        process.stdin.write(payload)
        process.stdin.close()
        for label in buffers:
            pipe = getattr(process, label)
            os.set_blocking(pipe.fileno(), False)
            selector.register(pipe, selectors.EVENT_READ, label)
        deadline = started + LIMITS["caseTimeoutMs"] / 1000
        while selector.get_map() or process.poll() is None:
            if time.monotonic() >= deadline:
                stop_reason = "timeout"
                break
            for key, _ in selector.select(timeout=min(0.05, max(0, deadline - time.monotonic()))):
                chunk = os.read(key.fileobj.fileno(), 8192)
                if not chunk:
                    selector.unregister(key.fileobj)
                    continue
                label = key.data
                cap = LIMITS[label + "Bytes"]
                remaining = cap - len(buffers[label])
                buffers[label].extend(chunk[:remaining])
                if len(chunk) > remaining:
                    stop_reason = "output_limit"
                    break
            if stop_reason:
                break
        if stop_reason:
            process.terminate()
        try:
            process.wait(timeout=0.5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=1)
        return process.returncode, bytes(buffers["stdout"]), bytes(buffers["stderr"]), stop_reason
    except BrokenPipeError:
        process.wait(timeout=1)
        raise InfrastructureError("Docker closed its input before candidate start")
    except (OSError, subprocess.TimeoutExpired) as error:
        raise InfrastructureError("Docker CLI transport or watchdog failed") from error
    finally:
        selector.close()
        for pipe in (process.stdin, process.stdout, process.stderr):
            pipe.close()
        if process.poll() is None:
            process.kill()
            process.wait(timeout=1)


def inspected_sandbox(info):
    host = info["HostConfig"]
    return {
        "network": host["NetworkMode"], "user": info["Config"]["User"],
        "readOnlyRoot": host["ReadonlyRootfs"], "capDrop": host["CapDrop"],
        "securityOpt": host["SecurityOpt"], "nanoCpus": host["NanoCpus"],
        "memoryBytes": host["Memory"], "memorySwapBytes": host["MemorySwap"],
        "pids": host["PidsLimit"], "tmpfs": host["Tmpfs"],
        "ulimits": host["Ulimits"], "privileged": host["Privileged"],
        "environmentNames": sorted(item.split("=", 1)[0] for item in info["Config"]["Env"]),
        "mounts": [{"destination": mount["Destination"], "readOnly": not mount["RW"],
                    "type": mount["Type"]} for mount in info["Mounts"]],
    }


def run_case(case, candidate, image, wrapper):
    name = "agentbounty-case-" + uuid.uuid4().hex
    started = time.monotonic()
    report = {"caseId": case["caseId"], "result": "infrastructure_error",
              "expectedOutputHash": sha256(canonical_json(case["expected"])),
              "observedOutputHash": None, "observedOutput": None, "durationMs": 0}
    sandbox = None
    try:
        exit_code, stdout, stderr, stop_reason = bounded_run(
            build_run_command(name, candidate, image, wrapper), canonical_json(case["input"]))
        info = strict_json(docker_command(["inspect", name]))[0]
        sandbox = inspected_sandbox(info)
        if info["State"]["StartedAt"].startswith("0001-"):
            raise InfrastructureError("candidate container never started: " + stderr.decode("utf-8", errors="replace")[:2048])
        report["exitCode"] = exit_code
        report["stdoutBytes"] = len(stdout)
        report["stderrBytes"] = len(stderr)
        if info["State"]["OOMKilled"]:
            report["result"] = "resource_limit"
        elif stop_reason:
            report["result"] = stop_reason
        elif exit_code != 0:
            report["result"] = "runtime_error"
        else:
            try:
                observed_value = strict_json(stdout)
                observed = canonical_json(observed_value)
                report["observedOutput"] = observed_value
                report["observedOutputHash"] = sha256(observed)
                report["result"] = "pass" if observed == canonical_json(case["expected"]) else "mismatch"
            except (ValueError, UnicodeError, RecursionError):
                report["result"] = "invalid_json"
        if stderr:
            report["diagnostic"] = stderr.decode("utf-8", errors="replace")[:2048]
    except (InfrastructureError, ValueError, KeyError, TypeError) as error:
        report["diagnostic"] = str(error)[:2048]
    finally:
        # Removes only this randomly named ephemeral container; no volumes or services.
        try:
            docker_command(["rm", "--force", name])
        except InfrastructureError as error:
            report["result"] = "infrastructure_error"
            report["diagnostic"] = "candidate cleanup failed: " + str(error)[:2048]
        report["durationMs"] = round((time.monotonic() - started) * 1000)
    return report, sandbox


def evaluate(template_id, candidate_path, suite):
    report = {
        "schemaVersion": "agentbounty.executor-report.v1", "verifierVersion": VERSION,
        "templateId": template_id, "suite": suite, "verdict": "infrastructure_error",
        "summary": {"total": 0, "passed": 0, "failed": 0, "timedOut": 0, "infrastructureErrors": 0},
        "cases": [], "imageDigest": None, "policyHash": None, "candidateHash": None,
        "hashAlgorithm": "sha256", "startedAt": now(), "finishedAt": None,
    }
    try:
        if suite not in {"public", "private"}:
            raise InfrastructureError("suite must be public or private")
        policy, policy_bytes, image, wrapper, suites = load_template(template_id)
        report["imageDigest"] = image
        report["policyHash"] = sha256(policy_bytes)
        source = safe_regular_file(Path(candidate_path), policy["limits"]["candidateBytes"])
        report["candidateHash"] = sha256(source)
        # --pull never plus this preflight distinguish missing runtime from candidate failure.
        docker_command(["image", "inspect", image])
        with tempfile.TemporaryDirectory(prefix="agentbounty-executor-") as directory:
            snapshot = Path(directory) / "solution.py"
            snapshot.write_bytes(source)
            snapshot.chmod(0o444)
            for case in suites[suite]:
                result, sandbox = run_case(case, snapshot, image, wrapper)
                report["cases"].append(result)
                if sandbox is not None and "sandbox" not in report:
                    report["sandbox"] = sandbox
                if result["result"] == "infrastructure_error":
                    break
        summary = report["summary"]
        summary["total"] = len(report["cases"])
        summary["passed"] = sum(case["result"] == "pass" for case in report["cases"])
        summary["infrastructureErrors"] = sum(case["result"] == "infrastructure_error" for case in report["cases"])
        summary["failed"] = summary["total"] - summary["passed"] - summary["infrastructureErrors"]
        summary["timedOut"] = sum(case["result"] == "timeout" for case in report["cases"])
        report["verdict"] = ("infrastructure_error" if summary["infrastructureErrors"]
                             else "fail" if summary["failed"] else "pass")
    except (InfrastructureError, OSError, ValueError, TypeError) as error:
        report["diagnostic"] = str(error)[:2048]
        report["summary"]["infrastructureErrors"] = 1
    report["finishedAt"] = now()
    return report


def main():
    parser = ReportArgumentParser(description=__doc__)
    parser.add_argument("--template", required=True)
    parser.add_argument("--candidate", required=True, help="absolute regular .py artifact path")
    parser.add_argument("--suite", required=True)
    try:
        arguments = parser.parse_args()
        report = evaluate(arguments.template, arguments.candidate, arguments.suite)
    except InfrastructureError as error:
        report = evaluate("unknown", "/unused.py", "public")
        report["diagnostic"] = str(error)
    sys.stdout.buffer.write(canonical_json(report) + b"\n")
    if report["verdict"] == "infrastructure_error":
        print("executor infrastructure_error: " + report.get("diagnostic", "see case diagnostics"), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    def cancel_execution(_signal, _frame):
        # Unwind bounded_run/run_case finally blocks so only this run's container is removed.
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, cancel_execution)
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
