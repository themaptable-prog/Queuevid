// The media element owns audio focus. System buttons operate on the same queue
// and playhead as the visible controls, including when timers are throttled.
export function backgroundPlayback(deck, queue, settings) {
  const media=deck.video
  const session=navigator.mediaSession
  let lastTitle, lastFile
  function sync(){
    if(!session)return
    const item=deck.active()
    if(item!==lastFile||item?.title!==lastTitle){
      lastFile=item;lastTitle=item?.title
      if(typeof MediaMetadata!=='undefined')session.metadata=item?new MediaMetadata({
        title:item.title, artist:'Queuevid', album:item.folder||'',
        artwork:[{src:new URL('../assets/icon-512.png',import.meta.url).href,sizes:'512x512',type:'image/png'}]
      }):null
    }
    session.playbackState=!item?'none':media.paused?'paused':'playing'
    if(session.setPositionState){
      if(item&&Number.isFinite(media.duration)&&media.duration>0){
        session.setPositionState({duration:media.duration,playbackRate:media.playbackRate,
          position:Math.min(media.duration,Math.max(0,media.currentTime))})
      }else session.setPositionState()
    }
  }
  if(session){
    const handlers={
      play:()=>deck.play(),pause:()=>media.pause(),stop:()=>settings.stop(),
      nexttrack:()=>queue.move(1),previoustrack:()=>queue.move(-1),
      seekto:e=>deck.seek(e.seekTime),
      seekbackward:e=>deck.skip(-(e.seekOffset||10)),seekforward:e=>deck.skip(e.seekOffset||10)
    }
    for(const [action,handler] of Object.entries(handlers)){
      try{session.setActionHandler(action,handler)}catch{}
    }
    for(const event of ['loadedmetadata','timeupdate','play','pause','ratechange','emptied','seeked','ended']){
      media.addEventListener(event,sync)
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&!settings.enabled())media.pause()
    sync()
  })
}
