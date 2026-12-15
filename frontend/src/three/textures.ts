/**
 * Procedural PBR textures drawn on canvas (no downloads): herringbone oak, marble, tiles,
 * stone pavers, linen, leather, plaster, wet asphalt and lit city windows.
 * Each returns colour + roughness (+ bump) maps; results are cached.
 */
import * as THREE from 'three'

const cache = new Map<string, any>()
function memo<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make())
  return cache.get(key)
}

// ---------------------------------------------------------------- noise
function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

function valueNoise(seed: number, size = 256) {
  const r = rng(seed)
  const grid = new Float32Array(size * size).map(() => r())
  const at = (x: number, y: number) => grid[((y & (size - 1)) * size) + (x & (size - 1))]
  const smooth = (t: number) => t * t * (3 - 2 * t)
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y)
    const xf = smooth(x - xi), yf = smooth(y - yi)
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1)
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf
  }
}

/** Seamless fractal noise sampled on a torus-free tile by wrapping the lattice (period = size/scale). */
function fbm(n: (x: number, y: number) => number, x: number, y: number, oct = 5) {
  let v = 0, a = 0.5, f = 1
  for (let i = 0; i < oct; i++) { v += a * n(x * f, y * f); f *= 2; a *= 0.5 }
  return v
}

function canvas(size: number) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  return [c, c.getContext('2d', { willReadFrequently: true })!] as const
}

function tex(c: HTMLCanvasElement, srgb: boolean, repeat: [number, number] = [1, 1], aniso = 8) {
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(...repeat)
  t.anisotropy = aniso
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.needsUpdate = true
  return t
}

export interface PBR { map: THREE.Texture; roughnessMap?: THREE.Texture; bumpMap?: THREE.Texture }

function clonePBR(p: PBR, repeat: [number, number], rotation = 0): PBR {
  const f = (t?: THREE.Texture) => {
    if (!t) return undefined
    const c = t.clone()
    c.repeat.set(...repeat)
    c.center.set(0.5, 0.5)
    c.rotation = rotation
    c.needsUpdate = true
    return c
  }
  // only include maps that exist: three warns about material parameters set to undefined
  const out: PBR = { map: f(p.map)! }
  if (p.roughnessMap) out.roughnessMap = f(p.roughnessMap)
  if (p.bumpMap) out.bumpMap = f(p.bumpMap)
  return out
}

// ---------------------------------------------------------------- herringbone oak parquet
function herringboneBase(): PBR {
  const S = 1024, W = 32, L = 128
  const [c, g] = canvas(S)
  const [rc, rg] = canvas(S)
  const [bc, bg] = canvas(S)
  const r = rng(7)
  const grain = valueNoise(11, 256)
  g.fillStyle = '#3a2416'; g.fillRect(0, 0, S, S)
  rg.fillStyle = '#7a7a7a'; rg.fillRect(0, 0, S, S)
  bg.fillStyle = '#000'; bg.fillRect(0, 0, S, S)
  // lattice: offset = m(W,W) + n(L,-L); plank H at [0,L]x[0,W], V at [L,L+W]x[W-L,W]
  const planks: [number, number, number, number][] = []
  for (let m = -40; m < 40; m++) for (let n = -10; n < 10; n++) {
    const ox = m * W + n * L, oy = m * W - n * L
    if (ox < -2 * L || ox > S + L || oy < -2 * L || oy > S + 2 * L) continue
    planks.push([ox, oy, L, W], [ox + L, oy + W - L, W, L])
  }
  for (const [x, y, w, h] of planks) {
    const tone = r()
    const hue = 26 + tone * 8, sat = 38 + tone * 14, lig = 30 + tone * 16
    g.fillStyle = `hsl(${hue} ${sat}% ${lig}%)`
    g.fillRect(x + 1, y + 1, w - 2, h - 2)
    // grain lines along the plank
    const horiz = w > h
    const lines = 7 + Math.floor(r() * 6)
    for (let i = 0; i < lines; i++) {
      g.strokeStyle = `hsla(${hue - 4} ${sat}% ${lig - 10 - r() * 8}% / ${0.18 + r() * 0.25})`
      g.lineWidth = 0.6 + r() * 1.2
      g.beginPath()
      const off = (i + r()) / lines
      const seg = 24
      for (let s = 0; s <= seg; s++) {
        const t = s / seg
        const wob = (grain((x + t * w) * 0.08, (y + off * h) * 0.5 + i) - 0.5) * 3
        const px = horiz ? x + t * w : x + off * w + wob
        const py = horiz ? y + off * h + wob : y + t * h
        s ? g.lineTo(px, py) : g.moveTo(px, py)
      }
      g.stroke()
    }
    // a knot now and then
    if (r() < 0.08) {
      g.fillStyle = `hsla(${hue - 6} 40% 18% / 0.55)`
      g.beginPath(); g.ellipse(x + w * r(), y + h * r(), 3 + r() * 4, 2 + r() * 2, 0, 0, Math.PI * 2); g.fill()
    }
    const rv = 95 + Math.floor(r() * 50)
    rg.fillStyle = `rgb(${rv},${rv},${rv})`; rg.fillRect(x + 1, y + 1, w - 2, h - 2)
    bg.fillStyle = '#fff'; bg.fillRect(x + 1.5, y + 1.5, w - 3, h - 3)
  }
  return { map: tex(c, true), roughnessMap: tex(rc, false), bumpMap: tex(bc, false) }
}
export const herringbone = (repeat: [number, number]) => clonePBR(memo('herringbone', herringboneBase), repeat, Math.PI / 4)

// ---------------------------------------------------------------- marble
function marbleBase(dark: boolean): PBR {
  const S = 512
  const [c, g] = canvas(S)
  const [rc, rg] = canvas(S)
  const n = valueNoise(dark ? 3 : 5, 64)
  const img = g.createImageData(S, S)
  const rim = rg.createImageData(S, S)
  const k = 64 / S
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = x * k, ny = y * k
    const turb = fbm(n, nx * 1.2, ny * 1.2, 5)
    const vein = Math.abs(Math.sin((nx * 0.9 + ny * 0.6) * 1.6 + turb * 9))
    const fine = Math.pow(1 - vein, 14)
    const thick = Math.pow(1 - vein, 4) * 0.35
    const cloud = fbm(n, nx * 3 + 40, ny * 3, 3)
    const i = (y * S + x) * 4
    let v: number[]
    if (dark) {
      const base = 14 + cloud * 18
      const w = fine * 210 + thick * 60
      v = [base + w, base + w * 0.97, base + w * 0.92]
    } else {
      const base = 228 + cloud * 18
      const d = fine * 120 + thick * 40
      v = [base - d, base - d * 0.98, base - d * 0.9]
    }
    img.data[i] = v[0]; img.data[i + 1] = v[1]; img.data[i + 2] = v[2]; img.data[i + 3] = 255
    const rv = 30 + fine * 40 + cloud * 20
    rim.data[i] = rim.data[i + 1] = rim.data[i + 2] = rv; rim.data[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  rg.putImageData(rim, 0, 0)
  return { map: tex(c, true), roughnessMap: tex(rc, false) }
}
export const marble = (dark: boolean, repeat: [number, number] = [1, 1]) => clonePBR(memo(`marble${dark}`, () => marbleBase(dark)), repeat)

// ---------------------------------------------------------------- tiles / pavers
function tileBase(key: string, base: string, grout: string, cols: number, rows: number, jitter = 10, offsetRows = false): PBR {
  const S = 512
  const [c, g] = canvas(S)
  const [rc, rg] = canvas(S)
  const [bc, bg] = canvas(S)
  const r = rng(key.length * 97)
  const n = valueNoise(key.length * 13, 64)
  g.fillStyle = grout; g.fillRect(0, 0, S, S)
  rg.fillStyle = '#d0d0d0'; rg.fillRect(0, 0, S, S)
  bg.fillStyle = '#000'; bg.fillRect(0, 0, S, S)
  const tw = S / cols, th = S / rows, gap = Math.max(2, S / 256)
  const [h, s, l] = base.split(',').map(Number)
  for (let row = 0; row < rows; row++) for (let col = -1; col <= cols; col++) {
    const ox = offsetRows && row % 2 ? tw / 2 : 0
    const x = col * tw + ox, y = row * th
    const d = (r() - 0.5) * jitter
    g.fillStyle = `hsl(${h} ${s}% ${l + d}%)`
    g.fillRect(x + gap, y + gap, tw - gap * 2, th - gap * 2)
    const rv = 120 + r() * 50
    rg.fillStyle = `rgb(${rv},${rv},${rv})`; rg.fillRect(x + gap, y + gap, tw - gap * 2, th - gap * 2)
    bg.fillStyle = '#fff'; bg.fillRect(x + gap, y + gap, tw - gap * 2, th - gap * 2)
  }
  // speckle / wear
  const img = g.getImageData(0, 0, S, S)
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = (fbm(n, x / 16, y / 16, 4) - 0.5) * 18
    const i = (y * S + x) * 4
    img.data[i] += v; img.data[i + 1] += v; img.data[i + 2] += v
  }
  g.putImageData(img, 0, 0)
  return { map: tex(c, true), roughnessMap: tex(rc, false), bumpMap: tex(bc, false) }
}
export const kitchenTile = (repeat: [number, number]) => clonePBR(memo('ktile', () => tileBase('ktile', '30,6,78', '#9a958c', 8, 8, 5)), repeat)
export const darkTile = (repeat: [number, number]) => clonePBR(memo('dtile', () => tileBase('dtile', '25,10,16', '#0d0a08', 6, 6, 6)), repeat)
export const stonePaver = (repeat: [number, number]) => clonePBR(memo('paver', () => tileBase('paver', '34,10,62', '#5e5750', 4, 8, 9, true)), repeat)
export const sidewalk = (repeat: [number, number]) => clonePBR(memo('sidewalk', () => tileBase('sidewalk', '30,5,34', '#1b1917', 4, 4, 7)), repeat)

// ---------------------------------------------------------------- fabric / leather / plaster
function noiseSurface(key: string, rgb: [number, number, number], amp: number, scale: number, roughBase: number, weave = false): PBR {
  const S = 256
  const [c, g] = canvas(S)
  const [rc, rg] = canvas(S)
  const n = valueNoise(key.length * 31, 64)
  const img = g.createImageData(S, S)
  const rim = rg.createImageData(S, S)
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = (fbm(n, (x / S) * scale, (y / S) * scale, 4) - 0.5) * amp
    if (weave) v += ((x % 4 < 2) !== (y % 4 < 2) ? 4 : -4)
    const i = (y * S + x) * 4
    img.data[i] = rgb[0] + v; img.data[i + 1] = rgb[1] + v; img.data[i + 2] = rgb[2] + v; img.data[i + 3] = 255
    const rv = roughBase + v * 0.8
    rim.data[i] = rim.data[i + 1] = rim.data[i + 2] = rv; rim.data[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  rg.putImageData(rim, 0, 0)
  return { map: tex(c, true), roughnessMap: tex(rc, false) }
}
export const linen = (repeat: [number, number] = [2, 2]) => clonePBR(memo('linen', () => noiseSurface('linen', [238, 232, 220], 10, 24, 220, true)), repeat)
export const upholstery = (repeat: [number, number] = [1, 1]) => clonePBR(memo('uph', () => noiseSurface('uph', [196, 176, 150], 14, 30, 225, true)), repeat)
export const leather = (repeat: [number, number] = [1, 1]) => clonePBR(memo('leather', () => noiseSurface('leather', [122, 66, 36], 30, 10, 140)), repeat)
export const plaster = (repeat: [number, number] = [1, 1]) => clonePBR(memo('plaster', () => noiseSurface('plaster', [221, 207, 186], 12, 6, 210)), repeat)
export const darkStone = (repeat: [number, number] = [1, 1]) => clonePBR(memo('dstone', () => noiseSurface('dstone', [46, 44, 42], 22, 8, 150)), repeat)

// ---------------------------------------------------------------- wet asphalt (roughness puddles)
export const asphalt = (repeat: [number, number]) => clonePBR(memo('asphalt', () => {
  const S = 512
  const [c, g] = canvas(S)
  const [rc, rg] = canvas(S)
  const n = valueNoise(99, 64)
  const img = g.createImageData(S, S)
  const rim = rg.createImageData(S, S)
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const grain = (n(x * 0.9, y * 0.9) - 0.5) * 26
    const puddle = fbm(n, x / 70, y / 70, 4)
    const i = (y * S + x) * 4
    const v = 26 + grain
    img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v + 2; img.data[i + 3] = 255
    const rv = puddle > 0.55 ? 20 : 150 + grain * 2
    rim.data[i] = rim.data[i + 1] = rim.data[i + 2] = rv; rim.data[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  rg.putImageData(rim, 0, 0)
  return { map: tex(c, true), roughnessMap: tex(rc, false) }
}), repeat)

// ---------------------------------------------------------------- lit windows for city blocks / facades
export const cityWindows = () => memo('cityWin', () => {
  const S = 256
  const [c, g] = canvas(S)
  const r = rng(5)
  g.fillStyle = '#0b0d12'; g.fillRect(0, 0, S, S)
  for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
    const lit = r() < 0.42
    g.fillStyle = lit ? `hsl(${32 + r() * 14} ${60 + r() * 30}% ${50 + r() * 22}%)` : '#121620'
    g.fillRect(x * 32 + 6, y * 16 + 4, 20, 9)
  }
  return tex(c, true)
})

/** Soft warm "interior seen through glass" plate: bokeh lights + silhouettes of tables. */
export const interiorGlow = () => memo('interior', () => {
  const W = 512, H = 256
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  const grd = g.createLinearGradient(0, 0, 0, H)
  grd.addColorStop(0, '#3a2210'); grd.addColorStop(0.55, '#8a5224'); grd.addColorStop(1, '#2a170b')
  g.fillStyle = grd; g.fillRect(0, 0, W, H)
  const r = rng(21)
  for (let i = 0; i < 60; i++) {
    const x = r() * W, y = r() * H * 0.6, rad = 6 + r() * 26
    const b = g.createRadialGradient(x, y, 0, x, y, rad)
    b.addColorStop(0, `rgba(255,${190 + r() * 50},${120 + r() * 60},${0.5 + r() * 0.4})`)
    b.addColorStop(1, 'rgba(255,180,100,0)')
    g.fillStyle = b; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill()
  }
  g.fillStyle = 'rgba(20,10,5,0.55)'
  for (let i = 0; i < 9; i++) {
    const x = 30 + i * 56 + r() * 10, y = H * 0.72
    g.beginPath(); g.ellipse(x, y, 24, 6, 0, 0, Math.PI * 2); g.fill()
    g.fillRect(x - 2, y, 4, 40)
    g.fillRect(x - 30, y - 18, 8, 34); g.fillRect(x + 22, y - 18, 8, 34)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
})
