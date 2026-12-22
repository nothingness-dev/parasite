import { paintCircuits } from './machinery'
import { Container, Graphics, Sprite, Texture, WebGLRenderer } from 'pixi.js'

// A single pooled renderer replaces the floor canvas only after a successful frame.
// Coordinates here are half-resolution texels of the deterministic habitat painter.
export async function makeDeck() {
  const renderer = new WebGLRenderer()
  await renderer.init({ width: 1, height: 1, resolution: 1, antialias: false, backgroundAlpha: 0 })
  const canvas = renderer.canvas as HTMLCanvasElement
  canvas.className = 'habitat gpu-floor'
  canvas.setAttribute('aria-hidden', 'true')
  const stage = new Container()
  const floor = new Sprite()
  const lighting = new Graphics()
  stage.addChild(floor, lighting)
  let source: HTMLCanvasElement | undefined
  let lost = false

  function paint() {
    if (!source?.isConnected || lost) return
    renderer.render(stage)
    source.hidden = true
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    lost = true
    canvas.hidden = true
    if (source) source.hidden = false
  })
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false
    if (!canvas.isConnected || !source?.isConnected) return
    canvas.hidden = false
    floor.texture.source.update()
    paint()
  })
  return (terrain: HTMLCanvasElement, alarms: string, contamination = false) => {
    if (source !== terrain) {
      if (source) {
        source.hidden = false
        floor.texture.destroy(true)
      }
      renderer.resize(terrain.width, terrain.height)
      source = terrain
      const texture = Texture.from(terrain, true)
      texture.source.scaleMode = 'nearest'
      floor.texture = texture
    }
    if (canvas.previousElementSibling !== terrain) terrain.after(canvas)
    canvas.hidden = lost
    const color =
      alarms === 'reactor'
        ? 0xff6244
        : alarms === 'lights'
          ? 0xffac66
          : alarms === 'doors'
            ? 0xffd07a
            : alarms === 'comms'
              ? 0xc69afa
              : contamination
                ? 0xb8f06a
                : 0x84ffdb
    lighting.clear()
    if (G.map)
      paintCircuits(
        lighting,
        RoomPaths.layout(G.currentRoom, G.map.id).equipment,
        alarms,
        contamination,
      )
    // Recessed runway guides (dim/omitted during blackout so distant clues stay dark).
    if (alarms !== 'lights') {
      for (const side of [-1, 1]) {
        const x = terrain.width / 2 + side * (terrain.width / 2 - 144)
        for (let d = 3; d > 0; d--)
          lighting.rect(x - d * 12, terrain.height / 2 - d * 7, d * 24, d * 14).fill({
            color,
            alpha: 0.04,
          })
        for (let i = 0; i < 3; i++) {
          const a = x - side * i * 8
          lighting
            .poly([a, terrain.height / 2 - 6, a + side * 6, terrain.height / 2, a, terrain.height / 2 + 6])
            .stroke({ color, width: 2, alpha: 0.76 })
        }
      }
    }
    // Distinct non-color top/bottom emergency deck patterns.
    if (alarms === 'reactor') {
      for (const y of [134, terrain.height - 134])
        for (let x = 162; x <= terrain.width - 162; x += 68) {
          // Alternating stepped hazard diamond + double chevron bar.
          lighting.rect(x - 6, y - 3, 12, 6).fill({ color, alpha: 0.25 })
          lighting.rect(x - 3, y - 5, 6, 10).fill(color)
          lighting.rect(x + 14, y - 1, 16, 2).fill(color)
          lighting.rect(x + 14, y + 3, 16, 2).fill({ color, alpha: 0.7 })
        }
    } else if (alarms === 'lights') {
      for (const y of [134, terrain.height - 134])
        for (let x = 162; x <= terrain.width - 162; x += 84) {
          // Broken outage strip with dark center notch (no bright wide wash).
          lighting.rect(x - 10, y, 8, 2).fill({ color, alpha: 0.55 })
          lighting.rect(x + 2, y, 8, 2).fill({ color, alpha: 0.55 })
        }
    } else if (alarms === 'doors') {
      for (const y of [134, terrain.height - 134])
        for (let x = 162; x <= terrain.width - 162; x += 72) {
          // Interlocking lock-bar bracket teeth [ | ].
          lighting.rect(x - 8, y - 4, 2, 10).fill(color)
          lighting.rect(x - 2, y - 2, 4, 6).fill({ color, alpha: 0.85 })
          lighting.rect(x + 6, y - 4, 2, 10).fill(color)
        }
    } else if (alarms === 'comms') {
      for (const y of [134, terrain.height - 134])
        for (let x = 162; x <= terrain.width - 162; x += 64) {
          // Staggered fragmented signal-static dashes.
          lighting.rect(x - 12, y - 2, 10, 2).fill({ color, alpha: 0.8 })
          lighting.rect(x + 2, y + 2, 14, 2).fill({ color, alpha: 0.55 })
          lighting.rect(x + 20, y - 2, 4, 2).fill({ color, alpha: 0.7 })
        }
    }
    if (contamination) {
      for (const y of [146, terrain.height - 146])
        for (let x = 170; x <= terrain.width - 170; x += 92) {
          // Stepped bio-hazard dotted cluster.
          lighting.rect(x - 6, y - 2, 3, 3).fill({ color: 0xb8f06a, alpha: 0.82 })
          lighting.rect(x, y + 2, 3, 3).fill({ color: 0xb8f06a, alpha: 0.82 })
          lighting.rect(x + 6, y - 2, 3, 3).fill({ color: 0xb8f06a, alpha: 0.82 })
        }
    }
    paint()
  }
}
