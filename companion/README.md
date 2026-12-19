# Queuevid local companion

Extract the full archive. Keep this folder beside the site's `index.html` or beside a `queuevid` folder containing the site. The companion runs a local copy of Queuevid on the same device as your files. Use the address it opens for SFTP, desktop file location, FFmpeg clipping and conversion. The GitHub Pages address and the local address have separate browser storage.

## Windows

1. Install Python 3.10 or later. To enable FFmpeg features, install FFmpeg 6 or later with the H.264 encoder libx264 and ffprobe. Put both executables on your PATH or inside a new `companion/bin` folder.
2. For SFTP, run `py -3 -m pip install "paramiko>=3.3"` once in a terminal. If your Python installation uses the `python` command, use `python -m pip install "paramiko>=3.3"`.
3. Double-click `Queuevid.cmd` in this folder. The browser opens [Queuevid on this device](http://127.0.0.1:8765/).

## Android with Termux

From Termux, run each command on its own line. Grant shared storage access when prompted.

```sh
pkg install python ffmpeg
termux-setup-storage
```

For SFTP on Android, the simplest setup is to run the companion in your existing Debian environment inside Termux. At the Debian prompt install the tools and Paramiko in a virtual environment once. Run the following commands from your Debian account. The package installation step requires the Debian package manager's usual privileges.

```sh
apt install python3 python3-venv ffmpeg
python3 -m venv ~/.queuevid-env
~/.queuevid-env/bin/python -m pip install "paramiko>=3.3"
```

From the extracted site directory run `~/.queuevid-env/bin/python companion/serve.py` in Debian or `sh companion/queuevid.sh` directly in Termux. If the browser does not launch automatically, open the printed address on this device. In the local location dialog, enter a complete shared folder path such as `/storage/emulated/0/Movies`. The app can access folders your environment has permission to read.

## Linux and macOS

Install Python 3.10 or later, FFmpeg 6 or later and ffprobe. For optional SFTP, install `paramiko>=3.3` in the Python environment used by the launcher. From the extracted site directory run `sh companion/queuevid.sh`.

## Using the companion

- Keep the terminal open while you use local features. Press **Ctrl+C** there to stop the server and remove temporary media. If port 8765 is in use, run `python3 companion/serve.py --port 8766` from the site directory. On Windows use `py -3` in place of `python3`.
- Use the local location picker and enter a full path to a folder or file. Choose one or more files. Queuevid can reveal these sources in Explorer or Finder, open their folder on desktop Linux, or highlight them in the local picker. The regular browser file chooser conceals the original absolute path.
- To open an SFTP location, enter a hostname, port, username, password and optional folder. Compare the first connection's SHA256 fingerprint with the one supplied by the server owner, then choose **Trust & connect**. The companion remembers that key in `~/.queuevid/known_hosts.sqlite3`. A changed server key blocks sign-in. The recent list stores the address, folder and username locally. Passwords are used for the current connection only. Closing the picker ends the connection. Idle sessions expire after 15 minutes.
- SFTP reads are download-first. The companion downloads each selection before playback. It also stages ordinary browser-selected files locally the first time an FFmpeg operation needs them. Allow space for these temporary files and exported clips. A normal shutdown removes the companion's temporary copies. Browser storage and files saved through downloads have their own lifetimes.
- Exact export re-encodes video as H.264 MP4 and audio as AAC. Audio-only clips use M4A. Fast copy uses Matroska and can start at an earlier keyframe. Full-file compatibility conversion may take time on phones or long recordings. FFmpeg runs locally.
- The server binds to 127.0.0.1. Launch it on the device running Queuevid. Only the optional SFTP source requires a reachable remote host after setup.
