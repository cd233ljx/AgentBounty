#!/usr/bin/env python3
"""Probe a real local chain and perform an IPFS upload/download round trip."""
import hashlib
import json
from pathlib import Path
import subprocess
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def request(url, data=None, headers=None):
    req = urllib.request.Request(url, data=data, headers=headers or {})
    with OPENER.open(req, timeout=15) as response:
        return response.read()


def main():
    # Identify this project's containers before writing anything to local storage.
    raw = subprocess.check_output(["docker", "compose", "-f", "infra/compose.local.yaml", "ps", "--format", "json"], cwd=ROOT, text=True).strip()
    try:
        parsed = json.loads(raw)
        containers = parsed if isinstance(parsed, list) else [parsed]
    except json.JSONDecodeError:
        containers = [json.loads(line) for line in raw.splitlines() if line.strip()]
    by_service = {item["Service"]: item for item in containers}
    for service, expected_ports in {"anvil": {8545: 8545}, "kubo": {5001: 5001, 18081: 8080}}.items():
        item = by_service.get(service, {})
        if item.get("State") != "running" or item.get("Health") != "healthy":
            raise RuntimeError("Project service is not healthy: " + service)
        ports = {(pub["PublishedPort"], pub["TargetPort"]) for pub in item.get("Publishers", []) if pub.get("URL") == "127.0.0.1"}
        if not set(expected_ports.items()).issubset(ports):
            raise RuntimeError("Project service does not own expected loopback ports: " + service)
    data = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "eth_chainId", "params": []}).encode()
    rpc = json.loads(request("http://127.0.0.1:8545", data, {"Content-Type": "application/json"}))
    if int(rpc.get("result", "0"), 16) != 31337:
        raise RuntimeError("Unexpected local chain ID")
    payload = b"AgentBounty M0 local storage integrity check v1\n"
    boundary = "AgentBountyM0Boundary"
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="environment-smoke.txt"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + payload + f"\r\n--{boundary}--\r\n".encode())
    api = "http://127.0.0.1:5001/api/v0/add?cid-version=1&hash=sha2-256&raw-leaves=true&chunker=size-262144&wrap-with-directory=false&pin=true"
    result = json.loads(request(api, body, {"Content-Type": "multipart/form-data; boundary=" + boundary}))
    cid = result["Hash"]
    recovered = request("http://127.0.0.1:18081/ipfs/" + cid)
    if recovered != payload or not cid.startswith("baf"):
        raise RuntimeError("IPFS contents or CID version differ")
    print(json.dumps({"status": "PASS", "scope": "M0 infrastructure only; no deployed application contracts", "chainId": 31337, "kuboCid": cid, "payloadSha256": hashlib.sha256(payload).hexdigest(), "roundTripBytes": len(recovered), "gatewayPort": 18081}, indent=2))


if __name__ == "__main__":
    main()
