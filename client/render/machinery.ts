import type { Graphics } from 'pixi.js'
import type { Equipment } from '../game'

// All marks follow the same world-to-texel transform as Habitat. Instrument
// bulbs use square pixels even when cabinets have different aspect ratios.
export function paintCircuits(
  layer: Graphics,
  devices: Equipment[],
  alarm: string,
  contamination = false,
) {
  const power = alarm !== 'lights'
  for (const { x, y, w, h, kind } of devices) {
    const cx = Math.round(96 + (x + w / 2) / 2)
    const base = Math.round(96 + (y + h) / 2)
    const color =
      !power
        ? 0xffbe6b
        : alarm === 'reactor'
          ? 0xff7048
          : alarm === 'doors'
            ? 0xffd07a
            : alarm === 'comms'
              ? 0xc69afa
              : contamination
                ? 0xb8f06a
                : 0x84ffdb
    const width = Math.floor(Math.min(32, w / 6))
    layer.rect(cx - width, base - 1, width * 2, 5).fill(0x0b1626)
    for (let i = -1; i <= 1; i++) {
      const left = cx + i * (width - 5) - 2
      // Distinct non-color lamp patterns per state.
      const lit =
        !power
          ? i === 0
          : alarm === 'reactor'
            ? i !== 0
            : alarm === 'comms'
              ? i === -1
              : true
      layer.rect(left, base, 5, 2).fill(lit ? color : 0x3b3847)
    }
    if (alarm === 'doors') {
      // Interlocking vertical lock-tooth brackets flanking the base bar.
      layer.rect(cx - width - 3, base - 2, 2, 7).fill(color)
      layer.rect(cx + width + 1, base - 2, 2, 7).fill(color)
    }
    if (!power) continue
    for (const dir of [-1, 1]) {
      const lead = cx + dir * (width - 3)
      if (alarm === 'comms') {
        // Broken signal dash-gap trace.
        layer.rect(lead, base + 4, 2, 3).fill({ color, alpha: 0.72 })
        layer.rect(lead + dir * 6, base + 10, 4, 2).fill({ color, alpha: 0.72 })
      } else {
        layer
          .poly([lead, base + 4, lead, base + 7, lead + dir * 6, base + 13, lead + dir * 12, base + 13])
          .stroke({ color, width: 1, alpha: 0.6 })
      }
    }
    if (alarm === 'reactor' && (kind === 'core' || kind === 'console' || kind === 'battery')) {
      // Stepped hazard diamond mark beneath critical reactor units.
      layer.rect(cx - 2, base + 5, 4, 4).fill(color)
      layer.rect(cx - 4, base + 6, 8, 2).fill(color)
    } else if (contamination && (kind === 'specimen' || kind === 'medical' || kind === 'bench')) {
      // Dotted 4-corner biohazard pip cluster.
      for (const [dx, dy] of [
        [-10, 4],
        [8, 4],
        [-6, 9],
        [4, 9],
      ])
        layer.rect(cx + dx, base + dy, 3, 2).fill({ color: 0xb8f06a, alpha: 0.85 })
    } else if (kind === 'core' || kind === 'specimen' || kind === 'medical') {
      for (let i = 1; i <= 3; i++)
        layer.rect(cx - i * 8, base + 4, i * 16, 4).fill({ color, alpha: 0.055 })
    }
  }
}
