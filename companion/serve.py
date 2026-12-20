"""Queuevid web player with optional loopback-only media services."""
import argparse
import base64
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
from ipaddress import IPv4Address
import json
import math
import mimetypes
import os
from pathlib import Path
import posixpath
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
from urllib.parse import unquote, urlsplit
import webbrowser

sys.dont_write_bytecode = True
import media
import remote
import dependencies

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "queuevid" if (ROOT / "queuevid" / "index.html").exists() else ROOT
MEDIA = set((
    "3g2 3gp aac ac3 aif aiff amr ape asf au avi caf dts eac3 flac flv m2ts m4a m4v "
    "rmvb divx m2v m1v m2t m2a mp2 f4v 3gpp 3gpp2 ts avc h264 h265 ivf w64 voc tta dsf mpv oga " 
    "hevc m4b mka mkv mov mp3 mp4 mpeg mpg mts mxf oga ogg ogv opus rm ts vob wav weba webm wma wmv wv"
).split())
MIMES = {
    ".js": "text/javascript", ".mjs": "text/javascript", ".webmanifest": "application/manifest+json",
    ".m4a": "audio/mp4", ".mkv": "video/x-matroska", ".mka": "audio/x-matroska",
    ".webm": "video/webm", ".weba": "audio/webm", ".opus": "audio/ogg",
    ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2",
    ".wasm": "application/wasm", ".json": "application/json",
    ".bin": "application/octet-stream", ".mp3": "audio/mpeg",
}
ASSETS = set("html js mjs css png jpg jpeg webp avif ico svg webmanifest woff woff2 ttf otf wav mp4 webm mp3 json wasm txt bin".split())
WORKERS = threading.BoundedSemaphore(2)
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8765


def host_address(value):
    if value == "localhost":
        return DEFAULT_HOST
    try:
        address = IPv4Address(value)
    except ValueError:
        raise ValueError("Enter a specific IPv4 address, for example 127.0.0.1.")
    if address.is_multicast or address.is_reserved or address.packed[0] == 0:
        raise ValueError("Use a specific IPv4 address assigned to this device.")
    return str(address)


def validate_host(host, web):
    address = host_address(host)
    if not IPv4Address(address).is_loopback and not web:
        raise ValueError("Debian folders require a loopback address (127.x.x.x). "
                         "For a network IP switch to web-only mode first (--web).")
    return address


def network_notice(host):
    if not IPv4Address(host).is_loopback:
        print("Network address selected. Anyone who can reach this IP can load the web player over HTTP. "
              "Debian folders, media services and SFTP are disabled.")


def port_number(value):
    if not str(value).isdecimal() or not 1 <= int(value) <= 65535:
        raise ValueError("Choose a port between 1 and 65535.")
    return int(value)


def authority(host, port):
    return host if port == 80 else f"{host}:{port}"


def web_assets():
    # Never expose the checkout itself on a network interface. Only the files
    # enumerated in the built player's public cache and its update pages qualify.
    files = json.loads((SITE / "build" / "assets.json").read_text())
    if not isinstance(files, list) or "index.html" not in files:
        raise ValueError("Missing web player assets. Sync the complete Git checkout.")
    return set(files) | {"sw.js", "update.html", "js/web-update.js"}


@dataclass(frozen=True)
class Source:
    path: Path
    local: bool
    identity: tuple

    def matches(self, stat):
        return self.identity == (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)


def suffix(name):
    return Path(name).suffix.lower().lstrip(".")


def known_type(path):
    return MIMES.get(path.suffix.lower()) or mimetypes.guess_type(str(path))[0] or "application/octet-stream"


def birth_ms(stat):
    seconds = getattr(stat, "st_birthtime", stat.st_ctime if os.name == "nt" else 0)
    return int(seconds * 1000)


def list_local(directory):
    path = Path(directory).expanduser() if directory else Path.home()
    if not path.is_absolute():
        raise ValueError("Enter an absolute file or folder path.")
    if path.is_file():
        single = path
        path = path.parent
        entries = [single]
    else:
        entries = path.iterdir()
    rows = []
    for child in entries:
        if child.name.startswith("."):
            continue
        try:
            is_dir = child.is_dir()
            if not is_dir and (suffix(child.name) not in MEDIA or not child.is_file()):
                continue
            stat = child.stat()
            rows.append({"name": child.name, "directory": is_dir, "path": str(child),
                         "size": stat.st_size, "modified": int(stat.st_mtime * 1000)})
        except OSError:
            continue
    return {"directory": str(path), "parent": str(path.parent), "entries": rows}


def scan_folder(directory, recursive):
    root = Path(directory).expanduser()
    if not root.is_absolute() or not root.is_dir():
        raise ValueError("Enter an accessible absolute folder path.")
    root = root.resolve()
    rows = []
    skipped = 0
    pending = [root]
    while pending:
        folder = pending.pop()
        try:
            with os.scandir(folder) as children:
                for child in children:
                    if child.name.startswith("."):
                        continue
                    try:
                        if child.is_dir(follow_symlinks=False):
                            if recursive and child.path not in ("/dev", "/proc", "/sys"):
                                pending.append(Path(child.path))
                        elif suffix(child.name) in MEDIA and child.is_file():
                            stat = child.stat()
                            rows.append({"name": child.name, "path": child.path, "folder": str(folder),
                                         "size": stat.st_size, "modified": int(stat.st_mtime * 1000),
                                         "created": birth_ms(stat), "type": known_type(Path(child.path))})
                    except OSError:
                        skipped += 1
        except OSError:
            if folder == root:
                raise
            skipped += 1
    rows.sort(key=lambda row: (row["folder"].casefold(), row["name"].casefold()))
    return {"directory": str(root), "recursive": recursive, "entries": rows, "skipped": skipped}


def reveal(path):
    if os.name == "nt":
        subprocess.Popen(["explorer.exe", "/select,", str(path)])
    elif sys.platform == "darwin":
        subprocess.Popen(["open", "-R", str(path)])
    elif shutil.which("xdg-open") and (os.getenv("DISPLAY") or os.getenv("WAYLAND_DISPLAY")):
        subprocess.Popen(["xdg-open", str(path.parent)])
    else:
        return False
    return True


class Server(ThreadingHTTPServer):
    daemon_threads = False
    # POSIX permits a prompt restart after closed connections enter TIME_WAIT.
    allow_reuse_address = os.name == "posix"

    def __init__(self, port, temporary, host=DEFAULT_HOST, web=False):
        address = validate_host(host, web)
        self.public = web_assets() if web else None
        # Static requests have no temporary files to clean up. An idle client
        # must not hold the background server open after a stop request.
        self.daemon_threads = web
        super().__init__((address, port), Handler)
        self.host = authority(address, self.server_port)
        self.origin = f"http://{self.host}"
        self.temporary = temporary
        self.sources = {}
        self.local_ids = {}
        self.source_lock = threading.Lock()

    def register(self, path, local=False, stat=None):
        stat = stat or path.stat()
        item = Source(path, local, (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns))
        with self.source_lock:
            # Reopening a recording in this running server should not accumulate
            # additional references. Replacements get a fresh, independent ID.
            old = self.local_ids.get(path) if local else None
            if old and self.sources.get(old) == item:
                return old
            key = secrets.token_urlsafe(24)
            self.sources[key] = item
            if local:
                self.local_ids[path] = key
                self.sources.pop(old, None)
            return key

    def source(self, data):
        item = self.sources.get(data["id"])
        if not item or not item.matches(item.path.stat()):
            raise ValueError("The source changed or expired. Re-open it and try again.")
        return item


class Handler(BaseHTTPRequestHandler):
    timeout = 60

    def log_message(self, *args):
        # File paths, source IDs and server details stay out of logs.
        pass

    def reply(self, status, mime, length, headers=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(length))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        private = self.command == "POST" or self.path.startswith("/api/")
        self.send_header("Cache-Control", "no-store" if private else "no-cache")
        for name, value in (headers or {}).items():
            self.send_header(name, str(value))
        self.end_headers()

    def respond(self, value, status=200):
        body = json.dumps(value).encode()
        self.reply(status, "application/json", len(body))
        self.wfile.write(body)

    def send_file(self, path, headers=None, source=None):
        with path.open("rb") as file:
            stat = os.fstat(file.fileno())
            if source and not source.matches(stat):
                return self.reply(410, "text/plain", 0)
            size = stat.st_size
            if self.command in ("GET", "HEAD"):
                if self.command == "GET" and self.headers.get("Range", "").startswith("bytes="):
                    return self.partial(file, size, known_type(path))
                headers = {"Accept-Ranges": "bytes"}
            self.reply(200, known_type(path), size, headers)
            if self.command != "HEAD":
                shutil.copyfileobj(file, self.wfile, 512 * 1024)

    def partial(self, file, size, mime):
        # The media element may request only the bytes near a seek target.
        try:
            span = re.fullmatch(r"bytes=([0-9]*)-([0-9]*)", self.headers["Range"])
            if not span or len(self.headers.get_all("Range")) != 1:
                raise ValueError
            left, right = span.groups()
            first = int(left) if left else max(0, size - int(right))
            last = min(size - 1, int(right)) if left and right else size - 1
            if first < 0 or first > last:
                raise ValueError
        except ValueError:
            return self.reply(416, mime, 0, {"Content-Range": f"bytes */{size}"})
        remaining = last - first + 1
        self.reply(206, mime, remaining, {"Content-Range": f"bytes {first}-{last}/{size}",
                                         "Accept-Ranges": "bytes"})
        file.seek(first)
        while remaining:
            data = file.read(min(remaining, 512 * 1024))
            if not data:
                break
            self.wfile.write(data)
            remaining -= len(data)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            return self.send_error(403)
        try:
            location = unquote(urlsplit(self.path).path).lstrip("/") or "index.html"
            if self.server.public is not None and (location not in self.server.public or location.startswith("api/")):
                return self.send_error(404)
            # Only an authorised POST can register a local media source.
            # No path, file name or directory is accepted on the read route.
            if location.startswith("api/"):
                if (self.headers.get("Origin", self.server.origin) != self.server.origin
                        or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"):
                    return self.reply(403, "text/plain", 0)
                token = re.fullmatch(r"/api/local/stream/([A-Za-z0-9_-]{32})", self.path)
                source = token and self.server.sources.get(token[1])
                if not source or not source.local:
                    return self.reply(404, "text/plain", 0)
                return self.send_file(source.path, source=source)
            path = (SITE / location).resolve()
            # Web-only requests cannot follow symlinks, even inside the checkout.
            if self.server.public is not None and path != SITE / location:
                return self.send_error(404)
            if (path.is_relative_to(SITE) and not path.is_relative_to(Path(__file__).parent.resolve())
                    and suffix(path.name) in ASSETS and path.is_file()
                    and not any(p.startswith(".") for p in path.relative_to(SITE).parts)):
                return self.send_file(path)
        except (BrokenPipeError, ConnectionResetError):
            return
        except (OSError, ValueError):
            pass
        self.send_error(404)

    def do_POST(self):
        if self.server.public is not None:
            return self.respond({"error": "Start Queuevid in companion mode for local folders."}, 404)
        if (self.headers.get("Host") != self.server.host
                or self.headers.get("Origin") != self.server.origin
                or self.headers.get("X-Queuevid-Request") != "1"
                or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"):
            return self.respond({"error": "Open Queuevid through its local launcher."}, 403)
        try:
            length = int(self.headers.get("Content-Length", -1))
            if length < 0 or self.headers.get("Transfer-Encoding"):
                raise ValueError("Request size is required.")
            if self.path == "/api/stage":
                return self.stage(length)
            if length > 131072:
                raise ValueError("Request too large.")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("Invalid request.")
            self.route(data)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            return
        except (OSError, ValueError) as error:
            self.respond({"error": str(error)}, 400)
        except (TypeError, OverflowError, KeyError, AttributeError):
            self.respond({"error": "Invalid request."}, 400)
        except Exception:
            self.respond({"error": "The local service could not complete this request."}, 500)

    def stage(self, length):
        if not length:
            raise ValueError("The selected file is empty.")
        path = self.server.temporary / secrets.token_hex(20)
        try:
            with path.open("xb") as file:
                while length:
                    chunk = self.rfile.read(min(1024 * 1024, length))
                    if not chunk:
                        raise ValueError("Transfer interrupted.")
                    file.write(chunk)
                    length -= len(chunk)
            self.respond({"id": self.server.register(path)})
        except Exception:
            path.unlink(missing_ok=True)
            raise

    def route(self, data):
        api = self.path
        if api == "/api/status":
            self.respond({"app": "Queuevid", "version": 1, "sftp": bool(importlib.util.find_spec("paramiko"))})
        elif api == "/api/setup/status":
            self.respond(dependencies.status())
        elif api == "/api/setup/install":
            self.respond(dependencies.install(data.get("packages")))
        elif api == "/api/local/list":
            self.respond(list_local(data.get("directory", "")))
        elif api == "/api/local/scan":
            self.respond(scan_folder(data["directory"], data.get("recursive") is True))
        elif api == "/api/local/thumbs":
            path = Path(data["path"])
            if not path.is_absolute() or suffix(path.name) not in MEDIA or not path.is_file():
                raise ValueError("Choose a local media file.")
            stat = path.stat()
            if stat.st_size != data["size"] or int(stat.st_mtime * 1000) != data["modified"]:
                raise ValueError("Source changed. Rescan the folder.")
            start = max(0, int(data["start"]))
            with WORKERS:
                video, _, _, duration = media.inspect(path, stat.st_mtime_ns)
                thumbs = []
                if video:
                    for index in range(start, min(start + 8, max(1, math.ceil(duration / 15)))):
                        seconds = index * 15
                        jpeg = media.thumbnail(path, seconds, self.connection)
                        if jpeg:
                            thumbs.append({"time": seconds, "url": "data:image/jpeg;base64," +
                                           base64.b64encode(jpeg).decode("ascii")})
                self.respond({"thumbs": thumbs, "duration": duration,
                              "more": video and (start + 8) * 15 < duration})
        elif api == "/api/remote/connect":
            self.respond(remote.connect(data["host"], int(data["port"]), data["username"],
                                        data["password"], data.get("fingerprint", "")))
        elif api == "/api/remote/list":
            folder = remote.list_files(data["session"], data.get("directory") or ".")
            base = folder["directory"]
            folder["parent"] = posixpath.dirname(base)
            for entry in folder["entries"]:
                entry["path"] = posixpath.join(base, entry["name"])
            folder["entries"] = [e for e in folder["entries"] if e["directory"] or suffix(e["name"]) in MEDIA]
            self.respond(folder)
        elif api == "/api/remote/close":
            remote.close(data["session"])
            self.respond({})
        elif api in ("/api/remote/open", "/api/local/open"):
            local = api == "/api/local/open"
            if suffix(data["path"]) not in MEDIA:
                raise ValueError("Choose an audio or video file.")
            if local:
                path = Path(data["path"]).expanduser()
                if not path.is_absolute() or not path.is_file():
                    raise ValueError("Choose a readable local file.")
            else:
                path = self.server.temporary / (secrets.token_hex(20) + Path(data["path"]).suffix)
                try:
                    remote.download(data["session"], data["path"], path)
                except Exception:
                    path.unlink(missing_ok=True)
                    raise
            info = path.stat()
            key = self.server.register(path, local, info)
            if local and data.get("reference") is True:
                return self.respond({"id": key, "size": info.st_size, "type": known_type(path),
                                     "modified": int(info.st_mtime * 1000), "created": birth_ms(info)})
            self.send_file(path, {"X-Queuevid-ID": key, "X-Queuevid-Created": birth_ms(info) if local else 0,
                                  "X-Queuevid-Modified": int(info.st_mtime * 1000)})
        elif api == "/api/locate":
            source = self.server.source(data)
            self.respond({"found": source.local and reveal(source.path)})
        elif api == "/api/frame":
            source = self.server.source(data)
            with WORKERS:
                seconds = media.frame_at(source.path, float(data["time"]), data["direction"])
            self.respond({"time": seconds})
        elif api == "/api/media":
            source = self.server.source(data)
            with tempfile.TemporaryDirectory(dir=self.server.temporary) as directory:
                with WORKERS:
                    result = media.render(source.path, data, Path(directory) / "output", self.connection)
                self.send_file(result, {"X-Queuevid-Type": result.suffix})
        else:
            self.respond({"error": "Unknown action."}, 404)


def main():
    parser = argparse.ArgumentParser(description="Queuevid local player")
    parser.add_argument("--host", type=host_address, default=DEFAULT_HOST)
    parser.add_argument("--port", type=port_number, default=DEFAULT_PORT)
    parser.add_argument("--web", action="store_true", help="serve only the built player, without media services")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    try:
        validate_host(args.host, args.web)
        network_notice(args.host)
    except ValueError as error:
        parser.error(str(error))
    if not (SITE / "index.html").is_file():
        sys.exit("Place companion beside the queuevid folder containing index.html.")
    with tempfile.TemporaryDirectory(prefix="queuevid-") as directory:
        with Server(args.port, Path(directory), args.host, args.web) as server:
            url = server.origin + "/"
            print(f"Queuevid   {url}\nPress Ctrl+C to stop and clear temporary media.", flush=True)
            if not args.no_browser:
                if shutil.which("termux-open-url"):
                    subprocess.Popen(["termux-open-url", url])
                else:
                    threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass


if __name__ == "__main__":
    main()
