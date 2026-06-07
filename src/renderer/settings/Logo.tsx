/**
 * BOL — app logo.
 *
 * An ornamental diamond monogram recreated as SVG (so the centre letter is
 * trivially editable) in the brand palette: deep maroon, antique gold, and
 * forest green on a warm cream disc. The background is transparent so the mark
 * sits naturally on cream (light) or dark surfaces.
 */

import React from 'react'

const MAROON = '#7c2530'
const GOLD = '#b9933f'
const FOREST = '#2d5a4b'
const CREAM = '#f6f0df'

/** A small filled diamond (rotated square) centred at (cx, cy). */
function Node({ cx, cy, s, fill }: { cx: number; cy: number; s: number; fill: string }): JSX.Element {
  return (
    <rect
      x={cx - s}
      y={cy - s}
      width={s * 2}
      height={s * 2}
      transform={`rotate(45 ${cx} ${cy})`}
      fill={fill}
    />
  )
}

export function Logo({
  className,
  letter = 'B'
}: {
  className?: string
  letter?: string
}): JSX.Element {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      {/* Outer antique-gold diamond frame */}
      <rect
        x={13}
        y={13}
        width={38}
        height={38}
        rx={2}
        transform="rotate(45 32 32)"
        fill="none"
        stroke={GOLD}
        strokeWidth={2}
      />
      {/* Inner maroon diamond */}
      <rect
        x={17}
        y={17}
        width={30}
        height={30}
        rx={1.5}
        transform="rotate(45 32 32)"
        fill="none"
        stroke={MAROON}
        strokeWidth={1.5}
      />
      {/* Ornamental nodes at the four diamond corners */}
      <Node cx={32} cy={10.8} s={2.4} fill={FOREST} />
      <Node cx={32} cy={53.2} s={2.4} fill={FOREST} />
      <Node cx={10.8} cy={32} s={2.4} fill={GOLD} />
      <Node cx={53.2} cy={32} s={2.4} fill={GOLD} />
      {/* Centre cream disc with a gold ring */}
      <circle cx={32} cy={32} r={12.5} fill={CREAM} stroke={GOLD} strokeWidth={1.5} />
      {/* Serif monogram */}
      <text
        x={32}
        y={33}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily="Georgia, 'Times New Roman', 'Hoefler Text', serif"
        fontSize={20}
        fontWeight={600}
        fill={MAROON}
      >
        {letter}
      </text>
    </svg>
  )
}
