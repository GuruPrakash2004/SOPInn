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
      // user-master has no legacy menu id of its own: a screen that can grant rights must not be
      // grantable through the rights it manages, so it's admin-only rather than MstUserRights-gated.
      // quick-bill (Cashier) is admin-only by explicit request, regardless of MstUserRights.
      can: (m) => (m === 'user-master' || m === 'quick-bill' ? !!get().user?.rights.admin : !!get().user?.rights.modules.includes(m)),
      allowed: (a) => !!get().user?.rights.actions[a],
    }),
    { name: 'posinn-session', partialize: (s) => ({ token: s.token, user: s.user, outlet: s.outlet }) },
  ),
)
