// Calendar builds use the Australian release day. Rebuilding the same release
// with "npm run build" is deterministic and never consumes the next number.
import {readFile, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

export function releaseDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone:'Australia/Sydney',year:'numeric',day:'2-digit',month:'2-digit'
  }).formatToParts(date)
  const day = Object.fromEntries(parts.map(p => [p.type,p.value]))
  return [day.year, day.month, day.day].join('.')
}
export function nextRelease(previous = '', date = new Date()) {
  const day = releaseDay(date)
  const old = previous.replace(/^v/,'').replace(/^2026\.21\.12\./,'2026.12.21.')
  const serial = old.startsWith(day + '.') ? Number(old.split('.')[3])+1 : 1
  if (!Number.isInteger(serial) || serial < 1 || serial>65535) throw Error('Check the existing release number.')
  return day + '.' + serial
}
export function npmVersion(tag) {
  const [year,month,day,serial] = tag.split('.').map(Number)
  const date = new Date(Date.UTC(year, month-1, day, 1))
  if (releaseDay(date)+'.'+serial !== tag || !Number.isInteger(serial) || serial<1 || serial>65535)
    throw Error('Expected a valid YYYY.MM.DD.# release')
  return year+'.'+month+'.'+day+'-'+serial
}
if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.chdir(fileURLToPath(new URL('../',import.meta.url)))
  const paths=['package.json','desktop/package.json','package-lock.json']
  const records=await Promise.all(paths.map(async path => JSON.parse(await readFile(path,'utf8'))))
  const next=nextRelease(records[0].queuevidVersion)
  const internal=npmVersion(next)
  for (const data of records) data.version=internal
  for (const data of records.slice(0,2)) data.queuevidVersion=next
  records[2].packages[''].version=internal
  for (const [i,path] of paths.entries()) await writeFile(path,JSON.stringify(records[i],null,2)+'\n')
  console.log('v'+next)
}
