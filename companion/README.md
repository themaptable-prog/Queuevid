# Queuevid local companion

Debian uses the same Git checkout as the published player. Keep the companion folder beside `index.html`. The built-in playback engine works offline. Only advanced exports, some frame inspections and SFTP require optional system tools.

## Windows

Install the published player in Chrome for offline use. To run the optional local Python companion instead, follow these steps.

1. Install Python 3.10 or later. For companion clip exports, install FFmpeg 6 or later with the H.264 encoder libx264 and ffprobe. Put both executables on your PATH or inside a new `companion/bin` folder.
2. For SFTP, run `py -3 -m pip install "paramiko>=3.3"` once in a terminal. If your Python installation uses the `python` command, use `python -m pip install "paramiko>=3.3"`.
3. Double-click `Queuevid.cmd` in this folder. The browser opens [Queuevid on this device](http://127.0.0.1:8765/).

## Android with Termux

From Termux, run each command on its own line. Grant shared storage access when prompted.

```sh
pkg install python ffmpeg
termux-setup-storage
```

## Debian, including Debian in Termux

Use Python 3.10 or later. From the root of the synced Queuevid repository run

```sh
sh q
```

Choose **1** to launch with the browser, **2** to run in the foreground without opening a browser, or **3** for a silent background launch. Choose **0** to exit the menu. Use **4** to open the running player, **5** to restart and **6** to stop it. **9** refreshes status.

### Change the address

Option **7** saves the port, **8** switches the default mode between companion and web only, **10** saves the IPv4 address and **11** restores the [original local address](http://127.0.0.1:8765/) and companion mode. The menu shows both the current player and the next launch. Choose **5** to apply a change to a running background player, then **4** to open it. The settings live in `$XDG_STATE_HOME/queuevid/defaults.json` or `~/.local/state/queuevid/defaults.json` outside the Git checkout.

For example, save a different local address and start or restart the background player.

```sh
sh q config --host 127.0.0.2 --port 8766
sh q restart
sh q open
```

Use a loopback address such as `127.0.0.1` or `127.0.0.2` to keep the companion on this device. The launcher maps `localhost` to `127.0.0.1`. Browsers store libraries, permissions, preferences and offline copies separately for each IP and port. Return to the original address in the same browser profile to access its previous library.

To share only the web player on a trusted network, choose **8** for web only before **10**, or use `sh q run --web --host 192.168.1.20` with your device’s actual IPv4 address. Anyone who can reach that address can load the player over plain HTTP. The server exposes only the built player and its public assets. Debian folders, SFTP, system tools and companion exports are disabled. Installation and offline caching may be unavailable over HTTP on a network address. Wildcard addresses such as `0.0.0.0` are rejected.

### Commands

Arguments on `run`, `start` and `restart` apply to that launch. Use `config` or the menu to change future defaults.

| Command | Action |
| --- | --- |
| `sh q config` | Show saved launch options |
| `sh q config --host 127.0.0.2 --port 8766` | Save a new address and port |
| `sh q reset` | Restore 127.0.0.1, port 8765 and companion mode |
| `sh q run` | Start in the foreground using saved options |
| `sh q run --no-browser` | Start in the terminal and print the address |
| `sh q start` | Run silently in the background |
| `sh q status` | Show the managed player's address and mode |
| `sh q open` | Open the managed player |
| `sh q restart` | Apply changed defaults, otherwise reuse the running settings |
| `sh q stop` | Stop the managed player |
| `sh q start --web --port 8766` | Run silently in web-only mode on a different port |
| `sh q restart --host 127.0.0.1 --companion` | Restart with Debian folder access |

The menu manages one background server per Debian user. Keep Debian itself running. Use **Ctrl+C** in the original terminal to stop an older foreground server before starting on the same port. Web-only mode disables the Debian folder and SFTP APIs.

To update the app, sync the existing Git checkout. For a background server run `sh q restart`. For a foreground server press **Ctrl+C** and run `sh q` again. Open the same local address and use **Settings → Check local files**.

For a first installation with Git, run

```sh
git clone https://github.com/themaptable-prog/Queuevid.git
cd Queuevid
sh q
```

Open **Settings → Playback and Debian tools**. Choose **Install Debian FFmpeg** for companion clip exports or **Install SFTP support** for remote folders. The companion asks Debian to install only the chosen package and its dependencies. A Debian root session can proceed directly. A desktop with PolicyKit can present a system authorisation dialog. In a headless, unprivileged Debian session, an administrator must install the requested package or start the companion with the necessary permissions. No credentials are entered into a web form for this installation.

In **Open media ▾ → Browse by full path**, enter a directory visible to Debian (for example `/storage/emulated/0/Movies` when shared storage is mounted). Use **Queue → Play this folder** for temporary playback. Choose **Library → Add this folder** to save it, or **Review → Add this folder** for the review list. **Include subfolders** also indexes media in nested directories. To rescan a saved library directory, open the folder menu and select its saved path. The companion can also run directly in Termux via `sh companion/queuevid.sh`. The in-app APT installer is for Debian.

## Linux and macOS

Install Python 3.10 or later. For companion clip exports, add FFmpeg 6 or later and ffprobe. For optional SFTP, install `paramiko>=3.3` in the Python environment used by the launcher. From the extracted site directory run `sh companion/queuevid.sh`.

## Using the companion

- Keep the terminal open for a foreground launch. Press **Ctrl+C** there to stop the server and remove temporary media. If port 8765 is in use, run `python3 companion/serve.py --port 8766` from the site directory. On Windows use `py -3` in place of `python3`.
- Queuevid reads local files in ranges as you play or seek. Use the local location picker and enter a full path to a folder or file. Choose one or more files. Queuevid can reveal these sources in Explorer or Finder, open their folder on desktop Linux, or highlight them in the local picker. The regular browser file chooser conceals the original absolute path.
- To open an SFTP location, enter a hostname, port, username, password and optional folder. Compare the first connection's SHA256 fingerprint with the one supplied by the server owner, then choose **Trust & connect**. The companion remembers that key in `~/.queuevid/known_hosts.sqlite3`. A changed server key blocks sign-in. The recent list stores the address, folder and username locally. Passwords are used for the current connection only. Closing the picker ends the connection. Idle sessions expire after 15 minutes.
- SFTP reads are download-first. The companion downloads each selection before playback. It also stages ordinary browser-selected files locally the first time an FFmpeg operation needs them. Allow space for these temporary files and exported clips. A normal shutdown removes the companion's temporary copies. Browser storage and files saved through downloads have their own lifetimes.
- Exact export re-encodes video as H.264 MP4 and audio as AAC. Audio-only clips use M4A. Fast copy uses Matroska and can start at an earlier keyframe. FFmpeg runs locally.
- The companion defaults to 127.0.0.1. Start it on the device running Queuevid. Direct launches with `python3 companion/serve.py` accept `--host`, `--port` and `--web` without changing the Debian menu defaults.
