#!/usr/bin/env python3
"""Capture one environment verification command and its unedited combined output."""
import datetime, json, os, subprocess, sys
from pathlib import Path
root = Path(__file__).resolve().parents[2]
label, module, *command = sys.argv[1:]
base = Path(__file__).resolve().parent / f"application-{label}"
env = dict(os.environ)
env["PATH"] = "/home/cd233/.nvm/versions/node/v22.23.2/bin:" + env["PATH"]
env["NEXT_TELEMETRY_DISABLED"] = "1"
env["WRANGLER_SEND_METRICS"] = "false"
env["WRANGLER_LOG_PATH"] = str(base.parent / "application-wrangler-logs")
env["XDG_CONFIG_HOME"] = str(root / ".runtime" / "application-config")
if label != "frontend-build":
 env["NEXT_PUBLIC_RPC_URL"] = "http://127.0.0.1:8545"
 env["NEXT_PUBLIC_SOUQ_API_URL"] = "http://127.0.0.1:8787"
# Cloud/chain calls are never part of environment builds.
if module == "frontend" and "audit" not in label and label != "frontend-build":
 env["NODE_OPTIONS"] = "--require=" + str(base.parent / "application-network-guard.cjs")
metadata = {"command":command,"cwd":str(root/module),"startedAtUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"envOverrides":{k:env[k] for k in ("NEXT_TELEMETRY_DISABLED","WRANGLER_SEND_METRICS","WRANGLER_LOG_PATH","XDG_CONFIG_HOME","NEXT_PUBLIC_RPC_URL","NEXT_PUBLIC_SOUQ_API_URL","NODE_OPTIONS") if k in env}}
base.with_suffix(".command.json").write_text(json.dumps(metadata,indent=2)+"\n")
with base.with_suffix(".log").open("wb") as output:
 result = subprocess.run(command,cwd=root/module,env=env,stdout=output,stderr=subprocess.STDOUT)
metadata["finishedAtUtc"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
metadata["exitCode"] = result.returncode
base.with_suffix(".command.json").write_text(json.dumps(metadata,indent=2)+"\n")
base.with_suffix(".exit-code").write_text(str(result.returncode)+"\n")
print(base.with_suffix(".log").read_text(errors="replace"))
sys.exit(result.returncode)
