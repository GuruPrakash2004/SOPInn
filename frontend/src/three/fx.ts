/** Mutable values that GSAP timelines animate and the render loop reads (no React re-renders). */
export const fx = {
  bloom: 0.9,          // bloom intensity
  focus: 12,           // depth-of-field focus distance (entrance)
  bokeh: 2.2,          // depth-of-field bokeh scale
  interior: 0.2,       // entrance interior light multiplier (doors opening floods light out)
  vignette: 0.55,
}

export const QUALITY = {
  cinematic: { dpr: [1, 2] as [number, number], shadow: 2048, ao: true, aoHalf: false, reflect: 1024, bloom: true, dof: true, grain: true, lights: true },
  balanced: { dpr: [1, 1.5] as [number, number], shadow: 1024, ao: true, aoHalf: true, reflect: 512, bloom: true, dof: false, grain: false, lights: true },
  low: { dpr: [1, 1] as [number, number], shadow: 512, ao: false, aoHalf: true, reflect: 0, bloom: true, dof: false, grain: false, lights: false },
}
