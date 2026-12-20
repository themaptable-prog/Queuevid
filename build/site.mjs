// Build a self-contained startup page while retaining the modular source files.
import { build } from 'esbuild'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const css = await Promise.all(['style.css','js/audio.css','js/export.css','js/library.css','js/workspace.css']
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

const assets = ['index.html', 'favicon.ico', 'app.webmanifest', 'js/scene-worker.js',
  'js/codec-worker.js', 'js/mediabunny.mjs', 'js/MediaBunny-LICENSE.txt',
  ...(await readdir('assets')).filter(name => !name.startsWith('.')).sort().map(name => 'assets/' + name)]
const manifest = {}
for (const name of assets) {
  manifest['./' + name] = createHash('sha256').update(await readFile(name)).digest('base64')
}
await writeFile('build/assets.json', JSON.stringify(assets, null, 2))
const worker = await readFile('build/cache.js','utf8')
const version = createHash('sha256').update(JSON.stringify(manifest)).update(worker).digest('hex').slice(0,12)
await writeFile('sw.js', "const version = '" + version + "'\nconst manifest = " +
  JSON.stringify(manifest, null, 2) + '\n' + worker)
console.log(version, assets.length, 'offline assets')
