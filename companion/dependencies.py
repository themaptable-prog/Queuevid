"""Install optional Debian dependencies from the device's configured package repositories."""
import importlib
import os
from pathlib import Path
import subprocess
import threading

import media
import remote

_PACKAGES = {"media": "ffmpeg", "sftp": "python3-paramiko"}
_lock = threading.Lock()
_state = {"running": False, "message": ""}


def _auth_prefix():
    if not Path("/etc/debian_version").exists() or not Path("/usr/bin/apt-get").is_file():
        return None
    if os.geteuid() == 0:
        return []
    if Path("/usr/bin/pkexec").is_file() and (os.getenv("DISPLAY") or os.getenv("WAYLAND_DISPLAY")):
        return ["/usr/bin/pkexec"]
    return None


def status():
    def has_tool(name):
        try:
            media.executable(name)
            return True
        except ValueError:
            return False
    with _lock:
        return {**_state, "media": has_tool("ffmpeg") and has_tool("ffprobe"),
                "sftp": remote.paramiko is not None, "canInstall": _auth_prefix() is not None}


def _install(prefix, packages):
    # Use fixed executables and allowlisted package names. Let APT verify the packages.
    env = {k: os.environ[k] for k in ("DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY",
           "DBUS_SESSION_BUS_ADDRESS", "TMPDIR", "PROOT_TMP_DIR", "LD_PRELOAD") if k in os.environ}
    if prefix:
        env.pop("LD_PRELOAD", None)
    env.update({"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C", "DEBIAN_FRONTEND": "noninteractive"})
    message = "Installation complete."
    try:
        for command in [["update"], ["install", "--no-install-recommends", "--no-remove", "-y", *packages]]:
            result = subprocess.run([*prefix, "/usr/bin/apt-get", *command], cwd="/", env=env,
                                    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT, text=True, errors="replace")
            if result.returncode:
                lines = [line.strip() for line in result.stdout.splitlines() if line.strip()]
                raise ValueError(next((line for line in reversed(lines) if line.startswith("E:")),
                                      lines[-1] if lines else "System authorisation was declined."))
        if "python3-paramiko" in packages:
            importlib.invalidate_caches()
            try:
                remote.paramiko = importlib.import_module("paramiko")
            except ImportError:
                message = "SFTP installed for Debian Python. Launch with /usr/bin/python3 to use it."
    except (ValueError, OSError) as error:
        message = str(error)[:400]
    finally:
        with _lock:
            _state.update(running=False, message=message)


def install(choices):
    if not isinstance(choices, list) or not choices or any(k not in _PACKAGES for k in choices):
        raise ValueError("Choose media tools or SFTP.")
    prefix = _auth_prefix()
    if prefix is None:
        raise ValueError("Debian needs an administrator session or a desktop authorisation agent.")
    with _lock:
        if _state["running"]:
            raise ValueError("A package installation is already running.")
        _state.update(running=True, message="Installing from Debian repositories…")
    threading.Thread(target=_install, args=(prefix, sorted({_PACKAGES[k] for k in choices})),daemon=False).start()
    return status()

