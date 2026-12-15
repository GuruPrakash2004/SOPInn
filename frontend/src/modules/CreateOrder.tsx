/** Create Order: dine-in (3D floor, 2D plan, table list or touch tiles) and takeaway, on one page. */
import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { ArrowLeft, Receipt, Search } from 'lucide-react'
import { money, STATE_LABEL } from '../api'
import { useLiveTables } from '../store/live'
import { useSession } from '../store/session'
import { isFloorView, useStage, type View } from '../store/stage'
import { DirectBill } from '../ui/DirectBill'
import { Legend, Segmented, StateBadge, StateDot } from '../ui/kit'
import { OrderPane } from '../ui/OrderPane'
import { TablePanel } from '../ui/TablePanel'
import { TableList, TablePicker } from '../ui/TablePicker'
import Takeaway from '../ui/Takeaway'
import { matchTables } from '../ui/search'

const VIEWS: [View, string][] = [['3d', '3D floor'], ['2d', '2D plan'], ['list', 'Table list'], ['touch', 'Touch tiles']]

export default function CreateOrder() {
  const { floors, tables, loaded, error } = useLiveTables()
  const { floorId, selected, view, mode, setFloor, select, setView, setMode } = useStage()
  const canTakeaway = useSession((s) => s.can('takeaway-express'))
  const canPay = useSession((s) => s.allowed('receivePayment'))
  const [find, setFind] = useState('')
  const [direct, setDirect] = useState(false)
  const dine = mode === 'dine' || !canTakeaway
  const onFloorView = dine && isFloorView(view)

  // the 3D canvas renders only while a floor view is on screen
  useEffect(() => {
    const s = useStage.getState()
    const want = onFloorView ? 'floor' : 'hidden'
    if (s.scene !== want) s.setScene(want)
  }, [onFloorView])
  useEffect(() => {
    if (floors.length && !floors.some((f) => f.id === floorId)) setFloor(floors[0].id)
  }, [floors, floorId, setFloor])

  const floor = floors.find((f) => f.id === floorId)
  const onFloor = useMemo(() => tables.filter((t) => t.floorId === floorId), [tables, floorId])
  const dineTables = useMemo(() => tables.filter((t) => !t.isParcel), [tables])
  const sel = dineTables.find((t) => t.id === selected)
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    onFloor.forEach((t) => { c[t.state] = (c[t.state] ?? 0) + 1 })
    return c
  }, [onFloor])

  const found = find.trim() ? matchTables(dineTables, find).slice(0, 8) : []

  function jump(t = found[0]) {
    if (!t) return
    if (t.floorId && t.floorId !== floorId) setFloor(t.floorId)
    setTimeout(() => select(t.id), 50)
    setFind('')
  }

  return (
    <div className={`relative flex h-full flex-col ${onFloorView ? 'pointer-events-none' : ''}`}>
      <div className="pointer-events-auto flex flex-wrap items-center gap-2 px-4 pt-3">
        {canTakeaway && (
          <div className="glass rounded-2xl p-1">
            <Segmented value={mode} onChange={setMode} options={[{ value: 'dine', label: 'Dine-in' }, { value: 'away', label: 'Takeaway' }]} />
          </div>
        )}
        {dine && (
          <label className="glass flex items-center gap-2 rounded-2xl px-3 py-2">
            <span className="label">View</span>
            <select className="cursor-pointer bg-transparent text-sm font-semibold text-cream outline-none" value={view} onChange={(e) => setView(e.target.value as View)}>
              {VIEWS.map(([v, label]) => <option key={v} value={v} className="bg-coal">{label}</option>)}
            </select>
          </label>
        )}
        {onFloorView && (
          <>
            <div className="glass flex items-center gap-1 rounded-2xl p-1">
              {floors.map((f) => (
                <button key={f.id} onClick={() => setFloor(f.id)} className={`rounded-xl px-3.5 py-2 text-sm font-semibold transition ${f.id === floorId ? 'bg-brass text-onaccent' : 'text-sand hover:text-cream'}`}>
                  <span className="mr-1.5 opacity-70">{f.level === 0 ? 'G' : f.level}</span>{f.name}
                </button>
              ))}
            </div>
            <div className="relative z-50">
              <form onSubmit={(e) => { e.preventDefault(); jump() }} className="glass flex items-center gap-1 rounded-2xl py-1 pl-3 pr-1">
                <Search size={14} className="text-mute" />
                <input className="w-24 bg-transparent py-1.5 text-sm text-cream outline-none placeholder:text-mute" placeholder="Find table" value={find}
                  onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setFind('') }} />
              </form>
              {find.trim() && (
                <div className="panel absolute left-0 top-full mt-1 max-h-72 w-56 overflow-y-auto !bg-bark p-1">
                  {found.map((t) => (
                    <button key={t.id} onClick={() => jump(t)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-walnut">
                      <StateDot state={t.state} size={8} />
                      <span className="font-semibold text-cream">{t.code}</span>
                      <span className="ml-auto truncate text-xs text-mute">{STATE_LABEL[t.state]} · {floors.find((f) => f.id === t.floorId)?.name}</span>
                    </button>
                  ))}
                  {!found.length && <div className="px-2.5 py-2 text-sm text-mute">No table matches “{find.trim()}”</div>}
                </div>
              )}
            </div>
          </>
        )}
        {canPay && <button className="btn-primary ml-auto !py-2.5" onClick={() => setDirect(true)}><Receipt size={17} /> Direct Bill</button>}
      </div>

      {!dine ? (
        <div className="min-h-0 flex-1"><Takeaway /></div>
      ) : onFloorView ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          <div className="flex min-h-0 flex-1 justify-end gap-3">
            <AnimatePresence mode="wait">{sel && <TablePanel key={sel.id} t={sel} onClose={() => select(null)} />}</AnimatePresence>
          </div>
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <div className="glass flex items-center gap-4 rounded-2xl px-4 py-2.5 text-sm">
              <span className="font-display text-lg text-cream">{floor?.name ?? '…'}</span>
              {(['free', 'cooking', 'ready', 'bill'] as const).map((s) => (
                <span key={s} className="flex items-center gap-1.5 text-sand"><StateDot state={s} size={8} /><b className="num text-cream">{counts[s] ?? 0}</b> {STATE_LABEL[s].toLowerCase()}</span>
              ))}
              <span className="text-mute">{onFloor.length} tables</span>
            </div>
            {!loaded && !error && <div className="glass rounded-2xl px-4 py-2.5 text-sm text-sand">Loading the floor…</div>}
            {error && <div className="glass rounded-2xl !border-bill/50 px-4 py-2.5 text-sm text-[#ffbdb5]">{error}</div>}
            <div className="glass ml-auto hidden rounded-2xl px-4 py-2.5 xl:block"><Legend /></div>
          </div>
        </div>
      ) : view === 'list' ? (
        <div className="flex min-h-0 flex-1 gap-3 p-3">
          <TableList tables={dineTables} value={selected} onPick={select} />
          <div className="min-w-0 flex-1">
            {sel ? <OrderPane key={sel.id} t={sel} /> : <div className="pos-order grid h-full place-items-center rounded-2xl bg-ink text-sand">Choose a table to start an order.</div>}
          </div>
        </div>
      ) : sel ? (
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <div className="mb-2 flex flex-wrap items-center gap-3">
            <button className="btn-ghost !px-5 !py-3 text-base" onClick={() => select(null)}><ArrowLeft size={20} /> Tables</button>
            <div className="font-display text-3xl text-cream">Table {sel.code}</div>
            <StateBadge state={sel.state} />
            {sel.state !== 'free' && <span className="num text-lg text-brass">{money(sel.amount, 0)}</span>}
          </div>
          <div className="min-h-0 flex-1"><OrderPane key={sel.id} t={sel} big onBilled={() => select(null)} /></div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          <Legend />
          <div className="panel min-h-0 flex-1 p-4"><TablePicker tables={dineTables} value={null} onPick={select} big /></div>
        </div>
      )}

      <div className="pointer-events-auto"><DirectBill open={direct} onClose={() => setDirect(false)} /></div>
    </div>
  )
}
