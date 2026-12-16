/** Kitchen Live: tickets per KOT and station, New -> Cooking -> Ready with one tap, overdue flagged. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useNavigate } from 'react-router-dom'
import { Bell, Check, Flame, Maximize2, Receipt, Search, Timer, Undo2 } from 'lucide-react'
import { api, type KdsStatus, type Station, type Ticket } from '../api'
import { useSession } from '../store/session'
import { useLive } from '../ws'
import { Empty, Modal, Spinner, toast } from '../ui/kit'

const COLS: { key: KdsStatus; title: string; color: string; action: string; next: KdsStatus }[] = [
  { key: 'N', title: 'New', color: '#9b7bd8', action: 'Start cooking', next: 'C' },
  { key: 'C', title: 'Cooking', color: '#e5a823', action: 'Mark ready', next: 'R' },
  { key: 'R', title: 'Ready', color: '#3b82f6', action: 'Served', next: 'S' },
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

/** One compact figure in the stat strip; click to toggle it as a filter. */
function StatPill({ label, value, accent, active, onClick }: { label: string; value: React.ReactNode; accent: string; active?: boolean; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 transition ${active ? 'border-brass bg-brass/10' : 'border-line-soft bg-bark hover:border-line'} ${onClick ? '' : 'cursor-default'}`}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: accent }} />
      <span className="num text-sm font-bold leading-none text-cream">{value}</span>
      <span className="whitespace-nowrap text-[11px] leading-none text-mute">{label}</span>
    </Tag>
  )
}

const ITEM_TARGET: Partial<Record<KdsStatus, { label: string; next: KdsStatus }>> = {
  C: { label: 'Ready', next: 'R' },
  R: { label: 'Serve', next: 'S' },
}

/** One item row within the ticket popup: a per-item Ready/Serve action, once the ticket itself
 * has started cooking — items can race ahead of the ticket's own (weakest-link) lane this way. */
function ItemRow({ item, onMove }: { item: Ticket['items'][number]; onMove: (status: KdsStatus) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const target = ITEM_TARGET[item.status]
  const move = async (s: KdsStatus) => { setBusy(true); try { await onMove(s) } finally { setBusy(false) } }
  const done = item.status === 'R' || item.status === 'S'
  return (
    <li className="flex items-center gap-2 text-sm leading-snug">
      {done ? (
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${item.status === 'S' ? 'bg-[#2bb3a8]/20 text-[#2bb3a8]' : 'bg-[#3b82f6]/20 text-[#3b82f6]'}`}>
          <Check size={13} />
        </span>
      ) : (
        <span className="num inline-grid h-6 w-6 shrink-0 place-items-center rounded-md bg-ember px-1 text-xs font-bold text-onaccent">{item.qty}</span>
      )}
      <div className="min-w-0 flex-1">
        <span className="text-cream">{item.name}</span>
        {item.note && <div className="text-xs font-medium italic text-brass">{item.note}</div>}
      </div>
      {item.status === 'S' && <span className="shrink-0 text-xs font-semibold text-[#2bb3a8]">Served</span>}
      {item.status === 'R' && <span className="shrink-0 text-xs font-semibold text-[#3b82f6]">Ready</span>}
      {target && (
        <button className="btn-ghost shrink-0 !py-1 !px-2.5 text-xs" disabled={busy} onClick={() => move(target.next)}>
          {busy ? <Spinner /> : target.label}
        </button>
      )}
    </li>
  )
}

/** What the KOT box opens: the full order, same content for every lane. Once the ticket has left
 * New, each item gets its own Ready/Serve action so the kitchen can send out what's done first. */
function TicketDetail({ t, now, col, onMove, onItemMove }: {
  t: Ticket; now: number; col: (typeof COLS)[number]; onMove: (s: KdsStatus) => void
  onItemMove: (itemId: number, status: KdsStatus) => Promise<void>
}) {
  const age = now - new Date(t.createdAt).getTime()
  const overdue = t.status !== 'R' && age > t.overdueMin * 60000
  const partial = t.items.some((i) => i.status === col.next)
  const label = partial ? ({ C: 'Mark remaining ready', R: 'Serve remaining' } as Partial<Record<KdsStatus, string>>)[col.key] ?? col.action : col.action
  return (
    <div className="p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="rounded bg-walnut px-2 py-1 text-xs font-semibold uppercase tracking-wider text-sand">{t.station}</span>
        <span className={`num flex items-center gap-1 rounded-md px-2 py-1 text-xs font-bold ${overdue ? 'bg-bill text-white' : 'bg-walnut text-cream'}`}>
          <Timer size={12} />{mmss(age)}{overdue ? ' overdue' : ''}
        </span>
        <span className="rounded-full px-2 py-1 text-xs font-bold text-onaccent" style={{ background: col.color }}>{col.title}</span>
        {t.token && <span className={`ml-auto text-xs font-semibold ${t.token.paid ? 'text-free' : 'text-bill'}`}>{t.token.name || 'Guest'} · {t.token.paid ? 'paid' : 'unpaid'}</span>}
      </div>
      <div className="mb-3 text-sm text-sand">Waiter <span className="text-cream">{t.waiter}</span></div>
      <ul className="space-y-2 rounded-xl border border-line-soft bg-ink p-3">
        {t.items.map((i) => t.status === 'N'
          ? (
            <li key={i.itemId} className="text-sm leading-snug">
              <span className="num mr-2 inline-grid h-6 min-w-6 place-items-center rounded-md bg-ember px-1 text-xs font-bold text-onaccent">{i.qty}</span>
              <span className="text-cream">{i.name}</span>
              {i.note && <div className="ml-8 text-xs font-medium italic text-brass">{i.note}</div>}
            </li>
          )
          : <ItemRow key={i.itemId} item={i} onMove={(s) => onItemMove(i.itemId, s)} />)}
      </ul>
      <button className="btn mt-4 w-full !py-3 text-sm text-onaccent" style={{ background: col.color }} onClick={() => onMove(col.next)}>{label}</button>
    </div>
  )
}

function TicketCard({ t, now, onMove, onItemMove }: {
  t: Ticket; now: number; onMove: (t: Ticket, s: KdsStatus) => void
  onItemMove: (t: Ticket, itemId: number, status: KdsStatus) => Promise<void>
}) {
  const nav = useNavigate()
  const canBill = useSession((s) => s.can('quick-bill'))
  const col = COLS.find((c) => c.key === t.status)!
  const age = now - new Date(t.createdAt).getTime()
  const overdue = t.status !== 'R' && age > t.overdueMin * 60000
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const move = async (s: KdsStatus) => { setBusy(true); try { await onMove(t, s) } finally { setBusy(false) } }
  const label = t.parcel ? (t.token ? `Token ${t.token.no}` : 'Parcel') : `T${t.table}`
  const readyCount = t.items.filter((i) => i.status === 'R' || i.status === 'S').length
  return (
    <>
      <motion.div layout initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }}
        role="button" tabIndex={0} onClick={() => setOpen(true)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setOpen(true) }}
        className={`flex w-[200px] shrink-0 cursor-pointer flex-col overflow-hidden rounded-2xl border bg-bark text-left transition hover:border-line ${overdue ? 'border-bill shadow-[0_0_0_1px_#e0524a,0_0_24px_-8px_#e0524a]' : 'border-line-soft'}`}>
        <div className="flex items-center gap-2 px-3 py-2" style={{ background: `linear-gradient(90deg, ${col.color}40, transparent)` }}>
          <span className="font-display text-base text-cream">{label}</span>
          <span className={`num ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold ${overdue ? 'animate-pulse bg-bill text-white' : 'bg-walnut text-cream'}`}>
            <Timer size={11} />{mmss(age)}
          </span>
        </div>
        <div className="px-3 pb-1.5 text-[11px] text-sand">KOT {t.printKotNo}</div>
        <div className="flex items-center gap-1.5 px-3 pb-2 text-[10px] text-mute">
          <span className="truncate rounded bg-walnut px-1.5 py-0.5 font-semibold uppercase tracking-wider text-sand">{t.station}</span>
          <span className="num ml-auto shrink-0 rounded-full bg-ember/20 px-1.5 py-0.5 font-bold text-ember">{t.items.reduce((a, i) => a + i.qty, 0)} items</span>
          {readyCount > 0 && readyCount < t.items.length && (
            <span className="num shrink-0 rounded-full bg-[#3b82f6]/20 px-1.5 py-0.5 font-bold text-[#3b82f6]">{readyCount}/{t.items.length} ready</span>
          )}
        </div>
        <div className="mt-auto flex gap-1.5 px-2.5 pb-2.5" onClick={(e) => e.stopPropagation()}>
          {t.status !== 'N' && (
            <button className="btn-ghost shrink-0 !px-2.5" title="Move back" aria-label="Move back" disabled={busy} onClick={() => move(t.status === 'R' ? 'C' : 'N')}><Undo2 size={14} /></button>
          )}
          <button className="btn min-w-0 flex-1 truncate whitespace-nowrap !py-2.5 text-sm text-onaccent" style={{ background: col.color }} disabled={busy} onClick={() => move(col.next)}>
            {busy ? <Spinner /> : col.action}
          </button>
          {t.status === 'R' && canBill && (
            <button className="btn-ghost shrink-0 !px-2.5" title="Bill this order" onClick={() => nav(t.parcel ? '/app/cashier' : `/app/cashier?table=${t.tableId}`)}><Receipt size={14} /></button>
          )}
        </div>
      </motion.div>
      <Modal open={open} onClose={() => setOpen(false)} title={`${label} · KOT ${t.printKotNo}`}>
        <TicketDetail t={t} now={now} col={col} onMove={(s) => { void move(s); setOpen(false) }} onItemMove={(itemId, s) => onItemMove(t, itemId, s)} />
      </Modal>
    </>
  )
}

/** One status lane: a label rail on the left, tickets scrolling horizontally on the right. */
function Lane({ col, tickets, now, onMove, onItemMove }: {
  col: (typeof COLS)[number]; tickets: Ticket[]; now: number; onMove: (t: Ticket, s: KdsStatus) => void
  onItemMove: (t: Ticket, itemId: number, status: KdsStatus) => Promise<void>
}) {
  return (
    <section className="flex min-h-[200px] gap-3 rounded-2xl border border-line-soft bg-coal/60 p-3">
      <div className="flex w-28 shrink-0 flex-col items-start gap-1 pt-1">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: col.color, boxShadow: `0 0 12px ${col.color}` }} />
        <span className="font-semibold text-cream">{col.title}</span>
        <span className="num rounded-full bg-walnut px-2 py-0.5 text-xs text-sand">{tickets.length}</span>
      </div>
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-1 pr-1">
        <AnimatePresence initial={false}>
          {tickets.map((t) => <TicketCard key={`${t.kotId}-${t.kcatId}`} t={t} now={now} onMove={onMove} onItemMove={onItemMove} />)}
        </AnimatePresence>
        {!tickets.length && (
          <div className="flex min-w-[260px] flex-1 items-center justify-center">
            <Empty icon={col.key === 'R' ? <Bell size={22} /> : <Flame size={22} />} title={col.key === 'N' ? 'No new tickets' : col.key === 'C' ? 'Nothing on the stove' : 'Nothing waiting at the pass'} />
          </div>
        )}
      </div>
    </section>
  )
}

export default function KitchenLive() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null)
  const [stations, setStations] = useState<Station[]>([])
  const [station, setStation] = useState<number | 'all'>('all')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [q, setQ] = useState('')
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

  const needle = q.trim().toLowerCase()
  const matches = (t: Ticket) => !needle
    || String(t.table ?? '').toLowerCase().includes(needle)
    || (t.table != null && `t${t.table}`.toLowerCase().includes(needle))
    || String(t.printKotNo).toLowerCase().includes(needle)
    || (t.token?.name ?? '').toLowerCase().includes(needle)
    || (t.token && `token ${t.token.no}`.toLowerCase().includes(needle))
    || (t.parcel && 'parcel'.includes(needle))
    || t.items.some((i) => i.name.toLowerCase().includes(needle))

  // newest ticket first; overdue ones keep their red highlight further down
  const list = useMemo(() => (tickets ?? [])
    .filter((t) => station === 'all' || t.kcatId === station)
    .filter((t) => !overdueOnly || (t.status !== 'R' && now - new Date(t.createdAt).getTime() > t.overdueMin * 60000))
    .filter(matches) // eslint-disable-line react-hooks/exhaustive-deps
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.kotId - a.kotId), [tickets, station, overdueOnly, needle, now])
  const overdue = list.filter((t) => t.status !== 'R' && now - new Date(t.createdAt).getTime() > t.overdueMin * 60000).length
  const avg = useMemo(() => {
    const started = list.filter((t) => t.status !== 'N')
    if (!started.length) return '—'
    return mmss(started.reduce((a, t) => a + (now - new Date(t.createdAt).getTime()), 0) / started.length)
  }, [list, now])

  async function move(t: Ticket, s: KdsStatus) {
    setTickets((ts) => ts && (s === 'S'
      ? ts.filter((x) => !(x.kotId === t.kotId && x.kcatId === t.kcatId))
      : ts.map((x) => (x.kotId === t.kotId && x.kcatId === t.kcatId ? { ...x, status: s, items: x.items.map((i) => ({ ...i, status: s })) } : x))))
    try {
      await api.setTicket(t.kotId, t.kcatId, s)
      if (s === 'S') setDone((d) => d + 1)
    } catch (e) { toast.err(e); void load() }
  }

  async function itemMove(t: Ticket, itemId: number, status: KdsStatus) {
    setTickets((ts) => ts && ts.map((x) => (x.kotId === t.kotId && x.kcatId === t.kcatId
      ? { ...x, items: x.items.map((i) => (i.itemId === itemId ? { ...i, status } : i)) } : x)))
    try {
      await api.setItemTicket(t.kotId, t.kcatId, itemId, status)
    } catch (e) { toast.err(e); void load() }
  }

  return (
    <div className="flex h-full flex-col bg-ink p-5">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="font-display text-[26px] leading-tight text-cream">Kitchen Live</h1>
          <div className="text-xs text-sand">Every KOT from tables, takeaway and the legacy POS, live.</div>
        </div>
        <div className="relative w-56">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-mute" />
          <input className="field !w-full !py-1.5 !pl-8 text-sm" placeholder="Search table, KOT, item…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn-ghost !p-2" onClick={() => document.documentElement.requestFullscreen?.()} title="Full screen for the kitchen display"><Maximize2 size={15} /></button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <button onClick={() => setStation('all')} className={`chip !py-1 ${station === 'all' ? 'chip-on' : ''}`}><Flame size={12} />All stations</button>
        {stations.map((s) => <button key={s.id} onClick={() => setStation(s.id)} className={`chip !py-1 ${station === s.id ? 'chip-on' : ''}`}>{s.name}</button>)}
        <span className="mx-1 h-4 w-px bg-line-soft" />
        <StatPill label="active" value={list.length} accent="#9b7bd8" />
        <StatPill label="avg wait" value={avg} accent="#e5a823" />
        <StatPill label="overdue (click to filter)" value={overdue} accent="#e0524a" active={overdueOnly} onClick={() => setOverdueOnly((v) => !v)} />
        <StatPill label="bumped this session" value={done} accent="#2bb3a8" />
      </div>

      {!tickets ? <div className="grid flex-1 place-items-center"><Spinner /></div> : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          {COLS.map((c) => <Lane key={c.key} col={c} tickets={list.filter((t) => t.status === c.key)} now={now} onMove={move} onItemMove={itemMove} />)}
        </div>
      )}
    </div>
  )
}
