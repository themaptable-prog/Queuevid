// Build a self-contained startup page while retaining the modular source files.
import { npmVersion } from './release.mjs'
import { build } from 'esbuild'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const pkg = JSON.parse(await readFile('package.json','utf8'))
const desktop = JSON.parse(await readFile('desktop/package.json','utf8'))
const release = pkg.queuevidVersion
if (npmVersion(release) !== pkg.version || desktop.queuevidVersion !== release || desktop.version !== pkg.version)
  throw Error('Web and desktop versions must match')
await writeFile('js/version.js', '// Generated from package.json by build/site.mjs.\nexport const version = ' + JSON.stringify(release) + '\n')
const css = await Promise.all(['style.css','js/audio.css','js/export.css','js/library.css','js/workspace.css','js/queue.css','js/tabs.css','js/touch-controls.css','js/focus.css','js/windows.css','js/drop.css']
  .map(name => readFile(name, 'utf8')))
const result = await build({
  absWorkingDir: process.cwd(), entryPoints: ['js/app.js'], bundle: true, write: false, format: 'esm',
  target: 'chrome110', define: {'import.meta.url': 'queuevidModuleURL'},
  banner: { js: "const queuevidModuleURL = new URL('./js/app.js', document.baseURI).href" },
  legalComments: 'inline', supported: {'inline-script': true}
})
const script = result.outputFiles[0].text
if (/<\/script/i.test(script)) throw Error('Unescaped script in player bundle')
const template = await readFile('build/player.html', 'utf8')
await writeFile('index.html', template.replace('/* QUEUEVID_STYLES */', () => css.join('\n'))
  .replace('/* QUEUEVID_PLAYER */', () => script))

// Verify the executable assets before adding them to the offline cache manifest.
const decoder = {
  'codecs/ffmpeg-core-0.12.10.js': 'b266ab5b952555881dd6310663986994a182acb2b7ff25cf10a25f7a37ac2b21',
  'codecs/ffmpeg-core-0.12.10.bin': '9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7',
}
for (const [name, expected] of Object.entries(decoder)) {
  const bytes = await readFile(name)
  const raw = name.endsWith('.bin') ? gunzipSync(bytes) : bytes
  if (createHash('sha256').update(raw).digest('hex') !== expected) throw Error('Invalid decoder asset ' + name)
}
const assets = ['index.html', 'favicon.ico', 'app.webmanifest', 'js/scene-worker.js',
  'js/stream-worker.js', 'js/mediabunny.mjs', 'js/MediaBunny-LICENSE.txt',
  ...Object.keys(decoder), 'codecs/CODECS.txt', 'codecs/GPL-2.txt',
  ...(await readdir('assets')).filter(name => !name.startsWith('.')).sort().map(name => 'assets/' + name)]
const manifest = {}
for (const name of assets) {
  manifest['./' + name] = createHash('sha256').update(await readFile(name)).digest('base64')
}
await writeFile('build/assets.json', JSON.stringify(assets, null, 2))
const worker = 'const release = ' + JSON.stringify(release) + '\n' + await readFile('build/cache.js','utf8')
const version = createHash('sha256').update(JSON.stringify(manifest)).update(worker).digest('hex').slice(0,12)
await writeFile('sw.js', "const version = '" + version + "'\nconst manifest = " +
  JSON.stringify(manifest, null, 2) + '\n' + worker)
console.log(version, assets.length, 'offline assets')
await import('./local.mjs')
