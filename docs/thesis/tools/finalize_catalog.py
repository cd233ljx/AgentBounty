"""Number current thesis captions in reading order and bind image provenance."""
from pathlib import Path
from collections import defaultdict
import sys, re, json, hashlib

ROOT = Path(__file__).resolve().parents[3]
BASE = ROOT / 'docs/thesis'
sys.path.insert(0, str(ROOT / '.cache/thesis/python'))
from PIL import Image

chapters = sorted((BASE / 'chapters').glob('*.md'))
counter = defaultdict(int)
mapping = {}
for chapter in chapters:
    for line in chapter.read_text().splitlines():
        match = re.match(r'^!\[(图\d+-\d+) ', line) or re.match(r'^(表[A-Z0-9]+-\d+) ', line)
        if not match:
            continue
        old = match[1]
        group = old.split('-')[0]
        counter[group] += 1
        new = f'{group}-{counter[group]}'
        if old in mapping:
            raise ValueError(f'Duplicate caption {old}')
        mapping[old] = new

# Substitute simultaneously: 5-12 becoming 5-3 must not be substituted again.
pattern = re.compile(r'[图表][A-Z0-9]+-\d+')
for chapter in chapters:
    raw = chapter.read_text()
    missing = sorted({m[0] for m in pattern.finditer(raw)} - set(mapping))
    if missing:
        raise ValueError(f'Undeclared cross references in {chapter.name}: {missing}')
    updated = pattern.sub(lambda match: mapping[match[0]], raw)
    if updated != raw:
        chapter.write_text(updated)

numbering = BASE / 'caption-numbering.json'
if not numbering.exists() or any(old != new for old, new in mapping.items()):
    numbering.write_text(json.dumps({'policy': 'Each chapter or appendix, in first appearance order; image filenames remain stable.',
                                    'originalToFinal': mapping}, ensure_ascii=False, indent=2) + '\n')

existing = json.loads((BASE / 'figure-catalog.json').read_text())
existing += json.loads((BASE / 'figures/measurement-figure-catalog.json').read_text())
by_file = {item['file']: item for item in existing}
captures = json.loads((BASE / 'product-screenshots-v3.json').read_text())
capture_map = {Path(item['selectedPath']).name: item for key in ['screenshots', 'nativeRegions'] for item in captures[key]}
catalog = []
for chapter in chapters:
    for caption, link in re.findall(r'^!\[([^\]]+)\]\(([^)]+)\)', chapter.read_text(), re.M):
        filename = Path(link).name
        path = BASE / 'figures' / filename
        item = dict(by_file.get(filename, {}))
        item.update(file=filename, caption=caption, description=caption.split(' ', 1)[1],
                    displayOrder=len(catalog) + 1, chapterSource=str(chapter.relative_to(ROOT)),
                    sha256=hashlib.sha256(path.read_bytes()).hexdigest(), pixelSize=list(Image.open(path).size))
        if filename in capture_map:
            capture = capture_map[filename]
            source = ROOT / capture['sourcePath']
            if item['sha256'] != capture['sha256'] or hashlib.sha256(source.read_bytes()).hexdigest() != item['sha256']:
                raise ValueError(f'Screenshot provenance mismatch: {filename}')
            item['source'] = capture['sourcePath']
            item['capture'] = {key: capture[key] for key in ['sourcePath', 'captureReport', 'url', 'at', 'scope', 'jobId', 'runId', 'unchangedNativeScreenshot', 'unchangedNativeElementScreenshot'] if key in capture}
        if not item.get('source'):
            raise ValueError(f'Missing source for {filename}')
        catalog.append(item)
(BASE / 'figure-catalog.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'figures': len(catalog), 'tables': sum(n for group, n in counter.items() if group.startswith('表')),
                  'byChapter': dict(counter)}, ensure_ascii=False))
