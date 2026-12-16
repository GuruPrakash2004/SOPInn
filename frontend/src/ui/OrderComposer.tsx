/**
 * Menu grid + cart with per-line cooking instructions and modifiers.
 * Used by every Create Order view, Takeaway and the cashier's direct bill.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, ChevronRight, Clock, Minus, Pencil, Plus, Printer, Search, Send, StickyNote, Trash, User, Utensils, X } from 'lucide-react'
import { api, money, type DocSchema, type Menu, type MenuItem, type Station, type TableLive, type Waiter } from '../api'
import { compute } from '../docformula'
import { useStage } from '../store/stage'
import { useLive } from '../ws'
import { foodPhoto, groupTint } from './food'
import { Spinner, toast } from './kit'
import { SentItems, useTableOrder } from './TableOrder'

export interface Line { key: string; item: MenuItem; qty: number; note: string; modifiers: string[] }

let schemaCache: Promise<DocSchema> | null = null
let designerGen = 0
const bumpDesignerGen = () => ++designerGen
export const invoiceSchema = () => (schemaCache ??= api.docSchema(200))

/** Estimate the bill with the doc-designer Invoice (doc 200) formulas, exactly as the server does. */
export function useEstimate(lines: { amount: number; bcat: number }[], discPer = 0) {
  const [schema, setSchema] = useState<DocSchema | null>(null)
  const [gen, setGen] = useState(designerGen)
  useLive(['designer.changed'], () => { schemaCache = null; setGen(bumpDesignerGen()) })
  useEffect(() => { invoiceSchema().then(setSchema).catch(() => {}) }, [gen])
  return useMemo(() => {
    if (!schema) return null
    const det = lines.map((l) => ({ SVTPRODAMOUNT: l.amount, BCATID: l.bcat }))
    try { return compute(schema.fields, { DISCPER: discPer, CARDAMT: 0 }, det) } catch { return null }
  }, [schema, lines, discPer])
}

let menuCache: Record<number, Promise<Menu>> = {}
export function useMenu(tableId?: number | null) {
  const [menu, setMenu] = useState<Menu | null>(null)
  const [gen, setGen] = useState(designerGen)
  useLive(['designer.changed'], () => { clearMenuCache(); setGen(bumpDesignerGen()) })
  useEffect(() => {
    const k = tableId ?? 0
    menuCache[k] ??= api.menu(tableId ?? undefined)
    menuCache[k].then(setMenu).catch((e) => { delete menuCache[k]; toast.err(e) })
  }, [tableId, gen])
  return menu
}
export const clearMenuCache = () => { menuCache = {} }

type Period = 'M' | 'L' | 'D' | 'all'
const PERIODS: [Period, string][] = [['M', 'Morning'], ['L', 'Lunch'], ['D', 'Dinner'], ['all', 'All day']]
/** Morning before 11:30, lunch until 17:00, dinner after that. */
function periodNow(): Period {
  const d = new Date()
  const m = d.getHours() * 60 + d.getMinutes()
  return m < 690 ? 'M' : m < 1020 ? 'L' : 'D'
}

const DOTS = ['#16a34a', '#f59e0b', '#8b5cf6', '#2563eb', '#e11d48', '#0891b2']

function useStations() {
  const [s, setS] = useState<Station[]>([])
  useEffect(() => { api.stations().then(setS).catch(() => {}) }, []) // roles without Kitchen Live just see no routing hint
  return s
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000))
  const p = (n: number) => String(n).padStart(2, '0')
  return <span className="num inline-flex items-center gap-1.5 rounded-lg bg-brass/10 px-2.5 py-1 text-sm font-bold text-brass"><Clock size={14} />{p(Math.floor(s / 3600))}:{p(Math.floor(s / 60) % 60)}:{p(s % 60)}</span>
}

const VegMark = ({ veg }: { veg: boolean }) => (
  <span className={`grid h-5 w-5 place-items-center rounded-md border bg-bark ${veg ? 'border-free' : 'border-bill'}`} title={veg ? 'Veg' : 'Non-veg'}>
    <span className={`h-2 w-2 rounded-full ${veg ? 'bg-free' : 'bg-bill'}`} />
  </span>
)

function ItemCard({ it, group, qty, onAdd, onSub, big }: { it: MenuItem; group?: string; qty: number; onAdd: () => void; onSub: () => void; big?: boolean }) {
  const tint = groupTint(it.groupId)
  const photo = it.image ? undefined : foodPhoto(it.name)
  const src = it.image ?? photo?.url
  const [failed, setFailed] = useState(false)
  return (
    <div className={`group flex flex-col overflow-hidden rounded-2xl border bg-bark transition ${qty ? 'border-brass shadow-md' : 'border-line-soft hover:border-line hover:shadow-md'}`}>
      <button onClick={onAdd} className="relative grid aspect-[16/10] place-items-center overflow-hidden" style={{ background: `radial-gradient(circle at 50% 45%, ${tint}55, ${tint}18 75%)` }} aria-label={`Add ${it.name}`}>
        {src && !failed
          ? <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} title={photo && `Photo: ${photo.author}, ${photo.license}, Wikimedia Commons`} className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-105" />
          : <Utensils size={big ? 40 : 32} style={{ color: tint }} />}
        <span className="absolute left-2 top-2"><VegMark veg={it.veg} /></span>
        {it.hotKey && <span className="absolute right-2 top-2 rounded-md bg-bark/90 px-1.5 text-[11px] font-semibold text-sand">{it.hotKey}</span>}
      </button>
      <div className="flex flex-1 flex-col p-2.5">
        <div className={`line-clamp-2 font-semibold leading-snug text-cream ${big ? 'text-[15px]' : 'text-[13px]'}`}>{it.name}</div>
        {group && <div className="truncate text-[11px] text-mute">{group}</div>}
        <div className="mt-auto flex items-center justify-between gap-1 pt-2">
          <span className="num text-sm font-bold text-cream">{money(it.rate, 0)}</span>
          {qty ? (
            <span className="flex items-center rounded-full bg-cream p-0.5 text-onaccent">
              <button onClick={onSub} className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/15" aria-label="Less"><Minus size={14} /></button>
              <span className="num w-6 text-center text-sm font-bold">{qty}</span>
              <button onClick={onAdd} className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/15" aria-label="More"><Plus size={14} /></button>
            </span>
          ) : (
            <button onClick={onAdd} className="inline-flex h-8 items-center gap-1 rounded-full border border-brass/50 px-3 text-xs font-bold text-brass hover:bg-brass hover:text-onaccent"><Plus size={13} /> ADD</button>
          )}
        </div>
      </div>
    </div>
  )
}

export function OrderComposer({
  tableId, waiters, defaultWaiterId, onSend, sendLabel = 'Send to Kitchen', onBill, billLabel = 'Print Bill', big = false, compact = false, extra, header, tools, resetKey, table, showSent = false,
}: {
  tableId?: number | null
  waiters?: Waiter[]
  defaultWaiterId?: number | null
  /** return false to keep the cart (e.g. while a payment dialog is open) */
  onSend: (lines: Line[], meta: { waiterId: number | null; pax: number }) => Promise<void | boolean>
  sendLabel?: string
  /** second button: bill the order now (unsent dishes included) */
  onBill?: (lines: Line[], meta: { waiterId: number | null; pax: number }) => Promise<void | boolean>
  billLabel?: string
  /** controls under the order panel heading, e.g. the table status menu */
  tools?: React.ReactNode
  big?: boolean
  compact?: boolean
  extra?: React.ReactNode
  header?: React.ReactNode
  resetKey?: unknown
  /** the dine-in table being served; drives the order panel heading */
  table?: TableLive
  /** list what is already sent for this table (not for the shared parcel table) */
  showSent?: boolean
}) {
  const menu = useMenu(tableId)
  const [group, setGroup] = useState<number | 'menu' | 'all'>('all')
  const [period, setPeriod] = useState<Period>(periodNow)
  const [q, setQ] = useState('')
  const [drafts, setDrafts] = useState<Record<number, Line[]>>({})
  const draftKey = tableId ?? 0
  const lines = useMemo(() => drafts[draftKey] ?? [], [drafts, draftKey])
  const setLines = (next: Line[] | ((ls: Line[]) => Line[])) =>
    setDrafts((d) => ({ ...d, [draftKey]: typeof next === 'function' ? next(d[draftKey] ?? []) : next }))
  const [waiterId, setWaiterId] = useState<number | null>(defaultWaiterId ?? null)
  const [pax, setPax] = useState(1)
  const [busy, setBusy] = useState(false)
  const [noteFor, setNoteFor] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [vegOnly, setVegOnly] = useState(false)
  const [kitchenNote, setKitchenNote] = useState('')
  const stations = useStations()
  const { order, reload } = useTableOrder(showSent && tableId ? tableId : null)
  const sent = order && order.tableId === tableId ? order : null
  const spanEnabled = useStage((s) => s.panelSpanEnabled)
  const [cartCollapsed, setCartCollapsed] = useState(false)

  useEffect(() => { setLines([]) }, [resetKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setNoteFor(null); setKitchenNote(''); setPax(table?.pax || 1) }, [tableId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setWaiterId(defaultWaiterId ?? null) }, [tableId, defaultWaiterId])

  const items = useMemo(() => {
    if (!menu) return []
    const s = q.trim().toLowerCase()
    let list = menu.items
    if (s) {
      const words = s.split(/\s+/)
      const exact = (i: MenuItem) => i.code?.toLowerCase() === s || i.hotKey?.toLowerCase() === s
      const rank = (i: MenuItem) => (exact(i) ? 0 : i.name.toLowerCase().startsWith(s) ? 1 : 2)
      list = list
        .filter((i) => exact(i) || i.code?.toLowerCase().startsWith(s) || words.every((w) => i.name.toLowerCase().includes(w)))
        .sort((a, b) => rank(a) - rank(b))
    }
    else {
      // search covers every dish; browsing is limited to the chosen meal period
      if (period !== 'all') list = list.filter((i) => i.meals.includes(period))
      if (group === 'menu') list = list.filter((i) => i.inMenu)
      else if (group !== 'all') list = list.filter((i) => i.groupId === group)
    }
    if (vegOnly) list = list.filter((i) => i.veg)
    return list
  }, [menu, q, group, vegOnly, period])
  const inPeriod = useMemo(() => new Set((menu?.items ?? []).filter((i) => period === 'all' || i.meals.includes(period)).map((i) => i.groupId)), [menu, period])
  const shown = items.slice(0, 240)
  const groupName = useMemo(() => new Map(menu?.groups.map((g) => [g.id, g.name])), [menu])

  const qtyOf = (id: number) => lines.filter((l) => l.item.id === id).reduce((a, l) => a + l.qty, 0)
  const add = (it: MenuItem) => setLines((ls) => {
    const i = ls.findIndex((l) => l.item.id === it.id && !l.note && !l.modifiers.length)
    if (i >= 0) return ls.map((l, k) => (k === i ? { ...l, qty: l.qty + 1 } : l))
    return [...ls, { key: `${it.id}-${Date.now()}`, item: it, qty: 1, note: '', modifiers: [] }]
  })
  const sub = (id: number) => setLines((ls) => {
    const i = ls.map((l) => l.item.id).lastIndexOf(id)
    if (i < 0) return ls
    return ls[i].qty > 1 ? ls.map((l, k) => (k === i ? { ...l, qty: l.qty - 1 } : l)) : ls.filter((_, k) => k !== i)
  })
  const patch = (key: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)))

  const sentLines = useMemo(() => (sent?.kots ?? []).flatMap((k) => k.lines.filter((l) => l.KotQty > 0)), [sent])
  const billLines = useMemo(() => [
    ...sentLines.map((l) => ({ amount: l.KOTAmt, bcat: l.BCatID })),
    ...lines.map((l) => ({ amount: l.item.rate * l.qty, bcat: l.item.bcatId })),
  ], [sentLines, lines])
  const est = useEstimate(billLines)
  const subtotal = billLines.reduce((a, l) => a + l.amount, 0)
  const newCount = lines.reduce((a, l) => a + l.qty, 0)
  const route = stations.filter((s) => lines.some((l) => l.item.kcatId === s.id))

  async function submit(handler: typeof onSend) {
    if (busy) return
    setBusy(true)
    try {
      const note = kitchenNote.trim()
      const out = note ? lines.map((l) => ({ ...l, note: [l.note, note].filter(Boolean).join(', ').slice(0, 200) })) : lines
      const keep = await handler(out, { waiterId, pax })
      if (keep !== false) { setLines([]); setNoteFor(null); setKitchenNote(''); if (showSent) await reload() }
    } catch (e) {
      toast.err(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`pos-order flex h-full min-h-0 ${compact ? 'flex-col' : 'flex-col lg:flex-row'} gap-3 rounded-2xl bg-ink p-3`}>
      {/* menu */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {header}
        <div className="flex flex-wrap items-center gap-2">
          {!compact && <div className="mr-auto"><span className="text-xl font-bold text-cream">Menu</span><span className="ml-2 text-xs text-mute">Tap item to add{table ? ` to T${table.code}` : ''}</span></div>}
          <div className="relative min-w-[160px] flex-1 xl:max-w-[280px]">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
            <input ref={searchRef} className="field !py-2 !pl-9 text-sm" placeholder="Search dishes, item codes…" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && items[0]) { add(items[0]); setQ('') } }} />
          </div>
          <button role="switch" aria-checked={vegOnly} onClick={() => setVegOnly((v) => !v)} className="flex items-center gap-2 rounded-xl border border-line bg-bark px-3 py-2 text-xs font-semibold text-cream">
            <span className="h-2.5 w-2.5 rounded-full bg-free" />Veg Only
            <span className={`flex h-4 w-7 items-center rounded-full p-0.5 transition ${vegOnly ? 'justify-end bg-free' : 'justify-start bg-line'}`}><span className="h-3 w-3 rounded-full bg-white shadow" /></span>
          </button>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1 rounded-xl border border-line bg-bark p-1" role="tablist" aria-label="Meal time">
          {PERIODS.map(([key, label]) => (
            <button key={key} role="tab" aria-selected={period === key} onClick={() => { setPeriod(key); setGroup('all') }}
              className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-bold transition ${period === key ? 'bg-brass text-onaccent' : 'text-sand hover:bg-walnut'}`}>{label}</button>
          ))}
        </div>
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
          {(['all', 'menu'] as const).map((g) => (
            <button key={g} onClick={() => setGroup(g)} className={`chip shrink-0 !rounded-lg ${group === g ? 'chip-on' : ''}`}>{g === 'menu' ? 'Menu' : 'All'}</button>
          ))}
          {menu?.groups.filter((g) => inPeriod.has(g.id)).map((g) => (
            <button key={g.id} onClick={() => setGroup(g.id)} className={`chip shrink-0 !rounded-lg ${group === g.id ? 'chip-on' : ''}`}>
              <span className="h-2 w-2 rounded-full" style={{ background: groupTint(g.id) }} />{g.name}
            </button>
          ))}
        </div>
        <div className="mt-2 min-h-0 flex-1 overflow-y-auto pr-1">
          {!menu ? <div className="grid h-40 place-items-center text-sand"><Spinner /></div> : (
            <div className={`grid gap-2.5 ${big ? 'grid-cols-[repeat(auto-fill,minmax(190px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(160px,1fr))]'}`}>
              {shown.map((it) => <ItemCard key={it.id} it={it} group={groupName.get(it.groupId)} qty={qtyOf(it.id)} onAdd={() => add(it)} onSub={() => sub(it.id)} big={big} />)}
              {!items.length && <div className="col-span-full py-10 text-center text-sm text-mute">No dishes match.</div>}
            </div>
          )}
        </div>
        {!compact && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-xs text-mute">
            <span>Showing {shown.length} of {menu?.items.length ?? 0} items</span>
            {route.length > 0 && <span className="ml-auto">KOT will be routed to:</span>}
            {route.map((s, i) => <span key={s.id} className="inline-flex items-center gap-1 text-sand"><span className="h-2 w-2 rounded-full" style={{ background: DOTS[i % DOTS.length] }} />{s.name}</span>)}
          </div>
        )}
      </section>

      {/* order */}
      {spanEnabled && cartCollapsed ? (
        <button onClick={() => setCartCollapsed(false)} title="Show order" aria-label="Show order"
          className="flex w-9 shrink-0 flex-col items-center gap-2 rounded-2xl border border-line-soft bg-bark py-3 text-sand hover:text-cream">
          <ChevronLeft size={16} />
          <span className="rotate-180 text-[11px] font-semibold tracking-wide [writing-mode:vertical-rl]">{table ? `Table ${table.code}` : 'Order'}</span>
          {lines.length > 0 && <span className="num rounded-full bg-brass px-1.5 text-[10px] font-bold text-onaccent">{lines.length}</span>}
        </button>
      ) : (
      <aside className={`flex min-h-0 shrink-0 flex-col rounded-2xl border border-line-soft bg-bark ${compact ? 'max-h-[52%]' : 'max-h-[42vh] lg:max-h-none lg:w-[340px]'}`}>
        <div className="border-b border-line-soft px-4 py-2">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold text-cream">{table ? `Table ${table.code}` : 'New order'}</span>
            {table && <span className="rounded-full bg-brass/10 px-2 py-0.5 text-[11px] font-semibold text-brass">Dine-in</span>}
            <span className="ml-auto">{table?.since && table.state !== 'free' && <Elapsed since={table.since} />}</span>
            {spanEnabled && (
              <button onClick={() => setCartCollapsed(true)} title="Hide order" aria-label="Hide order" className="rounded-lg p-1 text-sand hover:bg-walnut hover:text-cream">
                <ChevronRight size={16} />
              </button>
            )}
          </div>
          {(tools || (table?.waiter && table.state !== 'free')) && (
            <div className="mt-1 flex items-center gap-2 text-xs text-sand">
              {table?.waiter && table.state !== 'free' && <span className="flex min-w-0 items-center gap-1.5 truncate"><User size={12} className="shrink-0" />{table.waiter} • {table.pax} PAX</span>}
              <div className="ml-auto">{tools}</div>
            </div>
          )}
        </div>
        {extra}
        {waiters && (
          <div className="grid grid-cols-[1fr_110px] gap-2 px-3 pt-1.5">
            <label className="block"><span className="label">Waiter</span>
              <select className="field mt-1 !py-1.5 text-sm" value={waiterId ?? ''} onChange={(e) => setWaiterId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Same as table</option>
                {waiters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
            <label className="block"><span className="label">PAX / Guests</span>
              <input className="field mt-1 !py-1.5 text-sm" type="number" min={1} max={99} value={pax} onChange={(e) => setPax(Math.max(1, Number(e.target.value) || 1))} />
            </label>
          </div>
        )}
        <div className="flex items-center px-4 pt-1.5">
          <span className="label">Order items</span>
          {lines.length > 0 && <button onClick={() => { setLines([]); setNoteFor(null) }} className="ml-auto text-xs font-semibold text-bill">Clear new</button>}
        </div>
        <div className="min-h-[64px] flex-1 overflow-y-auto px-3 py-1.5">
          {sent && <SentItems order={sent} reload={reload} />}
          <AnimatePresence initial={false}>
            {lines.map((l) => (
              <motion.div key={l.key} layout initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12, height: 0 }} className="mb-1.5 rounded-xl border border-dashed border-line bg-walnut/60 p-2.5">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 text-sm font-semibold text-cream">{l.item.name} <span className="num ml-1 rounded bg-bark px-1.5 text-xs text-sand">x{l.qty}</span></div>
                  <span className="num text-sm font-semibold text-cream">{money(l.item.rate * l.qty, 0)}</span>
                </div>
                {(l.note || l.modifiers.length > 0) && noteFor !== l.key && (
                  <div className="mt-1 flex flex-wrap gap-1">{[...l.modifiers, l.note].filter(Boolean).map((m, i) => <span key={i} className="rounded-md bg-bark px-1.5 py-0.5 text-[11px] text-sand">{m}</span>)}</div>
                )}
                {noteFor === l.key && (
                  <div className="mt-2 space-y-2">
                    {l.item.modifiers.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {l.item.modifiers.map((m) => (
                          <button key={m} onClick={() => patch(l.key, { modifiers: l.modifiers.includes(m) ? l.modifiers.filter((x) => x !== m) : [...l.modifiers, m] })}
                            className={`chip !px-2 !py-1 ${l.modifiers.includes(m) ? 'chip-on' : ''}`}>{m}</button>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-1.5">
                      <input autoFocus className="field !py-1.5 text-sm" placeholder='Cooking note, e.g. "no onion"' maxLength={120} value={l.note}
                        onChange={(e) => patch(l.key, { note: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && setNoteFor(null)} />
                      <button onClick={() => setNoteFor(null)} className="btn-ghost !px-2.5 !py-1.5" aria-label="Done"><X size={14} /></button>
                    </div>
                  </div>
                )}
                <div className="mt-1.5 flex items-center gap-1">
                  <span className="mr-auto rounded-md bg-bark px-2 py-0.5 text-[11px] font-semibold text-mute">Pending • Not sent</span>
                  <span className="flex items-center rounded-lg bg-bark">
                    <button onClick={() => l.qty > 1 && patch(l.key, { qty: l.qty - 1 })} disabled={l.qty <= 1} className="grid h-7 w-7 place-items-center text-sand disabled:opacity-30" aria-label="Less"><Minus size={13} /></button>
                    <button onClick={() => patch(l.key, { qty: l.qty + 1 })} className="grid h-7 w-7 place-items-center text-sand" aria-label="More"><Plus size={13} /></button>
                  </span>
                  <button onClick={() => setNoteFor(noteFor === l.key ? null : l.key)} className="rounded-md p-1.5 text-sand hover:bg-bark" title="Cooking note" aria-label="Cooking note"><Pencil size={14} /></button>
                  <button onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="rounded-md p-1.5 text-sand hover:bg-bill/15 hover:text-bill" aria-label="Remove"><Trash size={14} /></button>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {!lines.length && !sentLines.length && <div className="py-10 text-center text-sm text-mute">Tap dishes to add them.</div>}
        </div>
        <div className="border-t border-line-soft px-3 py-2">
          <div className="relative mb-1.5">
            <StickyNote size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
            <input className="field !py-1.5 !pl-9 text-sm" placeholder="Add note for kitchen…" maxLength={80} value={kitchenNote} onChange={(e) => setKitchenNote(e.target.value)} />
          </div>
          <div className="num flex justify-between px-1 text-xs text-sand">
            <span>Subtotal {money(subtotal)}</span>
            {est && <span title={`CGST ${est.CGSTPER}% + SGST ${est.SGSTPER}%`}>GST {money((est.CGSTAMT ?? 0) + (est.SGSTAMT ?? 0))}</span>}
          </div>
          {est && <div className="num flex justify-between px-1 text-lg font-bold text-cream"><span>Total</span><span className="text-brass">{money(est.INVVALUE ?? subtotal, 0)}</span></div>}
          <div className="mt-1.5 flex gap-2">
            <button className="btn-primary flex-1 !px-2 !py-2.5" disabled={!lines.length || busy} onClick={() => submit(onSend)}>
              {busy ? <Spinner /> : <Send size={17} />} {sendLabel}
              {newCount > 0 && <span className="num rounded-full bg-white/20 px-2 py-0.5 text-xs">{newCount}</span>}
            </button>
            {onBill && (
              <button className="btn flex-1 border border-brass !px-2 !py-2.5 text-brass hover:bg-brass/10" disabled={busy || (!lines.length && !sentLines.length)} onClick={() => submit(onBill)}>
                <Printer size={17} /> {billLabel}
              </button>
            )}
          </div>
        </div>
      </aside>
      )}
    </div>
  )
}

/** Lines in API form (notes and modifiers carry through to the KOT and Kitchen Live). */
export const toCart = (lines: Line[]) => lines.map((l) => ({ itemId: l.item.id, qty: l.qty, note: l.note || undefined, modifiers: l.modifiers }))
