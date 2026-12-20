"""Stage a Windows x64 Electron distribution and the offline player."""
from pathlib import Path
import json
import shutil
import sys

project = Path(__file__).resolve().parent.parent
desktop = project / 'desktop'
runtime, branded, codecs, output = (Path(v).resolve() for v in sys.argv[1:])
payload = output / 'payload'
app = payload / 'resources' / 'app'
web = app / 'web'
if payload.exists():
    raise SystemExit('Choose a new staging directory.')
shutil.copytree(runtime, payload, ignore=shutil.ignore_patterns('electron.exe', 'default_app.asar', 'locales'))
(payload / 'locales').mkdir(exist_ok=True)
for locale in ['en-US', 'en-GB']:
    shutil.copy2(runtime / 'locales' / (locale + '.pak'), payload / 'locales')
shutil.copy2(branded, payload / 'Queuevid.exe')
app.mkdir(parents=True, exist_ok=True)
for name in ['package.json', 'main.cjs', 'preload.cjs', 'updates.cjs', 'finish-update.ps1']:
    shutil.copy2(desktop / name, app / name)
for relative in json.loads((project / 'build' / 'assets.json').read_text()):
    # Windows carries the unpacked decoder and its notices separately.
    if relative.startswith('codecs/'):
        continue
    target = web / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(project / relative, target)
(web / 'codecs').mkdir()
for name in ['ffmpeg-core.js', 'ffmpeg-core.wasm']:
    shutil.copyfile(codecs / name, web / 'codecs' / name)
for name in ['CODECS.txt', 'GPL-2.txt']:
    shutil.copy2(desktop / name, payload / name)
with (output / 'remove.nsh').open('w') as out:
    for path in sorted(payload.rglob('*'), reverse=True):
        action = 'Delete' if path.is_file() else 'RMDir'
        name = str(path.relative_to(payload)).replace('/', chr(92))
        print(action + ' "$INSTDIR' + chr(92) + name + '"', file=out)
