# Queuevid Windows downloads

## Playback while minimised or locked

Turn on **Continue playing in the background** in Settings. Start playback and minimise the window or lock Windows. Both the installer and portable editions ask Windows to keep Queuevid running during playback while allowing the display to switch off. Pausing, stopping, disabling background playback or closing Queuevid releases the request. Closing the app, forcing sleep or hibernating the computer interrupts playback.

## Publish the supplied Windows files

The web player links directly to two assets on the GitHub Release tagged `v1.4.0`. The browser downloads each EXE from GitHub when selected. The Pages ZIP and the offline web cache contain the player and omit the Windows binaries.

1. Extract the GitHub Pages ZIP into the Queuevid repository and sync the files to the branch used for Pages. If you previously published the version 1.2 split installers, you can remove the old `windows/` package directory after testing the new downloads.
2. Open [New release for Queuevid](https://github.com/themaptable-prog/Queuevid/releases/new). Choose or create the tag `v1.4.0` on the commit containing this build. Enter `Queuevid 1.4.0` as the title.
3. Attach both EXEs to the release with these exact filenames.

   - `Queuevid-Setup-1.4.0-x64.exe`
   - `Queuevid-Portable-1.4.0-x64.exe`

4. Select **Publish release**. Open Queuevid online, choose **Settings → Install or download Queuevid** and test both Windows links.

Keep each published tag and its attachments available for users who still have that player version cached. For a fork, update the repository URL in `js/downloads.js` before running the site build.

## Rebuild the Windows files from source

The supplied EXEs are ready to publish. To build your own, use Node.js, Python 3.10+, NSIS 3.11 and the Windows x64 Electron runtime. Start in the site root.

1. Run `npm install` then `npm run build`.
2. Extract [Electron 45.8.2 for Windows x64](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip) into a separate sibling directory named `runtime`. The ZIP SHA-256 is `995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3`.
3. Extract the `dist/umd` directory of [@ffmpeg/core 0.12.10](https://registry.npmjs.org/@ffmpeg/core/-/core-0.12.10.tgz) as a sibling directory called `codecs`. The playback module records both file hashes.
4. Use the following commands in a POSIX shell with a fresh staging directory.

```sh
node desktop/brand.mjs ../runtime/electron.exe favicon.ico ../Queuevid.exe
python3 desktop/prepare.py ../runtime ../Queuevid.exe ../codecs ../stage
python3 desktop/compile.py ../stage
python3 build/package.py
```

The compiler uses `makensis` on PATH and writes both EXEs to the staging directory. The portable launcher extracts into a private temporary directory and waits for the player to close. The installer places the app under the current user's local Programs directory. The packages are unsigned. See CODECS.txt and the included licence files for the runtime components.
