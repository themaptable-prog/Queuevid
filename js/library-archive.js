import { $, esc, modal, ask, run, toast } from './ui.js'
import { readAnalysis, writeAnalysis } from './analysis.js'
import { materialize, reconnect } from './bridge.js'
import { restoreFile } from './storage.js'
import { setupSample, sampleItems } from './indexer.js'

const metadata = 'id name title folder size type modified created opened watched duration status notes ranges position track demo frameDuration markIn markOut sourcePath inReview'.split(' ')
const analysisFields = ['duration','progress','frameDuration','thumbs','film','peaks','cuts']
const pick = (obj,keys) => Object.fromEntries(keys.filter(k=>obj[k] !== undefined).map(k=>[k,obj[k]]))
const validText = s => typeof s === 'string'
const finite = Number.isFinite

function cleanResult(result) {
  if (!result) return null
  const data = pick(result,analysisFields)
  for (const key of ['duration','progress','frameDuration']) if (key in data && !finite(data[key])) throw Error('Invalid analysis timing.')
  for (const key of ['peaks','cuts']) if (key in data && !(Array.isArray(data[key]) && data[key].every(finite))) throw Error('Invalid waveform or scene index.')
  for (const key of ['thumbs','film']) if (key in data && !(Array.isArray(data[key]) && data[key].every(f =>
    finite(f?.time) && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(f.url)))) throw Error('Invalid preview image.')
  return data
}

function download(name,blob) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob)
  a.download=name.replace(/[\\/:*?"<>|]/g,'-')
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}

function importFile(accept,open) {
  const input=document.createElement('input')
  input.type='file'
  input.accept=accept
  input.onchange=()=>{if(input.files[0])run(()=>open(input.files[0]))}
  input.click()
}

async function pack(name,items,playlists,portable,folders,workspace) {
  const media=[]
  const records=[]
  for(const item of items) {
    const entry={meta:pick(item,metadata)}
    if(item.demo == null) {
      for(const mode of ['detail','thumbs']) {
        const cached=await readAnalysis(item,mode)
        if(cached) entry[mode]=pick(cached,analysisFields)
        else {
          const fields=mode==='thumbs' ? ['thumbs'] : ['cuts','peaks','film','frameDuration']
          const partial=pick(item,fields)
          if(Object.keys(partial).length)entry[mode+'Partial']=partial
        }
      }
      if(portable) {
        const file=item.file || await restoreFile(item) || (item.linkedPath && await reconnect(item))
        if(!file) throw Error('Reconnect '+item.name+' before exporting its original media.')
        const blob=await materialize(file)
        entry.bytes=blob.size
        media.push(blob)
      }
    }
    records.push(entry)
  }
  const ids=new Set(items.map(m=>m.id))
  const lists=playlists.map(l=>({name:l.name,ids:l.ids.filter(id=>ids.has(id))})).filter(l=>l.ids.length || workspace)
  const manifest=new Blob([JSON.stringify({format:1,name,records,lists,folders,workspace})])
  const header=new TextEncoder().encode('Queuevid1 '+String(manifest.size).padStart(16,'0')+'\n')
  download(name+(workspace?'.qvsession':'.qvlibrary'),new Blob([header,manifest,...media]))
}

async function unpack(file) {
  const header=await file.slice(0,27).text()
  const match=/^Queuevid1 (\d{16})\n$/.exec(header)
  if(!match) throw Error('Choose a Queuevid library or workspace export.')
  let offset=27+Number(match[1])
  if(offset>file.size) throw Error('Incomplete Queuevid archive.')
  const data=JSON.parse(await file.slice(27,offset).text())
  if(data.format!==1 || !validText(data.name) || !Array.isArray(data.records) || !Array.isArray(data.lists)) throw Error('Invalid library manifest.')
  if(data.folders!==undefined && !(Array.isArray(data.folders)&&data.folders.every(f=>typeof f?.directory==='string' && typeof f.recursive==='boolean')))throw Error('Invalid folder list.')
  const known=new Set()
  for(const entry of data.records) {
    const m=entry.meta=pick(entry.meta,metadata)
    if (![m.name,m.title,m.id].every(validText) || known.has(m.id) ||
      !Array.isArray(m.notes) || !m.notes.every(n=>finite(n?.time)&&validText(n.text)) ||
      !Array.isArray(m.ranges) || !m.ranges.every(r=>finite(r?.start)&&finite(r.end)&&validText(r.name))) throw Error('Invalid library entry.')
    const identity=m.demo==null ? JSON.stringify([m.name,m.size,m.modified,m.folder || '']) : sampleItems()[m.demo]?.id
    if(m.sourcePath!==undefined && !validText(m.sourcePath))throw Error('Invalid source path.')
    if(m.id!==identity) throw Error('Unrecognised media identity.')
    known.add(m.id)
    for(const mode of ['detail','thumbs'])entry[mode+'Partial']=cleanResult(entry[mode+'Partial'])
    entry.detail=cleanResult(entry.detail)
    entry.thumbs=cleanResult(entry.thumbs)
    if(entry.bytes!==undefined) {
      if(!Number.isSafeInteger(entry.bytes)||entry.bytes<0||offset+entry.bytes>file.size||entry.bytes!==m.size) throw Error('Incomplete media in archive.')
      entry.file=new File([file.slice(offset,offset+entry.bytes)],m.name,{type:m.type,lastModified:m.modified})
      offset+=entry.bytes
    }
  }
  if(offset!==file.size || !data.lists.every(l=>validText(l?.name)&&Array.isArray(l.ids)&&l.ids.every(id=>known.has(id)))) throw Error('Invalid archive contents.')
  return data
}

export function libraryArchives(state,api) {
  const members=()=>api.items().filter(m=>m.inLibrary)
  const shelf=()=>state.libraryShelf ||= []
  const name=()=>state.libraryName || 'My library'
  function unique(n) {
    const used=new Set([name(),...shelf().map(s=>s.name)])
    let out=n
    for(let i=2;used.has(out);i++) out=n+' ('+i+')'
    return out
  }
  function close() {
    const files=members()
    if(files.length)shelf().push({name:name(),ids:files.map(m=>m.id),folders:[...state.pathFolders]})
    for(const m of files)m.inLibrary=false
    state.pathFolders=[]
    state.libraryName='My library'
  }
  function openSaved(i) {
    const [saved]=shelf().splice(i,1)
    close()
    const ids=new Set(saved.ids)
    for(const m of api.items())m.inLibrary=ids.has(m.id)
    state.pathFolders=saved.folders || []
    state.libraryName=saved.name
    api.changed()
    panel()
  }
  async function open(file,merge,session=false) {
    const data=await unpack(file)
    if(session !== !!data.workspace)throw Error('Choose the matching library or workspace file.')
    const known=new Map(api.items().map(m=>[m.id,m]))
    const staged=[]
    if(session) api.validateWorkspace(data.workspace,new Set(data.records.map(e=>e.meta.id)))
    for(const entry of data.records) {
      const m={...entry.meta}
      if(m.demo!=null)setupSample(m)
      for(const mode of ['detail','thumbs'])Object.assign(m,entry[mode+'Partial'] || {})
      for(const mode of ['detail','thumbs']) if(entry[mode]) {
        await writeAnalysis(m,mode,entry[mode])
        Object.assign(m,entry[mode])
        m[mode+'Done']=true
      }
      if(entry.file){m.file=entry.file;m.offline=true}
      staged.push(m)
    }
    if(!merge)close()
    const membership=session?new Set(data.workspace.library):null
    for(const m of staged) {
      const existing=known.get(m.id)
      if(existing) {
        if(merge) {
          for(const key of ['notes','ranges']) {
            const entries=[...existing[key],...m[key]]
            m[key]=[...new Map(entries.map(v=>[JSON.stringify(v),v])).values()]
          }
        }
        m.inReview=existing.inReview || m.inReview
        Object.assign(existing,m)
      } else api.items().push(m)
      const imported=existing || m
      imported.inLibrary=membership ? membership.has(m.id) : true
    }
    if(!merge)state.libraryName=data.name
    for(const folder of data.folders || []) if(!state.pathFolders.some(f=>f.directory===folder.directory))state.pathFolders.push({directory:folder.directory,recursive:folder.recursive})
    if(session)state.playlists.splice(0,state.playlists.length)
    for(const list of data.lists) {
      if(!state.playlists.some(l=>l.name===list.name && JSON.stringify(l.ids)===JSON.stringify(list.ids))) state.playlists.push({name:list.name,ids:[...list.ids]})
    }
    if(session) api.restoreWorkspace(data.workspace)
    await api.changed(staged.filter(m=>m.file))
    if(!session)panel()
    toast('Opened '+data.name)
  }
  function panel() {
    const files=members()
    const selected=api.selected().filter(m=>m.inLibrary)
    const box=modal('Libraries and workspace','<h3>'+esc(name())+'</h3><p>'+files.length+' files</p>'+
      '<div class="archiveActions"><button id="libRename">Rename library</button><button id="libNew">New library</button><button id="libClose">Close library</button>'+
      '<button id="libOpen">Open archive…</button><button id="libMerge">Merge archive…</button>'+
      '<button id="libExport">Export library</button><button id="libSplit">Split selected ('+selected.length+')</button></div>'+
      '<label class="check"><input id="clearLibraryQueue" type="checkbox"> Also remove library files from queues on close</label><label class="check"><input id="includeMedia" type="checkbox"> Include original media in export</label>'+
      shelf().map((s,i)=>'<button class="option" data-lib="'+i+'">Open '+esc(s.name)+' · '+s.ids.length+' files</button><button data-combine="'+i+'">Merge into current library</button>').join('')+
      '<hr><button id="saveWorkspace">Export workspace</button> <button id="openWorkspace">Open workspace…</button>')
    $('#libRename').onclick=()=>ask('Rename library','Library name',name(),value=>{state.libraryName=value;api.changed();panel()})
    for(const el of box.querySelectorAll('[data-combine]'))el.onclick=()=>{
      const [source]=shelf().splice(+el.dataset.combine,1)
      const ids=new Set(source.ids)
      for(const m of api.items())if(ids.has(m.id))m.inLibrary=true
      api.changed();panel()
    }
    $('#libNew').onclick=()=>ask('New library','Library name','',value=>{close();state.libraryName=value;api.changed();panel()})
    $('#libClose').onclick=()=>{if($('#clearLibraryQueue').checked)api.removeQueues(new Set(files.map(m=>m.id)));close();api.changed();panel()}
    $('#libOpen').onclick=()=>importFile('.qvlibrary',f=>open(f,false))
    $('#libMerge').onclick=()=>importFile('.qvlibrary',f=>open(f,true))
    $('#libExport').onclick=()=>run(()=>pack(name(),files,state.playlists,$('#includeMedia').checked,state.pathFolders))
    $('#libSplit').disabled=!selected.length
    $('#libSplit').onclick=()=>ask('Split selected files','New library name',name()+' subset',value=>{
      shelf().push({name:unique(value),ids:selected.map(m=>m.id)})
      for(const m of selected)m.inLibrary=false
      api.changed();panel()
    })
    for(const el of box.querySelectorAll('[data-lib]'))el.onclick=()=>openSaved(+el.dataset.lib)
    $('#saveWorkspace').onclick=()=>run(()=>pack(name(),api.items(),state.playlists,$('#includeMedia').checked,state.pathFolders,
      {...api.workspace(),library:files.map(m=>m.id),shelf:shelf()}))
    $('#openWorkspace').onclick=()=>importFile('.qvsession',f=>open(f,false,true))
  }
  return panel
}
