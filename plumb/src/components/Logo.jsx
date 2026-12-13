import React from 'react'

export function Mark({ size = 28 }) {
  return <img src="/plumb-loading-mark.png" width={size} height={size} alt="" aria-hidden="true" className="mark" style={{ objectFit: 'cover', objectPosition: 'center 38%' }} />
}

export default function Logo() {
  return (
    <span className="logo" aria-label="room.io" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 128, height: 30, overflow: 'hidden', flex: '0 0 128px' }}>
      <img src="/plumb-loading-wordmark.png" alt="room.io" style={{ width: 220, height: 220, objectFit: 'cover', flex: '0 0 auto' }} />
    </span>
  )
}
