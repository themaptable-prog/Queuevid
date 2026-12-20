# Queuevid for Windows

For offline playback, open [Queuevid](https://themaptable-prog.github.io/Queuevid/) and choose **Settings → Install or download Queuevid → Install from Chrome or Edge**. You can also run the [source](../README.md) locally with Python. Neither option requires a Windows build.

## Get a Windows build on demand

The optional GitHub Actions workflow produces an unsigned installer and a portable EXE for x64 Windows 10 and 11. Executables are separate from the Pages source. The default run creates a temporary download and leaves GitHub Releases unchanged.

1. Sign in to GitHub and open [Build Queuevid for Windows](https://github.com/themaptable-prog/Queuevid/actions/workflows/windows-release.yml). If a successful run for the version you want still has an artifact, skip to step 4.
2. GitHub requires [write access to start a run](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow). Without it, [fork Queuevid](https://github.com/themaptable-prog/Queuevid/fork). In your fork, review the workflow and enable GitHub Actions in the **Actions** tab if prompted. Use **Sync fork** first if your copy is out of date.
3. Open **Actions → Build Queuevid for Windows → Run workflow** in the repository you can write to. Select the default branch, leave **Publish** unchecked and the tag empty, then choose **Run workflow**. GitHub builds from that commit. You don't need a local compiler or a personal access token.
4. Open the completed run and find **Artifacts** on its summary page. [Download](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) the `queuevid-windows-…` ZIP and extract it. Downloads require a signed-in account with read access. The workflow requests seven days of retention. Anyone with the required access can download the artifact during that time.

Use only a run from a repository and commit you trust. GitHub Actions availability, limits and billing depend on the account hosting the run.

## Install or update

**Queuevid-Setup** installs for the current Windows user and adds Start menu and desktop shortcuts. **Queuevid-Portable** unpacks its runtime into a temporary folder each time it runs. Both include the player and decoder for offline playback.

To update a personal build, sync the source and run the workflow again. Close Queuevid and run the new installer or replace the portable file. **Settings → Check for updates** looks for official [GitHub Releases](https://github.com/themaptable-prog/Queuevid/releases) only. A successful personal build never creates an update for other installations.

When an official release is available, **Update and restart** verifies the matching EXE against the SHA-256 digest GitHub reports. Windows PowerShell 5.1 completes the update after the player closes. The portable edition needs write permission beside its original EXE and keeps a backup with a `.previous-<version>.bak` suffix.

## Player windows

The app starts in an 880 × 535 resizable window. **New player** opens a separate window with its own queue, and **Play in new window** opens another recording without stopping the first. **Pop out** separates the current player from the media lists. Each open window has its own playback controls. Use the original window for desktop updates and close other players before restarting.

## Playback while minimised or locked

Turn on **Continue playing in the background** in Settings. Start playback and minimise the window or lock Windows. Both desktop editions request that the computer stays active while the display may switch off. Pausing, stopping or closing the player releases the request. Sleep and hibernation interrupt playback.

## Optional official release

1. Sync the full Pages source, including `.github/workflows/windows-release.yml`, to the official repository’s default branch. Keep both EXEs out of the branch. To prepare a **new** version, run `npm ci`, `npm run release` and `npm test` before syncing. A normal `npm run build` keeps the existing release number.
2. With write access to the official repository, open **Actions → Build Queuevid for Windows → Run workflow**. Select the default branch. Only when publishing a public release, check **Publish** and enter the matching new version tag, for example `v2026.12.21.2`. Start the run.
3. The workflow compares the rebuilt site to the committed files, checks the Electron download and builds both editions. The separate publishing job has write permission and creates a draft at that commit. It verifies GitHub’s digest for both uploaded files before making the release public. The job stops if the tag or release already exists. Inspect any draft left after a failed upload.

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
