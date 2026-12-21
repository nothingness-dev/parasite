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
  return (terrain: HTMLCanvasElement, alarms: string) => {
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
    const color = alarms === 'reactor' ? 0xff6244 : alarms === 'lights' ? 0xffac66 : 0x84ffdb
    lighting.clear()
    if (G.map) paintCircuits(lighting, RoomPaths.layout(G.currentRoom, G.map.id).equipment, alarms)
    // Recessed runway lights and stepped pools of light, without per-frame filters.
    for (const side of [-1, 1]) {
      const x = terrain.width/2 + side * (terrain.width/2 - 144)
      for (let d = 3; d > 0; d--) lighting.ellipse(x, terrain.height/2, d * 16, d * 9).fill({ color, alpha: 0.045 })
      for (let i = 0; i < 3; i++) {
        const a = x - side * i * 8
        lighting.poly([a, terrain.height/2-6, a + side * 6, terrain.height/2, a, terrain.height/2+6]).stroke({ color, width: 2, alpha: 0.76 })
      }
    }
    if (alarms === 'reactor' || alarms === 'lights') {
      for (const y of [134, terrain.height - 134])
        for (let x = 162; x <= terrain.width-162; x += 78) {
          lighting.rect(x - 12, y, 24, 2).fill(color)
          lighting.rect(x - 14, y - 4, 28, 10).fill({ color, alpha: 0.23 })
        }
    }
    paint()
  }
}
