/** Generated hall for floors without a modelled plan ("Family Hall", "Rooftop Lounge"). */
import { useMemo } from 'react'
import * as THREE from 'three'
import type { Floor } from '../api'
import { G, Hedge, Instanced, Lantern, Plant, Sconce, type Mats, type Part, type Placement } from './props'
import { herringbone, plaster, stonePaver } from './textures'

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

export function boundsOf(points: { x: number; z: number }[], pad = 2.4): Bounds {
  if (!points.length) return { minX: -10, maxX: 10, minZ: -8, maxZ: 8 }
  const xs = points.map((p) => p.x), zs = points.map((p) => p.z)
  return { minX: Math.min(...xs) - pad, maxX: Math.max(...xs) + pad, minZ: Math.min(...zs) - pad - 1.2, maxZ: Math.max(...zs) + pad }
}

export function HallFloor({ floor, bounds, mats, lights, light = false }: { floor: Floor; bounds: Bounds; mats: Mats; lights: boolean; light?: boolean }) {
  const rooftop = floor.theme === 'rooftop'
  const w = bounds.maxX - bounds.minX, d = bounds.maxZ - bounds.minZ
  const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minZ + bounds.maxZ) / 2
  const m = useMemo(() => ({
    floor: rooftop
      ? new THREE.MeshStandardMaterial({ ...stonePaver([w / 3, d / 3]), roughness: 1 })
      : new THREE.MeshStandardMaterial({ ...herringbone([w / 4.2, d / 4.2]), bumpScale: 0.6, roughness: 1 }),
    wall: new THREE.MeshStandardMaterial({ ...plaster([3, 1]), roughness: 0.92 }),
    cap: new THREE.MeshStandardMaterial({ color: '#2a2724', roughness: 0.6 }),
    rail: new THREE.MeshPhysicalMaterial({ color: '#d9ecf5', roughness: 0.05, transparent: true, opacity: 0.22 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#2d241c', roughness: 0.4, metalness: 0.85 }),
    bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.1, 1.1), toneMapped: false }),
    outside: new THREE.MeshStandardMaterial({ color: '#15110e', roughness: 0.95 }),
    service: new THREE.MeshStandardMaterial({ color: '#3a2618', roughness: 0.45 }),
  }), [rooftop, w, d])
  const bulbs = useMemo<Placement[]>(() => {
    if (!rooftop) return []
    const out: Placement[] = []
    const rows = Math.max(2, Math.round(d / 4))
    for (let r = 0; r <= rows; r++) {
      const z = bounds.minZ + (r / rows) * d
      for (let i = 0; i <= 40; i++) {
        const t = i / 40
        out.push({ p: [bounds.minX + t * w, 3.1 - Math.sin(t * Math.PI * 5) ** 2 * 0.4, z], s: 0.06 })
      }
    }
    return out
  }, [rooftop, bounds, w, d])
  m.outside.color.set(light ? '#e2d8c9' : '#15110e')
  const bulbParts = useMemo<Part[]>(() => [{ geo: G.sphere, mat: m.bulb, cast: false }], [m])
  const sconceX = useMemo(() => Array.from({ length: Math.max(2, Math.floor(w / 5)) }, (_, i) => bounds.minX + 2.5 + i * 5), [bounds, w])

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.02, cz]} material={m.outside} receiveShadow><planeGeometry args={[w + 40, d + 40]} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, 0.004, cz]} material={m.floor} receiveShadow><planeGeometry args={[w, d]} /></mesh>
      {rooftop ? (
        <group>
          {[[cx, bounds.minZ, w, 0.05], [cx, bounds.maxZ, w, 0.05]].map(([x, z, sx, sz], i) => (
            <mesh key={i} geometry={G.box} material={m.rail} position={[x, 0.55, z]} scale={[sx, 1.1, sz]} />
          ))}
          {[[bounds.minX, cz], [bounds.maxX, cz]].map(([x, z], i) => (
            <mesh key={i} geometry={G.box} material={m.rail} position={[x, 0.55, z]} scale={[0.05, 1.1, d]} />
          ))}
          <Instanced items={bulbs} parts={bulbParts} shadows={false} />
          {Array.from({ length: Math.max(2, Math.round(d / 4)) + 1 }, (_, r) => bounds.minZ + (r / Math.max(2, Math.round(d / 4))) * d).flatMap((z) =>
            [bounds.minX, bounds.maxX].map((x) => <mesh key={`${x}${z}`} geometry={G.box} material={m.bronze} position={[x, 1.6, z]} scale={[0.12, 3.2, 0.12]} castShadow />))}
          <Hedge x={cx} z={bounds.minZ - 0.5} w={w} d={0.6} mats={mats} />
          {[bounds.minX + 1, bounds.maxX - 1].map((x) => <Lantern key={x} x={x} z={bounds.maxZ - 0.6} mats={mats} light={lights} />)}
        </group>
      ) : (
        <group>
          <mesh geometry={G.box} material={m.wall} position={[cx, 1.5, bounds.minZ]} scale={[w + 0.22, 3, 0.22]} castShadow receiveShadow />
          <mesh geometry={G.box} material={m.wall} position={[bounds.minX, 1.5, cz]} scale={[0.22, 3, d]} castShadow receiveShadow />
          <mesh geometry={G.box} material={m.wall} position={[bounds.maxX, 1.5, cz]} scale={[0.22, 3, d]} castShadow receiveShadow />
          <mesh geometry={G.box} material={mats.glass} position={[cx, 1.5, bounds.maxZ]} scale={[w, 3, 0.03]} />
          <mesh geometry={G.box} material={m.cap} position={[cx, 3.03, bounds.minZ]} scale={[w + 0.24, 0.06, 0.24]} />
          {sconceX.map((x, i) => <Sconce key={x} position={[x, 2.0, bounds.minZ + 0.14]} mats={mats} light={lights && i % 2 === 0} intensity={2.5} />)}
          {/* service station */}
          <mesh geometry={G.box} material={m.service} position={[bounds.minX + 1.2, 0.5, bounds.minZ + 0.8]} scale={[1.8, 1.0, 0.7]} castShadow />
          <mesh geometry={G.box} material={mats.marbleLight} position={[bounds.minX + 1.2, 1.02, bounds.minZ + 0.8]} scale={[1.85, 0.05, 0.75]} />
        </group>
      )}
      <Plant x={bounds.minX + 0.8} z={bounds.maxZ - 0.8} mats={mats} h={1.6} />
      <Plant x={bounds.maxX - 0.8} z={bounds.maxZ - 0.8} mats={mats} h={1.6} />
      <Plant x={bounds.maxX - 0.8} z={bounds.minZ + 0.9} mats={mats} h={1.8} />
    </group>
  )
}
