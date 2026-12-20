"""Compile the x64 installer and portable package using NSIS."""
from pathlib import Path
import subprocess
import sys

site = Path(__file__).resolve().parent.parent
stage = Path(sys.argv[1]).resolve()
for kind in ('Setup', 'Portable'):
    output = stage / ('Queuevid-' + kind + '-1.5.0-x64.exe')
    command = ['makensis', '-DICONFILE=' + str(site / 'favicon.ico'),
               '-DPAYLOAD=' + str(stage / 'payload'), '-DREMOVEFILES=' + str(stage / 'remove.nsh'),
               '-DDEST=' + str(output)]
    if kind == 'Portable':
        command.append('-DPORTABLE')
    subprocess.run([*command, site / 'desktop' / 'queuevid.nsi'], check=True)
