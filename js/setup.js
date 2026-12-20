import {modal,esc} from './ui.js'
import {available, setupStatus, installTools} from './bridge.js'
import {installed, installCodecs, codecDownloads} from './codecs.js'

export async function companionSetup(onReady){
  if (location.protocol === 'queuevid:') {
    modal('Playback codecs','<p>The Windows player includes FFmpeg for offline WMV and other legacy formats. Compatibility conversion supports source files up to 512 MiB.</p><div class="actions"><button data-close class="primary">Done</button></div>')
    return
  }
  const local=await available()
  let native=local?await setupStatus().catch(()=>null):null
  const box=modal('Playback & companion setup','<div class="qv-setup"></div>')
  const panel=box.querySelector('.qv-setup')
  const controller=new AbortController()
  box.addEventListener('close',()=>controller.abort(),{once:true})
  let downloading=false, browserReady=await installed().catch(()=>false), feedback=''
  const isOpen=()=>box.open&&panel.isConnected
  function render(){
    if(!isOpen())return
    panel.innerHTML='<h3>Browser codecs</h3><p>'+ (browserReady?'Installed on this device.':'Download and verify a 32 MB FFmpeg package for offline playback of WMV and other formats.')+'</p>'+
      (!browserReady?'<button class="primary" data-web>Download codecs</button> <button class="secondary" data-select>Select downloaded files</button><input hidden type="file" multiple accept=".wasm,.js"><details><summary>Codec files for manual setup</summary><p>Save both files, then choose Select downloaded files.</p>'+codecDownloads.map(f=>'<a href="'+f.url+'" target="_blank" rel="noopener">'+f.name+'</a>').join(' · ')+'</details>':'')+
      '<hr><h3>Debian companion</h3>'+
      (native?'<p>FFmpeg and ffprobe · '+(native.media?'Ready':'Missing')+'<br>SFTP · '+(native.sftp?'Ready':'Missing')+'</p>'+
        (native.canInstall&&(!native.sftp||!native.media)?
          '<p>Choose what to install from your Debian repositories. Debian verifies the packages and handles any system authorisation.</p>'+
          (!native.media?'<button data-native="media">Install FFmpeg</button>':'')+
          (!native.sftp?'<button data-native="sftp">Install SFTP support</button>':''):'')+
        (!native.canInstall&&(!native.media||!native.sftp)?'<p>System installation needs a Debian administrator session or desktop authorisation agent. Browser codecs can be installed here without it.</p>':'')+
        '<p role="status">'+esc(native.message)+'</p>'
      :'<p>If the companion is running, open its local player. For a first launch, download the Python launcher and run it once from your Debian terminal. It opens Queuevid from wherever you saved it.</p>'+
       '<a class="secondary" href="http://127.0.0.1:8765/">Open local player</a> · <a href="./Queuevid.pyz" download>Download Queuevid.pyz</a><p><code>python3 Queuevid.pyz</code></p>')+
      '<p role="status" class="progress"></p><div class="actions">'+(typeof onReady==='function'&&(browserReady||native?.media)?'<button class="primary" data-retry>Play file</button>':'')+'<button data-close>Done</button></div>'
    panel.querySelector('.progress').textContent=feedback
    for(const b of panel.querySelectorAll('[data-native]')){
      b.disabled=native.running
      b.onclick=async()=>{
        for(const a of panel.querySelectorAll('[data-native]'))a.disabled=true
        try{native=await installTools([b.dataset.native]);render();poll()}catch(e){feedback=e.message;render()}
      }
    }
    const picker=panel.querySelector('input')
    if(picker){
      const get=async(files)=>{
        if(downloading)return
        downloading=true;feedback='Verifying and saving codecs…';render()
        try{await installCodecs(files,controller.signal);browserReady=true;feedback='Ready for offline playback.'}
        catch(e){feedback=e.message}
        finally{downloading=false;render()}
      }
      panel.querySelector('[data-web]').disabled=panel.querySelector('[data-select]').disabled=downloading
      panel.querySelector('[data-web]').onclick=()=>get([])
      panel.querySelector('[data-select]').onclick=()=>picker.click()
      picker.onchange=()=>{if(picker.files.length)get(picker.files)}
    }
    const retry=panel.querySelector('[data-retry]')
    if(retry)retry.onclick=()=>{box.close();onReady()}
  }
  async function poll(){
    if(!native?.running||!isOpen())return
    await new Promise(resolve=>setTimeout(resolve,1200))
    if(!isOpen())return
    try{native=await setupStatus();render();poll()}catch(e){feedback=e.message;render()}
  }
  render();poll()
}
