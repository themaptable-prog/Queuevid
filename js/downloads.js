import { modal, icon } from './ui.js'
import { isLocal } from './bridge.js'

const repo = 'https://github.com/themaptable-prog/Queuevid'
const external = 'target="_blank" rel="noopener noreferrer"'

export function downloads(install) {
  const showDownloads = !isLocal()
  const box = modal('Install Queuevid', `
    <div class="qv-downloads">
      <button id="installWeb" class="option">${icon('download')}<span>Install from Chrome or Edge
        <small>Play offline from your app list.</small></span></button>
      ${showDownloads ? `
      <a class="option" href="${repo}" ${external}>${icon('folder-open')}<span>Run locally with Python
        <small>Get the source on GitHub. On Debian, run <code>sh q</code> from the project folder.</small></span></a>
      <p>For the web player alone, run this in the project folder<br><code>python3 -m http.server -b 127.0.0.1</code><br>Open <code>http://127.0.0.1:8000/</code>. Windows users can substitute <code>py</code> for <code>python3</code>.</p>
      <hr>
      <a class="option" href="${repo}/actions/workflows/windows-release.yml" ${external}>${icon('monitor')}<span>Windows builds on GitHub
        <small>Sign in and check a run’s Artifacts for the unsigned x64 installer and portable EXE.</small></span></a>
      <p class="qv-setup">To build without write access,
        <a href="${repo}/fork" ${external}>fork Queuevid</a> and run the workflow there.
        <a href="${repo}/blob/HEAD/desktop/README.md" ${external}>Build instructions</a></p>
      <p role="status" hidden></p>` : ''}
    </div>`)
  box.querySelector('#installWeb').onclick = () => {
    box.close()
    install()
  }
  if (!showDownloads) return
  box.querySelector('.qv-downloads').addEventListener('click', event => {
    if (!event.target.closest('a') || navigator.onLine) return
    event.preventDefault()
    const status = box.querySelector('[role=status]')
    status.textContent = 'Connect to the internet to open GitHub.'
    status.hidden = false
    status.scrollIntoView({ block: 'nearest' })
  })
}
