/** Table cards for the Create Order table-list view: search, floor and status filters. */
import { useState } from 'react'
import { ChevronLeft, ChevronRight, Clock, Search, Users } from 'lucide-react'
import { STATE_COLOR, STATE_LABEL, type TableLive } from '../api'
import { useLiveTables } from '../store/live'
import { useStage } from '../store/stage'
import { Legend, ago } from './kit'
import { matchTables } from './search'

type Filter = 'all' | 'free' | 'busy' | 'bill'
const FILTERS: [Filter, string][] = [['all', 'All'], ['free', 'Available'], ['busy', 'Occupied'], ['bill', 'Bill due']]

/** Table cards beside the menu: search, floor and status filters. Collapses to a thin rail
 * (when the admin-only "panel span" setting is on) to free up room for the menu grid. */
export function TableList({ tables, value, onPick }: { tables: TableLive[]; value: number | null; onPick: (id: number) => void }) {
  const { floors } = useLiveTables()
  const [floor, setFloor] = useState<number | 'all'>('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const spanEnabled = useStage((s) => s.panelSpanEnabled)
  const [collapsed, setCollapsed] = useState(false)
  // a search looks at every table; the floor and status filters only limit browsing
  const list = q.trim() ? matchTables(tables, q) : tables.filter((t) =>
    (floor === 'all' || t.floorId === floor) &&
    (filter === 'all' || (filter === 'busy' ? t.state !== 'free' && t.state !== 'bill' : t.state === filter)))
  // picking a table hands the freed-up width straight to the menu grid, same as collapsing by hand
  function pick(id: number) {
    onPick(id)
    if (spanEnabled) setCollapsed(true)
  }

  if (spanEnabled && collapsed) {
    return (
      <button onClick={() => setCollapsed(false)} title="Show tables" aria-label="Show tables"
        className="pos-order flex w-9 shrink-0 flex-col items-center gap-2 rounded-2xl bg-ink py-3 text-sand hover:text-cream">
        <ChevronRight size={16} />
        <span className="rotate-180 text-[11px] font-semibold tracking-wide [writing-mode:vertical-rl]">Tables</span>
      </button>
    )
  }
  return (
    <div className="pos-order flex w-[260px] shrink-0 flex-col rounded-2xl bg-ink p-3">
      <div className="flex items-center gap-2">
        <span className="mr-auto text-xl font-bold text-cream">Tables</span>
        {spanEnabled && (
          <button onClick={() => setCollapsed(true)} title="Hide tables" aria-label="Hide tables" className="rounded-lg p-1 text-sand hover:bg-walnut hover:text-cream">
            <ChevronLeft size={16} />
          </button>
        )}
        <select className="max-w-[140px] rounded-lg border border-line bg-bark px-2 py-1 text-xs text-sand" value={floor} aria-label="Floor"
          onChange={(e) => setFloor(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
          <option value="all">All floors</option>
          {floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </div>
      <div className="relative mt-2">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
        <input className="field !py-2 !pl-9 text-sm" placeholder="Search table…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && q.trim() && list[0]) { pick(list[0].id); setQ('') } }} />
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {FILTERS.map(([key, label]) => <button key={key} onClick={() => setFilter(key)} className={`chip !rounded-lg !px-2 !py-1 ${filter === key ? 'chip-on' : ''}`}>{label}</button>)}
      </div>
      <div className="mt-2 grid min-h-0 flex-1 grid-cols-2 content-start gap-1.5 overflow-y-auto">
        {list.map((t) => {
          const color = STATE_COLOR[t.state]
          return (
            <button key={t.id} onClick={() => pick(t.id)} className={`rounded-xl border bg-bark p-2 text-left transition ${value === t.id ? 'border-brass ring-2 ring-brass/30' : 'border-line-soft hover:border-line'}`}>
              <div className="flex items-start justify-between gap-1">
                <span className="text-base font-bold text-cream">T{t.code}</span>
                <span className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: `${color}22`, color }}>{t.state === 'ready' ? 'Ready' : t.state === 'free' ? 'Available' : STATE_LABEL[t.state]}</span>
              </div>
              <div className="mt-1 flex items-center gap-1 truncate text-[11px] text-sand"><Users size={11} className="shrink-0" />{t.state === 'free' ? `${t.seats} seats` : `PAX ${t.pax} • ${t.waiter ?? ''}`}</div>
              <div className="mt-1 flex items-center gap-1 text-[11px] text-mute"><Clock size={11} />{t.state === 'free' ? 'Ready to seat' : ago(t.since)}</div>
            </button>
          )
        })}
        {!list.length && <div className="col-span-2 py-4 text-center text-sm text-mute">No table matches</div>}
      </div>
      <div className="mt-2 rounded-xl border border-line-soft bg-bark p-2 [&_*]:!shadow-none"><Legend /></div>
    </div>
  )
}
