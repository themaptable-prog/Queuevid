self.onmessage = async ({data}) => {
  try {
    importScripts(data.url)
    const ff=await createFFmpegCore({wasmBinary:data.wasm})
    let lastError=''
    ff.setLogger(({message})=>{if(message)lastError=message})
    ff.FS.writeFile('input',new Uint8Array(await data.file.arrayBuffer()))
    const args=['-v','error','-protocol_whitelist','file','-i','input','-map','0:V:0?','-map','0:a:'+data.track+'?',
      '-map_metadata','-1','-sn','-dn','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-pix_fmt','yuv420p','-threads','1']
    const filename=data.webm?'playback.webm':'playback.mp4'
    if(data.webm)args.push('-c:v','libvpx','-deadline','realtime','-cpu-used','8','-b:v','1500k','-c:a','libopus','-frame_duration','10','-compression_level','0','-ac','2','-ar','48000')
    else args.push('-c:v','libx264','-preset','ultrafast','-crf','23','-c:a','aac','-movflags','+faststart')
    if(ff.exec(...args,filename)!==0)throw Error(lastError||'This stream is unsupported by the built-in decoder.')
    const output=ff.FS.readFile(filename)
    self.postMessage({file:new File([output],filename,{type:data.webm?'video/webm':'video/mp4'})})
  }catch(e){self.postMessage({error:e.message||'Decode failed. Try the Debian companion.'})}
}
