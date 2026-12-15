/** Reusable procedural props. High-count parts (chairs, plates, leaves) are instanced. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { leather, linen, marble, upholstery } from './textures'

// ---------------------------------------------------------------- shared materials
export const M = {
  linen: () => new THREE.MeshStandardMaterial({ ...linen([3, 3]), color: '#ffffff', roughness: 0.92 }),
  uph: () => new THREE.MeshStandardMaterial({ ...upholstery([1, 1]), roughness: 0.95 }),
  wood: (c = '#3b2617') => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0 }),
  brass: () => new THREE.MeshStandardMaterial({ color: '#c9974f', roughness: 0.28, metalness: 1 }),
  steel: () => new THREE.MeshStandardMaterial({ color: '#c8ccd0', roughness: 0.32, metalness: 1 }),
  brushed: () => new THREE.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.45, metalness: 0.9 }),
  black: () => new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.6, metalness: 0.2 }),
  porcelain: () => new THREE.MeshStandardMaterial({ color: '#f7f5f0', roughness: 0.18, metalness: 0 }),
  glass: () => new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.25, envMapIntensity: 1.5 }),
  leaf: () => new THREE.MeshStandardMaterial({ color: '#2f5a2a', roughness: 0.75 }),
  leather: () => new THREE.MeshStandardMaterial({ ...leather([2, 2]), roughness: 0.55 }),
  marbleDark: () => new THREE.MeshStandardMaterial({ ...marble(true, [1, 1]), roughness: 0.18 }),
  marbleLight: () => new THREE.MeshStandardMaterial({ ...marble(false, [1, 1]), roughness: 0.2 }),
  emissive: (c: string, i = 2) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i, toneMapped: false }),
}

/** One material instance per kind per scene, so hundreds of meshes share GPU state. */
export function useMats() {
  return useMemo(() => ({
    linen: M.linen(), uph: M.uph(), wood: M.wood(), woodLight: M.wood('#6b4a2e'), brass: M.brass(), steel: M.steel(),
    brushed: M.brushed(), black: M.black(), porcelain: M.porcelain(), glass: M.glass(), leaf: M.leaf(),
    leafLight: new THREE.MeshStandardMaterial({ color: '#4c7a3a', roughness: 0.7 }), leather: M.leather(),
    marbleDark: M.marbleDark(), marbleLight: M.marbleLight(), pot: new THREE.MeshStandardMaterial({ color: '#2b2724', roughness: 0.7 }),
    flower: new THREE.MeshStandardMaterial({ color: '#f6efe6', roughness: 0.8 }),
    candle: M.emissive('#ffb766', 3), warmLamp: M.emissive('#ffcf8a', 4), heat: M.emissive('#ff7a2e', 2.2),
    wicker: new THREE.MeshStandardMaterial({ color: '#a7865e', roughness: 0.9 }),
    terracotta: new THREE.MeshStandardMaterial({ color: '#8a4b2f', roughness: 0.85 }),
  }), [])
}
export type Mats = ReturnType<typeof useMats>

// ---------------------------------------------------------------- instancing helper
export interface Placement { p: [number, number, number]; r?: number; s?: number }
export interface Part { geo: THREE.BufferGeometry; mat: THREE.Material; off?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number]; cast?: boolean }

const _m = new THREE.Matrix4(), _p = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3()

export function Instanced({ items, parts, shadows = true }: { items: Placement[]; parts: Part[]; shadows?: boolean }) {
  return <>{parts.map((part, i) => <InstancedPart key={i} items={items} part={part} shadows={shadows} />)}</>
}

function InstancedPart({ items, part, shadows }: { items: Placement[]; part: Part; shadows: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh || !items.length) return // nothing rendered for an empty group
    const local = new THREE.Matrix4().compose(
      _v.set(...(part.off ?? [0, 0, 0])),
      _q.setFromEuler(_e.set(...(part.rot ?? [0, 0, 0]))),
      _s.set(...(part.scale ?? [1, 1, 1])),
    )
    items.forEach((it, i) => {
      const s = it.s ?? 1
      _p.compose(_v.set(...it.p), _q.setFromEuler(_e.set(0, it.r ?? 0, 0)), _s.set(s, s, s))
      _m.multiplyMatrices(_p, local)
      mesh.setMatrixAt(i, _m)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [items, part])
  if (!items.length) return null
  // key on the count: a new count needs a new InstancedMesh (its buffer size is fixed)
  return <instancedMesh key={items.length} ref={ref} args={[part.geo, part.mat, items.length]} castShadow={shadows && part.cast !== false} receiveShadow frustumCulled={false} />
}

// ---------------------------------------------------------------- geometries (shared)
export const G = {
  seat: new RoundedBoxGeometry(0.46, 0.09, 0.46, 3, 0.035),
  back: new RoundedBoxGeometry(0.46, 0.52, 0.07, 3, 0.03),
  leg: new THREE.CylinderGeometry(0.018, 0.014, 0.46, 8),
  stoolSeat: new THREE.CylinderGeometry(0.21, 0.19, 0.07, 24),
  stoolLeg: new THREE.CylinderGeometry(0.025, 0.03, 0.72, 10),
  plate: new THREE.CylinderGeometry(0.13, 0.1, 0.018, 28),
  glass: new THREE.CylinderGeometry(0.035, 0.028, 0.14, 12),
  sphere: new THREE.IcosahedronGeometry(1, 1),
  leafBlob: new THREE.IcosahedronGeometry(1, 0),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 24),
  wickerSeat: new THREE.CylinderGeometry(0.27, 0.24, 0.42, 18, 1, true),
}

/** Tablecloth drape profile for round tables (lathe). */
export function clothGeometry(radius: number, drop = 0.24) {
  const pts = [
    new THREE.Vector2(0, 0.012), new THREE.Vector2(radius - 0.02, 0.012), new THREE.Vector2(radius + 0.01, 0),
    new THREE.Vector2(radius + 0.035, -drop * 0.35), new THREE.Vector2(radius + 0.05, -drop * 0.8),
    new THREE.Vector2(radius + 0.06, -drop),
  ]
  return new THREE.LatheGeometry(pts, 48)
}

// ---------------------------------------------------------------- chairs (instanced)
export function chairsAround(x: number, z: number, shape: string, seats: number, rot = 0, radius = 0.98): Placement[] {
  const out: Placement[] = []
  if (shape === 'round' || shape === 'square') {
    for (let i = 0; i < seats; i++) {
      const a = (i / seats) * Math.PI * 2 + rot + (shape === 'square' ? Math.PI / 4 : 0)
      out.push({ p: [x + Math.sin(a) * radius, 0, z + Math.cos(a) * radius], r: a + Math.PI })
    }
  } else if (shape === 'rect') {
    const per = Math.max(1, Math.floor(seats / 2))
    for (let i = 0; i < per; i++) {
      const dz = (i - (per - 1) / 2) * 0.68
      const c = Math.cos(rot), s = Math.sin(rot)
      for (const side of [-1, 1]) {
        const lx = side * 0.78, lz = dz
        out.push({ p: [x + lx * c + lz * s, 0, z - lx * s + lz * c], r: rot + (side < 0 ? Math.PI / 2 : -Math.PI / 2) })
      }
    }
  }
  return out
}

export function Chairs({ items, mats }: { items: Placement[]; mats: Mats }) {
  const parts = useMemo<Part[]>(() => [
    { geo: G.seat, mat: mats.uph, off: [0, 0.47, 0] },
    { geo: G.back, mat: mats.uph, off: [0, 0.78, -0.2], rot: [-0.12, 0, 0] },
    ...([[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]] as const).map(([lx, lz]) =>
      ({ geo: G.leg, mat: mats.wood, off: [lx, 0.23, lz] as [number, number, number], cast: false })),
  ], [mats])
  return <Instanced items={items} parts={parts} />
}

export function Stools({ items, mats }: { items: Placement[]; mats: Mats }) {
  const parts = useMemo<Part[]>(() => [
    { geo: G.stoolSeat, mat: mats.leather, off: [0, 0.76, 0] },
    { geo: G.stoolLeg, mat: mats.brass, off: [0, 0.37, 0] },
    { geo: G.cyl, mat: mats.brass, off: [0, 0.01, 0], scale: [0.2, 0.02, 0.2] },
    { geo: new THREE.TorusGeometry(0.17, 0.012, 8, 24), mat: mats.brass, off: [0, 0.3, 0], rot: [Math.PI / 2, 0, 0], cast: false },
  ], [mats])
  return <Instanced items={items} parts={parts} />
}

export function WickerChairs({ items, mats }: { items: Placement[]; mats: Mats }) {
  const parts = useMemo<Part[]>(() => [
    { geo: G.wickerSeat, mat: mats.wicker, off: [0, 0.22, 0] },
    { geo: G.seat, mat: mats.linen, off: [0, 0.45, 0], scale: [1.05, 1.2, 1.05] },
    { geo: new THREE.CylinderGeometry(0.29, 0.29, 0.42, 18, 1, true, Math.PI * 0.6, Math.PI * 0.8), mat: mats.wicker, off: [0, 0.67, 0], rot: [0, Math.PI, 0] },
  ], [mats])
  return <Instanced items={items} parts={parts} />
}

// ---------------------------------------------------------------- tables
export function RoundTable({ x, z, mats, radius = 0.78, seats = 6, cloth }: { x: number; z: number; mats: Mats; radius?: number; seats?: number; cloth: THREE.BufferGeometry }) {
  const settings = useMemo(() => Array.from({ length: seats }, (_, i) => {
    const a = (i / seats) * Math.PI * 2
    return [Math.sin(a) * (radius - 0.22), Math.cos(a) * (radius - 0.22), a] as const
  }), [seats, radius])
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={G.cyl} material={mats.wood} position={[0, 0.37, 0]} scale={[0.07, 0.74, 0.07]} castShadow />
      <mesh geometry={G.cyl} material={mats.wood} position={[0, 0.02, 0]} scale={[0.32, 0.04, 0.32]} />
      <mesh geometry={cloth} material={mats.linen} position={[0, 0.755, 0]} castShadow receiveShadow />
      {settings.map(([px, pz, a], i) => (
        <group key={i} position={[px, 0.775, pz]} rotation={[0, a, 0]}>
          <mesh geometry={G.plate} material={mats.porcelain} receiveShadow />
          <mesh geometry={G.glass} material={mats.glass} position={[0.14, 0.07, 0.06]} />
        </group>
      ))}
      <Centerpiece mats={mats} y={0.77} />
    </group>
  )
}

export function RectTable({ x, z, rot = 0, mats, seats = 4 }: { x: number; z: number; rot?: number; mats: Mats; seats?: number }) {
  const len = Math.max(1.3, Math.ceil(seats / 2) * 0.68 + 0.25)
  const per = Math.max(1, Math.floor(seats / 2))
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]}>
      {[[-0.38, -len / 2 + 0.12], [0.38, -len / 2 + 0.12], [-0.38, len / 2 - 0.12], [0.38, len / 2 - 0.12]].map(([lx, lz], i) => (
        <mesh key={i} geometry={G.box} material={mats.wood} position={[lx, 0.37, lz]} scale={[0.06, 0.74, 0.06]} />
      ))}
      <mesh geometry={G.box} material={mats.linen} position={[0, 0.66, 0]} scale={[0.98, 0.2, len + 0.06]} castShadow receiveShadow />
      <mesh geometry={G.box} material={mats.linen} position={[0, 0.765, 0]} scale={[0.94, 0.012, len]} receiveShadow />
      {Array.from({ length: per }, (_, i) => (i - (per - 1) / 2) * 0.68).flatMap((dz, i) => [-1, 1].map((side) => (
        <group key={`${i}${side}`} position={[side * 0.26, 0.78, dz]}>
          <mesh geometry={G.plate} material={mats.porcelain} receiveShadow />
          <mesh geometry={G.glass} material={mats.glass} position={[side * 0.1, 0.07, 0.14]} />
        </group>
      )))}
      <Centerpiece mats={mats} y={0.775} small />
    </group>
  )
}

export function Centerpiece({ mats, y, small }: { mats: Mats; y: number; small?: boolean }) {
  const s = small ? 0.8 : 1
  const blooms = useMemo<Placement[]>(() => Array.from({ length: 9 }, (_, i) => {
    const a = i * 2.39996, r = 0.03 + (i / 9) * 0.06
    return { p: [Math.cos(a) * r * s, y + 0.16 * s + Math.sin(i) * 0.015, Math.sin(a) * r * s], s: 0.032 * s }
  }), [y, s])
  const leaves = useMemo<Placement[]>(() => Array.from({ length: 6 }, (_, i) => {
    const a = i * 1.05
    return { p: [Math.cos(a) * 0.09 * s, y + 0.12 * s, Math.sin(a) * 0.09 * s], s: 0.03 * s }
  }), [y, s])
  const parts1 = useMemo<Part[]>(() => [{ geo: G.sphere, mat: mats.flower, cast: false }], [mats])
  const parts2 = useMemo<Part[]>(() => [{ geo: G.leafBlob, mat: mats.leaf, cast: false }], [mats])
  return (
    <group>
      <mesh geometry={G.cyl} material={mats.brass} position={[0, y + 0.05 * s, 0]} scale={[0.045 * s, 0.1 * s, 0.045 * s]} />
      <Instanced items={blooms} parts={parts1} shadows={false} />
      <Instanced items={leaves} parts={parts2} shadows={false} />
      {[-1, 1].map((k) => (
        <group key={k} position={[k * 0.2 * s, y, 0.05]}>
          <mesh geometry={G.cyl} material={mats.glass} position={[0, 0.03, 0]} scale={[0.025, 0.06, 0.025]} />
          <mesh geometry={G.sphere} material={mats.candle} position={[0, 0.055, 0]} scale={0.012} />
        </group>
      ))}
    </group>
  )
}

// ---------------------------------------------------------------- plants
export function Plant({ x, z, mats, h = 1.6, pot = 0.32, potMat }: { x: number; z: number; mats: Mats; h?: number; pot?: number; potMat?: THREE.Material }) {
  const leaves = useMemo<Placement[]>(() => {
    const out: Placement[] = []
    let seed = Math.abs(Math.sin(x * 12.9 + z * 78.2)) * 1000
    const r = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280)
    for (let i = 0; i < 28; i++) {
      const t = i / 28
      const a = r() * Math.PI * 2, rad = (0.15 + r() * 0.35) * (1 - t * 0.5) * (h / 1.6)
      out.push({ p: [Math.cos(a) * rad, pot * 1.4 + t * h * 0.85 + 0.1, Math.sin(a) * rad], s: 0.12 + r() * 0.1, r: a })
    }
    return out
  }, [x, z, h, pot])
  const parts = useMemo<Part[]>(() => [{ geo: G.leafBlob, mat: mats.leaf, scale: [1, 0.55, 1.4] }], [mats])
  const parts2 = useMemo<Part[]>(() => [{ geo: G.leafBlob, mat: mats.leafLight, scale: [0.7, 0.45, 1.1] }], [mats])
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={G.cyl} material={potMat ?? mats.pot} position={[0, pot * 0.7, 0]} scale={[pot, pot * 1.4, pot]} castShadow receiveShadow />
      <mesh geometry={G.cyl} material={mats.wood} position={[0, pot * 1.4 + h * 0.3, 0]} scale={[0.025, h * 0.6, 0.025]} />
      <Instanced items={leaves} parts={parts} />
      <Instanced items={leaves.filter((_, i) => i % 2).map((l) => ({ ...l, p: [l.p[0] * 1.15, l.p[1] + 0.06, l.p[2] * 1.15] as [number, number, number] }))} parts={parts2} />
    </group>
  )
}

export function Hedge({ x, z, w, d, mats }: { x: number; z: number; w: number; d: number; mats: Mats }) {
  const items = useMemo<Placement[]>(() => {
    const out: Placement[] = []
    const n = Math.max(3, Math.round(w * 4))
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
      out.push({ p: [-w / 2 + (i + 0.5) * (w / n), 0.62 + j * 0.12, (j - 0.5) * d * 0.4], s: 0.16 + ((i * 7 + j * 3) % 5) * 0.015, r: i })
    }
    return out
  }, [w, d])
  const parts = useMemo<Part[]>(() => [{ geo: G.leafBlob, mat: mats.leaf }], [mats])
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={G.box} material={mats.pot} position={[0, 0.27, 0]} scale={[w, 0.54, d]} castShadow receiveShadow />
      <Instanced items={items} parts={parts} />
    </group>
  )
}

// ---------------------------------------------------------------- lights & fixtures
export function Sconce({ position, rot = 0, mats, light = true, intensity = 3 }: { position: [number, number, number]; rot?: number; mats: Mats; light?: boolean; intensity?: number }) {
  return (
    <group position={position} rotation={[0, rot, 0]}>
      <mesh geometry={G.box} material={mats.brass} scale={[0.14, 0.42, 0.05]} />
      <mesh geometry={G.box} material={mats.warmLamp} position={[0, 0, 0.04]} scale={[0.08, 0.34, 0.03]} />
      {light && <pointLight color="#ffb36b" intensity={intensity} distance={5} decay={2} position={[0, 0, 0.35]} />}
    </group>
  )
}

export function Lantern({ x, z, mats, h = 0.9, light = false }: { x: number; z: number; mats: Mats; h?: number; light?: boolean }) {
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={G.box} material={mats.black} position={[0, h / 2, 0]} scale={[0.22, h, 0.22]} castShadow />
      <mesh geometry={G.box} material={mats.warmLamp} position={[0, h * 0.62, 0]} scale={[0.16, h * 0.45, 0.16]} />
      {light && <pointLight color="#ffb36b" intensity={2} distance={4} decay={2} position={[0, h * 0.7, 0]} />}
    </group>
  )
}

// ---------------------------------------------------------------- kitchen
export function SteelCounter({ x, z, w, d = 0.75, h = 0.9, mats, rot = 0 }: { x: number; z: number; w: number; d?: number; h?: number; mats: Mats; rot?: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]}>
      <mesh geometry={G.box} material={mats.brushed} position={[0, h / 2, 0]} scale={[w, h, d]} castShadow receiveShadow />
      <mesh geometry={G.box} material={mats.steel} position={[0, h + 0.01, 0]} scale={[w + 0.02, 0.02, d + 0.02]} receiveShadow />
    </group>
  )
}

export function Range({ x, z, w, mats }: { x: number; z: number; w: number; mats: Mats }) {
  const burners = Math.max(2, Math.floor(w / 0.45))
  return (
    <group position={[x, 0, z]}>
      <SteelCounter x={0} z={0} w={w} d={0.85} mats={mats} />
      {Array.from({ length: burners }, (_, i) => (
        <group key={i} position={[-w / 2 + (i + 0.5) * (w / burners), 0.93, 0]}>
          <mesh geometry={G.cyl} material={mats.black} scale={[0.15, 0.03, 0.15]} />
          <mesh geometry={new THREE.TorusGeometry(0.1, 0.012, 6, 20)} material={mats.black} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} />
          <mesh geometry={G.cyl} material={mats.heat} position={[0, -0.25, 0.43]} rotation={[Math.PI / 2, 0, 0]} scale={[0.025, 0.02, 0.025]} />
        </group>
      ))}
      <mesh geometry={G.box} material={mats.steel} position={[0, 2.35, -0.05]} scale={[w + 0.3, 0.55, 1.05]} castShadow />
    </group>
  )
}

export function Fridge({ x, z, w = 1.2, mats, rot = 0 }: { x: number; z: number; w?: number; mats: Mats; rot?: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]}>
      <mesh geometry={G.box} material={mats.steel} position={[0, 1.0, 0]} scale={[w, 2, 0.75]} castShadow receiveShadow />
      <mesh geometry={G.box} material={mats.black} position={[0, 1.0, 0.38]} scale={[0.01, 1.9, 0.01]} />
      {[-0.06, 0.06].map((dx) => <mesh key={dx} geometry={G.box} material={mats.brass} position={[dx, 1.15, 0.4]} scale={[0.02, 0.5, 0.03]} />)}
    </group>
  )
}

export function Shelving({ x, z, w, d = 0.45, h = 1.9, mats, rot = 0, goods = ['#c6a26b', '#8fb35b', '#d9633f', '#e8d9b0'] }: { x: number; z: number; w: number; d?: number; h?: number; mats: Mats; rot?: number; goods?: string[] }) {
  const levels = 4
  const boxes = useMemo(() => {
    const out: { p: [number, number, number]; c: string; s: [number, number, number] }[] = []
    for (let l = 0; l < levels; l++) {
      const n = Math.floor(w / 0.22)
      for (let i = 0; i < n; i++) {
        if ((i * 7 + l * 3) % 5 === 0) continue
        const hh = 0.12 + ((i + l) % 3) * 0.06
        out.push({ p: [-w / 2 + 0.12 + i * 0.22, 0.22 + l * (h / levels) + hh / 2, 0], c: goods[(i + l) % goods.length], s: [0.16, hh, d * 0.7] })
      }
    }
    return out
  }, [w, d, h, goods])
  const goodsMats = useMemo(() => Object.fromEntries(goods.map((g) => [g, new THREE.MeshStandardMaterial({ color: g, roughness: 0.7 })])), [goods])
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]}>
      {Array.from({ length: levels }, (_, l) => (
        <mesh key={l} geometry={G.box} material={mats.steel} position={[0, 0.2 + l * (h / levels), 0]} scale={[w, 0.03, d]} receiveShadow />
      ))}
      {[-w / 2, w / 2].map((px) => [-d / 2, d / 2].map((pz) => (
        <mesh key={`${px}${pz}`} geometry={G.box} material={mats.steel} position={[px, h / 2, pz]} scale={[0.03, h, 0.03]} />
      )))}
      {boxes.map((b, i) => <mesh key={i} geometry={G.box} material={goodsMats[b.c]} position={b.p} scale={b.s} castShadow />)}
    </group>
  )
}

// ---------------------------------------------------------------- walls
export interface WallSpec { a: [number, number]; b: [number, number]; h?: number; t?: number; glass?: boolean }

export function Walls({ walls, wallMat, capMat, glassMat, frameMat, height = 3 }: {
  walls: WallSpec[]; wallMat: THREE.Material; capMat: THREE.Material; glassMat: THREE.Material; frameMat: THREE.Material; height?: number
}) {
  return (
    <group>
      {walls.map((w, i) => {
        const [ax, az] = w.a, [bx, bz] = w.b
        const len = Math.hypot(bx - ax, bz - az)
        const ang = Math.atan2(bx - ax, bz - az)
        const h = w.h ?? height, t = w.t ?? 0.22
        const cx = (ax + bx) / 2, cz = (az + bz) / 2
        if (w.glass) {
          const panes = Math.max(1, Math.round(len / 1.1))
          return (
            <group key={i} position={[cx, 0, cz]} rotation={[0, ang, 0]}>
              <mesh geometry={G.box} material={glassMat} position={[0, h / 2, 0]} scale={[0.03, h - 0.1, len]} />
              {Array.from({ length: panes + 1 }, (_, k) => (
                <mesh key={k} geometry={G.box} material={frameMat} position={[0, h / 2, -len / 2 + (k * len) / panes]} scale={[0.06, h, 0.06]} castShadow />
              ))}
              <mesh geometry={G.box} material={frameMat} position={[0, h - 0.03, 0]} scale={[0.07, 0.07, len]} />
              <mesh geometry={G.box} material={frameMat} position={[0, 0.04, 0]} scale={[0.08, 0.08, len]} />
            </group>
          )
        }
        return (
          <group key={i} position={[cx, 0, cz]} rotation={[0, ang, 0]}>
            <mesh geometry={G.box} material={wallMat} position={[0, h / 2, 0]} scale={[t, h, len + t]} castShadow receiveShadow />
            <mesh geometry={G.box} material={capMat} position={[0, h + 0.03, 0]} scale={[t + 0.02, 0.06, len + t + 0.02]} />
          </group>
        )
      })}
    </group>
  )
}

/** Spotlight whose target is part of the scene (three only aims at targets that are). */
export function Spot({ position, target, ...props }: { position: [number, number, number]; target: [number, number, number] } & Record<string, any>) {
  const t = useMemo(() => new THREE.Object3D(), [])
  t.position.set(...target)
  return (
    <>
      <primitive object={t} />
      <spotLight position={position} target={t} {...props} />
    </>
  )
}
