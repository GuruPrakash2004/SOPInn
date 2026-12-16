import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import { ChevronRight, LogOut } from 'lucide-react'
import { useLiveTables } from '../store/live'
import { useSession } from '../store/session'
import { useStage } from '../store/stage'
import { MODULES } from '../modules/registry'
import { QualityPicker, ThemeToggle } from './AppShell'
import { Logo } from '../ui/Logo'
import { SoftventCard } from '../ui/SoftventCard'
import { disconnectLive } from '../ws'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function WelcomePage() {
  const nav = useNavigate()
  const { floors } = useLiveTables()
  const user = useSession((s) => s.user)
  const outlet = useSession((s) => s.outlet)
  const scene = useStage((s) => s.scene)
  const can = useSession((s) => s.can)

  useEffect(() => {
    const s = useStage.getState()
    if (s.scene !== 'diving' && s.scene !== 'building') s.setScene('building')
  }, [])
  useEffect(() => { if (scene === 'floor') nav('/app/order', { replace: true }) }, [scene, nav])

  const diving = scene === 'diving'
  const sorted = [...floors].sort((a, b) => b.level - a.level)
  return (
    <div className="pointer-events-none relative z-10 flex h-full flex-col">
      <header className="pointer-events-auto flex items-center justify-between px-6 py-5 md:px-10">
        <div className="glass rounded-2xl px-3 py-1.5"><Logo className="h-14" /></div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <QualityPicker />
          <button className="chip" onClick={() => { disconnectLive(); useSession.getState().logout(); useStage.getState().setScene('entrance'); nav('/login') }}><LogOut size={14} /> Sign out</button>
        </div>
      </header>

      <motion.div
        className="flex items-start justify-between gap-4 px-6 md:px-10"
        initial={{ opacity: 0, y: 16 }} animate={{ opacity: diving ? 0 : 1, y: 0 }} transition={{ delay: diving ? 0 : 1.4, duration: 0.8 }}
      >
        <div className="glass inline-block max-w-xl rounded-3xl px-6 py-4">
          <div className="label !text-brass">{greeting()}, {user?.name}</div>
          <h1 className="mt-1 font-display text-[40px] leading-[1.05] text-cream">{outlet}</h1>
          <p className="mt-2 text-sand">Choose a floor to step inside.</p>
        </div>
        <SoftventCard compact className="pointer-events-auto hidden w-[220px] shrink-0 md:block" />
      </motion.div>

      <div className="min-h-0 flex-1" />

      <motion.div
        className="pointer-events-auto mx-4 mb-5 flex flex-col gap-3 md:mx-10 md:mb-8 md:flex-row md:items-end md:justify-between"
        initial={{ opacity: 0, y: 30 }} animate={{ opacity: diving ? 0 : 1, y: diving ? 30 : 0 }} transition={{ delay: diving ? 0 : 1.8, duration: 0.7 }}
      >
        <div className="glass flex flex-col gap-1 rounded-3xl p-2 md:w-[380px]">
          {sorted.map((f) => {
            const busy = (f.counts.cooking ?? 0) + (f.counts.seated ?? 0) + (f.counts.ready ?? 0) + (f.counts.dining ?? 0)
            return (
              <button key={f.id} onClick={() => useStage.getState().dive(f.id)} disabled={diving}
                className="group flex items-center gap-4 rounded-2xl px-4 py-3 text-left transition hover:bg-walnut">
                <span className="grid h-11 w-11 place-items-center rounded-xl border border-brass/30 font-display text-lg text-brass">{f.level === 0 ? 'G' : f.level}</span>
                <span className="flex-1">
                  <span className="block font-semibold text-cream">{f.name}</span>
                  <span className="text-xs text-sand"><b className="text-free">{f.counts.free ?? 0}</b> free · <b className="text-cooking">{busy}</b> busy · <b className="text-bill">{f.counts.bill ?? 0}</b> bill due</span>
                </span>
                <ChevronRight size={18} className="text-mute transition group-hover:translate-x-0.5 group-hover:text-brass" />
              </button>
            )
          })}
          {!floors.length && <div className="px-4 py-6 text-sm text-sand">Loading floors…</div>}
        </div>
        <div className="glass flex flex-wrap gap-1.5 rounded-3xl p-2">
          <span className="label px-2 py-2">Go straight to</span>
          {MODULES.filter((m) => m.key !== 'smart-tables' && can(m.key)).map((m) => (
            <Link key={m.path} to={`/app/${m.path}`} className="chip !py-2"><m.icon size={14} />{m.name}</Link>
          ))}
        </div>
      </motion.div>
    </div>
  )
}
