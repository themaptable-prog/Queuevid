"""Create the Debian download, Python launcher and complete GitHub Pages archive."""
import json
from pathlib import Path
import shutil
import zipfile

site = Path(__file__).resolve().parent.parent
output = site.parent
version = json.loads((site / 'package.json').read_text())['version']
debian_name = f'Queuevid-Debian-{version}.zip'
full_name = f'Queuevid-v{version}-GitHub-Pages.zip'
web = [site / name for name in json.loads((site / 'build/assets.json').read_text())]
if not any(path.suffix == '.bin' for path in web) or site / 'js/stream-worker.js' not in web:
    raise SystemExit('Rebuild the site before packaging to include the local decoder.')
def method(path):
    return zipfile.ZIP_STORED if path.suffix in ['.pyz', '.zip', '.bin'] else zipfile.ZIP_DEFLATED

companion = [path for path in sorted((site / 'companion').iterdir()) if path.is_file()]
# Keep the online updater out of the worker manifest so it always contacts the host.
local = [*web, *companion, site / 'sw.js', site / 'update.html', site / 'q']
with zipfile.ZipFile(output / debian_name, 'w', zipfile.ZIP_DEFLATED) as bundle:
    for path in local:
        bundle.write(path, 'Queuevid/' + path.relative_to(site).as_posix(), compress_type=method(path))
shutil.copyfile(output / debian_name, site / debian_name)
with (site / 'Queuevid.pyz').open('wb') as launcher:
    launcher.write(b'#!/usr/bin/env python3\n')
    with zipfile.ZipFile(launcher, 'w', zipfile.ZIP_DEFLATED) as bundle:
        bundle.write(site / 'build/launcher.py', '__main__.py')
        for path in local:
            bundle.write(path, 'site/' + path.relative_to(site).as_posix(), compress_type=method(path))
(site / 'Queuevid.pyz').chmod(0o755)

# Windows installers are attached to the matching GitHub Release separately.
sources = [site / name for name in [
    '.nojekyll', '.gitattributes', 'README.md', 'style.css', 'package.json', 'package-lock.json', 'Queuevid.pyz', debian_name,
    'codecs/.gitattributes',
]]
for directory in ['build', 'desktop', 'js']:
    sources.extend(path for path in (site / directory).iterdir() if path.is_file())
with zipfile.ZipFile(output / full_name, 'w') as bundle:
    for path in sorted(set(local + sources)):
        if path.stat().st_size > 25 * 1024 * 1024:
            print(f'Warning: {path.name} exceeds 25 MiB for a GitHub web upload.')
        bundle.write(path, path.relative_to(site), compress_type=method(path))
for path in [site / 'Queuevid.pyz', output / debian_name, output / full_name]:
    with zipfile.ZipFile(path) as bundle:
        assert not bundle.testzip()
        print(path.name, len(bundle.namelist()), path.stat().st_size, 'bytes')
