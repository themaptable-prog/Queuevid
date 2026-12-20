"""Debian console and private background controls for the local Queuevid player."""

import argparse
from contextlib import contextmanager
import errno
import fcntl
import json
import os
from pathlib import Path
import select
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import webbrowser

sys.dont_write_bytecode = True
import serve


DEFAULT_PORT = 8765
STATE = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local" / "state")
CONTROL = STATE / "queuevid" / "menu.fifo"
STATUS = CONTROL.with_suffix(".json")


class WebOnly(serve.Handler):
    def do_POST(self):
        self.respond({"error": "Start Queuevid in companion mode for local folders."}, 404)


def open_browser(url):
    opener = shutil.which("termux-open-url")
    if opener:
        subprocess.Popen([opener, url])
    elif not webbrowser.open(url):
        print("Open the address above in a browser on this device.")


def describe(info):
    mode = "web only" if info["web"] else "Debian folders enabled"
    return f"http://127.0.0.1:{info['port']}/  ({mode}, PID {info['pid']})"


@contextmanager
def player(port, web):
    if not (serve.SITE / "index.html").is_file():
        raise ValueError("Place the companion folder beside index.html.")
    with tempfile.TemporaryDirectory(prefix="queuevid-") as directory:
        with serve.Server(port, Path(directory)) as server:
            if web:
                server.RequestHandlerClass = WebOnly
            yield server


def foreground(port, web, launch):
    with player(port, web) as server:
        url = server.origin + "/"
        print(f"Queuevid  {url}\nPress Ctrl+C to stop.", flush=True)
        if launch:
            threading.Thread(target=open_browser, args=(url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")


def control(stop=False):
    # A writer can connect only while the menu's server holds the private FIFO open.
    # A stale status file after a crash can never cause a signal to an unrelated PID.
    try:
        info = json.loads(STATUS.read_text())
        writer = os.open(CONTROL, os.O_WRONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    except OSError as error:
        if error.errno in (errno.ENOENT, errno.ENXIO):
            return None
        raise
    try:
        if not stat.S_ISFIFO(os.fstat(writer).st_mode):
            raise ValueError("Invalid Queuevid control file.")
        if stop:
            os.write(writer, b"X")
            poller = select.poll()
            poller.register(writer, select.POLLERR)
            if not poller.poll(10000):
                raise ValueError("Stopping after active requests finish. Check again with sh q status.")
    finally:
        os.close(writer)
    return info


def background(port, web):
    CONTROL.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with CONTROL.with_suffix(".lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError("Already starting or running. Use sh q status.")
        # The lock also permits recovery after Debian was terminated unexpectedly.
        STATUS.unlink(missing_ok=True)
        CONTROL.unlink(missing_ok=True)
        os.mkfifo(CONTROL, 0o600)
        reader = os.open(CONTROL, os.O_RDWR | os.O_NONBLOCK)
        try:
            with player(port, web) as server:
                message = json.dumps({"port": server.server_port, "pid": os.getpid(), "web": web})
                pending = STATUS.with_suffix(".tmp")
                pending.write_text(message)
                pending.replace(STATUS)
                print(message, flush=True)
                os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
                while True:
                    ready, _, _ = select.select([reader, server], [], [])
                    if reader in ready and os.read(reader, 1) == b"X":
                        break
                    if server in ready:
                        server.handle_request()
        finally:
            STATUS.unlink(missing_ok=True)
            CONTROL.unlink(missing_ok=True)
            fcntl.flock(lock, fcntl.LOCK_UN)
            os.close(reader)  # Acknowledge stop after port release and temporary file cleanup.


def start(port, web):
    command = [sys.executable, str(Path(__file__).resolve()), "_serve", "--port", str(port)]
    if web:
        command.append("--web")
    process = subprocess.Popen(command, start_new_session=True, stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    with process.stdout as pipe:
        if not select.select([pipe], [], [], 15)[0]:
            process.terminate()
            raise ValueError("Startup timed out. Try sh q run to see server messages.")
        line = pipe.readline()
    if not line.startswith("{"):
        raise ValueError(line.strip() or "Startup failed. Try sh q run to see server messages.")
    print("Running silently at", describe(json.loads(line)))


def act(action, port, web, launch=True):
    if action == "run":
        foreground(port or DEFAULT_PORT, bool(web), launch)
        return
    info = control(stop=action in ("stop", "restart"))
    if action == "restart" or (action == "start" and not info):
        previous = info or {}
        start(port or previous.get("port", DEFAULT_PORT),
              web if web is not None else previous.get("web", False))
    elif not info:
        print("No background player. Use sh q start.")
    elif action == "stop":
        print("Background player stopped.")
    else:
        print("Running silently at", describe(info), flush=True)
        if action == "open":
            open_browser(f"http://127.0.0.1:{info['port']}/")


def port_number(value):
    if not value.isdecimal() or not 1 <= int(value) <= 65535:
        raise ValueError("Choose a port between 1 and 65535.")
    return int(value)


def menu(port, web):
    info = control()
    port = port or (info or {}).get("port", DEFAULT_PORT)
    if web is None:
        web = (info or {}).get("web", False)
    while True:
        info = control()
        print("\nQueuevid • Debian")
        print("Background:", describe(info) if info else "stopped")
        print("Launch mode:", "web only" if web else "companion with Debian folders", f"• port {port}")
        print("  1  Run and open browser")
        print("  2  Run without opening browser")
        print("  3  Start silently in background")
        print("  4  Open background player")
        print("  5  Restart silently")
        print("  6  Stop background player")
        print("  7  Change launch port")
        print("  8  Switch launch mode")
        print("  9  Refresh status")
        print("  0  Exit menu (keep server running)")
        choice = input("Choose an option > ").strip().lower()
        try:
            if choice in ("0", "q", "quit", "exit"):
                return
            if choice == "7":
                port = port_number(input("New port > ").strip())
            elif choice == "8":
                web = not web
            elif choice == "9":
                continue
            elif choice in ("1", "2"):
                foreground(port, web, choice == "1")
            elif choice in ("3", "4", "5", "6"):
                act({"3": "start", "4": "open", "5": "restart", "6": "stop"}[choice], port, web)
            else:
                print("Choose 0 to 9.")
        except (OSError, ValueError) as error:
            print(error)


def main():
    parser = argparse.ArgumentParser(prog="sh q", description="Queuevid on Debian")
    parser.add_argument("action", nargs="?", default="menu",
                        metavar="{menu,run,start,status,open,restart,stop}")
    parser.add_argument("--port", type=port_number, help="local port, default 8765")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--web", action="store_true", default=None, help="serve only the web player")
    modes.add_argument("--companion", action="store_false", dest="web", help="enable Debian folders")
    parser.add_argument("--no-browser", action="store_true", help="skip opening the browser with run")
    args = parser.parse_args()
    if args.action == "_serve":
        signal.signal(signal.SIGTERM, signal.default_int_handler)
        background(args.port or DEFAULT_PORT, bool(args.web))
    elif args.action == "menu":
        menu(args.port, args.web)
    elif args.action in ("run", "start", "status", "open", "restart", "stop"):
        act(args.action, args.port, args.web, not args.no_browser)
    else:
        parser.error("Choose menu, run, start, status, open, restart or stop.")


if __name__ == "__main__":
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        print()
    except (OSError, ValueError) as error:
        print(error, flush=True)
        sys.exit(1)
