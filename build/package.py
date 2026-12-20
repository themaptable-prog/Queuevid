"""Package the synced Git tree. Windows builds run separately on demand."""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import base64
import re

site = Path(__file__).resolve().parents[1]
args = argparse.ArgumentParser(description=__doc__)
args.add_argument('--output', type=Path, default=site.parent)
opts = args.parse_args()
output = opts.output.resolve()
output.mkdir(parents=True,exist_ok=True)
version = json.loads((site/'package.json').read_text())['queuevidVersion']
archive = output/f'Queuevid-v{version}-GitHub-Pages.zip'
worker = (site/'sw.js').read_text()
assert f'const release = "{version}"' in worker, 'Run npm run build first'
manifest = json.loads(re.search(r'const manifest = (\{.*?\n\})',worker,re.S).group(1))
for name,digest in manifest.items():
    assert base64.b64encode(hashlib.sha256((site/name).read_bytes()).digest()).decode()==digest, name
sources = {site/name for name in [
    '.nojekyll','.gitattributes','.github/workflows/windows-release.yml','package.json','package-lock.json',
    'README.md','style.css','q','update.html','sw.js','codecs/.gitattributes', *manifest
]}
for directory in ['build','desktop','js','companion']:
    for source in (site/directory).iterdir():
        if source.is_file() and source.suffix in ('.md','.mjs','.js','.txt','.py','.json','.html','.css','.cjs','.cmd','.sh','.ps1','.nsi'):
            sources.add(source)
with ZipFile(archive,'w',ZIP_DEFLATED,compresslevel=6) as z:
    for source in sorted(sources):
        relative = source.relative_to(site).as_posix()
        assert source.stat().st_size < 25*1024*1024,relative
        assert source.name not in ('codec-worker.js','launcher.py'),relative
        z.write(source,relative)
with ZipFile(archive) as z:
    assert z.testzip() is None
    print(archive.name,len(z.infolist()),'files',archive.stat().st_size,'bytes')
