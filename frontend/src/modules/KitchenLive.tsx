/** Kitchen Live: tickets per KOT and station, New -> Cooking -> Ready with one tap, overdue flagged. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useNavigate } from 'react-router-dom'
import { Bell, Flame, Maximize2, Receipt, Timer, Undo2 } from 'lucide-react'
import { api, type KdsStatus, type Station, type Ticket } from '../api'
import { useSession } from '../store/session'
import { useLive } from '../ws'
import { Empty, Kpi, Spinner, toast } from '../ui/kit'

const COLS: { key: KdsStatus; title: string; color: string; action: string; next: KdsStatus }[] = [
  { key: 'N', title: 'New', color: '#9b7bd8', action: 'Start cooking', next: 'C' },
  { key: 'C', title: 'Cooking', color: '#e5a823', action: 'Mark ready', next: 'R' },
  { key: 'R', title: 'Ready', color: '#3b82f6', action: 'Served / handed over', next: 'S' },
]

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

function mmss(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function TicketCard({ t, now, onMove }: { t: Ticket; now: number; onMove: (t: Ticket, s: KdsStatus) => void }) {
  const nav = useNavigate()
  const canBill = useSession((s) => s.can('quick-bill'))
  const col = COLS.find((c) => c.key === t.status)!
  const age = now - new Date(t.createdAt).getTime()
  const overdue = t.status !== 'R' && age > t.overdueMin * 60000
  const [busy, setBusy] = useState(false)
  const move = async (s: KdsStatus) => { setBusy(true); try { await onMove(t, s) } finally { setBusy(false) } }
  return (
    <motion.div layout initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }}
      className={`overflow-hidden rounded-2xl border bg-bark ${overdue ? 'border-bill shadow-[0_0_0_1px_#e0524a,0_0_28px_-6px_#e0524a]' : 'border-line-soft'}`}>
      <div className="flex items-center gap-2 px-3.5 py-2.5" style={{ background: `linear-gradient(90deg, ${col.color}40, transparent)` }}>
        <span className="font-display text-lg text-cream">{t.parcel ? (t.token ? `Token ${t.token.no}` : 'Parcel') : `T${t.table}`}</span>
        <span className="text-xs text-sand">KOT {t.printKotNo}</span>
        <span className={`num ml-auto flex items-center gap-1 rounded-md px-2 py-0.5 text-sm font-bold ${overdue ? 'animate-pulse bg-bill text-white' : 'bg-walnut text-cream'}`}>
          <Timer size={13} />{mmss(age)}
        </span>
      </div>
      <div className="flex items-center gap-2 px-3.5 pt-2 text-[11px] text-mute">
        <span className="rounded bg-walnut px-1.5 py-0.5 font-semibold uppercase tracking-wider text-sand">{t.station}</span>
        <span>{t.waiter}</span>
        {t.token && <span className={t.token.paid ? 'text-free' : 'text-bill'}>{t.token.name || 'Guest'} · {t.token.paid ? 'paid' : 'unpaid'}</span>}
      </div>
      <ul className="space-y-1 px-3.5 py-2.5">
        {t.items.map((i) => (
          <li key={i.itemId} className="text-[15px] leading-snug">
            <span className="num mr-2 inline-grid h-6 min-w-6 place-items-center rounded-md bg-ember px-1 text-sm font-bold text-onaccent">{i.qty}</span>
            <span className="text-cream">{i.name}</span>
            {i.note && <div className="ml-8 text-[13px] font-medium italic text-brass">{i.note}</div>}
          </li>
        ))}
      </ul>
      <div className="flex gap-1.5 px-3 pb-3">
        {t.status !== 'N' && (
          <button className="btn-ghost !px-2.5" title="Move back" aria-label="Move back" disabled={busy} onClick={() => move(t.status === 'R' ? 'C' : 'N')}><Undo2 size={15} /></button>
        )}
        <button className="btn flex-1 !py-3 text-[15px] text-onaccent" style={{ background: col.color }} disabled={busy} onClick={() => move(col.next)}>
          {busy ? <Spinner /> : col.action}
        </button>
        {t.status === 'R' && canBill && (
          <button className="btn-ghost !px-2.5" title="Bill this order" onClick={() => nav(t.parcel ? '/app/cashier' : `/app/cashier?table=${t.tableId}`)}><Receipt size={15} /> Bill</button>
        )}
      </div>
    </motion.div>
  )
}

export default function KitchenLive() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null)
  const [stations, setStations] = useState<Station[]>([])
  const [station, setStation] = useState<number | 'all'>('all')
  const [done, setDone] = useState(0)
  const now = useNow()

  const load = useCallback(async () => {
    try { setTickets(await api.tickets()) } catch (e) { toast.err(e) }
  }, [])
  useEffect(() => { void load(); api.stations().then(setStations).catch(() => {}) }, [load])
  useLive(['kot.new', 'kot.changed', 'kds.changed', 'bill.changed'], (e) => {
    if (e === 'kot.new') { try { new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=').play().catch(() => {}) } catch { /* no audio */ } }
    void load()
  })

  // newest ticket first; overdue ones keep their red highlight further down
  const list = useMemo(() => (tickets ?? []).filter((t) => station === 'all' || t.kcatId === station)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.kotId - a.kotId), [tickets, station])
  const overdue = list.filter((t) => t.status !== 'R' && now - new Date(t.createdAt).getTime() > t.overdueMin * 60000).length
  const avg = useMemo(() => {
    const started = list.filter((t) => t.status !== 'N')
    if (!started.length) return '—'
    return mmss(started.reduce((a, t) => a + (now - new Date(t.createdAt).getTime()), 0) / started.length)
  }, [list, now])

  async function move(t: Ticket, s: KdsStatus) {
    setTickets((ts) => ts && (s === 'S' ? ts.filter((x) => !(x.kotId === t.kotId && x.kcatId === t.kcatId)) : ts.map((x) => (x.kotId === t.kotId && x.kcatId === t.kcatId ? { ...x, status: s } : x))))
    try {
      await api.setTicket(t.kotId, t.kcatId, s)
      if (s === 'S') setDone((d) => d + 1)
    } catch (e) { toast.err(e); void load() }
  }

  return (
    <div className="flex h-full flex-col bg-ink p-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="font-display text-[30px] leading-tight text-cream">Kitchen Live</h1>
          <div className="text-sm text-sand">Every KOT from tables, takeaway and the legacy POS, live.</div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button onClick={() => setStation('all')} className={`chip ${station === 'all' ? 'chip-on' : ''}`}><Flame size={13} />All stations</button>
          {stations.map((s) => <button key={s.id} onClick={() => setStation(s.id)} className={`chip ${station === s.id ? 'chip-on' : ''}`}>{s.name}</button>)}
        </div>
        <button className="btn-ghost" onClick={() => document.documentElement.requestFullscreen?.()} title="Full screen for the kitchen display"><Maximize2 size={16} /></button>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Active tickets" value={list.length} accent="#9b7bd8" />
        <Kpi label="Avg wait (in progress)" value={avg} accent="#e5a823" />
        <Kpi label="Overdue" value={overdue} sub={tickets?.[0] ? `over ${tickets[0].overdueMin} min` : undefined} accent="#e0524a" />
        <Kpi label="Bumped this session" value={done} accent="#2bb3a8" />
      </div>
      {!tickets ? <div className="grid flex-1 place-items-center"><Spinner /></div> : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
          {COLS.map((c) => {
            const col = list.filter((t) => t.status === c.key)
            return (
              <section key={c.key} className="flex min-h-0 flex-col rounded-3xl border border-line-soft bg-coal/60">
                <div className="flex items-center gap-2 px-4 py-3">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.color, boxShadow: `0 0 12px ${c.color}` }} />
                  <span className="font-semibold text-cream">{c.title}</span>
                  <span className="num ml-auto rounded-full bg-walnut px-2.5 py-0.5 text-sm text-sand">{col.length}</span>
                </div>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3">
                  <AnimatePresence initial={false}>
                    {col.map((t) => <TicketCard key={`${t.kotId}-${t.kcatId}`} t={t} now={now} onMove={move} />)}
                  </AnimatePresence>
                  {!col.length && <Empty icon={c.key === 'R' ? <Bell size={26} /> : <Flame size={26} />} title={c.key === 'N' ? 'No new tickets' : c.key === 'C' ? 'Nothing on the stove' : 'Nothing waiting at the pass'} />}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
