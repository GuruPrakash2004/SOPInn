/** Side panel for the table picked on the 3D floor or 2D plan. */
import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowRightLeft, ClipboardList, HandPlatter, Receipt, X } from 'lucide-react'
import { api, money, STATE_LABEL, type TableLive } from '../api'
import { useLiveStore } from '../store/live'
import { useSession } from '../store/session'
import { useStage } from '../store/stage'
import { BillPanel } from './BillPanel'
import { Modal, StateBadge, ago, toast } from './kit'
import { OrderPane } from './OrderPane'
import { TableOrderView } from './TableOrder'
import { TableStatus } from './TableStatus'

/** A free table has nothing to show yet, so skip the side panel and go straight to the order screen. */
function FreeTableOrder({ t, onClose }: { t: TableLive; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} full title={<span>Order · Table {t.code}</span>}>
      <div className="h-full p-3">
        <OrderPane t={t} onSent={onClose} onBilled={onClose} />
      </div>
    </Modal>
  )
}

export function TablePanel({ t, onClose }: { t: TableLive; onClose: () => void }) {
  const tables = useLiveStore((s) => s.tables)
  const canShift = useSession((s) => s.allowed('shiftTable'))
  const canOrder = useSession((s) => s.allowed('sendKot'))
  // opening a table goes straight to the menu; a table waiting to pay shows its panel
  const [order, setOrder] = useState(() => canOrder && t.state !== 'bill')
  const [bill, setBill] = useState(false)
  const [shift, setShift] = useState(false)
  const [to, setTo] = useState<number | ''>('')

  if (t.state === 'free' && canOrder) return <FreeTableOrder t={t} onClose={onClose} />

  async function doShift() {
    if (to === '') return
    try {
      const r = await api.shiftTable(t.id, Number(to))
      toast.ok(r.merged ? `Merged ${r.from} into ${r.to}` : `Moved ${r.from} to ${r.to}`)
      setShift(false)
      useStage.getState().select(Number(to))
      void useLiveStore.getState().refresh()
    } catch (e) { toast.err(e) }
  }
  async function serve() {
    try { const r = await api.serveTable(t.id); toast.ok(r.served ? 'Marked as served' : 'Nothing ready to serve yet') } catch (e) { toast.err(e) }
  }

  return (
    <motion.aside
      key={t.id}
      initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ type: 'spring', damping: 28, stiffness: 280 }}
      className="glass pointer-events-auto flex max-h-full w-[380px] max-w-[calc(100vw-2rem)] flex-col rounded-3xl !bg-coal/95"
    >
      <div className="flex items-start gap-3 border-b border-line-soft p-5">
        <div className="grid h-12 w-12 place-items-center rounded-2xl border border-brass/30 font-display text-xl text-brass">{t.code}</div>
        <div className="min-w-0 flex-1">
          <div className="font-display text-xl text-cream">Table {t.code}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-sand">
            <StateBadge state={t.state} />
            <span>{t.seats} seats · {t.zone}</span>
          </div>
        </div>
        <button onClick={onClose} className="rounded-lg p-1.5 text-sand hover:bg-walnut" aria-label="Close"><X size={18} /></button>
      </div>
      {t.state !== 'free' && (
        <div className="grid grid-cols-3 gap-2 border-b border-line-soft px-5 py-3 text-center">
          <div><div className="label !text-[10px]">Running</div><div className="num font-semibold text-cream">{money(t.amount, 0)}</div></div>
          <div><div className="label !text-[10px]">Seated</div><div className="font-semibold text-cream">{ago(t.since) || '—'}</div></div>
          <div><div className="label !text-[10px]">Waiter</div><div className="truncate font-semibold text-cream">{t.waiter ?? '—'}</div></div>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {t.state === 'free' ? (
          <div className="py-6 text-center text-sm text-sand">Free table. Seat the guests and take their order.</div>
        ) : <TableOrderView tableId={t.id} compact />}
        <TableStatus t={t} />
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-line-soft p-4">
        <button className="btn-primary col-span-2 !py-3" onClick={() => setOrder(true)}><ClipboardList size={17} />{t.state === 'free' ? 'Take order' : 'Add dishes'}</button>
        {t.state === 'ready' && <button className="btn-ghost col-span-2" onClick={serve}><HandPlatter size={16} /> Mark served</button>}
        <button className="btn-ghost" disabled={!t.kots} onClick={() => setBill(true)}><Receipt size={16} /> Bill</button>
        <button className="btn-ghost" disabled={!t.kots || !canShift} onClick={() => setShift((s) => !s)}><ArrowRightLeft size={16} /> Shift / merge</button>
        {shift && (
          <div className="col-span-2 flex gap-2">
            <select className="field !py-2" value={to} onChange={(e) => setTo(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Move to table…</option>
              {tables.filter((x) => x.id !== t.id && !x.isParcel && x.state !== 'bill').map((x) => (
                <option key={x.id} value={x.id}>{x.code} · {STATE_LABEL[x.state]}{x.state !== 'free' ? ' (merge)' : ''}</option>
              ))}
            </select>
            <button className="btn-primary" disabled={to === ''} onClick={doShift}>Move</button>
          </div>
        )}
      </div>

      <Modal open={order} onClose={() => setOrder(false)} full title={<span>Order · Table {t.code}</span>}>
        <div className="h-full p-3">
          <OrderPane t={t} onSent={() => setOrder(false)} onBilled={() => setOrder(false)} />
        </div>
      </Modal>
      <Modal open={bill} onClose={() => setBill(false)} wide title={<span>Bill · Table {t.code}</span>}>
        <BillPanel tableId={t.id} onClose={() => setBill(false)} />
      </Modal>
    </motion.aside>
  )
}
