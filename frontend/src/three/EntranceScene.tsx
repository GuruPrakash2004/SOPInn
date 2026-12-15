/**
 * Night street in front of the restaurant. Login happens here; on success the doors swing
 * open, warm light floods out and the camera dollies through the doorway.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Environment, MeshReflectorMaterial, Sparkles } from '@react-three/drei'
import gsap from 'gsap'
import * as THREE from 'three'
import { useStage } from '../store/stage'
import { QUALITY, fx } from './fx'
import { Sign } from './Sign'
import { G, Hedge, Lantern, Plant, Spot, useMats } from './props'
import { asphalt, cityWindows, darkStone, interiorGlow, marble, sidewalk } from './textures'

const FACADE_Z = -3
const CAM_START = new THREE.Vector3(1.6, 1.75, 12.5)
const LOOK_START = new THREE.Vector3(0.9, 2.35, -3)

function Door({ side, mats, refCb }: { side: -1 | 1; mats: ReturnType<typeof useMats>; refCb: (g: THREE.Group) => void }) {
  // hinge at the outer edge; leaf extends towards the centre
  const w = 1.18, h = 3.05
  return (
    <group ref={refCb} position={[side * 1.2, 0, FACADE_Z - 0.95]}>
      <group position={[-side * w / 2, 0, 0]}>
        <mesh geometry={G.box} material={mats.glass} position={[0, h / 2, 0]} scale={[w - 0.1, h - 0.1, 0.03]} />
        {/* bronze frame */}
        {[[0, h - 0.04, w, 0.08], [0, 0.05, w, 0.1]].map(([x, y, sx, sy], i) => (
          <mesh key={i} geometry={G.box} material={mats.brass} position={[x, y, 0]} scale={[sx, sy, 0.07]} castShadow />
        ))}
        {[-w / 2 + 0.03, w / 2 - 0.03].map((x, i) => (
          <mesh key={i} geometry={G.box} material={mats.brass} position={[x, h / 2, 0]} scale={[0.06, h, 0.07]} castShadow />
        ))}
        {/* long pull handle near the meeting edge */}
        <group position={[-side * (w / 2 - 0.16), 1.45, 0.09]}>
          <mesh geometry={G.cyl} material={mats.brass} scale={[0.022, 1.3, 0.022]} castShadow />
          {[-0.55, 0.55].map((y) => <mesh key={y} geometry={G.cyl} material={mats.brass} position={[0, y, -0.05]} rotation={[Math.PI / 2, 0, 0]} scale={[0.015, 0.1, 0.015]} />)}
        </group>
      </group>
    </group>
  )
}

function StreetLamp({ x, z, mats, light }: { x: number; z: number; mats: ReturnType<typeof useMats>; light: boolean }) {
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={G.cyl} material={mats.black} position={[0, 2.4, 0]} scale={[0.06, 4.8, 0.06]} castShadow />
      <mesh geometry={G.cyl} material={mats.black} position={[0, 0.25, 0]} scale={[0.14, 0.5, 0.14]} />
      <mesh geometry={G.box} material={mats.black} position={[0, 4.95, 0]} scale={[0.36, 0.12, 0.36]} />
      <mesh geometry={G.box} material={mats.warmLamp} position={[0, 4.68, 0]} scale={[0.26, 0.42, 0.26]} />
      {light && <pointLight color="#ffae5c" intensity={16} distance={14} decay={2} position={[0, 4.5, 0]} castShadow={false} />}
    </group>
  )
}

export default function EntranceScene() {
  const mats = useMats()
  const quality = useStage((s) => s.quality)
  const scene = useStage((s) => s.scene)
  const light = useStage((s) => s.theme) === 'light'
  const q = QUALITY[quality]
  const { camera } = useThree()
  const doors = useRef<THREE.Group[]>([])
  const interiorLight = useRef<THREE.PointLight>(null!)
  const spill = useRef<THREE.SpotLight>(null!)
  const look = useRef(LOOK_START.clone())
  const anim = useRef({ dolly: false })

  const m = useMemo(() => {
    const stone = darkStone([4, 2])
    const street = asphalt([10, 5])
    return {
      stone: new THREE.MeshStandardMaterial({ ...stone, color: '#8a8580', roughness: 0.85 }),
      stoneTrim: new THREE.MeshStandardMaterial({ ...darkStone([1, 1]), color: '#5b5550', roughness: 0.7 }),
      timber: new THREE.MeshStandardMaterial({ color: '#4a2e1c', roughness: 0.55 }),
      walk: new THREE.MeshStandardMaterial({ ...sidewalk([12, 3]), roughness: 0.65 }),
      street,
      curb: new THREE.MeshStandardMaterial({ color: '#57534e', roughness: 0.8 }),
      bronze: new THREE.MeshStandardMaterial({ color: '#3a2a1d', roughness: 0.35, metalness: 0.9 }),
      glow: new THREE.MeshBasicMaterial({ map: interiorGlow(), toneMapped: false, color: new THREE.Color(1.6, 1.25, 0.95) }),
      vestibule: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.1, 1.2), toneMapped: false }),
      runner: new THREE.MeshStandardMaterial({ color: '#4a1414', roughness: 0.95 }),
      marbleStep: new THREE.MeshStandardMaterial({ ...marble(false, [2, 0.5]), roughness: 0.25 }),
      neighbour: new THREE.MeshStandardMaterial({ color: '#4a4440', roughness: 0.9, emissive: '#ffffff', emissiveMap: cityWindows(), emissiveIntensity: 0.9 }),
    }
  }, [])

  // initial camera, scene fog
  useEffect(() => {
    camera.position.copy(CAM_START)
    look.current.copy(LOOK_START)
    camera.lookAt(look.current)
    ;(camera as THREE.PerspectiveCamera).fov = 38
    camera.updateProjectionMatrix()
    fx.bloom = light ? 0.7 : 0.9; fx.focus = 15.5; fx.bokeh = 2.4; fx.interior = 0.25; fx.vignette = light ? 0.35 : 0.6
  }, [camera, light])

  // door-opening sequence
  useEffect(() => {
    if (scene !== 'opening') return
    anim.current.dolly = true
    const [left, right] = doors.current
    const tl = gsap.timeline({
      defaults: { ease: 'power2.inOut' },
      onComplete: () => useStage.getState().setScene('building'),
    })
    tl.to(fx, { focus: 15, duration: 0.4 }, 0)
    if (left) tl.to(left.rotation, { y: 1.62, duration: 2.1, ease: 'power3.inOut' }, 0.35)
    if (right) tl.to(right.rotation, { y: -1.62, duration: 2.1, ease: 'power3.inOut' }, 0.35)
    tl.to(fx, { interior: 1.8, bloom: 2.2, duration: 1.8, ease: 'power2.in' }, 0.4)
    tl.to(camera.position, { x: 0, y: 1.62, z: 4.2, duration: 2.0, ease: 'power2.inOut' }, 0.7)
    tl.to(look.current, { x: 0, y: 1.55, z: -8, duration: 2.0 }, 0.7)
    tl.to(fx, { focus: 6, duration: 1.6 }, 0.8)
    tl.to(camera.position, { z: FACADE_Z - 2.2, y: 1.6, duration: 1.3, ease: 'power3.in' }, 2.6)
    tl.to(fx, { bloom: 4.5, interior: 3.5, vignette: 0.85, duration: 1.0, ease: 'power3.in' }, 2.8)
    tl.call(() => useStage.getState().doFlash(), [], 3.2)
    return () => { tl.kill() }
  }, [scene, camera])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (!anim.current.dolly) {
      // slow handheld drift while the guest logs in
      camera.position.x = CAM_START.x + Math.sin(t * 0.13) * 0.35
      camera.position.y = CAM_START.y + Math.sin(t * 0.21) * 0.06
      camera.position.z = CAM_START.z + Math.cos(t * 0.11) * 0.25
    }
    camera.lookAt(look.current)
    if (interiorLight.current) interiorLight.current.intensity = 6 + fx.interior * 26
    if (spill.current) spill.current.intensity = 4 + fx.interior * 60
    m.glow.color.setRGB(1.3 + fx.interior * 1.2, 1.0 + fx.interior * 0.9, 0.75 + fx.interior * 0.6)
    m.vestibule.color.setRGB(2.2 + fx.interior * 2.5, 1.5 + fx.interior * 1.7, 0.85 + fx.interior * 0.9)
  })

  m.neighbour.emissiveIntensity = light ? 0.25 : 0.9
  m.neighbour.color.set(light ? '#7a6e64' : '#16171b')
  const fins = useMemo(() => Array.from({ length: 46 }, (_, i) => -11.6 + i * 0.5), [])

  return (
    <>
      {light
        ? <Environment files="/hdri/venice_sunset_1k.hdr" background backgroundBlurriness={0.12} backgroundIntensity={0.85} environmentIntensity={0.85} />
        : <Environment files="/hdri/dikhololo_night_1k.hdr" background backgroundBlurriness={0.06} backgroundIntensity={0.28} environmentIntensity={0.35} />}
      <fogExp2 attach="fog" args={light ? ['#c7ae97', 0.011] : ['#0b0d14', 0.022]} />
      <hemisphereLight args={light ? ['#ffe3c2', '#3b2b1f', 0.7] : ['#3a4766', '#120c08', 0.25]} />
      <directionalLight position={light ? [16, 14, 12] : [-14, 18, 8]} intensity={light ? 2.6 : 0.45} color={light ? '#ffc890' : '#9db1ff'} castShadow
        shadow-mapSize={[q.shadow, q.shadow]} shadow-camera-left={-16} shadow-camera-right={16} shadow-camera-top={14} shadow-camera-bottom={-6} shadow-bias={-0.0004} />

      {/* street + sidewalk */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 22]} receiveShadow>
        <planeGeometry args={[120, 40]} />
        {q.reflect ? (
          <MeshReflectorMaterial
            map={m.street.map} roughnessMap={m.street.roughnessMap} color={light ? '#77736f' : '#4a4a4e'} roughness={0.75} metalness={0.25}
            blur={[400, 120]} resolution={q.reflect} mixBlur={1.2} mixStrength={6} mixContrast={1.1} depthScale={1.1}
            minDepthThreshold={0.3} maxDepthThreshold={1.6} mirror={0.6}
          />
        ) : <meshStandardMaterial {...m.street} color="#4a4a4e" roughness={0.5} metalness={0.3} />}
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.12, 0]} receiveShadow material={m.walk}>
        <planeGeometry args={[60, 6]} />
      </mesh>
      <mesh geometry={G.box} material={m.curb} position={[0, 0.06, 3.05]} scale={[60, 0.12, 0.25]} receiveShadow />

      {/* facade */}
      <group>
        {/* ground storey stone */}
        <mesh geometry={G.box} material={m.stone} position={[-7.1, 2.25, FACADE_Z - 0.3]} scale={[9.8, 4.5, 0.6]} castShadow receiveShadow />
        <mesh geometry={G.box} material={m.stone} position={[7.1, 2.25, FACADE_Z - 0.3]} scale={[9.8, 4.5, 0.6]} castShadow receiveShadow />
        <mesh geometry={G.box} material={m.stone} position={[0, 4.0, FACADE_Z - 0.3]} scale={[4.4, 1.0, 0.6]} castShadow />
        {/* upper storey: timber fins over dark backing */}
        <mesh geometry={G.box} material={m.bronze} position={[0, 7.05, FACADE_Z - 0.5]} scale={[24, 5.1, 0.4]} castShadow />
        {fins.map((x) => <mesh key={x} geometry={G.box} material={m.timber} position={[x, 7.05, FACADE_Z - 0.18]} scale={[0.09, 5.1, 0.24]} castShadow />)}
        <mesh geometry={G.box} material={m.stoneTrim} position={[0, 9.75, FACADE_Z - 0.3]} scale={[24.4, 0.3, 0.9]} castShadow />
        <mesh geometry={G.box} material={m.stoneTrim} position={[0, 4.55, FACADE_Z - 0.2]} scale={[24.4, 0.14, 0.8]} castShadow />
        {/* upper windows with warm glow behind the fins */}
        {[-8.5, -4.25, 4.25, 8.5].map((x) => (
          <mesh key={x} position={[x, 7.0, FACADE_Z - 0.29]} material={m.glow}>
            <planeGeometry args={[3.4, 3.2]} />
          </mesh>
        ))}

        {/* ground-floor windows */}
        {[-7.1, 7.1].map((x) => (
          <group key={x} position={[x, 0, FACADE_Z]}>
            <mesh position={[0, 2.15, -0.55]} material={m.glow}>
              <planeGeometry args={[8.2, 3.3]} />
            </mesh>
            <mesh geometry={G.box} material={mats.glass} position={[0, 2.15, 0.02]} scale={[8.3, 3.4, 0.03]} />
            {Array.from({ length: 6 }, (_, i) => -4.15 + i * 1.66).map((mx) => (
              <mesh key={mx} geometry={G.box} material={m.bronze} position={[mx, 2.15, 0.04]} scale={[0.07, 3.45, 0.08]} castShadow />
            ))}
            <mesh geometry={G.box} material={m.bronze} position={[0, 3.88, 0.04]} scale={[8.4, 0.08, 0.1]} />
            <mesh geometry={G.box} material={m.bronze} position={[0, 0.45, 0.04]} scale={[8.4, 0.08, 0.1]} />
          </group>
        ))}

        {/* entrance portal (recessed) */}
        <group>
          {[-1.32, 1.32].map((x) => <mesh key={x} geometry={G.box} material={m.stoneTrim} position={[x + Math.sign(x) * 0.35, 1.75, FACADE_Z - 0.5]} scale={[0.7, 3.5, 1.0]} castShadow />)}
          <mesh geometry={G.box} material={mats.brass} position={[0, 3.48, FACADE_Z + 0.02]} scale={[2.75, 0.06, 0.06]} />
          {[-1.36, 1.36].map((x) => <mesh key={x} geometry={G.box} material={mats.brass} position={[x, 1.75, FACADE_Z + 0.02]} scale={[0.06, 3.5, 0.06]} />)}
          {/* warm vestibule seen through the glass doors */}
          <mesh position={[0, 1.7, FACADE_Z - 3.2]} material={m.vestibule}>
            <planeGeometry args={[2.6, 3.4]} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.13, FACADE_Z - 1.6]} material={m.marbleStep} receiveShadow>
            <planeGeometry args={[2.6, 3.2]} />
          </mesh>
          <pointLight ref={interiorLight} color="#ffb877" intensity={10} distance={14} decay={2} position={[0, 2.2, FACADE_Z - 2.4]} />
          <Spot ref={spill} color="#ffbe7a" intensity={6} distance={18} angle={0.75} penumbra={0.9} decay={2}
            position={[0, 2.8, FACADE_Z - 2.6]} target={[0, 0, 6]} castShadow={quality === 'cinematic'} shadow-mapSize={[1024, 1024]} />
          <Door side={-1} mats={mats} refCb={(g) => { doors.current[0] = g }} />
          <Door side={1} mats={mats} refCb={(g) => { doors.current[1] = g }} />
        </group>

        {/* canopy with downlights */}
        <group position={[0, 3.82, FACADE_Z + 1.15]}>
          <mesh geometry={G.box} material={m.bronze} scale={[6.6, 0.22, 2.4]} castShadow receiveShadow />
          <mesh geometry={G.box} material={mats.brass} position={[0, 0, 1.21]} scale={[6.62, 0.24, 0.03]} />
          {[-2.2, 0, 2.2].map((x) => (
            <group key={x} position={[x, -0.12, 0.3]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} material={mats.warmLamp}><circleGeometry args={[0.09, 20]} /></mesh>
              {q.lights && <Spot position={[0, 0, 0]} color="#ffc283" intensity={9} distance={7} angle={0.6} penumbra={0.8} decay={2} target={[0, -3.7, 0.4]} />}
            </group>
          ))}
        </group>

        {/* crest between canopy and upper storey */}
        <Sign width={1.9} position={[0, 5.35, FACADE_Z + 0.45]} />
        <pointLight color="#ffb45c" intensity={4} distance={4} decay={2} position={[0, 5.4, FACADE_Z + 0.8]} />

        {/* sconces flanking the portal */}
        {[-2.35, 2.35].map((x) => (
          <group key={x} position={[x, 2.45, FACADE_Z + 0.05]}>
            <mesh geometry={G.box} material={mats.brass} scale={[0.16, 0.72, 0.1]} />
            <mesh geometry={G.box} material={mats.warmLamp} position={[0, 0, 0.06]} scale={[0.09, 0.6, 0.02]} />
            <pointLight color="#ffb56b" intensity={5} distance={5} decay={2} position={[0, 0, 0.4]} />
          </group>
        ))}

        {/* red runner + planters + hedges */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.135, FACADE_Z + 1.4]} material={m.runner} receiveShadow>
          <planeGeometry args={[1.8, 2.8]} />
        </mesh>
        {[-2.9, 2.9].map((x) => (
          <group key={x} position={[x, 0, FACADE_Z + 1.3]}>
            <mesh geometry={G.box} material={m.stoneTrim} position={[0, 0.45, 0]} scale={[0.9, 0.9, 0.9]} castShadow receiveShadow />
            <Plant x={0} z={0} mats={mats} h={2.3} pot={0.01} />
          </group>
        ))}
        <Hedge x={-7.1} z={FACADE_Z + 0.55} w={8} d={0.6} mats={mats} />
        <Hedge x={7.1} z={FACADE_Z + 0.55} w={8} d={0.6} mats={mats} />
        <Lantern x={-3.6} z={FACADE_Z + 1.9} mats={mats} h={0.7} light={q.lights} />
        <Lantern x={3.6} z={FACADE_Z + 1.9} mats={mats} h={0.7} light={q.lights} />
      </group>

      {/* neighbours & street furniture */}
      <mesh geometry={G.box} material={m.neighbour} position={[-24, 7, FACADE_Z - 1]} scale={[22, 14, 2]} />
      <mesh geometry={G.box} material={m.neighbour} position={[24, 9, FACADE_Z - 1.5]} scale={[22, 18, 2]} />
      <StreetLamp x={-9.5} z={2.4} mats={mats} light={q.lights} />
      <StreetLamp x={9.5} z={2.4} mats={mats} light={q.lights} />
      <Sparkles count={60} scale={[10, 4, 4]} position={[0, 2.5, FACADE_Z + 2]} size={2.2} speed={0.25} color="#ffcf9a" opacity={0.5} />
    </>
  )
}
