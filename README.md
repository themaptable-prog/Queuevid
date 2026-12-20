# Queuevid 1.1

Queuevid is an installable offline media player for reviewing local audio and video. Five short photo sequences with original stereo sound are included. Select **Open media** to start your own queue, or drop files onto the player. The first sample opens paused at 16 seconds so you can try stepping in both directions.

## Publish on GitHub Pages

1. Extract the ZIP. Upload its contents, including `index.html`, `app.webmanifest`, `sw.js`, `favicon.ico`, `style.css`, `assets/` `js/` and `Queuevid.pyz`, to the root of your GitHub repository. Keep the directory structure. The optional `companion/` directory contains source code for local use. GitHub Pages serves the web application directly.
2. In **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/(root)**, and save. Substitute your publishing branch if needed. [GitHub Pages guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. Open the published HTTPS page. Wait until **Settings** says **App cached for offline use**. Choose **Install Queuevid** there, or use the install option in Chrome or Edge. On a supported mobile browser, use **Add to Home screen**.
4. Try opening the installed app with networking disabled. The app caches its code, font, icons and sample media on first load. Open a file's **⋮ → Keep offline** to place an independent copy in browser storage. A large file needs enough free storage on that device.

For immediate local use, open the included [companion guide](companion/README.md). With Python installed you can also serve just the static version from the extracted folder using `python -m http.server 8000 --bind 127.0.0.1` and open [localhost](http://127.0.0.1:8000/). ES modules and installation require a web server.

## Background audio, folders and codecs

**Continue playing in the background** is on by default in Settings. Start playback before switching apps or locking the screen. A supporting browser can show the current title and play, pause, seek and queue controls on the lock screen. The local server and installed web app use the same player. Keep the player open and leave Debian running when the queue uses Debian files. Android can suspend either process.

**Open media ▾ → Browse by full path** in the companion accepts a Debian directory. Open the directory, optionally tick **Include subfolders**, then choose **Add this folder to library**. This indexes the media and saves its location. Open Locations to rescan. Debian can read directories mounted or shared into its environment. A connection saved only inside another Android file manager needs to be mounted in Debian or added separately under SFTP.

**Settings → Playback codecs & companion setup** offers two choices. In the web app, **Download codecs** fetches and verifies a 32 MB FFmpeg package once for this site. It can then prepare WMV, WMA and other supported files offline. For a manual import, save both files linked there and choose **Select downloaded files**. The browser conversion accepts files up to 512 MiB and needs free memory. Debian FFmpeg is preferable for larger files. Unsupported recordings need a temporary conversion before playback starts.

For the local companion, download **Queuevid.pyz** and run `python3 Queuevid.pyz` from its download directory in Debian. Python 3.10 or newer is required. The launcher extracts the packaged player in your Debian account and starts it. Open the printed address if no browser opens. From Queuevid's setup screen choose **Install FFmpeg** or **Install SFTP support** as needed. This uses the configured Debian package repositories and requires network access during installation. Authorise through Debian if prompted. Run the launcher again after stopping it or restarting Debian. A browser file picker cannot start the Python process.

## Review a recording

- **Open media** replaces the active queue. **Add to queue** appends. The arrow beside Open media opens folders and locations. Saved folders can be rescanned where the browser supports persistent handles. You can also select several files, choose **Play next**, **Add to end**, or insert them after a specific item in a saved playlist.
- **Library** shows a contact sheet at 15-second intervals. Tap an image to play from its timestamp. Long-press a thumbnail or use the checkboxes to select files. The size button changes density. Use **List** for dates and folder details. Sorting uses full timestamps. Missing creation dates appear as a dash.
- **Locate file** highlights its folder inside Queuevid. The companion can reveal files opened by full path in a desktop file manager. For another user or device to access the media, they need their own copy or access to its location.
- Tap the picture for ±5, 10, 15 and 30-second jumps. Swipe horizontally to seek. Swipe vertically on the left for brightness and on the right for volume. Pinch or use the wheel to zoom, then drag to pan. Choose **Fit picture** from the player menu to reset.
- Drag the progress bar upwards for a strip of previews. The lower timeline combines a waveform, frame previews, white scene markers and yellow notes. Press **Z** to undo a seek. Tap a detected cut, then press **,** for the last frame of the preceding shot and **.** to return. A short initial scan prepares the markers.
- Open **⋯ → Listen only** for difficult footage. Queuevid prepares a temporary audio file and shows stills while playing it. **Return to video** restores the picture at the same position. In browsers without native track switching, choosing another audio track uses this listening mode. Temporary audio is limited to 192 MiB.
- Mark the first frame with **I**, then the last frame with **O**. The Out timestamp identifies the first instant after that last frame. Press **L** for an A–B loop, **Save range** to name it or **Clip** to export. The queue repeat button also supports one extra pass or continuous repeat for a file or the whole queue.
- **B** adds a timecoded note. **R** marks the file reviewed and plays the next. Use **Review** to filter by status, play named ranges, edit notes or export several clips. **Export notes** saves selected reviews as JSON, or all annotated files when nothing is selected. Times use seconds. The end of each range is exclusive.
- Under **Settings**, switch between video overlays and separate menu bars. The panel icon hides the queue and timeline. **F** enters fullscreen and **Esc** exits. See **Keyboard shortcuts** for other controls.
- Open the sliders icon for a ten-band EQ, per-channel controls, routing and metering. Choose **Left to both** for a single microphone recorded on one side. Physical surround playback depends on the browser's audio output and connected hardware.

## Playback and export

The player starts through the device's native browser decoder. Timeline dragging coalesces intermediate positions into a final seek. Background preview analysis yields to a new file or seek. Actual audio startup and synchronisation depend on the codec, device and seek index. The browser controls the order in which audio and video resume.

Where available, **Precise trim** decodes and re-encodes locally through WebCodecs. **Fast copy** preserves encoded packets and can include material before the chosen boundary. **Browser recording** runs in real time and can apply the current EQ and mix. Recording timing is approximate. Keep the tab visible for a recording. Use the download link beside each completed clip before closing the dialog. Browser exports use memory for results, so use shorter ranges or the companion if a large export fails.

The optional companion adds FFmpeg conversion, exact MP4/M4A export, fast Matroska copy and SFTP. Install its local prerequisites once. SFTP downloads selected files before playback and asks for a password at connection time. The companion page and the Pages site keep separate browser sessions. [Windows, Android with Termux, Linux and macOS setup](companion/README.md)

## Storage and compatibility

Use a current Chromium-based browser for the widest set of features. Available formats, access to folders, WebCodecs and channel layouts vary by device. Scene detection estimates cuts and can miss short changes, especially in long videos. Stepping uses presentation timestamps on supported media and falls back to an estimated frame interval when necessary.

Media, previews, notes and playlists stay on the device. Browser permission can expire. Choose **Reconnect** and select the same source to recover its notes. Clearing site data removes the session and cached copies. Keep your originals. Queuevid never modifies the original recording when making a clip.

## Reuse and updates

The code uses ES modules with relative imports and no build step. Copy the modules needed by a host together with their relative dependencies. Keep the included licences with the files.

| Module | Entry point |
| --- | --- |
| File selection and persistence | `js/storage.js` exports pickFiles, pickFolder, load, save, keep and reconnect |
| Frame previews and sound | `js/analysis.js` exports analyze, preview and frameTimes. Keep waveform, scene-worker, frame-times and the bundled Mediabunny module together |
| Audio routing | `js/audio.js` exports createAudio(video). Include audio.css and activate on a play gesture |
| Audio extraction | `js/listen.js` exports listen(item, signal) and tracks(item) |
| Clip export | `js/export.js` exports openExport. Include export.css, bridge.js and mediabunny.mjs |
| Input and playback UI | `js/gestures.js`, `js/timeline.js`, `js/player.js`, `js/queue.js` and `js/library.js` use the host controls in index.html and callbacks in app.js |
| Local sources and FFmpeg | `js/bridge.js` calls the local companion on its own origin |

For example, another application can generate the same contact sheet from a browser File.

```js
import { analyze } from './js/analysis.js'

const item = { id: [file.name, file.size, file.lastModified].join('-'), file }
const { thumbs } = await analyze(item, { mode: 'thumbs' })
for (const { time, url } of thumbs) {
  const image = new Image()
  image.src = url
  image.alt = String(time) + ' seconds'
  image.onclick = () => { video.currentTime = time }
  gallery.append(image)
}
```

When changing the static files, change the version at the top of `sw.js` and update its asset list for added or removed files. Publish the updated files together. Reopen the app online to install the new cache.

Bundled projects include [Mediabunny](js/MediaBunny-LICENSE.txt), [Lucide](assets/lucide-LICENSE.txt) and [Inter](assets/inter-LICENSE.txt).
