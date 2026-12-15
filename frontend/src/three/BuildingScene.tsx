/**
 * Dusk aerial view of the restaurant building: one glass storey per PinFloor. Each storey
 * glows with miniature tables in their live status colours. Click a storey to dive into it.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Edges, Environment, Html, OrbitControls } from '@react-three/drei'
import gsap from 'gsap'
import * as THREE from 'three'
import { STATE_COLOR, type Floor, type TableLive } from '../api'
import { useLiveStore } from '../store/live'
import { useStage } from '../store/stage'
import { QUALITY, fx } from './fx'
import { Sign } from './Sign'
import { G, Instanced, Plant, useMats, type Part, type Placement } from './props'
import { cityWindows, stonePaver } from './textures'

const W = 30, D = 20, H = 4.2

function MiniTables({ tables, floor }: { tables: TableLive[]; floor: Floor }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const xs = tables.map((t) => t.x), zs = tables.map((t) => t.z)
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2
  const kx = Math.min(1, (W - 4) / Math.max(1, Math.max(...xs) - Math.min(...xs) + 2))
  const kz = Math.min(1, (D - 4) / Math.max(1, Math.max(...zs) - Math.min(...zs) + 2))
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh || !tables.length) return
    const m = new THREE.Matrix4(), c = new THREE.Color()
    tables.forEach((t, i) => {
      m.makeTranslation((t.x - cx) * kx, 0.55, (t.z - cz) * kz)
      mesh.setMatrixAt(i, m)
      mesh.setColorAt(i, c.set(STATE_COLOR[t.state]).multiplyScalar(t.state === 'free' ? 0.9 : 2.2))
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [tables, cx, cz, kx, kz])
  if (!tables.length) return null
  return (
    <instancedMesh key={`${floor.id}-${tables.length}`} ref={ref} args={[undefined, undefined, tables.length]}>
      <cylinderGeometry args={[0.5, 0.5, 0.12, 16]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  )
}

function Mullions({ mat }: { mat: THREE.Material }) {
  const items = useMemo<Placement[]>(() => {
    const out: Placement[] = []
    for (let x = -W / 2; x <= W / 2 + 0.01; x += 1.5) { out.push({ p: [x, 0, D / 2] }, { p: [x, 0, -D / 2] }) }
    for (let z = -D / 2 + 1.5; z < D / 2; z += 1.5) { out.push({ p: [W / 2, 0, z] }, { p: [-W / 2, 0, z] }) }
    return out
  }, [])
  const parts = useMemo<Part[]>(() => [{ geo: G.box, mat, off: [0, H / 2, 0], scale: [0.1, H - 0.3, 0.1] }], [mat])
  return <Instanced items={items} parts={parts} />
}

function Storey({ floor, index, tables, mats, hovered, setHovered, groupRef, glassRef }: {
  floor: Floor; index: number; tables: TableLive[]; mats: ReturnType<typeof useBuildingMats>
  hovered: boolean; setHovered: (id: number | null) => void
  groupRef: (g: THREE.Group | null) => void; glassRef: (m: THREE.MeshPhysicalMaterial | null) => void
}) {
  const busy = tables.filter((t) => t.state !== 'free').length
  const occ = tables.length ? busy / tables.length : 0
  const rooftop = floor.theme === 'rooftop'
  const light = useMemo(() => new THREE.MeshStandardMaterial({ color: '#000', emissive: '#ffb066', emissiveIntensity: 0.35 + occ * 1.4, toneMapped: false, transparent: true, opacity: 0.55 }), [occ])
  const glass = useMemo(() => {
    const g = mats.glass.clone()
    return g
  }, [mats.glass])
  useEffect(() => { glassRef(glass) }, [glass, glassRef])
  const counts = floor.counts
  const dive = () => useStage.getState().scene === 'building' && useStage.getState().dive(floor.id)
  return (
    <group
      ref={groupRef}
      position={[0, index * H, 0]}
      onPointerOver={(e) => { e.stopPropagation(); setHovered(floor.id); document.body.style.cursor = 'pointer' }}
      onPointerOut={() => { setHovered(null); document.body.style.cursor = '' }}
      onClick={(e) => { e.stopPropagation(); dive() }}
    >
      <mesh geometry={G.box} material={mats.slab} position={[0, 0.18, 0]} scale={[W + 0.7, 0.36, D + 0.7]} castShadow receiveShadow />
      {rooftop ? (
        <group>
          <mesh geometry={G.box} material={mats.deck} position={[0, 0.38, 0]} scale={[W, 0.05, D]} receiveShadow />
          <mesh geometry={G.box} material={mats.balustrade} position={[0, 0.95, D / 2]} scale={[W, 1.1, 0.05]} />
          <mesh geometry={G.box} material={mats.balustrade} position={[0, 0.95, -D / 2]} scale={[W, 1.1, 0.05]} />
          <mesh geometry={G.box} material={mats.balustrade} position={[W / 2, 0.95, 0]} scale={[0.05, 1.1, D]} />
          <mesh geometry={G.box} material={mats.balustrade} position={[-W / 2, 0.95, 0]} scale={[0.05, 1.1, D]} />
          {/* pergola + string lights */}
          {[-9, -3, 3, 9].map((x) => <mesh key={x} geometry={G.box} material={mats.bronze} position={[x, 3.0, 0]} scale={[0.14, 0.14, D - 2]} castShadow />)}
          {[-9, -3, 3, 9].flatMap((x) => [-8, 8].map((z) => <mesh key={`${x}${z}`} geometry={G.box} material={mats.bronze} position={[x, 1.5, z]} scale={[0.14, 3, 0.14]} castShadow />))}
          <StringLights mat={mats.bulb} />
          {[[-12, -7], [12, -7], [-12, 7], [12, 7], [0, -8.5]].map(([x, z]) => <Plant key={`${x}${z}`} x={x} z={z} mats={mats.base} h={1.6} />)}
          <group position={[0, 0.4, 0]}><MiniTables tables={tables} floor={floor} /></group>
        </group>
      ) : (
        <group>
          <mesh geometry={G.box} material={light} position={[0, H / 2 + 0.15, 0]} scale={[W - 1.2, H - 1.0, D - 1.2]} />
          <group position={[0, 0.36, 0]}><MiniTables tables={tables} floor={floor} /></group>
          <mesh geometry={G.box} material={glass} position={[0, H / 2 + 0.18, 0]} scale={[W, H - 0.36, D]} />
          <Mullions mat={mats.bronze} />
        </group>
      )}
      {hovered && (
        <mesh position={[0, H / 2, 0]} scale={[W + 1.0, H + 0.2, D + 1.0]}>
          <boxGeometry />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          <Edges color="#ffc77d" lineWidth={2.5} />
        </mesh>
      )}
      <Html position={[W / 2 + 1.2, H / 2, D / 2]} distanceFactor={26} zIndexRange={[20, 0]}>
        <button
          onClick={dive}
          onMouseEnter={() => setHovered(floor.id)}
          onMouseLeave={() => setHovered(null)}
          className={`pointer-events-auto -translate-y-1/2 whitespace-nowrap rounded-2xl border px-4 py-2.5 text-left transition ${hovered ? 'border-brass bg-ink/85 scale-105' : 'border-brass/25 bg-ink/65'}`}
          style={{ backdropFilter: 'blur(10px)' }}
        >
          <div className="label !text-[12px] !leading-4 !text-brass">Level {floor.level === 0 ? 'G' : floor.level}</div>
          <div className="font-display text-[26px] leading-tight text-cream">{floor.name}</div>
          <div className="mt-0.5 flex gap-3 text-[15px] text-sand">
            <span><b className="text-free">{counts.free ?? 0}</b> free</span>
            <span><b className="text-cooking">{(counts.cooking ?? 0) + (counts.seated ?? 0) + (counts.ready ?? 0) + (counts.dining ?? 0)}</b> busy</span>
            <span><b className="text-bill">{counts.bill ?? 0}</b> bill due</span>
          </div>
        </button>
      </Html>
    </group>
  )
}

function StringLights({ mat }: { mat: THREE.Material }) {
  const items = useMemo<Placement[]>(() => {
    const out: Placement[] = []
    for (const z of [-7, -2.5, 2.5, 7]) for (let i = 0; i <= 36; i++) {
      const t = i / 36, x = -12 + t * 24
      out.push({ p: [x, 2.95 - Math.sin(t * Math.PI * 4) ** 2 * 0.35, z], s: 0.07 })
    }
    return out
  }, [])
  const parts = useMemo<Part[]>(() => [{ geo: G.sphere, mat, cast: false }], [mat])
  return <Instanced items={items} parts={parts} shadows={false} />
}

function useBuildingMats() {
  const base = useMats()
  return useMemo(() => ({
    base,
    slab: new THREE.MeshStandardMaterial({ color: '#cfc6ba', roughness: 0.7 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#9fb6c4', roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.38, envMapIntensity: 2.2, clearcoat: 1 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#2d241c', roughness: 0.4, metalness: 0.85 }),
    brass: new THREE.MeshStandardMaterial({ color: '#b8792b', roughness: 0.35, metalness: 0.7 }),
    deck: new THREE.MeshStandardMaterial({ color: '#7a5636', roughness: 0.7 }),
    balustrade: new THREE.MeshPhysicalMaterial({ color: '#cfe3ee', roughness: 0.05, transparent: true, opacity: 0.25 }),
    bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 1.2), toneMapped: false }),
    city: new THREE.MeshStandardMaterial({ color: '#1a1b22', roughness: 0.85, emissive: '#ffffff', emissiveMap: cityWindows(), emissiveIntensity: 0.8 }),
    plaza: new THREE.MeshStandardMaterial({ ...stonePaver([18, 18]), roughness: 0.75 }),
    lawn: new THREE.MeshStandardMaterial({ color: '#2f4a26', roughness: 0.95 }),
    road: new THREE.MeshStandardMaterial({ color: '#1f1f22', roughness: 0.6, metalness: 0.1 }),
  }), [base])
}

function Surroundings({ mats }: { mats: ReturnType<typeof useBuildingMats> }) {
  const blocks = useMemo(() => {
    const out: { p: [number, number, number]; s: [number, number, number] }[] = []
    let seed = 17
    const r = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280)
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + r() * 0.1, rad = 150 + r() * 90
      const h = 14 + r() * 46
      out.push({ p: [Math.cos(a) * rad, h / 2, Math.sin(a) * rad], s: [10 + r() * 14, h, 10 + r() * 14] })
    }
    return out
  }, [])
  const trees = useMemo<Placement[]>(() => {
    const out: Placement[] = []
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2, rad = 30 + (i % 3) * 4
      out.push({ p: [Math.cos(a) * rad, 0, Math.sin(a) * rad * 0.8], s: 0.9 + (i % 4) * 0.15 })
    }
    return out
  }, [])
  const treeParts = useMemo<Part[]>(() => [
    { geo: G.cyl, mat: mats.base.wood, off: [0, 1.4, 0], scale: [0.18, 2.8, 0.18] },
    { geo: G.leafBlob, mat: mats.base.leaf, off: [0, 3.8, 0], scale: [1.8, 1.6, 1.8] },
    { geo: G.leafBlob, mat: mats.base.leafLight, off: [0.6, 4.6, 0.3], scale: [1.2, 1.1, 1.2] },
  ], [mats])
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow material={mats.road}><circleGeometry args={[240, 64]} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow material={mats.lawn}><circleGeometry args={[52, 64]} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} receiveShadow material={mats.plaza}><planeGeometry args={[54, 40]} /></mesh>
      {blocks.map((b, i) => <mesh key={i} geometry={G.box} material={mats.city} position={b.p} scale={b.s} />)}
      <Instanced items={trees} parts={treeParts} />
    </group>
  )
}

export default function BuildingScene() {
  const mats = useBuildingMats()
  mats.city.emissiveIntensity = useStage.getState().theme === 'light' ? 0.15 : 0.8
  const { floors, tables, refresh, loaded } = useLiveStore()
  const quality = useStage((s) => s.quality)
  const scene = useStage((s) => s.scene)
  const diveId = useStage((s) => s.diveFloorId)
  const light = useStage((s) => s.theme) === 'light'
  const q = QUALITY[quality]
  const { camera } = useThree()
  const controls = useRef<any>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const groups = useRef<Record<number, THREE.Group | null>>({})
  const glasses = useRef<Record<number, THREE.MeshPhysicalMaterial | null>>({})
  const target = useRef(new THREE.Vector3(0, 5, 0))
  const [ready, setReady] = useState(false)

  useEffect(() => { if (!loaded) void refresh() }, [loaded, refresh])
  const sorted = useMemo(() => [...floors].sort((a, b) => a.level - b.level), [floors])
  const total = sorted.length * H

  // fly-in from high above the city
  useEffect(() => {
    fx.bloom = light ? 0.6 : 1.1; fx.vignette = light ? 0.25 : 0.5
    const cam = camera as THREE.PerspectiveCamera
    cam.fov = 36; cam.updateProjectionMatrix()
    camera.position.set(70, 95, 150)
    target.current.set(0, Math.max(4, total * 0.42), 0)
    const tl = gsap.timeline({ onComplete: () => setReady(true) })
    tl.to(camera.position, { x: 38, y: 24, z: 50, duration: 2.8, ease: 'power3.out' })
    return () => { tl.kill() }
  }, [camera, total])

  // dive into the chosen storey
  useEffect(() => {
    if (scene !== 'diving' || diveId == null) return
    const idx = sorted.findIndex((f) => f.id === diveId)
    if (idx < 0) return
    setReady(false)
    const y = idx * H
    const tl = gsap.timeline({
      onComplete: () => {
        const st = useStage.getState()
        st.setFloor(diveId)
        st.setScene('floor')
      },
    })
    sorted.forEach((f, i) => {
      const g = groups.current[f.id]
      if (g && i > idx) tl.to(g.position, { y: g.position.y + 26 + (i - idx) * 6, duration: 1.6, ease: 'power3.in' }, 0)
    })
    const glass = glasses.current[diveId]
    if (glass) tl.to(glass, { opacity: 0, duration: 0.9 }, 0.3)
    tl.to(target.current, { x: 0, y, z: 1.5, duration: 1.8, ease: 'power2.inOut' }, 0)
    tl.to(camera.position, { x: 0, y: y + 30, z: 26, duration: 1.8, ease: 'power2.inOut' }, 0)
    tl.to(camera.position, { y: y + 24, z: 22, duration: 0.7, ease: 'power2.in' }, 1.8)
    tl.to(fx, { bloom: 2.6, duration: 0.6 }, 1.9)
    tl.call(() => useStage.getState().doFlash(), [], 2.15)
    return () => { tl.kill() }
  }, [scene, diveId, sorted, camera])

  useFrame(() => {
    const live = ready && scene === 'building'
    if (controls.current) {
      controls.current.enabled = live
      controls.current.autoRotate = live && hovered == null
      if (live) {
        controls.current.target.copy(target.current)
        controls.current.update()
        return
      }
    }
    camera.lookAt(target.current) // GSAP owns the camera during fly-in and dive
  })

  return (
    <>
      <Environment files="/hdri/venice_sunset_1k.hdr" background backgroundBlurriness={light ? 0.3 : 0.45} backgroundIntensity={light ? 1.05 : 0.55} environmentIntensity={light ? 1.1 : 0.75} />
      <fog attach="fog" args={light ? ['#d8cbbf', 120, 380] : ['#6a5257', 90, 300]} />
      <directionalLight position={light ? [-50, 70, 30] : [-60, 34, -30]} intensity={light ? 3.2 : 2.2} color={light ? '#fff1dc' : '#ffb27a'} castShadow
        shadow-mapSize={[q.shadow, q.shadow]} shadow-camera-left={-45} shadow-camera-right={45} shadow-camera-top={45} shadow-camera-bottom={-45}
        shadow-camera-far={200} shadow-bias={-0.0005} />
      <hemisphereLight args={light ? ['#f4f1ea', '#8a7a62', 0.7] : ['#ffcfa1', '#1b1612', 0.35]} />

      <Surroundings mats={mats} />
      <group>
        {sorted.map((f, i) => (
          <Storey
            key={f.id} floor={f} index={i} mats={mats}
            tables={tables.filter((t) => t.floorId === f.id)}
            hovered={hovered === f.id} setHovered={setHovered}
            groupRef={(g) => { groups.current[f.id] = g }}
            glassRef={(m) => { glasses.current[f.id] = m }}
          />
        ))}
        {/* roof cap over the last enclosed storey */}
        {sorted.length > 0 && sorted[sorted.length - 1].theme !== 'rooftop' && (
          <mesh geometry={G.box} material={mats.slab} position={[0, total + 0.2, 0]} scale={[W + 0.7, 0.4, D + 0.7]} castShadow />
        )}
        {/* entrance canopy + sign on the street side */}
        <group position={[0, 0, D / 2 + 0.4]}>
          <mesh geometry={G.box} material={mats.brass} position={[0, 3.3, 1.2]} scale={[8, 0.25, 2.6]} castShadow />
          <Sign width={3.4} position={[0, 4.95, 2.52]} />
          <pointLight color="#ffb45c" intensity={30} distance={14} decay={2} position={[0, 2.6, 2.5]} />
        </group>
      </group>
      <OrbitControls ref={controls} enablePan={false} minDistance={34} maxDistance={110} maxPolarAngle={1.42} minPolarAngle={0.35} autoRotateSpeed={0.45} enableDamping dampingFactor={0.08} />
    </>
  )
}
