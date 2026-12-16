import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import { Building, Gauge, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Printer, RefreshCw, Settings, Sun } from 'lucide-react'
import { api } from '../api'
import { useSession } from '../store/session'
import { isFloorView, useStage, type Quality } from '../store/stage'
import { useLiveTables } from '../store/live'
import { MODULES } from '../modules/registry'
import { clearMenuCache } from '../ui/OrderComposer'
import { Logo } from '../ui/Logo'
import { SoftventCard } from '../ui/SoftventCard'
import { toast } from '../ui/kit'
import { useOnline } from '../ws'
import { disconnectLive } from '../ws'

function RefreshDesigner() {
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try {
      await api.refreshDesigner()
      clearMenuCache()
      toast.ok('Refreshed from the doc designer')
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  return (
    <button className="chip !py-1.5" onClick={run} disabled={busy} title="Pull in doc designer changes (fields, masters) without reloading the page" aria-label="Refresh from doc designer">
      <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
    </button>
  )
}

export function QualityPicker() {
  const quality = useStage((s) => s.quality)
  const set = useStage((s) => s.setQuality)
  return (
    <label className="chip cursor-pointer !py-1.5" title="3D quality (drops automatically on slow devices)">
      <Gauge size={14} />
      <select className="cursor-pointer bg-transparent text-xs text-cream outline-none" value={quality} onChange={(e) => set(e.target.value as Quality, false)}>
        <option className="bg-coal" value="cinematic">Cinematic</option>
        <option className="bg-coal" value="balanced">Balanced</option>
        <option className="bg-coal" value="low">Low</option>
      </select>
    </label>
  )
}

export function ThemeToggle() {
  const theme = useStage((s) => s.theme)
  const setTheme = useStage((s) => s.setTheme)
  const light = theme === 'light'
  return (
    <button className="chip !py-1.5" onClick={() => setTheme(light ? 'dark' : 'light')} title={light ? 'Switch to dark mode' : 'Switch to light mode'} aria-label="Toggle light or dark mode">
      {light ? <Moon size={14} /> : <Sun size={14} />}{light ? 'Dark' : 'Light'}
    </button>
  )
}

async function downloadPrintAgent() {
  const token = useSession.getState().token
  const res = await fetch(api.printAgentUrl(window.location.origin), { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!res.ok) return
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'PosInn-Print-Agent-Setup.cmd'
  a.click()
  URL.revokeObjectURL(url)
}

function SettingsMenu() {
  const [open, setOpen] = useState(false)
  const spanEnabled = useStage((s) => s.panelSpanEnabled)
  const setSpanEnabled = useStage((s) => s.setPanelSpanEnabled)
  return (
    <div className="relative">
      <button className="chip !py-1.5" onClick={() => setOpen((v) => !v)} title="Settings" aria-label="Settings">
        <Settings size={14} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-coal/40 backdrop-blur-[1px]" onClick={() => setOpen(false)} />
          <div className="panel absolute right-0 top-full z-50 mt-2 w-64 !bg-bark p-3 shadow-2xl ring-1 ring-black/20">
            <div className="label mb-2">Settings</div>
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className="mt-0.5" checked={spanEnabled} onChange={(e) => setSpanEnabled(e.target.checked)} />
              <span className="text-sm text-cream">
                Collapsible table-list panels
                <span className="mt-0.5 block text-xs text-mute">Adds a span toggle to the Tables and order panels in Table list view, to free up room for the menu grid.</span>
              </span>
            </label>
            <button
              className="chip mt-3 w-full justify-center !py-1.5"
              onClick={() => { setOpen(false); void downloadPrintAgent() }}
            >
              <Printer size={14} /> Download print agent for this PC
            </button>
            <div className="mt-1 text-xs text-mute">Lets bills print silently on this counter's own printer. Run the downloaded file once per PC.</div>
          </div>
        </>
      )}
    </div>
  )
}

function Clock() {
  const [now, setNow] = useState(new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t) }, [])
  return <span className="num text-sm text-sand">{now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
}

export default function AppShell() {
  const loc = useLocation()
  const nav = useNavigate()
  const user = useSession((s) => s.user)
  const outlet = useSession((s) => s.outlet)
  const can = useSession((s) => s.can)
  const online = useOnline()
  const [open, setOpen] = useState(() => window.innerWidth > 1100)
  const floorShown = useStage((s) => s.mode === 'dine' && isFloorView(s.view))
  const onOrder = loc.pathname.endsWith('/order')
  const onTables = onOrder && floorShown   // the 3D floor is behind the page
  // completed and bill-due tables waiting for the cashier
  const { tables } = useLiveTables()
  const toBill = tables.filter((t) => !t.isParcel && t.kots > 0 && ['ready', 'dining', 'bill'].includes(t.state)).length
  const current = MODULES.find((m) => loc.pathname.endsWith(`/${m.path}`))

  // every page except Create Order hides the 3D canvas (and stops rendering it)
  useEffect(() => {
    if (!onOrder) useStage.getState().setScene('hidden')
  }, [onOrder])

  const groups = ['Service', 'Back office', 'Setup'] as const
  const logout = () => { disconnectLive(); useSession.getState().logout(); useStage.getState().setScene('entrance'); nav('/login') }

  return (
    <div className={`relative z-10 flex h-full ${onTables ? 'pointer-events-none' : 'bg-ink'}`}>
      {!onTables && <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(224,169,92,0.08),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(240,122,42,0.05),transparent_50%)]" />}
      <motion.aside
        animate={{ width: open ? 236 : 72 }} transition={{ type: 'spring', damping: 30, stiffness: 300 }}
        className={`pointer-events-auto z-20 flex shrink-0 flex-col border-r border-line-soft ${onTables ? 'glass !rounded-none !border-y-0 !border-l-0' : 'bg-coal'}`}
      >
        <div className="flex flex-col items-center gap-1 px-3 py-3">
          <Logo className={open ? 'h-24 [@media(max-height:760px)]:h-14' : 'h-11'} />
          {open && <div className="w-full truncate text-center text-[11px] text-mute">{outlet}</div>}
        </div>
        <nav className="flex-1 overflow-y-auto px-2.5 pb-3">
          {groups.map((g) => {
            const items = MODULES.filter((m) => m.group === g && can(m.key))
            if (!items.length) return null
            return (
              <div key={g} className="mt-3">
                {open && <div className="label px-3 pb-1.5 !text-[10px]">{g}</div>}
                {items.map((m) => (
                  <NavLink key={m.path} to={`/app/${m.path}`} title={`${m.name} (${m.was})`}
                    className={({ isActive }) => `group relative mb-0.5 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-brass/15 text-cream' : 'text-sand hover:bg-walnut hover:text-cream'}`}>
                    {({ isActive }) => (
                      <>
                        {isActive && <motion.span layoutId="nav-active" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-brass" />}
                        <span className="relative shrink-0">
                          <m.icon size={18} className={isActive ? 'text-brass' : ''} />
                          {!open && m.path === 'cashier' && toBill > 0 && <span className="absolute -right-1.5 -top-1.5 h-2.5 w-2.5 rounded-full bg-bill" />}
                        </span>
                        {open && <span className="truncate">{m.name}</span>}
                        {open && m.path === 'cashier' && toBill > 0 && <span className="num ml-auto shrink-0 rounded-full bg-bill px-1.5 text-[11px] font-bold text-white">{toBill}</span>}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            )
          })}
        </nav>
        <div className="border-t border-line-soft p-2.5">
          {open && <SoftventCard compact className="mb-2" />}
          <div className={open ? 'flex' : ''}>
          <button onClick={() => { useStage.getState().setScene('building'); nav('/welcome') }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-sand hover:bg-walnut hover:text-cream" title="Back to the building">
            <Building size={18} />{open && 'Building view'}
          </button>
          <button onClick={() => setOpen((o) => !o)} title={open ? 'Collapse' : 'Expand'} className={`${open ? '' : 'w-full'} flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-sand hover:bg-walnut hover:text-cream`} aria-label="Toggle sidebar">
            {open ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </button>
          </div>
        </div>
      </motion.aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`pointer-events-auto flex items-center gap-3 px-5 py-3 ${onTables ? '' : 'border-b border-line-soft bg-coal/60 backdrop-blur'}`}>
          <div className="min-w-0 flex-1">
            {!onTables && current && <div className="truncate text-sm text-sand"><span className="text-cream">{current.name}</span> <span className="text-mute">· {current.was}</span></div>}
          </div>
          <span className={`chip !py-1 ${online ? '!text-free' : '!text-bill'}`} title={online ? 'Live updates connected' : 'Reconnecting…'}>
            <span className={`h-2 w-2 rounded-full ${online ? 'bg-free animate-pulse' : 'bg-bill'}`} />{online ? 'Live' : 'Offline'}
          </span>
          <RefreshDesigner />
          <Clock />
          <ThemeToggle />
          <QualityPicker />
          <SettingsMenu />
          <div className="flex items-center gap-2 rounded-full border border-line bg-walnut/70 py-1 pl-1 pr-3">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-brass to-ember text-xs font-bold text-onaccent">{(user?.name ?? '?').slice(0, 2).toUpperCase()}</span>
            <span className="hidden text-sm text-cream sm:block">{user?.name}</span>
          </div>
          <button className="rounded-lg p-2 text-sand hover:bg-walnut hover:text-cream" onClick={logout} title="Sign out" aria-label="Sign out"><LogOut size={18} /></button>
        </header>
        <main className={`min-h-0 flex-1 ${onTables ? '' : 'overflow-y-auto'}`}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
