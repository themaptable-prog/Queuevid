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
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import webbrowser

sys.dont_write_bytecode = True
import serve


DEFAULTS = {"host": serve.DEFAULT_HOST, "port": serve.DEFAULT_PORT, "web": False}
STATE = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local" / "state")
CONTROL = STATE / "queuevid" / "menu.fifo"
STATUS = CONTROL.with_suffix(".json")
CONFIG = CONTROL.parent / "defaults.json"


def settings(base, host=None, port=None, web=None):
    if web is None:
        web = base["web"]
    if host is None:
        host = base["host"]
    if port is None:
        port = base["port"]
    if not isinstance(web, bool) or not isinstance(host, str):
        raise ValueError("Invalid Queuevid defaults. Use sh q reset.")
    return {"host": serve.validate_host(host, web), "port": serve.port_number(port), "web": web}


def saved():
    try:
        data = json.loads(CONFIG.read_text())
    except FileNotFoundError:
        return DEFAULTS
    except ValueError:
        raise ValueError("Invalid Queuevid defaults. Use sh q reset.")
    if not isinstance(data, dict) or set(data) != set(DEFAULTS):
        raise ValueError("Invalid Queuevid defaults. Use sh q reset.")
    return settings(DEFAULTS, **data)


def revision():
    # Re-saving identical defaults should also clear temporary overrides.
    try:
        return CONFIG.stat().st_mtime_ns
    except FileNotFoundError:
        return 0


def save(options):
    CONFIG.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=CONFIG.parent, delete=False) as pending:
        json.dump(options, pending)
    Path(pending.name).replace(CONFIG)
    print("Saved for future launches. Use restart to change a running background player.")
    return options


def address(info):
    # Status files created by an older launcher always used 127.0.0.1.
    return "http://" + serve.authority(info.get("host", serve.DEFAULT_HOST), info["port"]) + "/"


def describe(info):
    mode = "web only" if info["web"] else "Debian folders enabled"
    if "pid" in info:
        mode += f", PID {info['pid']}"
    return f"{address(info)}  ({mode})"


def open_browser(url):
    opener = shutil.which("termux-open-url")
    if opener:
        subprocess.Popen([opener, url])
    elif not webbrowser.open(url):
        print("Open the address above in a browser on this device.")


@contextmanager
def player(options):
    if not (serve.SITE / "index.html").is_file():
        raise ValueError("Place the companion folder beside index.html.")
    with tempfile.TemporaryDirectory(prefix="queuevid-") as directory:
        with serve.Server(temporary=Path(directory), **options) as server:
            yield server


def foreground(options, launch):
    serve.network_notice(options["host"])
    with player(options) as server:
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


def background(options):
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
            with player(options) as server:
                message = json.dumps({**options, "pid": os.getpid(), "revision": revision()})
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


def start(options):
    serve.network_notice(options["host"])
    command = [sys.executable, str(Path(__file__).resolve()), "_serve",
               "--host", options["host"], "--port", str(options["port"])]
    if options["web"]:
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


def act(action, options=None):
    info = control(stop=action == "stop")
    if action == "restart":
        if info:
            old = (info.get("host", serve.DEFAULT_HOST), info["port"])
            new = (options["host"], options["port"])
            if new != old:
                # Catch occupied ports and mistyped network IPs before dropping
                # a working player, including any active playback.
                with socket.socket() as probe:
                    probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    probe.bind(new)
            control(stop=True)
        start(options)
    elif action == "start" and not info:
        start(options)
    elif not info:
        print("No background player. Use sh q start.")
    elif action == "stop":
        print("Background player stopped.")
    else:
        print("Running silently at", describe(info), flush=True)
        if action == "open":
            open_browser(address(info))
        elif action == "start" and any(info.get(key, DEFAULTS[key]) != value
                                       for key, value in options.items()):
            print("Use restart to apply the new launch settings.")


def menu(options):
    while True:
        info = control()
        print("\nQueuevid • Debian")
        print("Background:", describe(info) if info else "stopped")
        print("Next launch:", describe(options))
        serve.network_notice(options["host"])
        print("  1  Run and open browser")
        print("  2  Run without opening browser")
        print("  3  Start silently in background")
        print("  4  Open background player")
        print("  5  Restart silently")
        print("  6  Stop background player")
        print("  7  Change default port")
        print("  8  Switch default mode (companion or web only)")
        print("  9  Refresh status")
        print(" 10  Change default IP address")
        print(" 11  Restore defaults (127.0.0.1, port 8765, companion)")
        print("  0  Exit menu (keep server running)")
        choice = input("Choose an option > ").strip().lower()
        try:
            if choice in ("0", "q", "quit", "exit"):
                return
            if choice == "7":
                options = save(settings(options, port=input("New port > ").strip()))
            elif choice == "8":
                options = save(settings(options, web=not options["web"]))
            elif choice == "9":
                continue
            elif choice == "10":
                print("Use 127.x.x.x for this device. A specific network IP shares the player "
                      "over HTTP with other devices and requires web-only mode.")
                options = save(settings(options, host=input("New IPv4 address > ").strip()))
            elif choice == "11":
                options = save(DEFAULTS)
            elif choice in ("1", "2"):
                foreground(options, choice == "1")
            elif choice in ("3", "4", "5", "6"):
                act({"3": "start", "4": "open", "5": "restart", "6": "stop"}[choice], options)
            else:
                print("Choose 0 to 11.")
        except (OSError, ValueError) as error:
            print(error)


def main():
    parser = argparse.ArgumentParser(prog="sh q", description="Queuevid on Debian")
    parser.add_argument("action", nargs="?", default="menu",
                        metavar="{menu,run,start,status,open,restart,stop,config,reset}")
    parser.add_argument("--host", type=serve.host_address, help="IPv4 address, default 127.0.0.1")
    parser.add_argument("--port", type=serve.port_number, help="local port, default 8765")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--web", action="store_true", default=None, help="serve only the web player")
    modes.add_argument("--companion", action="store_false", dest="web", help="enable Debian folders")
    parser.add_argument("--no-browser", action="store_true", help="skip opening the browser with run")
    args = parser.parse_args()
    if args.action == "_serve":
        signal.signal(signal.SIGTERM, signal.default_int_handler)
        background(settings(DEFAULTS, args.host, args.port, args.web))
        return
    if args.action in ("status", "open", "stop"):
        act(args.action)
        return
    if args.action == "reset":
        print("Defaults:", describe(save(DEFAULTS)))
        return

    defaults = saved()
    if args.action == "restart":
        # Retain one-off overrides unless new defaults have been saved.
        info = control()
        if info and info.get("revision", 0) == revision():
            defaults = {key: info.get(key, value) for key, value in DEFAULTS.items()}
    options = settings(defaults, args.host, args.port, args.web)
    if args.action == "config":
        if any(value is not None for value in (args.host, args.port, args.web)):
            save(options)
        print("Defaults:", describe(options))
        serve.network_notice(options["host"])
    elif args.action == "menu":
        menu(options)
    elif args.action == "run":
        foreground(options, not args.no_browser)
    elif args.action in ("start", "restart"):
        act(args.action, options)
    else:
        parser.error("Choose menu, run, start, status, open, restart, stop, config or reset.")


if __name__ == "__main__":
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        print()
    except (OSError, ValueError) as error:
        print(error, flush=True)
        sys.exit(1)
