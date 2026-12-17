import type { Graphics } from 'pixi.js'
import type { Equipment } from '../game'

// All marks follow the same world-to-texel transform as Habitat. Instrument
// bulbs use square pixels even when cabinets have different aspect ratios.
export function paintCircuits(layer: Graphics, devices: Equipment[], alarm: string) {
  const power = alarm !== 'lights'
  for (const { x, y, w, h, kind } of devices) {
    const cx = Math.round(96 + (x + w / 2) / 2)
    const base = Math.round(96 + (y + h) / 2)
    const color = !power ? 0xffbe6b : alarm === 'reactor' ? 0xff7048 : 0x84ffdb
    const width = Math.floor(Math.min(32, w / 6))
    layer.rect(cx - width, base - 1, width * 2, 5).fill(0x0b1626)
    for (let i = -1; i <= 1; i++) {
      const left = cx + i * (width - 5) - 2
      layer.rect(left, base, 5, 2).fill(power || i === 0 ? color : 0x4d4651)
    }
    if (!power) continue
    for (const dir of [-1, 1]) {
      const lead = cx + dir * (width - 3)
      layer
        .poly([lead, base + 4, lead, base + 7, lead + dir * 6, base + 13, lead + dir * 12, base + 13])
        .stroke({ color, width: 1, alpha: 0.6 })
    }
    if (kind === 'core' || kind === 'specimen' || kind === 'medical') {
      for (let i = 1; i <= 4; i++)
        layer.ellipse(cx, base + 5, i * 9, i * 2).fill({ color, alpha: 0.065 })
    }
  }
}
