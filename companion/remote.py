"""Password-based, read-only SFTP access for Queuevid's local companion."""

from __future__ import annotations

from contextlib import closing, contextmanager, suppress
from pathlib import Path
import inspect
import shutil
import secrets
import socket
import sqlite3
import stat
import tempfile
import threading
import time

try:
    import paramiko
except ImportError:
    paramiko = None


_PINS = Path.home() / ".queuevid" / "known_hosts.sqlite3"
_IDLE = 15 * 60
_TIMEOUT = 30
_sessions = {}
_lock = threading.Lock()


class _RemoteError(ValueError):
    """Only messages authored here can be returned to the browser."""


def _verified(host, port, actual, confirmed):
    """Check a pin or save an explicitly confirmed one. Never replace a pin."""
    try:
        _PINS.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with closing(sqlite3.connect(_PINS)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS hosts "
                "(host TEXT, port INTEGER, fingerprint TEXT, PRIMARY KEY(host, port))"
            )
            if confirmed == actual:
                db.execute("INSERT OR IGNORE INTO hosts VALUES (?,?,?)", (host, port, actual))
            row = db.execute(
                "SELECT fingerprint FROM hosts WHERE host=? AND port=?", (host, port)
            ).fetchone()
    except (OSError, sqlite3.Error):
        raise _RemoteError("Unable to read or save trusted SFTP host keys.") from None
    if row and row[0] != actual:
        raise _RemoteError("The saved SFTP host key has changed. Verify the server with its administrator.")
    if confirmed and confirmed != actual:
        raise _RemoteError("The server fingerprint changed during confirmation. Reconnect to verify it.")
    return bool(row)


class _Session:
    def __init__(self, transport, client):
        self.transport = transport
        self.client = client
        self.lock = threading.Lock()
        self.last_used = time.monotonic()

    def expire(self, token):
        # A large download holds this session's lock until its last byte arrives.
        with self.lock:
            with _lock:
                if _sessions.get(token) is not self:
                    return
                remaining = self.last_used + _IDLE - time.monotonic()
                if remaining > 0:
                    self.arm_timer(token, remaining)
                    return
                del _sessions[token]
            self.transport.close()

    def arm_timer(self, token, delay):
        self.timer = threading.Timer(delay, self.expire, args=(token,))
        self.timer.daemon = True
        self.timer.start()


def connect(host: str, port: int, username: str, password: str, fingerprint: str = "") -> dict:
    if paramiko is None:
        raise _RemoteError("Install Paramiko 3.3 or newer in the companion's Python environment for SFTP.")
    if not all(isinstance(value, str) for value in (host, username, password, fingerprint)):
        raise _RemoteError("Invalid SFTP login.")
    host = host.strip().removeprefix("[").removesuffix("]").lower()
    if not host or any(c.isspace() or c in "/@\\\0" for c in host):
        raise _RemoteError("Enter a hostname or IP address without a protocol or path.")
    if type(port) is not int or not 1 <= port <= 65535:
        raise _RemoteError("Enter a port from 1 to 65535.")
    if not username or not password:
        raise _RemoteError("Enter a username and password.")

    sock = transport = None
    try:
        sock = socket.create_connection((host, port), timeout=12)
        transport = paramiko.Transport(sock)
        transport.auth_timeout = _TIMEOUT
        transport.start_client(timeout=_TIMEOUT)
        # Paramiko's fingerprint property uses OpenSSH's SHA256 format.
        actual = transport.get_remote_server_key().fingerprint
        if not _verified(host, port, actual, fingerprint):
            return {"fingerprint": actual}

        transport.auth_password(username, password, fallback=False)
        if not transport.is_authenticated():
            raise _RemoteError("The server requires additional authentication.")
        channel = transport.open_session(timeout=_TIMEOUT)
        channel.settimeout(_TIMEOUT)
        channel.invoke_subsystem("sftp")
        client = paramiko.SFTPClient(channel)
        token = secrets.token_urlsafe(32)
        state = _Session(transport, client)
        with _lock:
            state.arm_timer(token, _IDLE)
            _sessions[token] = state
        transport = sock = None  # The registered session now owns both.
        return {"session": token}
    except _RemoteError:
        raise
    except paramiko.AuthenticationException:
        raise _RemoteError("SFTP password sign-in failed. Check your credentials and server settings.") from None
    except (paramiko.SSHException, OSError, EOFError, ValueError, OverflowError, AttributeError):
        raise _RemoteError("Could not open SFTP. Check the address, port and server availability.") from None
    finally:
        if transport is not None:
            transport.close()
        elif sock is not None:
            sock.close()


def close(session: str) -> None:
    with _lock:
        state = _sessions.pop(session, None) if isinstance(session, str) else None
    if state:
        state.timer.cancel()
        state.transport.close()


@contextmanager
def _client(session, path):
    if not isinstance(path, str) or not path or "\0" in path:
        raise _RemoteError("Invalid remote path.")
    with _lock:
        state = _sessions.get(session) if isinstance(session, str) else None
    if state is None:
        raise _RemoteError("SFTP session expired. Connect again.")
    with state.lock:
        if time.monotonic() - state.last_used >= _IDLE or not state.transport.is_active():
            close(session)
            raise _RemoteError("SFTP disconnected. Connect again.")
        try:
            yield state.client
        except _RemoteError:
            raise
        except (FileNotFoundError, PermissionError):
            raise _RemoteError("The selected file or folder is missing or inaccessible.") from None
        except (OSError, EOFError, paramiko.SSHException, paramiko.SFTPError, ValueError):
            close(session)
            raise _RemoteError("SFTP operation failed. Check the connection and available disk space.") from None
        finally:
            state.last_used = time.monotonic()


def list_files(session: str, directory: str = ".") -> dict:
    entries = []
    with _client(session, directory) as client:
        canonical = client.normalize(directory)
        for item in client.listdir_attr(canonical):
            name = item.filename
            if not name or name in (".", "..") or "/" in name or "\0" in name:
                continue
            mode = item.st_mode or 0
            if stat.S_ISLNK(mode) or not mode:
                try:
                    item = client.stat(canonical.rstrip("/") + "/" + name)
                except (FileNotFoundError, PermissionError):
                    continue
                mode = item.st_mode or 0
            if mode and not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
                continue
            entries.append({
                "name": name,
                "directory": stat.S_ISDIR(mode),
                "size": item.st_size or 0,
                "modified": int((item.st_mtime or 0) * 1000),
            })
    entries.sort(key=lambda item: (not item["directory"], item["name"].casefold()))
    return {"directory": canonical, "entries": entries}


def download(session: str, path: str, destination: Path) -> None:
    """The caller allocates a unique local path, independent of the remote filename."""
    temporary = None
    with _client(session, path) as client:
        metadata = client.stat(path)
        if metadata.st_mode and not stat.S_ISREG(metadata.st_mode):
            raise _RemoteError("Select a regular file.")
        try:
            with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as output:
                temporary = Path(output.name)
                if "max_concurrent_prefetch_requests" in inspect.signature(client.getfo).parameters:
                    count = client.getfo(path, output, max_concurrent_prefetch_requests=32)
                else:
                    # Older Debian releases ship Paramiko without a bounded prefetch option.
                    with client.open(path, "rb") as src:
                        shutil.copyfileobj(src, output, 256 * 1024)
                    count = output.tell()
                if metadata.st_size is not None and count != metadata.st_size:
                    raise _RemoteError("The file changed or the transfer was incomplete. Retry the download.")
            temporary.replace(destination)
        finally:
            if temporary:
                with suppress(FileNotFoundError):
                    temporary.unlink()
