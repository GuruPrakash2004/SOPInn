import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** What the single persistent 3D canvas is showing. */
export type Scene = 'entrance' | 'opening' | 'building' | 'diving' | 'floor' | 'hidden'
export type Quality = 'cinematic' | 'balanced' | 'low'
export type Theme = 'light' | 'dark'
/** How Create Order shows the tables. Only '3d' and '2d' use the canvas. */
export type View = '3d' | '2d' | 'list' | 'touch'
export type OrderMode = 'dine' | 'away'
export const isFloorView = (v: View) => v === '3d' || v === '2d'

interface Stage {
  scene: Scene
  floorId: number | null
  diveFloorId: number | null
  quality: Quality
  autoQuality: boolean
  theme: Theme
  view: View
  mode: OrderMode
  selected: number | null
  flash: number            // bumps to trigger the warm light-flash overlay
  setScene: (s: Scene) => void
  setFloor: (id: number | null) => void
  dive: (id: number) => void
  setQuality: (q: Quality, auto?: boolean) => void
  setTheme: (t: Theme) => void
  setView: (v: View) => void
  setMode: (m: OrderMode) => void
  select: (id: number | null) => void
  doFlash: () => void
}

export const useStage = create<Stage>()(
  persist(
    (set) => ({
      scene: 'entrance',
      floorId: null,
      diveFloorId: null,
      quality: 'cinematic',
      autoQuality: true,
      theme: 'light',
      view: '3d',
      mode: 'dine',
      selected: null,
      flash: 0,
      setScene: (scene) => set({ scene }),
      setFloor: (floorId) => set({ floorId, selected: null }),
      dive: (id) => set({ diveFloorId: id, scene: 'diving' }),
      setQuality: (quality, auto) => set((s) => ({ quality, autoQuality: auto ?? s.autoQuality })),
      setView: (view) => set({ view }),
      setMode: (mode) => set({ mode }),
      setTheme: (theme) => set({ theme }),
      select: (selected) => set({ selected }),
      doFlash: () => set((s) => ({ flash: s.flash + 1 })),
    }),
    { name: 'posinn-stage', partialize: (s) => ({ quality: s.quality, autoQuality: s.autoQuality, floorId: s.floorId, view: s.view, theme: s.theme }) },
  ),
)
