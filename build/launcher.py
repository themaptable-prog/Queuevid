"""Start the bundled Queuevid player using only Python's standard library."""
import hashlib
import os
from pathlib import Path
import shutil
import sys
import tempfile
import zipfile


def launch():
    archive = Path(sys.argv[0]).resolve()
    data_home = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share")
    releases = data_home / "queuevid" / "releases"
    releases.mkdir(parents=True, exist_ok=True, mode=0o700)
    with archive.open("rb") as source:
        digest = hashlib.sha256()
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    target = releases / digest.hexdigest()[:20]
    if not target.is_dir():
        stage = Path(tempfile.mkdtemp(dir=releases))
        try:
            with zipfile.ZipFile(archive) as bundle:
                for member in bundle.infolist():
                    if not member.filename.startswith("site/") or member.is_dir():
                        continue
                    dest = (stage / member.filename[5:]).resolve()
                    if not dest.is_relative_to(stage.resolve()):
                        raise ValueError("Invalid archive path")
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    with bundle.open(member) as src, dest.open("wb") as out:
                        shutil.copyfileobj(src, out)
            try:
                stage.rename(target)
            except OSError:
                if not target.is_dir():
                    raise
        finally:
            shutil.rmtree(stage, ignore_errors=True)
    args = sys.argv[1:]
    menu = args[:1] == ["--menu"]
    script = target / "companion" / ("menu.py" if menu else "serve.py")
    if menu:
        args = args[1:]
    os.execv(sys.executable, [sys.executable, str(script), *args])


if __name__ == "__main__":
    launch()
