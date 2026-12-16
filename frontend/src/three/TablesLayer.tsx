/** Live tables: furniture placed from PinTableLayout, a status glow, a floating label, click to select. */
import { memo, useCallback, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { STATE_COLOR, STATE_LABEL, type TableLive } from '../api'
import { useStage } from '../store/stage'
import { Chairs, G, RectTable, RoundTable, WickerChairs, chairsAround, clothGeometry, type Mats } from './props'

const glowTex = (() => {
  let t: THREE.Texture | null = null
  return () => {
    if (t) return t
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const g = c.getContext('2d')!
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    grd.addColorStop(0, 'rgba(255,255,255,0.95)'); grd.addColorStop(0.45, 'rgba(255,255,255,0.35)'); grd.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128)
    t = new THREE.CanvasTexture(c)
    return t
  }
})()

function minutes(since: string | null) {
  if (!since) return null
  const m = Math.max(0, Math.round((Date.now() - new Date(since).getTime()) / 60000))
  if (m >= 1440) return `${Math.floor(m / 1440)}d`
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`
}

const StatusGlow = memo(function StatusGlow({ t, selected, light }: { t: TableLive; selected: boolean; light: boolean }) {
  const disc = useRef<THREE.MeshBasicMaterial>(null!)
  const ring = useRef<THREE.MeshBasicMaterial>(null!)
  const color = useMemo(() => new THREE.Color(STATE_COLOR[t.state]), [t.state])
  const pulse = t.state === 'ready' || t.state === 'bill'
  const r = t.shape === 'round' ? 1.45 : t.shape === 'counter' ? 1.4 : 1.55
  useFrame(({ clock }) => {
    const k = pulse ? 0.65 + Math.sin(clock.elapsedTime * 3.2) * 0.35 : 1
    if (disc.current) disc.current.opacity = (t.state === 'free' ? (light ? 0.22 : 0.16) : (light ? 0.5 : 0.42)) * k * (selected ? 1.5 : 1)
    if (ring.current) ring.current.opacity = (selected ? 1 : 0.75) * (pulse ? 0.6 + k * 0.4 : 1)
  })
  return (
    <group position={[t.x, 0, t.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} renderOrder={2}>
        <planeGeometry args={[r * 2.6, r * 2.6]} />
        <meshBasicMaterial ref={disc} map={glowTex()} color={color} transparent depthWrite={false} toneMapped={false} blending={light ? THREE.NormalBlending : THREE.AdditiveBlending} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]} renderOrder={3}>
        <ringGeometry args={[r - (selected ? 0.1 : 0.05), r, 64]} />
        <meshBasicMaterial ref={ring} color={selected ? new THREE.Color('#ffd28a').multiplyScalar(2) : color.clone().multiplyScalar(1.6)} transparent toneMapped={false} depthWrite={false} />
      </mesh>
    </group>
  )
})

/** Sits right on the tabletop: a small number badge by default, expanding to the full status
 * (what's happening + how long) only once selected, so a busy floor stays legible. Expansion is
 * select-driven only — expanding on hover too would resize the hit target under the cursor and,
 * on a dense floor, grow it over a neighboring table's label, flipping which one the pointer is
 * over and flickering between hover states. The native title tooltip covers the hover case. */
const Label = memo(function Label({ t, mins, selected, onPick, scale }: { t: TableLive; mins: string | null; selected: boolean; onPick: (id: number) => void; scale: number }) {
  const expanded = selected
  return (
    <Html position={[t.x, t.shape === 'counter' ? 1.5 : 1.05, t.z]} center distanceFactor={scale} zIndexRange={[30, 0]} style={{ zIndex: expanded ? 10 : 0 }}>
      <button
        onClick={() => onPick(t.id)}
        title={`${t.isParcel ? 'Takeaway' : `Table ${t.code}`} · ${STATE_LABEL[t.state]}${t.amount ? ` · ₹${Math.round(t.amount)}` : ''}`}
        className={`pointer-events-auto flex select-none items-center gap-2 whitespace-nowrap rounded-full border font-semibold shadow-lg transition-all ${expanded ? 'py-1 pl-1 pr-3 text-[13px]' : 'p-0'} ${selected ? 'scale-110 border-brass bg-ink/90 text-cream' : expanded ? 'border-line bg-ink/90 text-cream/90' : 'border-transparent bg-transparent'}`}
      >
        <span
          className="grid place-items-center rounded-full text-[12px] font-bold text-onaccent shadow-md transition-all"
          style={{ background: STATE_COLOR[t.state], height: expanded ? 28 : 24, minWidth: expanded ? 28 : 24, boxShadow: `0 0 0 2px rgba(10,8,6,0.55)` }}
        >
          {t.isParcel ? 'TA' : t.code}
        </span>
        {expanded && <span>{t.isParcel ? 'Takeaway' : STATE_LABEL[t.state]}</span>}
        {expanded && t.state !== 'free' && mins && <span className="font-normal text-sand">{mins}</span>}
        {expanded && t.state !== 'free' && t.amount > 0 && <span className="num font-normal text-brass">₹{Math.round(t.amount).toLocaleString('en-IN')}</span>}
      </button>
    </Html>
  )
})

function TakeawayCounter({ t, mats }: { t: TableLive; mats: Mats }) {
  const screen = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.9, 0.55), toneMapped: false }), [])
  const bag = useMemo(() => new THREE.MeshStandardMaterial({ color: '#b08354', roughness: 0.9 }), [])
  return (
    <group position={[t.x, 0, t.z]}>
      <mesh geometry={G.box} material={mats.wood} position={[0, 0.52, 0]} scale={[2.3, 1.04, 0.7]} castShadow receiveShadow />
      <mesh geometry={G.box} material={mats.marbleLight} position={[0, 1.06, 0]} scale={[2.4, 0.05, 0.8]} castShadow />
      <mesh geometry={G.box} material={mats.black} position={[0.7, 1.45, -0.15]} scale={[0.7, 0.42, 0.04]} />
      <mesh geometry={G.box} material={screen} position={[0.7, 1.45, -0.125]} scale={[0.64, 0.36, 0.01]} />
      {[-0.8, -0.45, -0.1].map((x, i) => <mesh key={x} geometry={G.box} material={bag} position={[x, 1.2 + (i % 2) * 0.03, 0.05]} scale={[0.26, 0.28 + (i % 2) * 0.06, 0.16]} castShadow />)}
    </group>
  )
}

const Furniture = memo(function Furniture({ t, mats, cloth }: { t: TableLive; mats: Mats; cloth: Record<'six' | 'four', THREE.BufferGeometry> }) {
  if (t.shape === 'counter') return <TakeawayCounter t={t} mats={mats} />
  if (t.shape === 'round') return <RoundTable x={t.x} z={t.z} mats={mats} seats={t.seats} radius={t.seats > 4 ? 0.8 : 0.62} cloth={t.seats > 4 ? cloth.six : cloth.four} />
  return <RectTable x={t.x} z={t.z} rot={t.rot} mats={mats} seats={t.shape === 'square' ? 4 : t.seats} />
})

export function TablesLayer({ tables, mats, light = false, labelScale = 20 }: { tables: TableLive[]; mats: Mats; light?: boolean; labelScale?: number }) {
  const selected = useStage((s) => s.selected)
  const pick = useCallback((id: number) => {
    const s = useStage.getState()
    s.select(s.selected === id ? null : id)
  }, [])
  const cloth = useMemo(() => ({ six: clothGeometry(0.8), four: clothGeometry(0.62, 0.2) }), [])
  const { chairs, wicker } = useMemo(() => {
    const chairs: ReturnType<typeof chairsAround> = [], wicker: ReturnType<typeof chairsAround> = []
    for (const t of tables) {
      if (t.shape === 'counter') continue
      const radius = t.shape === 'round' ? (t.seats > 4 ? 1.1 : 0.95) : 0.98
      const list = chairsAround(t.x, t.z, t.shape === 'square' ? 'rect' : t.shape, t.seats, t.rot, radius)
      ;(t.zone === 'terrace' ? wicker : chairs).push(...list)
    }
    return { chairs, wicker }
  }, [tables])
  return (
    <group>
      {tables.map((t) => {
        return (
          <group key={t.id}>
            <Furniture t={t} mats={mats} cloth={cloth} />
            <StatusGlow t={t} selected={selected === t.id} light={light} />
            <mesh
              position={[t.x, 0.6, t.z]}
              onClick={(e) => { e.stopPropagation(); pick(t.id) }}
              onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'pointer' }}
              onPointerOut={() => { document.body.style.cursor = '' }}
            >
              <cylinderGeometry args={[1.3, 1.3, 1.2, 16]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
            </mesh>
            <Label t={t} mins={minutes(t.since)} selected={selected === t.id} onPick={pick} scale={labelScale} />
          </group>
        )
      })}
      <Chairs items={chairs} mats={mats} />
      <WickerChairs items={wicker} mats={mats} />
    </group>
  )
}
