/** Floors, tables and waiters shared by the 3D scenes and the module screens; kept fresh over /ws. */
import { useEffect } from 'react'
import { create } from 'zustand'
import { api, type Floor, type TableLive, type Waiter } from '../api'
import { useLive } from '../ws'
import { useSession } from './session'

interface Live {
  floors: Floor[]
  tables: TableLive[]
  waiters: Waiter[]
  loaded: boolean
  error: string | null
  lastKot: { tableId: number; at: number } | null
  refresh: () => Promise<void>
  noteKot: (tableId: number) => void
}

/** Reuse the previous objects for rows that did not change (and the array if none did). */
function keep<T extends { id: number }>(prev: T[], next: T[]): T[] {
  const old = new Map(prev.map((x) => [x.id, x]))
  const out = next.map((n) => { const o = old.get(n.id); return o && JSON.stringify(o) === JSON.stringify(n) ? o : n })
  return out.length === prev.length && out.every((x, i) => x === prev[i]) ? prev : out
}

let inflight: Promise<void> | null = null
let again = false

export const useLiveStore = create<Live>((set, get) => ({
  floors: [],
  tables: [],
  waiters: [],
  loaded: false,
  error: null,
  lastKot: null,
  refresh: async () => {
    if (!useSession.getState().token) return
    if (inflight) { again = true; return inflight }
    inflight = (async () => {
      try {
        const [floors, tables, waiters] = await Promise.all([
          api.floors(), api.tables(), get().waiters.length ? Promise.resolve(get().waiters) : api.waiters(),
        ])
        set({ floors: keep(get().floors, floors), tables: keep(get().tables, tables), waiters, loaded: true, error: null })
      } catch (e: any) {
        set({ error: e.message })
      } finally {
        inflight = null
        if (again) { again = false; void get().refresh() }
      }
    })()
    return inflight
  },
  noteKot: (tableId) => set({ lastKot: { tableId, at: Date.now() } }),
}))

let timer: number | undefined
const soon = () => {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void useLiveStore.getState().refresh(), 250)
}

/** Mount once in any screen that shows tables: loads data and keeps it live. */
export function useLiveTables() {
  const s = useLiveStore()
  useEffect(() => { if (!s.loaded) void s.refresh() }, [s.loaded])
  useLive(['tables.changed', 'kot.new', 'kot.changed', 'kds.changed', 'bill.changed'], (e, d) => {
    if (e === 'kot.new' && d?.tableId) useLiveStore.getState().noteKot(d.tableId)
    soon()
  })
  return s
}
