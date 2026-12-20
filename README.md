# Queuevid 1.5.0

Queuevid is an installable offline media player for reviewing local audio and video. Five short photo sequences with original stereo sound are included. Select **Open media** to start your own queue, or drop files onto the player. The first sample opens paused at 16 seconds so you can try stepping in both directions.

## Choose how to run Queuevid

- **Chrome or Edge** — Open the GitHub Pages address. In **Settings → Install or download Queuevid** choose **Install from Chrome or Edge**. The download arrow in the top bar opens the same menu on desktop.
- **Extracted site** — Extract the entire GitHub Pages ZIP, keep its folders together and double-click `index.html` for local playback. To install the web app, open it over HTTPS or localhost.
- **Windows installer** — Choose **Download Windows installer**. Run the downloaded EXE to install for your Windows account with Start menu and desktop shortcuts. Remove it from Windows Installed apps.
- **Windows portable** — Choose **Download portable EXE**. Open that single file. It unpacks its runtime into a temporary folder for the duration of the session. Both desktop editions are for 64-bit Windows 10 and 11 and include the runtime and offline codec pack. They save the library and preferences in the Windows account's application data. They share the desktop profile. Chrome's library belongs to the site.
- **Debian** — Download the Debian ZIP, extract it and run `sh q` from the directory containing `q`. Use option 3 to start silently and option 0 to exit the menu. Later, run `sh q` and choose 6 to stop. The default companion mode enables Debian folder access. Option 8 switches between companion and web-only mode for the next launch. [All Debian commands](companion/README.md)

## Publish on GitHub Pages

1. Extract the **GitHub Pages** ZIP into the repository root. In RepoDeck, sync the whole release together, including `index.html`, `sw.js`, `update.html`, `assets/`, `js/` and `codecs/`. Keep the Windows EXEs out of the branch and offline cache.
2. [Create the Queuevid release](https://github.com/themaptable-prog/Queuevid/releases/new) with tag `v1.5.0`. Attach `Queuevid-Setup-1.5.0-x64.exe` and `Queuevid-Portable-1.5.0-x64.exe` as release assets. Publish the release so the web player's Windows buttons can download those files. See [Windows packaging and publishing](desktop/README.md) for details and how to change the repository URL.
3. In **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/(root)**, and save. Substitute your publishing branch if needed. [GitHub Pages guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
4. Open the published HTTPS page. Wait until **Settings** says **App cached for offline use**. Choose **Install or download Queuevid → Install from Chrome or Edge** there, or use the install option in Chrome or Edge. On a supported mobile browser, use **Add to Home screen**.
5. Try opening the installed app with networking disabled. The offline cache includes the player, decoder and sample media. Use a file’s **⋮ → Keep offline** to save an independent copy in browser storage. Large files need enough free space on that device.

## Update an existing installation

- **Chrome or installed web app** — Once the new Pages deployment is live, close all Queuevid tabs and app windows. While online, use the same browser profile to open the [Queuevid update page](https://themaptable-prog.github.io/Queuevid/update.html) or `update.html` on your own deployment. Wait for **Queuevid 1.5.0 is ready**, then choose **Open Queuevid** or reopen the installed app. Check **Settings** for **Queuevid 1.5.0** and **App cached for offline use**. Clearing site data deletes your library and offline copies.
- **Windows** — Close Queuevid and run the updated installer or replace the portable EXE. The desktop app uses its own copy of the player.
- **Debian** — Stop the background server with `sh q stop` or press **Ctrl+C** in the foreground terminal. Extract the new ZIP and run `sh q` in the updated directory. Use the same local address and browser profile to retain your library.

For a local web server without the companion, run `python -m http.server 8000 --bind 127.0.0.1` in the extracted site directory and open [localhost](http://127.0.0.1:8000/).

## Background playback

**Settings → Continue playing in the background** is enabled by default. Queuevid respects your existing choice when upgrading. Start playback, then minimise the window, switch apps or lock the screen. Leave Queuevid running. Closing it or putting the entire computer to sleep stops playback.

- **Windows installer and portable app** request that the computer stay active during playback. The display may turn off. Pausing, stopping or turning off background playback releases the request.
- **Chrome, installed web app and Debian** use the same browser player. For supported movies, Queuevid copies the selected audio track into a temporary local file while the video plays. It switches to that soundtrack when hidden and brings the video back to the current time on return. Lock-screen controls can pause, seek and change tracks on supported devices. Keep Debian running when the queue uses Debian files.
- **Before locking a phone**, open Settings and look for **Background audio ready for this file**. Tap **Prepare background audio** if offered. This is useful for source files of 512 MiB or larger, which otherwise wait until the page is hidden before preparing. Automatic preparation copies audio without re-encoding and is limited to 192 MiB of audio. Silent videos, incompatible codecs and tracks with substantially different timing keep ordinary playback.
- **If audio stops**, try **Playback options → Listen only** while the player is visible. With unsupported media this may take longer to prepare. A browser or operating system can still suspend a page or local server. If the browser blocks playback, bring Queuevid back and tap Play.

## Player and layout

The top player remains open above **Library**, **Review**, **Playlists** and **Queue**. Switching tabs does not restart a file. Queuevid remembers the selected tab and layout. In Playlists, select a file then choose **Play from selected** to load that playlist into the queue.

Open **Layout** in the header (the panel icon on a phone) or **Settings → Player layout**. Choose **Reset layout** to restore the pinned player, **Balanced** size and overlay controls without changing your library. The shared controls sit between the player and the tabs.

Use **Pin player at the top** to keep the video visible while scrolling. On short screens the timeline can scroll with the list and controls can overlay the video. Choose **Compact**, **Balanced**, **Large** or **Custom** for player height. **Focus on video** hides the lists. Press **Esc** or use the restore button to return.

The shared toolbar separates **video frame stepping** from **thumbnail stepping**.

- **Previous frame** and **Next frame** beside Timeline move the actual playhead. Keyboard shortcuts are `,` and `.`. **Timeline** toggles the frame strip, waveform and scene markers.
- The arrows beside **Previews** move saved thumbnail images forward or back without seeking the video. Use `[` and `]` on a keyboard. Pause holds the visible images for manual inspection. Use the same button to resume. Select **Off** in Previews to turn automatic cycling off across launches.
- Each image stays up for 3 seconds by default. When upgrading from 1.3 the saved interval doubles once. The next image is decoded ahead of time, and the outgoing image fades away over up to 180 ms. Turn off **Fade between thumbnails** for instant changes. Reduced motion disables fades. Playback and the timeline's reference frames stay unchanged.

## Folders and codecs

**If even the samples fail**, turn on **Settings → Software playback** on that computer. It reopens the current recording and saves the preference. This mode skips the browser’s video decoder, draws frames on a canvas and plays stereo sound through Web Audio. It works offline with the complete app. It favours fast sound and seeking and limits the picture to 480 × 270 at 12 fps. Higher speeds also change pitch in this mode. Picture-in-picture, frame stepping at original precision and background playback on mobile can be limited. Turn the setting off for normal full-quality playback. Queuevid also attempts this route automatically when both ordinary and compatibility playback fail.

**Open media ▾ → Browse by full path** in the companion accepts a Debian directory. Open the directory, optionally tick **Include subfolders**, then choose **Add this folder to library**. This indexes the media and saves its location. Open Locations to rescan. Debian can read directories mounted or shared into its environment. A connection saved only inside another Android file manager needs to be mounted in Debian or added separately under SFTP.

Queuevid tries direct playback first. If a device cannot play a supported recording, such as a WMV file, the included decoder processes short sections on demand. No separate codec download is required. **Compatibility playback** can reduce video resolution and frame rate and mix audio to stereo. If only audio is readable, Queuevid can play that track. The built-in samples also have backup MP3 soundtracks and matching still images.

For difficult recordings, choose **Playback options → Make full playback copy**. This optional conversion takes time and leaves the original unchanged. The built-in converter accepts files up to 512 MiB and needs free memory. For larger conversions, use the companion with system FFmpeg.

The optional single-file companion runs with `python3 Queuevid.pyz` in Debian using Python 3.10 or later. Open the printed local address. Under **Settings → Playback codecs & companion setup**, choose **Install Debian FFmpeg** for companion exports and conversions or **Install SFTP support** for remote folders. These installations use Debian package repositories and may need authorisation. See the [companion guide](companion/README.md).

## Review a recording

- **Open media** replaces the active queue. **Add to queue** appends. The arrow beside Open media opens folders and locations. Saved folders can be rescanned where the browser supports persistent handles. You can also select several files, choose **Play next**, **Add to end**, or insert them after a specific item in a saved playlist.
- In **Library → Cards**, click a thumbnail or title to see that file's frames at 15-second intervals. Click a frame to play there. Click the card again to collapse it, or choose another card to switch. The small play button starts playback directly. The size button changes the grid density. On narrow screens, open the sliders beside the layout buttons to search, filter, select all or change grid density.
- **Compact** keeps a thumbnail, filename and length on a single line. **Detailed** adds the folder, creation date and last watched date. Click a column heading or use the sort menu. Sorting uses full timestamps. A dash means the source did not supply a creation date or there is no recorded playback yet. **Watched** records the most recent playback start. Browsing previews does not count. Find all dates under **⋯ → File details**.
- In **Previews** below the player or **Settings**, choose **All visible clips**, **One at a time**, **Hovered or active clip**, **Active clip only** or **Off**. One at a time cycles through the visible files in turn. Hover mode also responds to touch and keyboard focus. Choose 0.5 to 10 seconds per image. Animation is initially off when the device requests reduced motion. Only clips with multiple preview images animate. Queuevid remembers the layout and preview choices on this device.
- Use the checkboxes or long-press a thumbnail to select files for queue, playlist and review actions.
- **Locate file** highlights its folder inside Queuevid. The companion can reveal files opened by full path in a desktop file manager. For another user or device to access the media, they need their own copy or access to its location.
- Tap the picture for ±5, 10, 15 and 30-second jumps. Swipe horizontally to seek. Swipe vertically on the left for brightness and on the right for volume. Pinch or use the wheel to zoom, then drag to pan. Choose **Fit picture** from the player menu to reset.
- Drag the progress bar upwards for a strip of previews. The lower timeline combines a waveform, frame previews, white scene markers and yellow notes. Press **Z** to undo a seek. Tap a detected cut, then press **,** for the last frame of the preceding shot and **.** to return. A short initial scan prepares the markers.
- Open **⋯ → Listen only** for difficult footage. Queuevid prepares a temporary audio file and shows stills while playing it. **Return to video** restores the picture at the same position. In browsers without native track switching, choosing another audio track uses this listening mode. Temporary audio is limited to 192 MiB.
- Mark the first frame with **I**, then the last frame with **O**. The Out timestamp identifies the first instant after that last frame. Press **L** for an A–B loop, **Save range** to name it or **Clip** to export. The queue repeat button also supports one extra pass or continuous repeat for a file or the whole queue.
- **B** adds a timecoded note. **R** marks the file reviewed and plays the next. Use **Review** to filter by status, play named ranges, edit notes or export several clips. **Export notes** saves selected reviews as JSON, or all annotated files when nothing is selected. Times use seconds. The end of each range is exclusive.
- Under **Layout**, switch between video overlays and separate menu bars. **F** enters fullscreen and **Esc** exits. See **Keyboard shortcuts** for other controls.
- Open the sliders icon for a ten-band EQ, per-channel controls, routing and metering. Choose **Left to both** for a single microphone recorded on one side. Physical surround playback depends on the browser's audio output and connected hardware.

## Playback and export

The player starts through the device's native browser decoder. Timeline dragging coalesces intermediate positions into a final seek. Background preview analysis yields to a new file or seek. Actual audio startup and synchronisation depend on the codec, device and seek index. The browser controls the order in which audio and video resume.

Where available, **Precise trim** decodes and re-encodes locally through WebCodecs. **Fast copy** preserves encoded packets and can include material before the chosen boundary. **Browser recording** runs in real time and can apply the current EQ and mix. Recording timing is approximate. Keep the tab visible for a recording. Use the download link beside each completed clip before closing the dialog. Browser exports use memory for results, so use shorter ranges or the companion if a large export fails.

The optional companion adds FFmpeg conversion, exact MP4/M4A export, fast Matroska copy and SFTP. Install its local prerequisites once. SFTP downloads selected files before playback and asks for a password at connection time. The companion page and the Pages site keep separate browser sessions. [Windows, Android with Termux, Linux and macOS setup](companion/README.md)

## Storage and compatibility

Use a current Chromium-based browser for the widest set of features. Available formats, access to folders, WebCodecs and channel layouts vary by device. Scene detection estimates cuts and can miss short changes, especially in long videos. Stepping uses presentation timestamps on supported media and falls back to an estimated frame interval when necessary.

Media, previews, notes and playlists stay on the device. Browser permission can expire. Choose **Reconnect** and select the same source to recover its notes. Clearing site data removes the session and cached copies. Keep your originals. Queuevid never modifies the original recording when making a clip.

## Reuse and updates

The editable source uses ES modules with relative imports. The web build bundles these modules for startup. Copy the modules needed by a host together with their relative dependencies. Keep the included licences with the files.

| Module | Entry point |
| --- | --- |
| File selection and persistence | `js/storage.js` exports pickFiles, pickFolder, load, save, keep and reconnect |
| Frame previews and sound | `js/analysis.js` exports analyze, preview and frameTimes. Keep waveform, scene-worker, frame-times and the bundled Mediabunny module together |
| Thumbnail playback | `js/previews.js` exports previews(getActive). Register each image with watch(image, item), then set mode, seconds, paused and fade with configure. Use step(1) or step(-1) for manual changes. Call destroy when done. |
| Player layout | `js/workspace.js` exports workspace. Include workspace.css and the player and tab markup from build/player.html. |
| Background playback | `js/background.js` exports audioHandoff and backgroundPlayback. Keep listen.js, audio.js and the Media Session handlers together. |
| Software playback | `js/software.js` uses the local worker to draw frames and send stereo audio to the mixer. |
| Compatibility playback | `js/stream.js` exports streamFile. Include `js/stream-worker.js`, `js/codecs.js` and the `codecs/` directory. |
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

The `js/` modules, `style.css` and `build/player.html` are the editable web sources. To rebuild after edits, run `npm install` once and `npm run build` in the site root. This regenerates `index.html`, `sw.js` and `build/assets.json`. The downloaded ZIP already includes these outputs. Publish the generated page and worker together. Reopen online to update the offline cache. See [desktop build instructions](desktop/README.md) for Windows packaging.

Bundled projects include [FFmpeg](codecs/CODECS.txt), [Mediabunny](js/MediaBunny-LICENSE.txt), [Lucide](assets/lucide-LICENSE.txt) and [Inter](assets/inter-LICENSE.txt).
