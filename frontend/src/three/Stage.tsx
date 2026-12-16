/**
 * The single persistent 3D canvas behind the whole app. Routes only change `scene`;
 * the canvas stays mounted so the entrance -> building -> floor flow is one continuous shot.
 */
import { Component, Suspense, lazy, useRef, type ReactElement, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { AdaptiveDpr, PerformanceMonitor, Preload, useProgress } from '@react-three/drei'
import { Bloom, DepthOfField, EffectComposer, N8AO, Noise, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { useStage, type Quality } from '../store/stage'
import { Logo } from '../ui/Logo'
import { QUALITY, fx } from './fx'

const EntranceScene = lazy(() => import('./EntranceScene'))
const BuildingScene = lazy(() => import('./BuildingScene'))
const FloorScene = lazy(() => import('./FloorScene'))

// @react-three/fiber (9.8.2) still creates a THREE.Clock, which three deprecated in r183.
// Drop only that warning, and remove this once fiber moves to THREE.Timer.
THREE.setConsoleFunction((type, message, ...rest) => {
  if (!message.includes('Clock: This module has been deprecated')) console[type](message, ...rest)
})

/** A 3D failure must never take down the POS: show a calm fallback and keep the screens working. */
class SceneBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error) { console.error('[PosInn 3D]', error) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid h-full place-items-center bg-ink text-center">
        <div>
          <Logo className="mx-auto h-32" />
          <div className="mt-2 text-sm text-sand">The 3D view could not start on this device. Every module still works from the menu.</div>
          <button className="btn-ghost mt-4" onClick={() => { useStage.getState().setQuality('low', false); this.setState({ error: null }) }}>Retry in low quality</button>
        </div>
      </div>
    )
  }
}

const useProgressActive = () => useProgress.getState().active

const DOWN: Record<Quality, Quality> = { cinematic: 'balanced', balanced: 'low', low: 'low' }

function Effects() {
  const quality = useStage((s) => s.quality)
  const scene = useStage((s) => s.scene)
  const light = useStage((s) => s.theme) === 'light'
  const q = QUALITY[quality]
  const bloom = useRef<any>(null)
  const dof = useRef<any>(null)
  const vig = useRef<any>(null)
  useFrame(() => {
    if (bloom.current) bloom.current.intensity = fx.bloom
    if (dof.current) {
      const coc = dof.current.cocMaterial
      if ('worldFocusDistance' in coc) coc.worldFocusDistance = fx.focus
      dof.current.bokehScale = fx.bokeh
    }
    if (vig.current) vig.current.darkness = fx.vignette
  })
  const entrance = scene === 'entrance' || scene === 'opening'
  const effects = [
    q.ao && <N8AO key="ao" aoRadius={entrance ? 1.2 : 0.9} distanceFalloff={0.6} intensity={entrance ? 2.2 : 2.8} halfRes={q.aoHalf} quality={q.aoHalf ? 'performance' : 'medium'} />,
    q.bloom && <Bloom key="bloom" ref={bloom} mipmapBlur intensity={fx.bloom} luminanceThreshold={light ? 1.05 : 0.85} luminanceSmoothing={0.2} radius={0.72} />,
    q.dof && entrance && <DepthOfField key="dof" ref={dof} worldFocusDistance={12} worldFocusRange={9} bokehScale={2.2} />,
    // tone-map first: grain and vignette must work on display values, not HDR highlights
    <ToneMapping key="tm" mode={ToneMappingMode.ACES_FILMIC} />,
    <Vignette key="vig" ref={vig} offset={0.28} darkness={0.55} blendFunction={BlendFunction.NORMAL} />,
    q.grain && <Noise key="grain" opacity={0.06} blendFunction={BlendFunction.OVERLAY} />,
    <SMAA key="smaa" />,
  ].filter(Boolean) as ReactElement[]
  return <EffectComposer multisampling={0} enableNormalPass={false}>{effects}</EffectComposer>
}

export default function Stage() {
  const scene = useStage((s) => s.scene)
  const quality = useStage((s) => s.quality)
  const auto = useStage((s) => s.autoQuality)
  const setQuality = useStage((s) => s.setQuality)
  const hidden = scene === 'hidden'
  const q = QUALITY[quality]
  return (
    <div className={`fixed inset-0 z-0 transition-opacity duration-500 ${hidden ? 'pointer-events-none opacity-0' : 'opacity-100'}`} aria-hidden={hidden}>
      <SceneBoundary>
      <Canvas
        frameloop={hidden ? 'never' : 'always'}
        shadows={{ type: THREE.PCFShadowMap }}
        flat
        dpr={q.dpr}
        gl={{ antialias: false, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: false }}
        camera={{ fov: 38, near: 0.1, far: 600, position: [1.6, 1.75, 12.5] }}
        onCreated={({ gl }) => { gl.outputColorSpace = THREE.SRGBColorSpace }}
        onPointerMissed={() => useStage.getState().select(null)}
      >
        {/* step quality down only on sustained low frame rates (not while assets stream in) */}
        <PerformanceMonitor
          ms={400} iterations={12} threshold={0.8} flipflops={2}
          bounds={(refresh) => (refresh > 90 ? [30, 80] : [22, 50])}
          onDecline={() => { if (auto && quality !== 'low' && !useProgressActive()) setQuality(DOWN[quality]) }}
        />
        <AdaptiveDpr pixelated={false} />
        <Suspense fallback={null}>
          {(scene === 'entrance' || scene === 'opening') && <EntranceScene />}
          {(scene === 'building' || scene === 'diving') && <BuildingScene />}
          {scene === 'floor' && <FloorScene />}
          <Preload all />
        </Suspense>
        <Effects />
      </Canvas>
      </SceneBoundary>
    </div>
  )
}
