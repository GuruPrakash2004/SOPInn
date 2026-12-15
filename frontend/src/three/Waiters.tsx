/**
 * Named waiters (MstWtr) walking the floor in response to live events:
 *   new KOT on a table  -> walk to the table, take the order, carry the KOT to the pass
 *   kitchen marks ready -> pick up at the pass, serve the table with a tray
 *   bill printed        -> present the bill
 * Idle waiters stand at their station and drift a little.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import type { TableLive, TableState, Waiter } from '../api'
import type { Mats } from './props'

type V2 = [number, number]
type Step = { go: V2 } | { wait: number } | { say: string } | { tray: boolean }
interface Agent { id: number; name: string; color: string; pos: THREE.Vector2; home: V2; steps: Step[]; doing: string; tray: boolean; phase: number; heading: number }

const PALETTE = ['#7b4fb5', '#d2547f', '#1f8a8a', '#c98a2b', '#4f7fd8', '#5aa05a', '#b5553b']
const SPEED = 1.7

export interface Router { pass: V2; stations: V2[]; route: (from: V2, to: V2) => V2[]; stand: (t: TableLive) => V2 }

export function grandRouter(pass: V2): Router {
  const AISLE = 0.35
  const door = (t: { x: number; z: number }): V2 | null => (t.z > 4.9 && t.x < -5.4 ? [t.x, 4.7] : t.z > 4.3 && t.x > 1.5 ? [t.x < 9 ? 5.8 : 12.1, 3.9] : null)
  return {
    pass,
    stations: [[pass[0] - 2.2, pass[1] - 0.1], [pass[0] + 2.6, pass[1] - 0.1], [-1.6, 5.4], [8.6, -3.8], [-8.6, 4.0], [3.2, 3.6]],
    stand: (t) => t.shape === 'counter' ? [t.x, t.z - 0.8] : [t.x + (t.x > 9 ? -1.45 : 0), t.z + (t.x > 9 ? 0 : t.z > 4.3 ? -1.5 : t.z < 0.35 ? 1.45 : -1.45)],
    route(from, to) {
      const pts: V2[] = []
      const fromDoor = door({ x: from[0], z: from[1] })
      const toDoor = door({ x: to[0], z: to[1] })
      if (fromDoor) pts.push(fromDoor)
      pts.push([(fromDoor ?? from)[0], AISLE], [(toDoor ?? to)[0], AISLE])
      if (toDoor) pts.push(toDoor)
      pts.push(to)
      return pts
    },
  }
}

export function hallRouter(bounds: { minX: number; maxX: number; minZ: number; maxZ: number }): Router {
  const side = bounds.minX + 0.9
  const aisle = (z: number) => Math.round((z + 1.7) / 3.4) * 3.4 - 1.7
  const pass: V2 = [bounds.minX + 1.2, bounds.minZ + 1.6]
  return {
    pass,
    stations: [[bounds.minX + 2.6, bounds.minZ + 1.5], [bounds.minX + 3.6, bounds.minZ + 1.5], [bounds.maxX - 2, bounds.minZ + 1.5], [bounds.minX + 1.2, bounds.maxZ - 1.5]],
    stand: (t) => [t.x, t.z - 1.45],
    route(from, to) {
      const a1 = aisle(from[1]), a2 = aisle(to[1])
      if (Math.abs(a1 - a2) < 0.1) return [[from[0], a1], [to[0], a2], to]
      return [[from[0], a1], [side, a1], [side, a2], [to[0], a2], to]
    },
  }
}

function Avatar({ a, mats }: { a: Agent; mats: Mats }) {
  const g = useRef<THREE.Group>(null!)
  const legL = useRef<THREE.Mesh>(null!), legR = useRef<THREE.Mesh>(null!)
  const armL = useRef<THREE.Mesh>(null!), armR = useRef<THREE.Mesh>(null!)
  const tray = useRef<THREE.Group>(null!)
  const tag = useRef<HTMLDivElement>(null!)
  const m = useMemo(() => ({
    trouser: new THREE.MeshStandardMaterial({ color: '#17171b', roughness: 0.8 }),
    vest: new THREE.MeshStandardMaterial({ color: '#141210', roughness: 0.6 }),
    shirt: new THREE.MeshStandardMaterial({ color: '#f2efe9', roughness: 0.7 }),
    skin: new THREE.MeshStandardMaterial({ color: '#b07a55', roughness: 0.6 }),
    hair: new THREE.MeshStandardMaterial({ color: '#1b120c', roughness: 0.8 }),
    apron: new THREE.MeshStandardMaterial({ color: '#f5f2ec', roughness: 0.9 }),
    accent: new THREE.MeshStandardMaterial({ color: a.color, roughness: 0.5 }),
  }), [a.color])
  const leg = useMemo(() => new THREE.CapsuleGeometry(0.075, 0.62, 4, 10), [])
  const arm = useMemo(() => new THREE.CapsuleGeometry(0.055, 0.5, 4, 10), [])
  const torso = useMemo(() => new THREE.CapsuleGeometry(0.2, 0.42, 6, 14), [])
  useFrame(() => {
    if (!g.current) return
    g.current.position.set(a.pos.x, 0, a.pos.y)
    g.current.rotation.y = a.heading
    const walking = a.steps.length > 0 && 'go' in a.steps[0]
    const s = walking ? Math.sin(a.phase) * 0.55 : 0
    legL.current.rotation.x = s; legR.current.rotation.x = -s
    armL.current.rotation.x = -s * 0.7
    armR.current.rotation.x = a.tray ? -1.35 : s * 0.7
    tray.current.visible = a.tray
    if (tag.current) {
      tag.current.dataset.busy = a.doing ? '1' : ''
      tag.current.lastElementChild!.textContent = a.doing
    }
  })
  return (
    <group ref={g}>
      <mesh ref={legL} geometry={leg} material={m.trouser} position={[-0.1, 0.42, 0]} castShadow />
      <mesh ref={legR} geometry={leg} material={m.trouser} position={[0.1, 0.42, 0]} castShadow />
      <mesh geometry={torso} material={m.shirt} position={[0, 1.14, 0]} castShadow />
      <mesh geometry={torso} material={m.vest} position={[0, 1.14, 0.012]} scale={[1.04, 0.9, 0.98]} castShadow />
      <mesh material={m.apron} position={[0, 0.72, 0.17]} scale={[0.36, 0.5, 0.02]}><boxGeometry /></mesh>
      <mesh material={m.accent} position={[0, 1.42, 0.17]} scale={[0.09, 0.05, 0.02]}><boxGeometry /></mesh>
      <group position={[-0.29, 1.36, 0]}><mesh ref={armL} geometry={arm} material={m.shirt} position={[0, -0.28, 0]} castShadow /></group>
      <group position={[0.29, 1.36, 0]}>
        <mesh ref={armR} geometry={arm} material={m.shirt} position={[0, -0.28, 0]} castShadow />
      </group>
      <mesh material={m.skin} position={[0, 1.66, 0]} castShadow><sphereGeometry args={[0.13, 20, 16]} /></mesh>
      <mesh material={m.hair} position={[0, 1.72, -0.015]} scale={[1.02, 0.75, 1.05]}><sphereGeometry args={[0.135, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
      <group ref={tray} position={[0.32, 1.38, 0.42]}>
        <mesh material={mats.steel}><cylinderGeometry args={[0.24, 0.24, 0.02, 24]} /></mesh>
        <mesh material={mats.porcelain} position={[0.06, 0.03, 0]}><cylinderGeometry args={[0.1, 0.08, 0.03, 20]} /></mesh>
        <mesh material={mats.steel} position={[-0.08, 0.08, 0.04]}><sphereGeometry args={[0.09, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
      </group>
      <Html position={[0, 2.15, 0]} center distanceFactor={18} zIndexRange={[25, 0]}>
        <div ref={tag} className="pointer-events-none flex select-none flex-col items-center whitespace-nowrap">
          <span className="rounded-full px-2.5 py-0.5 text-[12px] font-bold text-white shadow" style={{ background: a.color }}>{a.name}</span>
          <span className="mt-0.5 rounded-full bg-ink/75 px-2 py-0.5 text-[11px] text-cream empty:hidden" />
        </div>
      </Html>
    </group>
  )
}

export function Waiters({ tables, waiters, router, lastKot, mats }: {
  tables: TableLive[]; waiters: Waiter[]; router: Router; lastKot: { tableId: number; at: number } | null; mats: Mats
}) {
  // the waiters seen on this floor's open tables, or the first two on duty
  const ids = useMemo(() => {
    const busy = [...new Set(tables.map((t) => t.waiterId).filter((w): w is number => w != null && w !== 0))]
    return (busy.length ? busy : waiters.slice(0, 2).map((w) => w.id)).slice(0, router.stations.length)
  }, [tables, waiters, router])
  const agents = useRef(new Map<number, Agent>())
  const prev = useRef(new Map<number, TableState>())
  const seenKot = useRef(0)

  // keep agents in sync with the waiter list
  const list = useMemo(() => {
    ids.forEach((id, i) => {
      if (!agents.current.has(id)) {
        const home = router.stations[i % router.stations.length]
        const w = waiters.find((x) => x.id === id)
        agents.current.set(id, { id, name: w?.name ?? `Waiter ${id}`, color: PALETTE[i % PALETTE.length], pos: new THREE.Vector2(...home), home, steps: [], doing: '', tray: false, phase: 0, heading: 0 })
      }
    })
    for (const id of [...agents.current.keys()]) if (!ids.includes(id)) agents.current.delete(id)
    return [...agents.current.values()]
  }, [ids, waiters, router])

  const agentFor = (t: TableLive): Agent | undefined => {
    const own = t.waiterId != null ? agents.current.get(t.waiterId) : undefined
    if (own && own.steps.length === 0) return own
    return [...agents.current.values()].filter((a) => a.steps.length === 0)
      .sort((a, b) => a.pos.distanceTo(new THREE.Vector2(t.x, t.z)) - b.pos.distanceTo(new THREE.Vector2(t.x, t.z)))[0] ?? own
  }
  const plan = (a: Agent, steps: Step[]) => { a.steps.push(...steps) }
  const walk = (_a: Agent, from: V2, to: V2): Step[] => router.route(from, to).map((go) => ({ go }))
  const last = (a: Agent): V2 => {
    for (let i = a.steps.length - 1; i >= 0; i--) { const s = a.steps[i]; if ('go' in s) return s.go }
    return [a.pos.x, a.pos.y]
  }

  // react to state changes
  useEffect(() => {
    for (const t of tables) {
      const before = prev.current.get(t.id)
      prev.current.set(t.id, t.state)
      if (before === undefined || before === t.state) continue
      const a = agentFor(t)
      if (!a) continue
      const stand = router.stand(t)
      const label = t.isParcel ? 'takeaway' : `T${t.code}`
      if ((before === 'free') && (t.state === 'cooking' || t.state === 'seated')) {
        plan(a, [{ say: `Taking order · ${label}` }, ...walk(a, last(a), stand), { wait: 1.8 }, { say: 'Sending KOT' }, ...walk(a, stand, router.pass), { wait: 0.8 }, { say: '' }, ...walk(a, router.pass, a.home)])
      } else if (t.state === 'ready') {
        plan(a, [{ say: `Collecting · ${label}` }, ...walk(a, last(a), router.pass), { wait: 0.7 }, { tray: true }, { say: `Serving ${label}` }, ...walk(a, router.pass, stand), { wait: 1.4 }, { tray: false }, { say: '' }, ...walk(a, stand, a.home)])
      } else if (t.state === 'bill') {
        plan(a, [{ say: `Bill · ${label}` }, ...walk(a, last(a), stand), { wait: 1.6 }, { say: '' }, ...walk(a, stand, a.home)])
      } else if (t.state === 'free' && before === 'bill') {
        plan(a, [{ say: `Clearing ${label}` }, ...walk(a, last(a), stand), { wait: 1.2 }, { say: '' }, ...walk(a, stand, a.home)])
      }
    }
  }, [tables]) // eslint-disable-line react-hooks/exhaustive-deps

  // a KOT on an already-busy table (extra dishes) also sends the waiter to the pass
  useEffect(() => {
    if (!lastKot || lastKot.at <= seenKot.current) return
    seenKot.current = lastKot.at
    const t = tables.find((x) => x.id === lastKot.tableId)
    if (!t || prev.current.get(t.id) === undefined) return
    const a = agentFor(t)
    if (!a || a.steps.length) return
    const stand = router.stand(t)
    plan(a, [{ say: `Order · T${t.code}` }, ...walk(a, last(a), stand), { wait: 1.2 }, { say: 'Sending KOT' }, ...walk(a, stand, router.pass), { wait: 0.6 }, { say: '' }, ...walk(a, router.pass, a.home)])
  }, [lastKot]) // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, dt0) => {
    for (const a of agents.current.values()) {
      let dt = Math.min(dt0, 0.05)
      while (a.steps.length && dt > 0) {
        const s = a.steps[0]
        if ('say' in s) { a.doing = s.say; a.steps.shift(); continue }
        if ('tray' in s) { a.tray = s.tray; a.steps.shift(); continue }
        if ('wait' in s) { const u = Math.min(dt, s.wait); s.wait -= u; dt -= u; if (s.wait > 1e-4) break; a.steps.shift(); continue }
        const dx = s.go[0] - a.pos.x, dz = s.go[1] - a.pos.y, d = Math.hypot(dx, dz), step = SPEED * dt
        if (d > 1e-3) {
          const diff = Math.atan2(Math.sin(Math.atan2(dx, dz) - a.heading), Math.cos(Math.atan2(dx, dz) - a.heading))
          a.heading += diff * 0.25 // turn the short way round
        }
        if (d > step) { a.pos.x += (dx / d) * step; a.pos.y += (dz / d) * step; a.phase += step * 6.5; dt = 0 }
        else { a.pos.set(s.go[0], s.go[1]); dt -= d / SPEED; a.steps.shift() }
      }
    }
  })

  return <>{list.map((a) => <Avatar key={a.id} a={a} mats={mats} />)}</>
}
