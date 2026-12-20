import {modal,esc} from './ui.js'
import {available, setupStatus, installTools} from './bridge.js'

export async function companionSetup(onReady){
  if (location.protocol === 'queuevid:') {
    modal('Playback codecs','<p>The Windows app includes an offline decoder for WMV and other legacy formats. Queuevid tries direct playback first.</p><div class="actions"><button data-close class="primary">Done</button></div>')
    return
  }
  const local=await available()
  let native=local?await setupStatus().catch(()=>null):null
  const box=modal('Playback & companion setup','<div class="qv-setup"></div>')
  const panel=box.querySelector('.qv-setup')
  let feedback=''
  const isOpen=()=>box.open&&panel.isConnected
  function render(){
    if(!isOpen())return
    panel.innerHTML='<h3>Playback codecs</h3><p>Included with Queuevid. Direct playback starts first. Compatibility playback uses the built-in decoder on this device.</p>'+
      '<hr><h3>Debian companion</h3>'+
      (native?'<p>FFmpeg and ffprobe · '+(native.media?'Ready':'Missing')+'<br>SFTP · '+(native.sftp?'Ready':'Missing')+'</p>'+
        (native.canInstall&&(!native.sftp||!native.media)?
          '<p>Choose what to install from your Debian repositories. Debian verifies the packages and handles any system authorisation.</p>'+
          (!native.media?'<button data-native="media">Install Debian FFmpeg</button>':'')+
          (!native.sftp?'<button data-native="sftp">Install SFTP support</button>':''):'')+
        (!native.canInstall&&(!native.media||!native.sftp)?'<p>Installing optional system tools needs a Debian administrator session or desktop authorisation agent. Built-in playback works without them.</p>':'')+
        '<p role="status">'+esc(native.message)+'</p>'
      :'<p>If the companion is running, open its local player. For a first launch, download the Python launcher and run it once from your Debian terminal. It opens Queuevid from wherever you saved it.</p>'+
       '<a class="secondary" href="http://127.0.0.1:8765/">Open local player</a> · <a href="./Queuevid.pyz" download>Download Queuevid.pyz</a><p><code>python3 Queuevid.pyz</code></p>')+
      '<p role="status" class="progress"></p><div class="actions">'+(typeof onReady==='function'?'<button class="primary" data-retry>Play file</button>':'')+'<button data-close>Done</button></div>'
    panel.querySelector('.progress').textContent=feedback
    for(const b of panel.querySelectorAll('[data-native]')){
      b.disabled=native.running
      b.onclick=async()=>{
        for(const a of panel.querySelectorAll('[data-native]'))a.disabled=true
        try{native=await installTools([b.dataset.native]);render();poll()}catch(e){feedback=e.message;render()}
      }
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
