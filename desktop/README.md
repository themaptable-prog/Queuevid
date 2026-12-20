# Queuevid for Windows

## Install or update

The **Setup** EXE installs Queuevid under the current user’s Programs folder and creates desktop and Start menu shortcuts. The **Portable** EXE unpacks its own runtime into a temporary folder each time it runs. Both editions include the player and decoder for offline playback.

Install this release once, or replace the previous portable file after closing Queuevid. Earlier editions need that first manual upgrade. For subsequent releases, go to **Settings → Check for updates** while online, then choose **Update and restart** when ready. The Windows player checks published GitHub Releases for a newer date and daily build number. It verifies the matching EXE against the SHA-256 digest GitHub reports before installation.

Queuevid uses Windows PowerShell 5.1 to finish the update after the player closes. The installer updates the current user’s copy. Portable updates need write permission beside the original EXE and keep the previous file with a `.previous-<version>.bak` suffix. If the helper cannot run on a managed computer, close Queuevid and install the matching EXE from [Queuevid Releases](https://github.com/themaptable-prog/Queuevid/releases). The supplied packages are unsigned.

## Playback while minimised or locked

Turn on **Continue playing in the background** in Settings. Start playback and minimise the window or lock Windows. Both desktop editions request that the computer stays active while the display may switch off. Pausing, stopping or closing the player releases the request. Sleep and hibernation interrupt playback.

## Publish from GitHub Actions

1. Sync the entire Pages source, including `.github/workflows/windows-release.yml`, to the repository’s default branch. Keep the Windows executables out of the source branch. Check that the workflow and the built player are present on GitHub.
2. For a future version, run `npm ci`, `npm run release` and `npm test` in the project root before syncing. The release command increments the public date version once. A normal `npm run build` keeps it unchanged. The supplied files already have a release number.
3. In [Actions](https://github.com/themaptable-prog/Queuevid/actions/workflows/windows-release.yml), open **Publish Queuevid for Windows → Run workflow**. Choose the branch containing the tested build. Enter its exact public tag, for example `v2026.21.12.1`. Confirm **Run workflow**.
4. The manual workflow compares the rebuilt site to the checked-in files, checks the Electron download, builds both Windows editions and creates a new draft release at the selected commit. It checks both uploaded asset digests before publishing. Only the publish job needs permission to write repository contents. Existing tags and releases stop the workflow. If an upload leaves a draft, inspect the draft and both attachments before publishing.

## Publish the supplied executables manually

As an alternative to the workflow, open [New release](https://github.com/themaptable-prog/Queuevid/releases/new) and create the matching tag on the commit containing the player. Attach both supplied files with their original names. For `v2026.21.12.1` these are `Queuevid-Setup-2026.21.12.1-x64.exe` and `Queuevid-Portable-2026.21.12.1-x64.exe`. Publish as a regular release so the desktop updater can find it. Keep existing releases available for previous web builds.

## Rebuild locally

Use Node.js 24, Python 3.10+, NSIS 3 and the [Windows x64 Electron 45.8.2 runtime](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip). Verify SHA-256 `995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3` and extract the runtime as a sibling folder named `runtime`. Run these commands from the project root in a POSIX shell with fresh sibling folders for the decoder and stage.

```sh
npm ci
npm test
npm run build
mkdir ../decoder
cp codecs/ffmpeg-core-0.12.10.js ../decoder/ffmpeg-core.js
gzip -dc codecs/ffmpeg-core-0.12.10.bin > ../decoder/ffmpeg-core.wasm
node desktop/brand.mjs ../runtime/electron.exe favicon.ico ../Queuevid.exe
python3 desktop/prepare.py ../runtime ../Queuevid.exe ../decoder ../stage
python3 desktop/compile.py ../stage
```

The compiler uses `makensis` on PATH and writes both EXEs to the staging folder. Add `--small-download` to the compile command for slower LZMA compression. See CODECS.txt and the licence files for runtime components.
