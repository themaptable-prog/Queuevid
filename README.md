# Queuevid

Queuevid is an installable offline media player for reviewing local audio and video. Five short photo sequences with original stereo sound are included. Select **Open media** to start your own queue, or drop files onto the player. The first sample opens paused at 16 seconds so you can try stepping in both directions.

## Choose how to run Queuevid

- **Chrome or Edge** — Open the GitHub Pages address. In **Settings → Install or download Queuevid** choose **Install from Chrome or Edge**. The download arrow in the top bar opens the same menu on desktop.
- **Extracted site** — Extract the entire GitHub Pages ZIP, keep its folders together and double-click `index.html` for local playback. To install the web app, open it over HTTPS or localhost.
- **Python** — In the project folder, run `python3 -m http.server -b 127.0.0.1` and open [the local player](http://127.0.0.1:8000/). Windows users can substitute `py` for `python3`.
- **Debian** — Use the same Git checkout as GitHub Pages. Run `sh q` in the repository root. Option **3** starts silently, **6** stops, **7** saves the port, **10** saves the host IPv4 and **5** restarts with the new settings. Option **11** resets the defaults. The full companion requires a loopback address. Other addresses support web-only mode. A new address or port has separate browser storage. The old profile remains at the previous address. See the [companion guide](companion/README.md).
- **Optional Windows build** — Choose **Settings → Install or download Queuevid → Windows builds on GitHub**. Sign into GitHub to download a completed run’s artifact. Contributors with write access can start a build. Other users can fork the source, enable Actions in the fork and run the same workflow. See the [Windows guide](desktop/README.md).

## Publish on GitHub Pages

1. Extract the GitHub Pages ZIP into the repository root. Use RepoDeck to sync the source and generated files together. Include `.github/workflows/windows-release.yml`, `.nojekyll`, `.gitattributes`, `q`, `companion/`, `js/`, `codecs/`, `assets/`, `update.html`, `sw.js` and `index.html`. Leave release archives and Windows executables out of Git. Remove legacy Debian ZIPs, `Queuevid.pyz`, `build/launcher.py` and `js/codec-worker.js` from the old tree if necessary.
2. Use the repository’s current Pages deployment. On a new repository, choose **Settings → Pages → Deploy from a branch** and the root of your publishing branch.
3. The optional **Actions → Build Queuevid for Windows → Run workflow** job builds both unsigned Windows x64 editions only when requested. Leave **Publish** unchecked for a seven-day download. Pages deployment needs no Windows build. Keep the workflow in the repository so the build link works.
4. Open [Queuevid](https://themaptable-prog.github.io/Queuevid/) online. When Settings says **App cached for offline use**, the app and included decoder can be used offline. To store a personal recording in the browser, use its **⋮ → Keep offline** action.

## Updates

- **Chrome and installed web app** — Open **Settings → Check for updates**. Choose **Download update** if offered. The player verifies new files and reuses unchanged assets. **Restart Queuevid** applies the new page when you are ready. Playback keeps going during the download. If an old version has no in-app updater, first open the [update page](https://themaptable-prog.github.io/Queuevid/update.html) online in the same browser profile after deployment. Reopen the installed app. Keep site data to preserve notes, playlists and offline media.
- **Optional Windows edition** — Personal builds can be rebuilt from the updated source. The desktop updater checks only for published GitHub Releases. See the [Windows guide](desktop/README.md).
- **Debian** — Use the normal Git sync, then restart the server in the same checkout. If running silently, use `sh q restart`. Reload the same local address. **Settings → Check local files** refreshes the browser cache from that checkout.
- **Extracted files** — Replace the extracted site with a newer complete build. For browser installation and online updates, run the site from GitHub Pages or localhost.

## Release numbering

The public version uses `vYYYY.MM.DD.#`. For example, 21 December 2026 starts at `v2026.12.21.1`. Run `npm ci` once, then `npm run release` to increment the number for a new release using the Australia/Sydney calendar day. A date change resets the counter to 1. Run `npm run build` to rebuild the existing release without changing the number. The internal npm version is separate because it requires semantic versioning. The public tag, displayed version, Windows filenames and release check use the date format.

## Background playback

**Settings → Continue playing in the background** is enabled by default. Queuevid respects your existing choice when upgrading. Start playback, then minimise the window, switch apps or lock the screen. Leave Queuevid running. Closing it or putting the entire computer to sleep stops playback.

- **Windows installer and portable app** request that the computer stay active during playback. The display may turn off. Pausing, stopping or turning off background playback releases the request.
- **Chrome, installed web app and Debian** use the same browser player. On desktop Chrome, the original player stays active. On mobile, for supported movies, Queuevid prepares a temporary audio track while the video plays. It switches to that soundtrack when hidden and brings the video back to the current time on return. Lock-screen controls can pause, seek and change tracks on supported devices. Keep Debian running when the queue uses Debian files.
- **Before locking a phone**, open Settings and look for **Background audio ready for this file**. Tap **Prepare background audio** if offered. This is useful for source files of 512 MiB or larger, which otherwise wait until the page is hidden before preparing. Automatic preparation copies audio without re-encoding and is limited to 192 MiB of audio. Silent videos, incompatible codecs and tracks with substantially different timing keep ordinary playback.
- **If audio stops**, try **Playback options → Listen only** while the player is visible. With unsupported media this may take longer to prepare. A browser or operating system can still suspend a page or local server. If the browser blocks playback, bring Queuevid back and tap Play.

## Player and layout

Queuevid opens in player-only view. Tap the picture or move the mouse to reveal the seek bar. The panel icon switches between **Show controls and tabs** and **Focus on video**. The timeline starts collapsed. Use the folder button to open media or the three dots for **Player settings**. Press **Esc** to leave focus view.

- The tabs start in **Queue**, **Playlists**, **Library**, **Review** order. Hold a tab for a moment and drag it to another position. You can also focus a tab and press **Alt + Left** or **Alt + Right**. Queuevid remembers the order. With an unpinned player, the tabs stay at the top and a play/pause shortcut appears on their left as the player scrolls offscreen.
- On a desktop browser, **Separate window** is the default. The first eligible Play action or opening the tabs with a recording loaded requests a real, resizable player window. Choose the diagonal arrow **Pop out player** to open it explicitly. Browsers require a gesture for each pop-up. If blocked, playback stays here and you can allow pop-ups for this site. Installed and native editions start in their own window and can separate the player when you open the tabs.
- The tabs window controls the active player. Click a player or choose it in **Player queues** to switch the transport and seek bar. Clicking an open queue item can bring its window forward. When several players have the same file open, choose a window by its name, state and position.
- Each pop-out keeps playing and advancing its own queue after you close the tabs window. Use the panel icon in any player to open or focus the shared tabs window again. **Queue → All players** groups the queues by player. Select a player subtab to edit its queue and control its playback. Dropping on a player subtab adds files to that player. **↙** snaps the last floating player above the tabs. **↗** pops it out again. **+** creates an independent player. In **Player queues**, rename or duplicate a queue, pin one for browsing, or drag entries between queues. Hold Ctrl while dragging to copy. Previous restarts the current file, or within its first five seconds returns to the preceding queue entry at its saved position.
- Open **Settings → Libraries and workspace** to open, close, merge, split or export a library. Closing keeps its queued files by default. A standard archive carries media references, annotations and available analysis. Select **Include original media** for portable playback. A workspace export also includes player queues and positions. On restore, use the offered window buttons if the browser requires a click for each popup.
- The operating system controls window placement. If you want a video to stay above other apps, use **Playback options → Picture-in-picture** for a supported video. The browser decides how many Picture-in-Picture views it supports.
- Phones and tablets keep the docked player. **Layout** controls the height, overlay or menu bars, pin and ambient background. **Reset layout** restores balanced sizing. The thumbnail controls sit with the tabs.
- In a supported touch browser, the first tap on the video or Play requests app fullscreen. The tabs and dialogs remain accessible. Use the top fullscreen button or **Settings** to toggle the browser bars. Turn off **Hide browser bars on the first player tap** to keep them visible. Browser permission and device support determine whether fullscreen works. Installed standalone apps skip the browser-bar prompt.
- Tap the picture once to play or pause after the double-tap window. Space and the lower-left playback button respond immediately. Double-tap the left or right half to skip back or forward by 5, 10, 15, 30, then 60 seconds. Further pairs use 60 seconds. Changing sides or waiting 1.5 seconds resets the sequence.
- Hold the second tap of any pair to repeat its skip every 750 ms. Release to stop. The applied amount moves toward the centre and fades, and the amount for the next pair stays on the chosen side. **Settings → Tap controls** adjusts the double-tap window, sequence timeout and hold interval.

Open **Advanced** in either player layout for frame stepping, playback speed, the mixer, Shuffle, Repeat and Timeline. Shuffle rearranges upcoming entries and preserves the playhead. The five repeat modes apply to the player that owns the queue.

- **Previous frame** and **Next frame** beside Timeline move the actual playhead. Keyboard shortcuts are `,` and `.`. **Timeline** toggles the frame strip, waveform and scene markers.
- The arrows beside **Previews** move saved thumbnail images forward or back without seeking the video. Use `[` and `]` on a keyboard. Pause holds the visible images for manual inspection. Use the same button to resume. Select **Off** in Previews to turn automatic cycling off across launches.
- Each image stays up for 3 seconds by default. When upgrading from 1.3 the saved interval doubles once. The next image is decoded ahead of time, and the outgoing image fades away over up to 180 ms. Turn off **Fade between thumbnails** for instant changes. Reduced motion disables fades. Playback and the timeline's reference frames stay unchanged.

## Folders and codecs

**If even the samples fail**, turn on **Settings → Software playback** on that computer. It reopens the current recording and saves the preference. This mode skips the browser’s video decoder, draws frames on a canvas and plays stereo sound through Web Audio. It works offline with the complete app. It favours fast sound and seeking and limits the picture to 480 × 270 at 12 fps. Higher speeds also change pitch in this mode. Picture-in-picture, frame stepping at original precision and background playback on mobile can be limited. Turn the setting off for normal full-quality playback. Queuevid also attempts this route automatically when both ordinary and compatibility playback fail.

**Open media ▾ → Browse by full path** in the companion accepts a Debian directory. Open the directory and optionally tick **Include subfolders**. Choose **Queue → Play this folder**, or select **Library** or **Review** and choose **Add this folder**. Library folders can be rescanned from the locations dialog. Debian can read directories mounted or shared into its environment. A connection saved only inside another Android file manager needs to be mounted in Debian or added separately under SFTP.

Queuevid tries direct playback first. If a device cannot play a supported recording, such as a WMV file, the included decoder processes short sections on demand. No separate codec download is required. **Compatibility playback** can reduce video resolution and frame rate and mix audio to stereo. If only audio is readable, Queuevid can play that track. The built-in samples also have backup MP3 soundtracks and matching still images.

Queuevid never converts an entire movie to begin playback. It opens native formats directly. Unsupported formats use a short opening section, then decode close to the playhead. The player keeps its verified decoder ready during the session and caches up to 12 small opening sections in memory. A fresh selection, app restart or an unsupported format can still take a moment. Reopening a library entry with the same source can reuse its initial section.

**Browse by full path** reads local Debian files on demand. SFTP still downloads the chosen file before playback. **Settings → Playback and Debian tools** covers optional system tools for exports and SFTP. They are separate from local playback.

## Sessions and collections

- Opening files or a folder starts a queue without adding anything to Library. Dropping media adds it to the existing queue. **Remember current session** is on by default. Reloading the same tab keeps its place. A new session opens with an empty queue and offers **Resume session**. The first launch includes the sample queue. Older installations keep their existing lists during the upgrade.
- **End session** clears the live queue and saved resume offer. **Stop** closes the current recording and leaves the queue in place. Turn off **Remember current session** to discard the saved offer and keep the queue in memory only. Library, Review, playlists and layout choices are separate. File access can expire, so a restored session may need **Reconnect**.
- Use a file’s options to add it to Library, Review or a playlist. In Library or Review, choose **Manage** for files, folders, the entire queue or saved locations. Adding a note, saving a range or flagging a file also adds it to Review. To save a queue-only file offline, choose **Keep offline in Library**.
- File options and list menus remove individual entries or the contents of a folder. You can include subfolders. Library removal lets you choose other affected lists individually. All other lists are kept by default. Forget a saved folder shortcut separately in Locations. Removing the last reference can discard Queuevid’s notes and cached copy. **Original files and folders stay on disk.**

## Dropping files and building playlists

Drag files or entire folders from the file manager. Queuevid includes subfolders and skips unsupported files. Look for the destination label while dragging. Dropping onto the player or a neutral area appends to Queue. Dropping onto a tab or its file area adds to that collection. Drop directly on a playlist name, into an open playlist or into its **Add media** dialog. If you drop on Playlists with no playlist selected, choose an existing list or create one. Dropping into a collection leaves the queue alone. In **Library → Add media**, choose the active queue, a saved playlist, files or a folder. Adding a recording already in the library keeps its existing entry.

1. Open **Playlists → New playlist** and enter a name. This creates an empty list. **Save queue as playlist** is a separate shortcut.
2. Open the list and choose **Add media**. Append the current queue, another playlist, all of Library, selected Library folders, individual files or a folder from the device.
3. When choosing Library folders, search by path and select one or more. **Include subfolders** applies to the selection. Overlapping folders count each file once per selection.
4. Choose **Play from selected** to start a playlist, or **Add all to queue** to append it. A playlist stores file references. Later changes to the source list leave the copied entries in place. Adding the same file again deliberately keeps repeats.

When a browser cannot expose folders through drag and drop, use **Choose a folder**. Some browsers require selecting the original file again after a restart. Queuevid leaves your original files unchanged.

## Review a recording

- **Open media** replaces the active queue. **Add to queue** appends. The arrow beside Open media opens folders and locations. Saved folders can be rescanned where the browser supports persistent handles. You can also select several files, choose **Play next**, **Add to end**, or insert them after a specific item in a saved playlist.
- In **Library → Cards**, click a thumbnail or title to see that file's frames at 15-second intervals. Click a frame to play there. Click the card again to collapse it, or choose another card to switch. The small play button starts playback directly. The size button changes the grid density. On narrow screens, open the sliders beside the layout buttons to search, filter, select all or change grid density.
- **Compact** keeps a thumbnail, filename and length on a single line. **Detailed** adds the folder, creation date and last watched date. Click a column heading or use the sort menu. Sorting uses full timestamps. A dash means the source did not supply a creation date or there is no recorded playback yet. **Watched** records the most recent playback start. Browsing previews does not count. Find all dates under **⋯ → File details**.
- In **Previews** below the player or **Settings**, choose **All visible clips**, **One at a time**, **Hovered or active clip**, **Active clip only** or **Off**. One at a time cycles through the visible files in turn. Hover mode also responds to touch and keyboard focus. Choose 0.5 to 10 seconds per image. Animation is initially off when the device requests reduced motion. Only clips with multiple preview images animate. Queuevid remembers the layout and preview choices on this device.
- Use the checkboxes or long-press a thumbnail to select files for queue, playlist and review actions.
- **Locate file** highlights its folder in Library or Review, or shows file details for a queue-only item. The companion can reveal files opened by full path in a desktop file manager. For another user or device to access the media, they need their own copy or access to its location.
- Swipe horizontally to seek. Swipe vertically on the left for brightness and on the right for volume. Pinch or use the wheel to zoom, then drag inside the picture to pan. The outer left and right edges still adjust brightness and volume while zoomed. The side gauges appear briefly as you adjust their values. Zoom, pan and brightness carry over when the player moves between windows. Choose **Fit picture** from the player menu to reset.
- Drag the progress bar upwards for a strip of previews. The lower timeline combines a waveform, frame previews, white scene markers and yellow notes. Press **Z** to undo a seek. Tap a detected cut, then press **,** for the last frame of the preceding shot and **.** to return. A short initial scan prepares the markers.
- Open **⋯ → Listen only** for difficult footage. Queuevid prepares a temporary audio file and shows stills while playing it. **Return to video** restores the picture at the same position. In browsers without native track switching, choosing another audio track uses this listening mode. Temporary audio is limited to 192 MiB.
- Mark the first frame with **I**, then the last frame with **O**. The Out timestamp identifies the first instant after that last frame. Press **L** for an A–B loop, **Save range** to name it or **Clip** to export. **Advanced → Repeat** supports one extra pass or continuous repeat for a file or the whole queue.
- **B** adds a timecoded note. **R** marks the file reviewed and plays the next. Use **Review** to filter by status, play named ranges, edit notes or export several clips. **Export notes** saves selected reviews as JSON, or all annotated files in the current collection when nothing is selected. Times use seconds. The end of each range is exclusive.
- Under **Layout**, switch between video overlays and separate menu bars. **F** enters fullscreen and **Esc** exits. See **Keyboard shortcuts** for other controls.
- Open the sliders icon for a ten-band EQ, per-channel controls, routing and metering. Choose **Left to both** for a single microphone recorded on one side. Physical surround playback depends on the browser's audio output and connected hardware.

## Playback and export

The player starts through the device's native browser decoder. Timeline dragging coalesces intermediate positions into a final seek. Background preview analysis yields to a new file or seek. Actual audio startup and synchronisation depend on the codec, device and seek index. The browser controls the order in which audio and video resume.

Where available, **Precise trim** decodes and re-encodes locally through WebCodecs. **Fast copy** preserves encoded packets and can include material before the chosen boundary. **Browser recording** runs in real time and can apply the current EQ and mix. Recording timing is approximate. Keep the tab visible for a recording. Use the download link beside each completed clip before closing the dialog. Browser exports use memory for results, so use shorter ranges or the companion if a large export fails.

The optional companion adds exact MP4/M4A export, fast Matroska copy and SFTP. Install its local prerequisites once. SFTP downloads selected files before playback and asks for a password at connection time. The companion page and the Pages site keep separate browser sessions. [Windows, Android with Termux, Linux and macOS setup](companion/README.md)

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
| Folder drops | `js/drop.js` exports configureDrops, captureDrop and readDropEntries. Capture within the drag event before starting asynchronous reads. |
| Playlist additions | `js/playlist-sources.js` offers queue, playlist, library, folder and file sources through callbacks in `js/queue.js`. |
| Player layout | `js/workspace.js`, `js/player-window.js`, `js/tabs.js` and `js/screen.js` handle placement, tab order and fullscreen. Include the associated styles from build/site.mjs and markup from build/player.html. |
| Tap gestures | `js/tap-sequence.mjs` handles tap timing and held skips. `js/touch-controls.js` stores timing preferences. |
| Session storage | `js/session.js` separates the current queue, resume offer, persistent memberships and layout settings. |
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

The `js/` modules, `style.css` and `build/player.html` are the editable web sources. To rebuild after edits, run `npm install` once and `npm run build` in the site root. This regenerates `index.html`, `sw.js` and `build/assets.json`. Run `python3 build/package.py` to create one GitHub Pages archive. The archive includes those outputs and the generated `js/version.js` and `js/local-decoder.js` files. Publish the generated page and worker together. Reopen online to update the offline cache. See [desktop build instructions](desktop/README.md) for Windows packaging.

Bundled projects include [FFmpeg](codecs/CODECS.txt), [Mediabunny](js/MediaBunny-LICENSE.txt), [Lucide](assets/lucide-LICENSE.txt) and [Inter](assets/inter-LICENSE.txt).
