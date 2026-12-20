# Queuevid 1.5.0 local companion

Use the single-file launcher described below or extract the full archive. Keep this folder beside the site's `index.html` or beside a `queuevid` folder containing the site. The companion runs a local copy of Queuevid on the same device as your files. Use the address it opens for SFTP, desktop file location, FFmpeg clipping and conversion. The GitHub Pages address and the local address have separate browser storage.

Queuevid includes a decoder for playback, including many WMV files. Install system FFmpeg only if you want the companion to export clips or make full playback copies.

## Windows

For the self-contained Windows player, use the Windows setup or portable EXE from the GitHub Pages download menu. The instructions below apply to the optional Python companion.

### Windows Python companion

1. Install Python 3.10 or later. For companion exports and conversions, install FFmpeg 6 or later with the H.264 encoder libx264 and ffprobe. Put both executables on your PATH or inside a new `companion/bin` folder.
2. For SFTP, run `py -3 -m pip install "paramiko>=3.3"` once in a terminal. If your Python installation uses the `python` command, use `python -m pip install "paramiko>=3.3"`.
3. Double-click `Queuevid.cmd` in this folder. The browser opens [Queuevid on this device](http://127.0.0.1:8765/).

## Android with Termux

From Termux, run each command on its own line. Grant shared storage access when prompted.

```sh
pkg install python ffmpeg
termux-setup-storage
```

## Debian, including Debian in Termux

Use Python 3.10 or later. From the extracted Queuevid directory run

```sh
sh q
```

Choose **1** to launch with the browser, **2** to run in the foreground without opening a browser, or **3** for a silent background launch. Choose **0** to exit the menu. Open [the local player](http://127.0.0.1:8765/) or use option **4**. Use **5** to restart and **6** to stop the silent process. **7** changes the next launch port, **8** switches between companion mode and the web-only player, and **9** refreshes status.

| Command | Action |
| --- | --- |
| `sh q run` | Start normally with Debian folder access |
| `sh q run --no-browser` | Start in the terminal and print the address |
| `sh q start` | Run silently in the background |
| `sh q status` | Show the managed player's address and mode |
| `sh q open` | Open the managed player |
| `sh q restart` | Restart with the previous mode and port |
| `sh q stop` | Stop the managed player |
| `sh q start --web --port 8766` | Run silently in web-only mode on a different port |
| `sh q restart --companion` | Restart with Debian folder access |

The menu manages one background server per Debian user. Keep Debian itself running. Use **Ctrl+C** in the original terminal to stop an older foreground server before starting on the same port. Web-only mode disables the Debian folder and SFTP APIs.

To upgrade, run `sh q stop` in the old folder or stop the foreground server with **Ctrl+C**. Extract the new Debian ZIP, run `sh q` in its folder and start the player. Reopen the same local address to keep using your browser library.

The optional single-file launcher still runs with `python3 Queuevid.pyz`. It extracts into `$XDG_DATA_HOME/queuevid/releases` or `~/.local/share/queuevid/releases`. For its menu use `python3 Queuevid.pyz --menu`. The original `python3 companion/serve.py` command also works.

Open **Settings → Playback codecs & companion setup**. Choose **Install Debian FFmpeg** for companion exports and conversions or **Install SFTP support** for remote folders. The companion asks Debian to install only the chosen package and its dependencies. A Debian root session can proceed directly. A desktop with PolicyKit can present a system authorisation dialog. In a headless, unprivileged Debian session, an administrator must install the requested package or start the companion with the necessary permissions. No credentials are entered into a web form for this installation.

In **Locations → Browse by full path**, enter a directory visible to Debian (for example `/storage/emulated/0/Movies` when shared storage is mounted). Choose **Add this folder to library**. **Include subfolders** also indexes media in nested directories. You can rescan the saved directory from Locations. The companion can also run directly in Termux via `sh companion/queuevid.sh`. The in-app APT installer is for Debian.

## Linux and macOS

Install Python 3.10 or later. For companion exports and conversions, add FFmpeg 6 or later and ffprobe. For optional SFTP, install `paramiko>=3.3` in the Python environment used by the launcher. From the extracted site directory run `sh companion/queuevid.sh`.

## Using the companion

- Keep the terminal open for a foreground launch. Press **Ctrl+C** there to stop the server and remove temporary media. If port 8765 is in use, run `python3 companion/serve.py --port 8766` from the site directory. On Windows use `py -3` in place of `python3`.
- Use the local location picker and enter a full path to a folder or file. Choose one or more files. Queuevid can reveal these sources in Explorer or Finder, open their folder on desktop Linux, or highlight them in the local picker. The regular browser file chooser conceals the original absolute path.
- To open an SFTP location, enter a hostname, port, username, password and optional folder. Compare the first connection's SHA256 fingerprint with the one supplied by the server owner, then choose **Trust & connect**. The companion remembers that key in `~/.queuevid/known_hosts.sqlite3`. A changed server key blocks sign-in. The recent list stores the address, folder and username locally. Passwords are used for the current connection only. Closing the picker ends the connection. Idle sessions expire after 15 minutes.
- SFTP reads are download-first. The companion downloads each selection before playback. It also stages ordinary browser-selected files locally the first time an FFmpeg operation needs them. Allow space for these temporary files and exported clips. A normal shutdown removes the companion's temporary copies. Browser storage and files saved through downloads have their own lifetimes.
- Exact export re-encodes video as H.264 MP4 and audio as AAC. Audio-only clips use M4A. Fast copy uses Matroska and can start at an earlier keyframe. Full-file compatibility conversion may take time on phones or long recordings. FFmpeg runs locally.
- The server binds to 127.0.0.1. Launch it on the device running Queuevid. Only the optional SFTP source requires a reachable remote host after setup.
