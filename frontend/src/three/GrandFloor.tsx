/**
 * "Grand Dining" ground floor, modelled on the floor plan image (metres, x right, z towards
 * the entrance, origin at the building centre). Tables come from the API (TablesLayer); this
 * file draws the architecture, the kitchen, bar, banquette, rooms, entrance and terrace.
 */
import { useMemo } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {
  Fridge, G, Hedge, Instanced, Lantern, Plant, Range, Sconce, Shelving, SteelCounter, Stools, Walls,
  type Mats, type Part, type Placement, type WallSpec,
} from './props'
import { darkTile, herringbone, kitchenTile, marble, plaster, stonePaver } from './textures'

export const GRAND_BOUNDS = { minX: -15, maxX: 15.6, minZ: -9.7, maxZ: 9.8 }
export const GRAND_PASS: [number, number] = [2.0, -3.75]

function Floor({ x0, x1, z0, z1, mat, y = 0.004 }: { x0: number; x1: number; z0: number; z1: number; mat: THREE.Material; y?: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[(x0 + x1) / 2, y, (z0 + z1) / 2]} material={mat} receiveShadow>
      <planeGeometry args={[x1 - x0, z1 - z0]} />
    </mesh>
  )
}

const WALLS: WallSpec[] = [
  // shell
  { a: [-15, -9.7], b: [15, -9.7] },
  { a: [-15, -9.7], b: [-15, 8.2] },
  { a: [15, -9.7], b: [15, 4.2] },
  // cold room + dry store
  { a: [-15, -5.0], b: [-12.3, -5.0] }, { a: [-11.2, -5.0], b: [-10.0, -5.0] },
  { a: [-10.0, -9.7], b: [-10.0, -5.0] },
  { a: [-10.0, -5.9], b: [-8.7, -5.9] }, { a: [-7.7, -5.9], b: [-6.4, -5.9] },
  // kitchen
  { a: [-6.4, -9.7], b: [-6.4, -4.6] }, { a: [-6.4, -4.6], b: [-1.0, -4.6] },
  { a: [5.0, -4.6], b: [7.1, -4.6] }, { a: [7.1, -9.7], b: [7.1, -4.6] },
  // dish wash
  { a: [9.4, -9.7], b: [9.4, -5.0] }, { a: [9.4, -5.0], b: [10.2, -5.0] }, { a: [11.3, -5.0], b: [15, -5.0] },
  // private rooms
  { a: [-15, 5.0], b: [-13.5, 5.0] }, { a: [-13.5, 5.0], b: [-10.2, 5.0], glass: true },
  { a: [-10.2, 5.0], b: [-10.2, 8.2] }, { a: [-10.2, 5.0], b: [-5.6, 5.0], glass: true },
  { a: [-5.6, 5.0], b: [-5.6, 8.2] },
  { a: [-15, 8.2], b: [-5.6, 8.2], glass: true },
  // takeaway nook + entrance vestibule
  { a: [-5.6, 8.2], b: [-2.8, 8.2], glass: true },
  { a: [-2.8, 5.0], b: [-2.8, 9.8] }, { a: [1.5, 4.2], b: [1.5, 9.8] },
  { a: [-2.8, 9.8], b: [-1.75, 9.8], glass: true }, { a: [0.45, 9.8], b: [1.5, 9.8], glass: true },
  // hall / terrace glazing
  { a: [1.5, 4.2], b: [3.3, 4.2] }, { a: [3.3, 4.2], b: [8.2, 4.2], glass: true },
  { a: [8.2, 4.2], b: [10.3, 4.2] }, { a: [10.3, 4.2], b: [14.0, 4.2], glass: true }, { a: [14.0, 4.2], b: [15, 4.2] },
]

function Bar({ mats, m }: { mats: Mats; m: ReturnType<typeof useGrandMats> }) {
  const bottles = useMemo<Placement[]>(() => {
    const out: Placement[] = []
    for (let shelf = 0; shelf < 4; shelf++) for (let i = 0; i < 26; i++) {
      out.push({ p: [-14.72, 1.25 + shelf * 0.42, -3.9 + i * 0.29 + (shelf % 2) * 0.1], s: 0.9 + ((i * 7 + shelf) % 5) * 0.06 })
    }
    return out
  }, [])
  const bottleParts = useMemo<Part[]>(() => [
    { geo: new THREE.CylinderGeometry(0.04, 0.045, 0.24, 10), mat: m.bottleGreen, off: [0, 0.12, 0] },
    { geo: new THREE.CylinderGeometry(0.014, 0.03, 0.1, 8), mat: m.bottleGreen, off: [0, 0.29, 0] },
  ], [m])
  const bottles2 = useMemo(() => bottles.filter((_, i) => i % 3 === 0).map((b) => ({ ...b, p: [b.p[0] + 0.02, b.p[1], b.p[2] + 0.14] as [number, number, number] })), [bottles])
  const amberParts = useMemo<Part[]>(() => [{ geo: new THREE.CylinderGeometry(0.045, 0.045, 0.26, 10), mat: m.bottleAmber, off: [0, 0.13, 0] }], [m])
  const stools = useMemo<Placement[]>(() => Array.from({ length: 9 }, (_, i) => ({ p: [-10.05, 0, -3.3 + i * 0.8] })), [])
  return (
    <group>
      {/* back bar */}
      <mesh geometry={G.box} material={m.walnut} position={[-14.55, 0.5, 0]} scale={[0.6, 1.0, 8.6]} castShadow receiveShadow />
      <mesh geometry={G.box} material={mats.marbleDark} position={[-14.55, 1.02, 0]} scale={[0.64, 0.05, 8.6]} />
      <mesh position={[-14.86, 2.1, 0]} rotation={[0, Math.PI / 2, 0]} material={m.backlight}><planeGeometry args={[8.4, 2.0]} /></mesh>
      {[0, 1, 2, 3].map((s) => <mesh key={s} geometry={G.box} material={m.glassShelf} position={[-14.7, 1.24 + s * 0.42, 0]} scale={[0.32, 0.02, 8.4]} />)}
      <Instanced items={bottles} parts={bottleParts} shadows={false} />
      <Instanced items={bottles2} parts={amberParts} shadows={false} />
      {/* counter: straight run + return, dark marble top, LED underglow */}
      <mesh geometry={G.box} material={m.fluted} position={[-10.95, 0.55, -0.2]} scale={[0.62, 1.1, 7.6]} castShadow receiveShadow />
      <mesh geometry={G.box} material={mats.marbleDark} position={[-10.92, 1.12, -0.2]} scale={[0.82, 0.06, 7.7]} castShadow />
      <mesh geometry={G.box} material={m.fluted} position={[-12.35, 0.55, 3.95]} scale={[2.2, 1.1, 0.62]} castShadow />
      <mesh geometry={G.box} material={mats.marbleDark} position={[-12.35, 1.12, 3.95]} scale={[2.4, 0.06, 0.82]} castShadow />
      <mesh geometry={G.cyl} material={m.fluted} position={[-11.0, 0.55, 3.7]} scale={[0.5, 1.1, 0.5]} castShadow />
      <mesh geometry={G.cyl} material={mats.marbleDark} position={[-11.0, 1.12, 3.7]} scale={[0.6, 0.06, 0.6]} />
      <mesh geometry={G.box} material={m.led} position={[-10.6, 0.08, -0.2]} scale={[0.04, 0.04, 7.6]} />
      <mesh geometry={G.box} material={m.led} position={[-12.35, 0.08, 4.28]} scale={[2.2, 0.04, 0.04]} />
      {/* bar sink / under-counter steel */}
      <SteelCounter x={-12.4} z={-1.2} w={0.6} d={2.4} mats={mats} h={0.9} />
      <Stools items={stools} mats={mats} />
      <pointLight color="#ffb05c" intensity={6} distance={6} decay={2} position={[-13.8, 2.2, -1.5]} />
      <pointLight color="#ffb05c" intensity={6} distance={6} decay={2} position={[-13.8, 2.2, 2.2]} />
    </group>
  )
}

function Kitchen({ mats, m }: { mats: Mats; m: ReturnType<typeof useGrandMats> }) {
  const produce = useMemo(() => {
    const colors = ['#d23b2a', '#e2b33c', '#5f9b38', '#ef7b2a', '#efe3c4']
    return colors.map((c, k) => ({
      mat: new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 }),
      items: Array.from({ length: 7 }, (_, i): Placement => ({ p: [-0.9 + k * 0.55 + (i % 3) * 0.08, 0.98 + Math.floor(i / 3) * 0.05, -6.55 + (i % 2) * 0.08], s: 0.05 })),
    }))
  }, [])
  const plates = useMemo<Placement[]>(() => Array.from({ length: 6 }, (_, i) => ({ p: [-0.3 + i * 0.95, 1.07, -4.6] })), [])
  const plateParts = useMemo<Part[]>(() => [
    { geo: G.plate, mat: mats.porcelain },
    { geo: G.sphere, mat: m.food, off: [0, 0.04, 0], scale: [0.07, 0.035, 0.07] },
  ], [mats, m])
  return (
    <group>
      <Range x={1.4} z={-9.15} w={6.4} mats={mats} />
      <Fridge x={-5.3} z={-9.2} w={1.6} mats={mats} />
      <SteelCounter x={-3.4} z={-9.2} w={1.8} mats={mats} />
      <mesh geometry={G.box} material={m.sinkDark} position={[-3.4, 0.9, -9.2]} scale={[0.6, 0.04, 0.45]} />
      <mesh geometry={G.box} material={mats.steel} position={[5.95, 0.95, -9.2]} scale={[1.0, 1.9, 0.85]} castShadow />
      <mesh geometry={G.box} material={m.ovenGlass} position={[5.95, 1.1, -8.77]} scale={[0.6, 0.7, 0.02]} />
      {/* prep islands */}
      <SteelCounter x={0.2} z={-6.6} w={2.8} d={0.95} mats={mats} />
      <SteelCounter x={4.0} z={-6.6} w={2.8} d={0.95} mats={mats} />
      {[3.1, 3.7, 4.3, 4.9].map((x) => <mesh key={x} geometry={G.box} material={m.sinkDark} position={[x, 0.91, -6.6]} scale={[0.48, 0.03, 0.6]} />)}
      {produce.map((p, i) => <Instanced key={i} items={p.items} parts={[{ geo: G.sphere, mat: p.mat, cast: false }]} shadows={false} />)}
      {/* pass with heat lamps and plated dishes */}
      <mesh geometry={G.box} material={mats.brushed} position={[2.0, 0.52, -4.6]} scale={[5.9, 1.04, 0.6]} castShadow receiveShadow />
      <mesh geometry={G.box} material={mats.steel} position={[2.0, 1.06, -4.6]} scale={[6.0, 0.03, 0.7]} />
      <mesh geometry={G.box} material={mats.steel} position={[2.0, 1.85, -4.6]} scale={[5.8, 0.1, 0.5]} castShadow />
      <mesh geometry={G.box} material={mats.heat} position={[2.0, 1.79, -4.6]} scale={[5.6, 0.02, 0.3]} />
      {[-0.7, 4.7].map((x) => <mesh key={x} geometry={G.box} material={mats.steel} position={[x, 1.45, -4.6]} scale={[0.05, 0.8, 0.05]} />)}
      <Instanced items={plates} parts={plateParts} />
      <pointLight color="#ff8a3d" intensity={3} distance={3} decay={2} position={[2, 1.6, -4.3]} />
      <pointLight color="#f3f6ff" intensity={8} distance={9} decay={2} position={[0, 2.6, -7]} />
      {/* cold room + store + dish wash + corridor */}
      <Shelving x={-12.6} z={-9.35} w={4.2} mats={mats} goods={['#7fae56', '#d9633f', '#efd98f', '#c43d3d', '#f0efe8']} />
      <Shelving x={-14.7} z={-7.3} w={3.2} mats={mats} rot={Math.PI / 2} goods={['#b9d6e8', '#f0efe8', '#e8c36b']} />
      <mesh geometry={G.box} material={mats.steel} position={[-11.75, 1.05, -5.0]} scale={[1.0, 2.1, 0.12]} castShadow />
      <Shelving x={-8.2} z={-9.35} w={3.2} mats={mats} goods={['#c6a26b', '#e8d9b0', '#b9833d', '#efe3c4']} />
      <Shelving x={-9.75} z={-7.8} w={2.6} mats={mats} rot={Math.PI / 2} goods={['#e8d9b0', '#9a7b4f', '#c6a26b']} />
      <SteelCounter x={12.2} z={-9.2} w={5.0} mats={mats} />
      <mesh geometry={G.box} material={mats.steel} position={[10.3, 0.9, -7.2]} scale={[0.9, 1.8, 0.9]} castShadow />
      {[11.6, 12.2, 12.8].map((x) => <mesh key={x} geometry={G.box} material={m.rack} position={[x, 1.02, -9.2]} scale={[0.5, 0.18, 0.5]} />)}
      <SteelCounter x={14.4} z={-7.0} w={2.6} d={0.8} mats={mats} rot={Math.PI / 2} />
      <SteelCounter x={8.25} z={-9.35} w={1.2} d={0.5} mats={mats} />
      <pointLight color="#eef3ff" intensity={5} distance={7} decay={2} position={[12.2, 2.5, -7.5]} />
      <pointLight color="#eef3ff" intensity={4} distance={7} decay={2} position={[-12.5, 2.5, -7.4]} />
    </group>
  )
}

function Banquette({ mats }: { mats: Mats }) {
  const cushions = useMemo<Placement[]>(() => Array.from({ length: 7 }, (_, i) => ({ p: [14.45, 0.7, -3.6 + i * 1.15], r: Math.PI / 2 })), [])
  const cushionParts = useMemo<Part[]>(() => [{ geo: new RoundedBoxGeometry(0.42, 0.38, 0.14, 3, 0.06), mat: mats.linen, rot: [0.2, 0, 0] }], [mats])
  return (
    <group>
      <mesh geometry={G.box} material={mats.leather} position={[14.25, 0.24, -0.1]} scale={[1.1, 0.48, 8.2]} castShadow receiveShadow />
      <mesh geometry={G.box} material={mats.leather} position={[14.68, 0.75, -0.1]} scale={[0.28, 0.95, 8.2]} castShadow />
      {Array.from({ length: 8 }, (_, i) => <mesh key={i} geometry={G.box} material={mats.wood} position={[14.25, 0.5, -4.0 + i * 1.12]} scale={[1.08, 0.02, 0.02]} />)}
      <Instanced items={cushions} parts={cushionParts} />
    </group>
  )
}

function Centerpiece({ mats }: { mats: Mats }) {
  const blooms = useMemo<Placement[]>(() => {
    const out: Placement[] = []
    for (let i = 0; i < 70; i++) {
      const a = i * 2.39996, r = Math.sqrt(i / 70) * 0.6
      out.push({ p: [Math.cos(a) * r, 1.25 + (0.6 - r) * 0.5 + Math.sin(i) * 0.05, Math.sin(a) * r], s: 0.075 })
    }
    return out
  }, [])
  const greens = useMemo<Placement[]>(() => blooms.filter((_, i) => i % 2).map((b) => ({ p: [b.p[0] * 1.15, b.p[1] - 0.08, b.p[2] * 1.15], s: 0.07, r: b.p[0] })), [blooms])
  return (
    <group position={[1.1, 0, 0.9]}>
      <mesh geometry={G.cyl} material={mats.marbleDark} position={[0, 0.45, 0]} scale={[0.62, 0.9, 0.62]} castShadow receiveShadow />
      <mesh geometry={G.cyl} material={mats.brass} position={[0, 0.05, 0]} scale={[0.66, 0.1, 0.66]} />
      <mesh geometry={G.cyl} material={mats.brass} position={[0, 0.88, 0]} scale={[0.64, 0.04, 0.64]} />
      <mesh geometry={G.cyl} material={mats.glass} position={[0, 1.05, 0]} scale={[0.22, 0.34, 0.22]} />
      <Instanced items={blooms} parts={[{ geo: G.sphere, mat: mats.flower }]} />
      <Instanced items={greens} parts={[{ geo: G.leafBlob, mat: mats.leaf, scale: [1, 0.6, 1.5] }]} />
      <pointLight color="#ffd9a8" intensity={2.5} distance={3.5} decay={2} position={[0, 2.2, 0]} />
    </group>
  )
}

function useGrandMats() {
  return useMemo(() => {
    const hb = herringbone([7, 5])
    return {
      hall: new THREE.MeshStandardMaterial({ ...hb, bumpScale: 0.6, roughness: 1, metalness: 0 }),
      rooms: new THREE.MeshStandardMaterial({ ...herringbone([3, 1.2]), bumpScale: 0.6, roughness: 1 }),
      nook: new THREE.MeshStandardMaterial({ ...herringbone([1, 1.2]), roughness: 1 }),
      kitchen: new THREE.MeshStandardMaterial({ ...kitchenTile([9, 3.5]), bumpScale: 0.3, roughness: 1 }),
      store: new THREE.MeshStandardMaterial({ ...kitchenTile([6, 3]), roughness: 1 }),
      barFloor: new THREE.MeshStandardMaterial({ ...darkTile([3, 6]), roughness: 1 }),
      entrance: new THREE.MeshStandardMaterial({ ...marble(false, [2, 2]), roughness: 0.25 }),
      entranceBorder: new THREE.MeshStandardMaterial({ ...marble(true, [3, 3]), roughness: 0.2 }),
      terrace: new THREE.MeshStandardMaterial({ ...stonePaver([5, 2]), bumpScale: 0.4, roughness: 1 }),
      outside: new THREE.MeshStandardMaterial({ color: '#16120f', roughness: 0.95 }),
      wall: new THREE.MeshStandardMaterial({ ...plaster([3, 1]), roughness: 0.92 }),
      cap: new THREE.MeshStandardMaterial({ color: '#2a2724', roughness: 0.6 }),
      frame: new THREE.MeshStandardMaterial({ color: '#1d1b19', roughness: 0.35, metalness: 0.7 }),
      walnut: new THREE.MeshStandardMaterial({ color: '#2f1d12', roughness: 0.45 }),
      fluted: new THREE.MeshStandardMaterial({ color: '#3d2617', roughness: 0.4, metalness: 0.1 }),
      backlight: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.45, 0.6), toneMapped: false }),
      glassShelf: new THREE.MeshStandardMaterial({ color: '#d9c7a2', roughness: 0.1, transparent: true, opacity: 0.5 }),
      bottleGreen: new THREE.MeshPhysicalMaterial({ color: '#2f4a2a', roughness: 0.1, transparent: true, opacity: 0.85 }),
      bottleAmber: new THREE.MeshPhysicalMaterial({ color: '#b36a1f', roughness: 0.1, emissive: '#5a2a05', emissiveIntensity: 0.6 }),
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.8, 0.7), toneMapped: false }),
      sinkDark: new THREE.MeshStandardMaterial({ color: '#3a3d40', roughness: 0.2, metalness: 1 }),
      ovenGlass: new THREE.MeshStandardMaterial({ color: '#0d0d0d', roughness: 0.05, emissive: '#ff8a3d', emissiveIntensity: 0.6 }),
      rack: new THREE.MeshStandardMaterial({ color: '#4a6b8a', roughness: 0.5 }),
      food: new THREE.MeshStandardMaterial({ color: '#c0662c', roughness: 0.6 }),
      art1: new THREE.MeshStandardMaterial({ color: '#6b5a3a', roughness: 0.8 }),
      curtain: new THREE.MeshStandardMaterial({ color: '#efe3cc', roughness: 1, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
      host: new THREE.MeshStandardMaterial({ color: '#4b3020', roughness: 0.4 }),
    }
  }, [])
}

export function GrandFloor({ mats, lights, light = false }: { mats: Mats; lights: boolean; light?: boolean }) {
  const m = useGrandMats()
  m.outside.color.set(light ? '#e2d8c9' : '#16120f')
  return (
    <group>
      {/* ground plane outside the building */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} material={m.outside} receiveShadow><planeGeometry args={[90, 70]} /></mesh>
      {/* floors */}
      <Floor x0={-10} x1={15} z0={-5} z1={5} mat={m.hall} />
      <Floor x0={-15} x1={-5.6} z0={5} z1={8.2} mat={m.rooms} />
      <Floor x0={-5.6} x1={-2.8} z0={5} z1={8.2} mat={m.nook} />
      <Floor x0={-15} x1={-10} z0={-5} z1={5} mat={m.barFloor} y={0.006} />
      <Floor x0={-6.4} x1={7.1} z0={-9.7} z1={-4.6} mat={m.kitchen} />
      <Floor x0={7.1} x1={15} z0={-9.7} z1={-5} mat={m.store} />
      <Floor x0={-15} x1={-6.4} z0={-9.7} z1={-5} mat={m.store} />
      <Floor x0={-2.8} x1={1.5} z0={5} z1={9.8} mat={m.entranceBorder} />
      <Floor x0={-2.4} x1={1.1} z0={5.3} z1={9.4} mat={m.entrance} y={0.008} />
      <Floor x0={1.5} x1={15.6} z0={4.2} z1={9.5} mat={m.terrace} />

      <Walls walls={WALLS} wallMat={m.wall} capMat={m.cap} glassMat={mats.glass} frameMat={m.frame} height={3} />

      <Bar mats={mats} m={m} />
      <Kitchen mats={mats} m={m} />
      <Banquette mats={mats} />
      <Centerpiece mats={mats} />

      {/* entrance: doors, host stand, flowers */}
      <group>
        {[-1.2, -0.1].map((x, i) => (
          <group key={i} position={[x, 0, 9.8]} rotation={[0, i ? -0.5 : 0.5, 0]}>
            <mesh geometry={G.box} material={mats.glass} position={[0.55 * (i ? -1 : 1) * 0, 1.4, 0]} scale={[1.05, 2.7, 0.03]} />
            <mesh geometry={G.box} material={m.frame} position={[0, 2.78, 0]} scale={[1.1, 0.06, 0.06]} />
            <mesh geometry={G.cyl} material={mats.brass} position={[i ? -0.38 : 0.38, 1.3, 0.06]} scale={[0.018, 0.9, 0.018]} />
          </group>
        ))}
        <group position={[-0.65, 0, 6.2]}>
          <mesh geometry={G.box} material={m.host} position={[0, 0.55, 0]} scale={[1.1, 1.1, 0.55]} castShadow receiveShadow />
          <mesh geometry={G.box} material={mats.brass} position={[0, 1.12, 0]} scale={[1.16, 0.04, 0.6]} />
          <mesh geometry={G.cyl} material={mats.brass} position={[0.35, 1.32, 0]} scale={[0.02, 0.36, 0.02]} />
          <mesh geometry={G.sphere} material={mats.warmLamp} position={[0.35, 1.52, 0]} scale={0.07} />
        </group>
        <group position={[-0.65, 0, 4.4]}>
          <mesh geometry={G.cyl} material={mats.marbleDark} position={[0, 0.5, 0]} scale={[0.32, 1.0, 0.32]} castShadow />
          <Plant x={0} z={0} mats={mats} h={0.6} pot={0.001} potMat={mats.brass} />
        </group>
        <Plant x={-3.35} z={10.5} mats={mats} h={1.5} pot={0.34} />
        <Plant x={2.05} z={10.5} mats={mats} h={1.5} pot={0.34} />
      </group>

      {/* private rooms: sheer curtains on the street glazing */}
      {[-13.9, -11.3, -9.0, -6.6].map((x) => (
        <mesh key={x} position={[x, 1.5, 8.05]} material={m.curtain}><planeGeometry args={[1.0, 2.9, 8, 1]} /></mesh>
      ))}

      {/* decor */}
      <Plant x={-9.45} z={-4.2} mats={mats} h={1.8} />
      <Plant x={11.9} z={-4.25} mats={mats} h={1.8} />
      <Plant x={14.2} z={3.6} mats={mats} h={1.6} />
      <Plant x={-5.2} z={7.7} mats={mats} h={1.3} pot={0.28} />
      {[[-3.6, -4.47], [6.1, -4.47]].map(([x, z]) => (
        <group key={x} position={[x, 1.75, z]}>
          <mesh geometry={G.box} material={m.frame} scale={[1.1, 0.8, 0.04]} />
          <mesh geometry={G.box} material={m.art1} position={[0, 0, 0.025]} scale={[0.98, 0.68, 0.01]} />
        </group>
      ))}

      {/* sconces (warm wall light) */}
      <Sconce position={[-4.9, 2.0, -4.45]} mats={mats} light={lights} />
      <Sconce position={[-2.2, 2.0, -4.45]} mats={mats} light={lights} />
      <Sconce position={[6.3, 2.0, -4.45]} mats={mats} light={false} />
      {[-3, 0.2, 3].map((z) => <Sconce key={z} position={[14.85, 1.9, z]} rot={-Math.PI / 2} mats={mats} light={lights && z === 0.2} />)}
      <Sconce position={[-4.2, 2.0, 8.05]} rot={Math.PI} mats={mats} light={lights} />
      <Sconce position={[9.25, 2.0, 4.08]} rot={Math.PI} mats={mats} light={false} />
      <Sconce position={[-12.3, 2.0, 5.12]} mats={mats} light={lights} intensity={2} />
      <Sconce position={[-7.9, 2.0, 5.12]} mats={mats} light={lights} intensity={2} />

      {/* terrace planters + lanterns */}
      <Hedge x={8.7} z={9.25} w={13.4} d={0.55} mats={mats} />
      <group position={[15.3, 0, 6.85]} rotation={[0, Math.PI / 2, 0]}><Hedge x={0} z={0} w={5.0} d={0.55} mats={mats} /></group>
      {[2.2, 5.0, 8.6, 12.2, 15.3].map((x, i) => <Lantern key={x} x={x} z={9.55} mats={mats} h={1.0} light={lights && i % 2 === 1} />)}
    </group>
  )
}
