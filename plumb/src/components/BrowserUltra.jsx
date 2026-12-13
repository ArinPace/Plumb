import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export default function BrowserUltra({stage}) {
  const [open,setOpen]=useState(false)
  const [samples,setSamples]=useState(0)
  const [failed,setFailed]=useState(false)
  const canvas=useRef(null)
  useEffect(()=>{
    if(!open) return
    let closed=false, cancel
    import('../lib/browserTrace.js').then(({trace})=>{
      if(!closed) cancel=trace(stage.current?.renderState(),canvas.current,setSamples,()=>setFailed(true))
    }).catch(error=>{console.warn(error); if(!closed) setFailed(true)})
    return ()=>{closed=true; cancel?.()}
  },[open,stage])
  function download(){
    const link=document.createElement('a')
    link.download='inlay-room.png'
    link.href=canvas.current.toDataURL()
    link.click()
  }
  return <>
    <button className="btn btn-sm" onClick={()=>{setFailed(false);setSamples(0);setOpen(true)}}>Ultra render</button>
    {open && createPortal(<div className="ultra-overlay" role="dialog" aria-modal="true" aria-label="Ultra render"
      onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
      <canvas ref={canvas} hidden={failed} style={{maxWidth:'100%',maxHeight:'calc(100% - 110px)'}}/>
      <div>
        <span role="status">{failed ? 'GPU rendering unavailable in this browser. Your interactive room is still available.'
          : samples ? 'Ultra · '+samples+' / 128 samples' : 'Preparing GPU lighting…'}</span>
        {samples>0 && !failed && <button className="btn" onClick={download}>Save PNG</button>}
        <button className="btn" autoFocus onClick={()=>setOpen(false)}>Back to 3D</button>
      </div>
    </div>,document.body)}
  </>
}
