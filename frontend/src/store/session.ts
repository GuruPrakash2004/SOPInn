import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { User } from '../api'

interface Session {
  token: string | null
  user: User | null
  outlet: string
  set: (token: string, user: User, outlet: string) => void
  logout: () => void
  can: (module: string) => boolean
  allowed: (action: string) => boolean
}

export const useSession = create<Session>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      outlet: 'PosInn',
      set: (token, user, outlet) => set({ token, user, outlet }),
      logout: () => set({ token: null, user: null }),
      can: (m) => !!get().user?.rights.modules.includes(m),
      allowed: (a) => !!get().user?.rights.actions[a],
    }),
    { name: 'posinn-session', partialize: (s) => ({ token: s.token, user: s.user, outlet: s.outlet }) },
  ),
)
