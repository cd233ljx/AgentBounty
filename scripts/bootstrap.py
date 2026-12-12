#!/usr/bin/env python3
"""Restore this project's pinned tools and dependencies; never deploy contracts."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
PROXY = os.environ.get("AGENTBOUNTY_DOWNLOAD_PROXY")
# Unset inherits the environment. An explicitly empty value requests direct downloads.
proxies = None if PROXY is None else ({"https": PROXY} if PROXY else {})
opener = urllib.request.build_opener(urllib.request.ProxyHandler(proxies))


def run(args, cwd=ROOT, env=None):
    print("+ " + " ".join(map(str, args)), flush=True)
    subprocess.run(list(map(str, args)), cwd=cwd, check=True, env=env)


def npm_environment():
    if PROXY is None:
        return None
    env = {k: v for k, v in os.environ.items() if k.lower() not in {
        "http_proxy", "https_proxy", "all_proxy", "npm_config_proxy", "npm_config_https_proxy"
    }}
    if PROXY:
        env.update(npm_config_proxy=PROXY, npm_config_https_proxy=PROXY)
    else:
        env["npm_config_noproxy"] = "*"
    return env


def download(url, digest, name):
    cache = ROOT / ".cache" / "downloads"
    cache.mkdir(parents=True, exist_ok=True)
    target = cache / name
    if not target.exists() or hashlib.sha256(target.read_bytes()).hexdigest() != digest:
        print("Download: " + url, flush=True)
        temporary = target.with_suffix(target.suffix + ".part")
        with opener.open(url, timeout=120) as response, temporary.open("wb") as stream:
            shutil.copyfileobj(response, stream)
        if hashlib.sha256(temporary.read_bytes()).hexdigest() != digest:
            raise RuntimeError("Downloaded content failed SHA256: " + name)
        temporary.replace(target)
    return target


def version_matches(binary, expected, env=None):
    try:
        result = subprocess.run([str(binary), "--version"], text=True, capture_output=True, env=env, timeout=20)
        return result.returncode == 0 and result.stdout.strip() == expected
    except (OSError, subprocess.TimeoutExpired):
        return False


def main():
    print("Prepare project-local Node, Foundry, solc, contract libraries, npm dependencies and three pinned Docker images.", flush=True)
    node = ROOT / ".tools/node/v22.23.2"
    node_env = dict(os.environ, PATH=str(node / "bin") + os.pathsep + os.environ["PATH"])
    if not (version_matches(node / "bin/node", "v22.23.2") and version_matches(node / "bin/npm", "10.9.8", node_env)):
        archive = download("https://nodejs.org/dist/v22.23.2/node-v22.23.2-linux-x64.tar.xz", "d60acfe00a2932254bb0ad20e01b0d74397a0875595de719654b214f4b03f307", "node-v22.23.2-linux-x64.tar.xz")
        node.parent.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive) as bundle:
            bundle.extractall(node.parent, filter="data")
        extracted = node.parent / "node-v22.23.2-linux-x64"
        if node.is_symlink():
            # Replace only our project symlink, never overwrite its shared target.
            node.unlink()
        if node.exists():
            shutil.copytree(extracted, node, dirs_exist_ok=True)
        else:
            node.symlink_to(extracted.name, target_is_directory=True)
    os.environ["PATH"] = str(node / "bin") + os.pathsep + os.environ["PATH"]
    metadata = json.loads((ROOT / "contracts-dependencies.json").read_text())
    foundry = metadata["foundry"]
    foundry_dir = ROOT / foundry["path"]
    if any(not (foundry_dir / binary).is_file() or hashlib.sha256((foundry_dir / binary).read_bytes()).hexdigest() != digest for binary, digest in foundry["binarySha256"].items()):
        archive = download(foundry["source"], foundry["sha256"], "foundry-v1.8.5-linux-amd64.tar.gz")
        foundry_dir.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive) as bundle:
            bundle.extractall(foundry_dir, filter="data")
    compiler = metadata["compiler"]
    compiler_path = ROOT / compiler["path"]
    if not compiler_path.exists() or hashlib.sha256(compiler_path.read_bytes()).hexdigest() != compiler["sha256"]:
        source = download(compiler["source"], compiler["sha256"], "solc-0.8.28")
        compiler_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, compiler_path)
        compiler_path.chmod(0o755)
    for dep in metadata["dependencies"]:
        dest = ROOT / dep["path"]
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            # Keep proxy credentials out of the command line and build logs.
            git = ["git"]
            if PROXY is not None:
                git.append("--config-env=http.proxy=AGENTBOUNTY_DOWNLOAD_PROXY")
            run([*git, "clone", "--no-checkout", dep["source"], dest])
            run(["git", "checkout", "--detach", dep["commit"]], cwd=dest)
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=dest, text=True).strip()
        dirty = subprocess.check_output(["git", "status", "--porcelain"], cwd=dest, text=True).strip()
        if commit != dep["commit"] or dirty:
            raise RuntimeError("Existing dependency differs from pin; refusing to overwrite: " + dep["name"])
    if not (ROOT / ".venv/bin/python").exists():
        os.environ["UV_CACHE_DIR"] = str(ROOT / ".cache/uv")
        os.environ["UV_PYTHON_INSTALL_DIR"] = str(ROOT / ".tools/python")
        run(["uv", "venv", "--python", "3.11.15", ROOT / ".venv"])
    for module in ["frontend", "plugin", "relay"]:
        run(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund", "--maxsockets=5",
             "--fetch-timeout=30000", "--fetch-retries=2"], cwd=ROOT / module, env=npm_environment())
    for ref in json.loads((ROOT / "infra/images.json").read_text()).values():
        run(["docker", "pull", ref])
    run([ROOT / "scripts/with-env.sh", "python", ROOT / "scripts/doctor.py"])


if __name__ == "__main__":
    main()
