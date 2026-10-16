"""Freeze public prototype code, thesis inputs and archived evidence hashes."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib, json, re

ROOT = Path(__file__).resolve().parents[3]
BASE = ROOT / 'docs/thesis'
M4 = ROOT / 'evidence/m4-20261011-prototype'

def record(path):
    return {'path': str(path.relative_to(ROOT)), 'bytes': path.stat().st_size,
            'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}

implementation = set()
for directory in ['frontend/src', 'plugin/src', 'relay/src', 'services/executor', 'scripts',
                  'contracts/src', 'contracts/test', 'packages/shared']:
    implementation.update(path for path in (ROOT / directory).rglob('*')
                          if path.is_file() and not any(part in ['__pycache__', 'node_modules', 'dist'] for part in path.parts))
for filename in ['Makefile', 'versions.json', 'deployments/course-local.json', 'infra/compose.local.yaml',
                 'frontend/package.json', 'frontend/package-lock.json', 'frontend/tsconfig.json',
                 'plugin/package.json', 'plugin/package-lock.json', 'plugin/tsconfig.json',
                 'relay/package.json', 'relay/package-lock.json', 'contracts/foundry.toml']:
    path = ROOT / filename
    if path.is_file(): implementation.add(path)
code = [record(path) for path in sorted(implementation)]
(M4 / 'SOURCE_SHA256SUMS').write_text(''.join(f"{entry['sha256']}  {entry['path']}\n" for entry in code))

inputs = set(implementation)
inputs.update(path for path in M4.rglob('*') if path.is_file())
inputs.update((BASE / 'chapters').glob('*.md'))
inputs.update((BASE / 'tools').glob('*.py'))
for filename in ['README.md', 'docs/TASKS.md', 'docs/UPSTREAM_DIFF.md', 'docs/PROTOTYPE.md',
                 'docs/ACCEPTANCE_STATUS.json', 'docs/adr/0004-complete-local-prototype.md',
                 'docs/thesis/README.md', 'docs/thesis/source.md', 'docs/thesis/references.json',
                 'docs/thesis/prototype-experiment-data.json', 'docs/thesis/experiment-data.json',
                 'docs/thesis/figure-catalog.json', 'docs/thesis/caption-numbering.json',
                 'docs/thesis/product-screenshots-v3.json', 'docs/thesis/product-screenshot-readability-v3.md',
                 'docs/thesis/system-thesis-research.md', 'docs/thesis/research-notes.md',
                 'docs/thesis/FINALIZATION_CHECKLIST.md']:
    path = ROOT / filename
    if path.is_file(): inputs.add(path)
for item in json.loads((BASE / 'figure-catalog.json').read_text()):
    inputs.add(BASE / 'figures' / item['file'])
for path in (BASE / 'chapters').glob('*.md'):
    for local in re.findall(r'\[\[E:(.+?)\]\]', path.read_text()):
        file = ROOT / local
        if not file.exists(): raise FileNotFoundError(local)
        if file.is_file(): inputs.add(file)

snapshot = {'schemaVersion': 'agentbounty.thesis-prototype-sources.v1',
            'createdAtUtc': datetime.now(timezone.utc).isoformat(),
            'scope': 'Final public code, chapter and graphic inputs, all M4 archived files and explicitly cited local evidence. Private .runtime/auth/transaction storage and host credentials are excluded.',
            'historicalSnapshotsPreserved': ['docs/thesis/EVIDENCE_SNAPSHOT.json', 'docs/thesis/REVISION_SOURCES_20261011.json'],
            'generatedArtifactsExcluded': 'DOCX/PDF, page-map, build-stats, quality-report and visual-QC outputs are bound in the separate delivery manifest; no circular self-hash.',
            'implementationSourceHashes': 'evidence/m4-20261011-prototype/SOURCE_SHA256SUMS',
            'entries': [record(path) for path in sorted(inputs)]}
(BASE / 'PROTOTYPE_SOURCES_20261011.json').write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'implementationFiles': len(code), 'frozenInputFiles': len(snapshot['entries']),
                  'snapshot': str((BASE / 'PROTOTYPE_SOURCES_20261011.json').relative_to(ROOT))}, ensure_ascii=False))
