"""Compile the x64 installer and portable package using NSIS."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('stage', type=Path, help='Staging directory from prepare.py')
parser.add_argument('--small-download', action='store_true', help='Use slower LZMA compression for a smaller download')
args = parser.parse_args()
site = Path(__file__).resolve().parent.parent
stage = args.stage.resolve()
release = json.loads((site / 'desktop/package.json').read_text())['queuevidVersion']
if not re.fullmatch(r'\d{4}\.\d{2}\.\d{2}\.[1-9]\d*', release):
    raise SystemExit('Expected the public version in YYYY.MM.DD.# format.')
for source in [site / 'package.json', stage / 'payload/resources/app/package.json']:
    if json.loads(source.read_text()).get('queuevidVersion') != release:
        raise SystemExit(f'Rebuild all packages for one version before compiling. Check {source}.')


def compile_package(kind):
    output = stage / f'Queuevid-{kind}-{release}-x64.exe'
    command = ['makensis', '-V3', '-DAPPVER=' + release, '-DICONFILE=' + str(site / 'favicon.ico'),
               '-DPAYLOAD=' + str(stage / 'payload'), '-DREMOVEFILES=' + str(stage / 'remove.nsh'),
               '-DDEST=' + str(output)]
    if args.small_download:
        command.append('-DSMALL_DOWNLOAD')
    if kind == 'Portable':
        command.append('-DPORTABLE')
    log = stage / (kind + '.log')
    with log.open('wb') as stream:
        result = subprocess.run([*command, site / 'desktop' / 'queuevid.nsi'], stdout=stream, stderr=subprocess.STDOUT)
    if result.returncode:
        raise SystemExit(f'Failed to compile {kind}. Check {log}.')
    print(f'Built {output.name} ({output.stat().st_size:,} bytes)', flush=True)


with ThreadPoolExecutor(max_workers=2) as pool:
    list(pool.map(compile_package, ['Setup', 'Portable']))
