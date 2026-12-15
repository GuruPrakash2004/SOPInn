/** The selected floor in 3D (or straight-down 2D plan) with live tables and walking waiters. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Environment, OrbitControls } from '@react-three/drei'
import gsap from 'gsap'
import * as THREE from 'three'
import { useLiveStore } from '../store/live'
import { useStage } from '../store/stage'
import { QUALITY, fx } from './fx'
import { GRAND_BOUNDS, GRAND_PASS, GrandFloor } from './GrandFloor'
import { HallFloor, boundsOf } from './HallFloor'
import { useMats } from './props'
import { TablesLayer } from './TablesLayer'
import { Waiters, grandRouter, hallRouter } from './Waiters'

export default function FloorScene() {
  const mats = useMats()
  const { floors, tables, waiters, lastKot } = useLiveStore()
  const floorId = useStage((s) => s.floorId)
  const view = useStage((s) => s.view)
  const quality = useStage((s) => s.quality)
  const selected = useStage((s) => s.selected)
  const light = useStage((s) => s.theme) === 'light'
  const q = QUALITY[quality]
  const { camera, size } = useThree()
  const controls = useRef<any>(null)
  const target = useRef(new THREE.Vector3())
  const [busy, setBusy] = useState(true)
  const [fitDist, setFitDist] = useState(36)

  const floor = floors.find((f) => f.id === floorId) ?? floors[0]
  const onFloor = useMemo(() => tables.filter((t) => t.floorId === floor?.id), [tables, floor?.id])
  const grand = floor?.layout === 'grand'
  const layout = onFloor.map((t) => `${t.id}:${t.x}:${t.z}`).join()
  const bounds = useMemo(() => (grand ? GRAND_BOUNDS : boundsOf(onFloor)), [grand, layout]) // eslint-disable-line react-hooks/exhaustive-deps
  const center = useMemo(() => new THREE.Vector3((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2), [bounds])
  const span = Math.max(bounds.maxX - bounds.minX, (bounds.maxZ - bounds.minZ) * 1.35)
  const router = useMemo(() => (grand ? grandRouter(GRAND_PASS) : hallRouter(bounds)), [grand, bounds])
  const sunTarget = useMemo(() => new THREE.Object3D(), [])
  sunTarget.position.copy(center)

  // camera framing for 3D / 2D, animated on floor change and view toggle
  useEffect(() => {
    if (!floor) return
    const cam = camera as THREE.PerspectiveCamera
    const aspect = size.width / Math.max(1, size.height)
    // distance at which the whole floor fits the view (vertical and horizontal), leaving room
    // for the toolbars above and below the canvas
    const fov = THREE.MathUtils.degToRad(view === '2d' ? 32 : 38)
    const w = bounds.maxX - bounds.minX, d = bounds.maxZ - bounds.minZ
    const half = Math.tan(fov / 2)
    const fit = Math.max((d * 1.32) / (2 * half), (w * 1.12) / (2 * half * aspect))
    setFitDist(fit)
    const pos = view === '2d'
      ? new THREE.Vector3(center.x, fit, center.z + 0.01)
      : new THREE.Vector3(center.x, fit * 0.74, center.z + fit * 0.7)
    setBusy(true)
    const first = cam.position.y > fit * 2.5 || cam.position.distanceTo(pos) > fit * 3
    if (first) cam.position.set(center.x, fit * 2.2, center.z + fit * 0.3)
    fx.bloom = light ? 0.55 : 1.0; fx.vignette = light ? 0.22 : 0.45
    const tl = gsap.timeline({ onComplete: () => setBusy(false) })
    tl.to(target.current, { x: center.x, y: 0, z: center.z + (view === '2d' ? 0 : 0.6), duration: 1.6, ease: 'power2.inOut' }, 0)
    tl.to(cam.position, { x: pos.x, y: pos.y, z: pos.z, duration: first ? 2.2 : 1.4, ease: 'power3.inOut' }, 0)
    tl.to(cam, { fov: view === '2d' ? 32 : 38, duration: 1.2, onUpdate: () => cam.updateProjectionMatrix() }, 0)
    return () => { tl.kill() }
  }, [floor?.id, view, center, bounds, camera, size.width, size.height, light]) // eslint-disable-line react-hooks/exhaustive-deps

  // nudge the camera target towards the selected table
  useEffect(() => {
    if (busy || selected == null) return
    const t = onFloor.find((x) => x.id === selected)
    if (!t) return
    gsap.to(target.current, { x: center.x + (t.x - center.x) * 0.35, z: center.z + (t.z - center.z) * 0.35, duration: 0.9, ease: 'power2.out' })
  }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps

  useFrame(() => {
    if (controls.current && !busy) {
      controls.current.enableRotate = view === '3d'
      controls.current.target.copy(target.current)
      controls.current.update()
      target.current.copy(controls.current.target)
    } else {
      camera.lookAt(target.current)
    }
  })

  if (!floor) return null
  const lights = q.lights
  return (
    <>
      <Environment files="/hdri/lebombo_1k.hdr" environmentIntensity={light ? 0.95 : 0.42} />
      <color attach="background" args={[light ? '#efe8dd' : '#0c0907']} />
      <fog attach="fog" args={[light ? '#efe8dd' : '#0c0907', span * 2.2, span * 4]} />
      <hemisphereLight args={light ? ['#fff8ee', '#cbb9a2', 0.8] : ['#ffe6c7', '#2a1d14', 0.3]} />
      <directionalLight
        position={[center.x - span * 0.35, span * 0.8, center.z + span * 0.45]} intensity={light ? 2.6 : 1.5} color={light ? '#fff6ea' : '#fff1dc'} castShadow
        shadow-mapSize={[q.shadow, q.shadow]} shadow-camera-left={-span * 0.7} shadow-camera-right={span * 0.7}
        shadow-camera-top={span * 0.7} shadow-camera-bottom={-span * 0.7} shadow-camera-far={span * 3} shadow-bias={-0.0003} shadow-normalBias={0.025}
        target={sunTarget}
      />
      <primitive object={sunTarget} />
      {grand ? <GrandFloor mats={mats} lights={lights} light={light} /> : <HallFloor floor={floor} bounds={bounds} mats={mats} lights={lights} light={light} />}
      <TablesLayer tables={onFloor} mats={mats} light={light} labelScale={fitDist * 0.6} />
      <Waiters tables={onFloor} waiters={waiters} router={router} lastKot={lastKot} mats={mats} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, -0.03, center.z]} onClick={() => useStage.getState().select(null)}>
        <planeGeometry args={[span * 4, span * 4]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
      <OrbitControls
        ref={controls} enableDamping dampingFactor={0.08} screenSpacePanning={false}
        minDistance={8} maxDistance={span * 3.2} maxPolarAngle={1.25} minPolarAngle={0}
        mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
      />
    </>
  )
}
