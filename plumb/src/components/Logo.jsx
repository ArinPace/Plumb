import React from 'react'

// The mark: a plumb bob hanging on its line. The line is the String; the bob finds true.
export function Mark({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="mark">
      <line x1="16" y1="1" x2="16" y2="14" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="16" cy="14.6" r="1.4" fill="currentColor" />
      <path d="M10.5 16.5h11l-5.5 13.5z" fill="#B0843A" />
      <path d="M10.5 16.5h11l-1.2 3h-8.6z" fill="#8F6A2C" />
    </svg>
  )
}

export default function Logo() {
  return (
    <span className="logo">
      <Mark />
      <span className="wordmark">Plumb</span>
    </span>
  )
}
