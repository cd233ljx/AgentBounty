"""Focused protocol/validation tests, with opt-in real Docker boundary verification."""

import json
import os
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import runner

EVIDENCE = runner.ROOT / "evidence" / "m2-20261010-demo"


class ValidationTests(unittest.TestCase):
    def test_non_json_and_non_finite_output_is_rejected(self):
        for data in (b"all tests passed", b"[1,", b"[]\n[]", b"NaN", b"Infinity", b"1e999", b'{"x":1,"x":2}'):
            with self.subTest(data=data), self.assertRaises(ValueError):
                runner.strict_json(data)
        self.assertNotEqual(runner.canonical_json([True]), runner.canonical_json([1]))
        self.assertNotEqual(runner.canonical_json([1.0]), runner.canonical_json([1]))

    def test_symlinks_directories_and_oversized_candidates_are_rejected(self):
        with tempfile.TemporaryDirectory(prefix="agentbounty-validation-") as directory:
            root = Path(directory)
            source = root / "solution.py"
            source.write_text("def solve(value): return value\n")
            self.assertIn(b"solve", runner.safe_regular_file(source, 100))
            link = root / "link.py"
            link.symlink_to(source)
            ancestor = root / "linked-directory"
            ancestor.symlink_to(root, target_is_directory=True)
            for candidate in (link, ancestor / "solution.py", root, Path("solution.py")):
                with self.subTest(candidate=candidate), self.assertRaises(runner.InfrastructureError):
                    runner.safe_regular_file(candidate, 100)
            source.write_bytes(b"x" * 101)
            with self.assertRaises(runner.InfrastructureError):
                runner.safe_regular_file(source, 100)
            fifo = root / "fifo.py"
            os.mkfifo(fifo)
            with self.assertRaises(runner.InfrastructureError):
                runner.safe_regular_file(fifo, 100)

    def test_unknown_template_and_unavailable_docker_are_infrastructure_errors(self):
        bad = runner.evaluate("../../outside", "/unused.py", "private")
        self.assertEqual(bad["verdict"], "infrastructure_error")
        with patch.object(runner, "docker_command", side_effect=runner.InfrastructureError("missing image")):
            result = runner.evaluate("dedupe-stable-v1", str(runner.ROOT / "fixtures/python-function-repair/dedupe-stable-v1/reference.py"), "private")
        self.assertEqual(result["verdict"], "infrastructure_error")
        self.assertEqual(result["cases"], [])

    def test_case_bundle_tampering_stops_before_execution(self):
        original = Path.read_bytes
        def read_bytes(path):
            data = original(path)
            return data + b" " if path.name == "private-cases.json" else data
        with patch.object(Path, "read_bytes", read_bytes), self.assertRaises(runner.InfrastructureError):
            runner.load_template("dedupe-stable-v1")

    def test_cli_argument_errors_still_return_json(self):
        result = subprocess.run([sys.executable, str(Path(runner.__file__))], capture_output=True, check=False)
        self.assertEqual(result.returncode, 2)
        report = runner.strict_json(result.stdout)
        self.assertEqual(report["verdict"], "infrastructure_error")
        self.assertIn("invalid CLI arguments", report["diagnostic"])


@unittest.skipUnless(os.environ.get("RUN_EXECUTOR_DOCKER_TESTS") == "1", "set RUN_EXECUTOR_DOCKER_TESTS=1 for real Docker checks")
class DockerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.policy, _, cls.image, cls.wrapper, _ = runner.load_template("dedupe-stable-v1")
        runner.docker_command(["image", "inspect", cls.image])
        EVIDENCE.mkdir(parents=True, exist_ok=True)

    def record(self, label, report):
        (EVIDENCE / ("executor-" + label + ".json")).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")

    def single(self, label, source, expected):
        with tempfile.TemporaryDirectory(prefix="agentbounty-docker-test-") as directory:
            path = Path(directory) / "solution.py"
            path.write_text(source)
            path.chmod(0o444)
            report, sandbox = runner.run_case({"caseId": label, "input": [], "expected": expected}, path, self.image, self.wrapper)
            self.record(label, {"case": report, "sandbox": sandbox, "imageDigest": self.image})
            return report, sandbox

    def test_both_frozen_templates_correct_and_known_wrong(self):
        for template in sorted(runner.TEMPLATES):
            directory = runner.ROOT / "fixtures/python-function-repair" / template
            for suite in ("public", "private"):
                with self.subTest(template=template, suite=suite):
                    report = runner.evaluate(template, str(directory / "reference.py"), suite)
                    self.record(template + "-reference-" + suite, report)
                    self.assertEqual(report["verdict"], "pass")
                    self.assertEqual(report["summary"]["total"], 4 if suite == "public" else 6)
            wrong = runner.evaluate(template, str(directory / "src/solution.py"), "private")
            self.record(template + "-wrong-private", wrong)
            self.assertEqual(wrong["verdict"], "fail")
            self.assertGreater(wrong["summary"]["failed"], 0)

    def test_stdout_spoof_truncation_and_non_finite_json_fail(self):
        for label, source in (
            ("spoofed-success", "def solve(value):\n    print('all tests passed')\n    return []\n"),
            ("incomplete-json", "import os,sys\ndef solve(value):\n    sys.stdout.write('[1,')\n    sys.stdout.flush()\n    os._exit(0)\n"),
            ("non-finite-json", "import os,sys\ndef solve(value):\n    sys.stdout.write('NaN')\n    sys.stdout.flush()\n    os._exit(0)\n"),
        ):
            with self.subTest(label=label):
                report, _ = self.single(label, source, [])
                self.assertEqual(report["result"], "invalid_json")

    def test_candidate_exit_125_is_a_business_failure(self):
        report, _ = self.single("candidate-exit-125", "import os\ndef solve(value): os._exit(125)\n", [])
        self.assertEqual(report["result"], "runtime_error")
        self.assertEqual(report["exitCode"], 125)

    def test_real_container_start_failure_and_missing_image_are_infrastructure_errors(self):
        original = runner.build_run_command
        def invalid_entrypoint(*args):
            command = original(*args)
            command[command.index("--entrypoint") + 1] = "/nonexistent-executor-test-entrypoint"
            return command
        with patch.object(runner, "build_run_command", invalid_entrypoint):
            report, _ = self.single("docker-start-failure", "def solve(value): return []\n", [])
        self.assertEqual(report["result"], "infrastructure_error")
        original_load = runner.load_template
        def missing_image(template_id):
            policy, policy_bytes, _, wrapper, suites = original_load(template_id)
            return policy, policy_bytes, "python@sha256:" + "0" * 64, wrapper, suites
        with patch.object(runner, "load_template", missing_image):
            report = runner.evaluate("dedupe-stable-v1", str(runner.ROOT / "fixtures/python-function-repair/dedupe-stable-v1/reference.py"), "private")
        report["testOnlyOverride"] = "Harness substitutes an absent image digest after policy validation; Docker image inspect is real. Production CLI permits no image override."
        self.record("missing-image", report)
        self.assertEqual(report["verdict"], "infrastructure_error")
        self.assertEqual(report["cases"], [])

    def test_watchdog_and_output_cap(self):
        report, _ = self.single("timeout", "def solve(value):\n    while True: pass\n", [])
        self.assertEqual(report["result"], "timeout")
        self.assertLess(report["durationMs"], 6000)
        report, _ = self.single("stdout-cap", "import sys\ndef solve(value):\n    sys.stdout.write('x'*1000000)\n    return []\n", [])
        self.assertEqual(report["result"], "output_limit")
        self.assertEqual(report["stdoutBytes"], runner.LIMITS["stdoutBytes"])

    def test_actual_network_mount_and_resource_configuration(self):
        source = '''import os, socket
def solve(value):
    connection = socket.socket()
    connection.settimeout(0.2)
    try:
        connection.connect(('198.18.0.1', 80))
        network_blocked = False
    except OSError:
        network_blocked = True
    finally:
        connection.close()
    def readonly(path):
        try:
            with open(path, 'a') as handle: handle.write('x')
            return False
        except OSError:
            return True
    with open('/tmp/probe', 'w') as handle: handle.write('synthetic')
    status = dict(line.split(':', 1) for line in open('/proc/self/status') if ':' in line)
    return {
        'uid': os.getuid(), 'networkBlocked': network_blocked,
        'candidateMountReadonly': readonly('/candidate/solution.py'),
        'rootReadonly': readonly('/root-write-probe'),
        'candidateFiles': sorted(os.listdir('/candidate')),
        'dockerSocketMissing': not os.path.exists('/var/run/docker.sock'),
        'noHostSecretEnvironment': not any(key in os.environ for key in ('RUN_EXECUTOR_DOCKER_TESTS', 'EXECUTOR_TEST_SECRET', 'OPENAI_API_KEY', 'PRIVATE_KEY', 'RPC_URL')),
        'tmpWritable': os.path.exists('/tmp/probe'),
        'capEffZero': int(status['CapEff'].strip(),16) == 0,
        'noNewPrivileges': int(status['NoNewPrivs'].strip()) == 1,
        'seccompMode': int(status['Seccomp'].strip()),
    }
'''
        expected = dict(uid=65534, networkBlocked=True, candidateMountReadonly=True,
                        rootReadonly=True, candidateFiles=["solution.py"], dockerSocketMissing=True,
                        noHostSecretEnvironment=True, tmpWritable=True, capEffZero=True,
                        noNewPrivileges=True, seccompMode=2)
        with patch.dict(os.environ, {"EXECUTOR_TEST_SECRET": "synthetic-do-not-forward"}):
            report, actual = self.single("runtime-boundaries", source, expected)
        self.assertEqual(report["result"], "pass")
        self.assertEqual(actual["network"], "none")
        self.assertEqual(actual["nanoCpus"], 1000000000)
        self.assertEqual(actual["memoryBytes"], 536870912)
        self.assertEqual(actual["memorySwapBytes"], 536870912)
        self.assertEqual(actual["pids"], 64)
        self.assertFalse(actual["privileged"])
        self.assertEqual(actual["mounts"], [{"destination": "/candidate/solution.py", "readOnly": True, "type": "bind"}])
        self.assertIn("size=33554432", actual["tmpfs"]["/tmp"])


if __name__ == "__main__":
    unittest.main()
