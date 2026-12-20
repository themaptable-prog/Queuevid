import { modal, icon } from './ui.js'

import { version } from './version.js'
const release = 'https://github.com/themaptable-prog/Queuevid/releases/download/v' + version

export function downloads(install) {
  const showDownloads = location.hostname !== '127.0.0.1'
  const box = modal('Install Queuevid', `
    <div class="qv-downloads">
      <button id="installWeb" class="option">${icon('download')}<span>Install from Chrome or Edge
        <small>Use this player offline from your app list.</small></span></button>
      ${showDownloads ? `<hr><h3>Windows 10 and 11 · 64-bit</h3>
      <a data-package="setup" class="option" target="_blank" rel="noopener noreferrer"
         href="${release}/Queuevid-Setup-${version}-x64.exe">${icon('download')}<span>Download Windows installer
        <small>Install for this account with a Start menu shortcut.</small></span></a>
      <a data-package="portable" class="option" target="_blank" rel="noopener noreferrer"
         href="${release}/Queuevid-Portable-${version}-x64.exe">${icon('download')}<span>Download portable EXE
        <small>Open a single file without installing.</small></span></a>
      <p role="status">Both Windows versions work offline.</p>
      <hr><h3>Debian</h3>
      <a class="option" href="https://github.com/themaptable-prog/Queuevid" target="_blank" rel="noopener noreferrer">${icon('folder-open')}<span>Open GitHub repository
        <small>Sync with Git and run <code>sh q</code> in the Queuevid folder.</small></span></a>` : ''}
    </div>`)
  box.querySelector('#installWeb').onclick = () => {
    box.close()
    install()
  }
  if (!showDownloads) return
  box.querySelector('.qv-downloads').addEventListener('click', event => {
    if (!event.target.closest('a') || navigator.onLine) return
    event.preventDefault()
    box.querySelector('[role=status]').textContent = 'Connect to the internet to download a package, then try again.'
  })
}
