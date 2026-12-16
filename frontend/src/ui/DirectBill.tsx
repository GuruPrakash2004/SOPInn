/** Cashier's direct bill: dishes then payment, without the order flow. Nothing is saved until payment. */
import { useState } from 'react'
import { Banknote, CheckCheck, CreditCard, Printer, QrCode } from 'lucide-react'
import { api, money, type DirectResult } from '../api'
import { useLiveTables } from '../store/live'
import { Receipt } from './BillPanel'
import { Modal, Segmented, Spinner, toast } from './kit'
import { OrderComposer, toCart, useEstimate, type Line } from './OrderComposer'

type Mode = 'cash' | 'card' | 'upi'
interface Draft { lines: Line[]; waiterId: number | null; pax: number }

export function DirectBill({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} full title="New bill">
      <DirectBillBody onClose={onClose} />
    </Modal>
  )
}

function DirectBillBody({ onClose }: { onClose: () => void }) {
  const { tables, waiters } = useLiveTables()
  const [type, setType] = useState<'dine' | 'away'>('dine')
  const [tableId, setTableId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [kitchen, setKitchen] = useState(true)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [mode, setMode] = useState<Mode>('cash')
  const [disc, setDisc] = useState(0)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<DirectResult | null>(null)
  const [round, setRound] = useState(0)

  const table = tables.find((t) => t.id === tableId)
  const est = useEstimate(draft ? draft.lines.map((l) => ({ amount: l.item.rate * l.qty, bcat: l.item.bcatId })) : [], disc)
  const total = est?.INVVALUE ?? 0

  async function pay() {
    if (!draft) return
    if (type === 'dine' && table && table.state !== 'free') {
      toast.err(`Table ${table.code} now has an open order — bill it from Cashier instead of here.`)
      return
    }
    setBusy(true)
    try {
      const r = await api.directBill({
        tableId: type === 'dine' ? tableId : null, waiterId: draft.waiterId, pax: draft.pax, lines: toCart(draft.lines),
        cash: mode === 'cash' ? total : 0, card: mode === 'card' ? total : 0, upi: mode === 'upi' ? total : 0,
        discPer: disc, customer: name, phone, kitchen,
      })
      setDone(r); setDraft(null); setRound((n) => n + 1)
      toast.ok(`Paid · ${r.bill.invNo}${r.tokenNo ? ` · token ${r.tokenNo}` : ''}`)
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  function again() { setDone(null); setTableId(null); setName(''); setPhone(''); setDisc(0) }

  if (done) {
    return (
      <div className="flex flex-col items-center gap-4 p-6">
        <div className="grid h-14 w-14 place-items-center rounded-full bg-free/20 text-free"><CheckCheck size={28} /></div>
        <div className="text-center">
          <div className="font-display text-2xl text-cream">Paid · {done.bill.invNo}</div>
          <div className="text-sand">{money(done.bill.value)}{done.tokenNo ? ` · token ${done.tokenNo}` : ''}</div>
        </div>
        <Receipt p={{ ...done.preview, header: done.bill.header, lines: done.bill.lines }} paid={done.bill} />
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={() => window.print()}><Printer size={16} /> Print receipt</button>
          <button className="btn-ghost" onClick={again}>Another bill</button>
          <button className="btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
        <Segmented value={type} onChange={setType} options={[{ value: 'dine', label: 'Dine-in' }, { value: 'away', label: 'Takeaway' }]} />
        {type === 'dine' ? (
          <select className="field !w-56 !py-2" value={tableId ?? ''} aria-label="Table" onChange={(e) => setTableId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Choose a free table…</option>
            {tables.filter((t) => !t.isParcel && t.state === 'free').map((t) => <option key={t.id} value={t.id}>Table {t.code}</option>)}
          </select>
        ) : (
          <>
            <input className="field !w-48 !py-2" placeholder="Customer name" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="field !w-40 !py-2" inputMode="tel" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^0-9+ ]/g, ''))} />
          </>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm text-sand">
          <input type="checkbox" checked={kitchen} onChange={(e) => setKitchen(e.target.checked)} /> Send to kitchen
        </label>
      </div>
      <div className="min-h-0 flex-1 p-3">
        {type === 'dine' && !table ? (
          <div className="pos-order grid h-full place-items-center rounded-2xl bg-ink text-sand">Choose a table for this bill.</div>
        ) : (
          <OrderComposer
            key={round}
            tableId={type === 'dine' ? tableId : null} table={type === 'dine' ? table : undefined}
            waiters={type === 'dine' ? waiters : undefined} defaultWaiterId={table?.waiterId}
            sendLabel="Take payment"
            onSend={async (lines, meta) => {
              if (lines.length) setDraft({ lines, ...meta })
              return false   // keep the dishes until the payment has gone through
            }}
          />
        )}
      </div>

      <Modal open={!!draft} onClose={() => setDraft(null)} title="Take payment">
        <div className="space-y-4 p-6">
          <label className="flex items-center justify-between text-sm text-sand">Discount %
            <input className="field !w-24 !py-1.5 text-right" type="number" min={0} max={100} value={disc} onChange={(e) => setDisc(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
          </label>
          <div className="num flex items-baseline justify-between"><span className="text-sand">Total incl. GST</span><span className="font-display text-3xl text-cream">{money(total, 0)}</span></div>
          <Segmented value={mode} onChange={setMode} options={[
            { value: 'cash', label: <span className="flex items-center gap-1"><Banknote size={14} />Cash</span> },
            { value: 'card', label: <span className="flex items-center gap-1"><CreditCard size={14} />Card</span> },
            { value: 'upi', label: <span className="flex items-center gap-1"><QrCode size={14} />UPI</span> },
          ]} />
          <button className="btn-primary w-full !py-3" disabled={busy || total <= 0} onClick={pay}>{busy ? <Spinner /> : <CheckCheck size={17} />} Receive {money(total, 0)}</button>
        </div>
      </Modal>
    </div>
  )
}
