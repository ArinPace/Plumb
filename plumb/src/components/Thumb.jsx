import React, { useEffect, useState } from 'react'
import { productShot } from '../lib/offscreen.js'

export default function Thumb({ product, size = 'm' }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let live = true
    setSrc(null)
    Promise.resolve(productShot(product)).then((url) => live && setSrc(url)).catch(() => {})
    return () => { live = false }
  }, [product.id])
  return (
    <span className={`thumb thumb-${size}`} style={{ '--swatch': product.color }}>
      {src ? <img src={src} alt="" /> : <span className="thumb-wait" />}
    </span>
  )
}
