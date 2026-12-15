/** Table tiles (touch) and table cards (list), shared by the Create Order views. */
import { useMemo, useState } from 'react'
import { Clock, Search, Users } from 'lucide-react'
import { STATE_COLOR, STATE_LABEL, type TableLive } from '../api'
import { useLiveTables } from '../store/live'
import { Legend, ago } from './kit'
import { matchTables } from './search'

export function TablePicker({ tables, value, onPick, big }: { tables: TableLive[]; value: number | null; onPick: (id: number) => void; big?: boolean }) {
  const { floors } = useLiveTables()
  const [floor, setFloor] = useState<number | 'all'>('all')
  const [q, setQ] = useState('')
  // a search looks on every floor; the floor chips only limit browsing
  const list = useMemo(() => (q.trim() ? matchTables(tables, q) : tables.filter((t) => floor === 'all' || t.floorId === floor)), [tables, floor, q])
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative mb-2">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
        <input className="field !py-2 !pl-9 text-sm" placeholder="Search table…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && q.trim() && list[0]) { onPick(list[0].id); setQ('') } }} />
      </div>
      <div className="mb-2 flex shrink-0 gap-1 overflow-x-auto">
        <button onClick={() => setFloor('all')} className={`chip shrink-0 ${floor === 'all' ? 'chip-on' : ''}`}>All</button>
        {floors.map((f) => <button key={f.id} onClick={() => setFloor(f.id)} className={`chip shrink-0 ${floor === f.id ? 'chip-on' : ''}`}>{f.name}</button>)}
      </div>
      <div className={`grid min-h-0 flex-1 content-start gap-1.5 overflow-y-auto pr-1 ${big ? 'grid-cols-[repeat(auto-fill,minmax(92px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(62px,1fr))]'}`}>
        {list.map((t) => (
          <button key={t.id} onClick={() => onPick(t.id)}
            className={`relative rounded-xl border text-center transition ${big ? 'py-4' : 'py-2.5'} ${value === t.id ? 'border-brass ring-2 ring-brass/40' : 'border-transparent hover:border-line'}`}
            style={{ background: t.state === 'free' ? 'var(--color-walnut)' : `linear-gradient(160deg, ${STATE_COLOR[t.state]}d0, ${STATE_COLOR[t.state]}80)` }}>
            <div className={`font-bold ${big ? 'text-xl' : 'text-sm'} ${t.state === 'free' ? 'text-cream' : 'text-onaccent'}`}>{t.code}</div>
            {big && <div className={`text-[11px] ${t.state === 'free' ? 'text-mute' : 'text-onaccent/75'}`}>{t.state === 'free' ? `${t.seats} seats` : `₹${Math.round(t.amount)}`}</div>}
          </button>
        ))}
        {!list.length && <div className="col-span-full py-4 text-center text-sm text-mute">No table matches</div>}
      </div>
    </div>
  )
}

type Filter = 'all' | 'free' | 'busy' | 'bill'
const FILTERS: [Filter, string][] = [['all', 'All'], ['free', 'Available'], ['busy', 'Occupied'], ['bill', 'Bill due']]

/** Table cards beside the menu: search, floor and status filters. */
export function TableList({ tables, value, onPick }: { tables: TableLive[]; value: number | null; onPick: (id: number) => void }) {
  const { floors } = useLiveTables()
  const [floor, setFloor] = useState<number | 'all'>('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  // a search looks at every table; the floor and status filters only limit browsing
  const list = q.trim() ? matchTables(tables, q) : tables.filter((t) =>
    (floor === 'all' || t.floorId === floor) &&
    (filter === 'all' || (filter === 'busy' ? t.state !== 'free' && t.state !== 'bill' : t.state === filter)))
  return (
    <div className="pos-order flex w-[260px] shrink-0 flex-col rounded-2xl bg-ink p-3">
      <div className="flex items-center gap-2">
        <span className="mr-auto text-xl font-bold text-cream">Tables</span>
        <select className="max-w-[140px] rounded-lg border border-line bg-bark px-2 py-1 text-xs text-sand" value={floor} aria-label="Floor"
          onChange={(e) => setFloor(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
          <option value="all">All floors</option>
          {floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </div>
      <div className="relative mt-2">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
        <input className="field !py-2 !pl-9 text-sm" placeholder="Search table…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && q.trim() && list[0]) { onPick(list[0].id); setQ('') } }} />
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {FILTERS.map(([key, label]) => <button key={key} onClick={() => setFilter(key)} className={`chip !rounded-lg !px-2 !py-1 ${filter === key ? 'chip-on' : ''}`}>{label}</button>)}
      </div>
      <div className="mt-2 grid min-h-0 flex-1 grid-cols-2 content-start gap-1.5 overflow-y-auto">
        {list.map((t) => {
          const color = STATE_COLOR[t.state]
          return (
            <button key={t.id} onClick={() => onPick(t.id)} className={`rounded-xl border bg-bark p-2 text-left transition ${value === t.id ? 'border-brass ring-2 ring-brass/30' : 'border-line-soft hover:border-line'}`}>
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
