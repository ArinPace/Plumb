import React, { useEffect, useState } from 'react'
import { productShot } from '../lib/offscreen.js'

export default function Thumb({ product, size = 'm' }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let live = true
    if (product.image) {
      setSrc(product.image)
      return
    }
    setSrc(null)
    Promise.resolve(productShot(product))
      .then((url) => live && setSrc(url))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [product.id])
  return (
    <span className={`thumb thumb-${size}`} style={{ '--swatch': product.color }}>
      {src ? (
        <img
          referrerPolicy="no-referrer"
          onError={() => {
            if (src === product.image)
              Promise.resolve(productShot(product))
                .then(setSrc)
                .catch(() => setSrc(null))
            else setSrc(null)
          }}
          src={src}
          alt=""
        />
      ) : (
        <span className="thumb-wait" />
      )}
    </span>
  )
}
