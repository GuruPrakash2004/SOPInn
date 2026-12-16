/**
 * Quick Bill core: live preview (doc-designer Invoice formulas on the server), discount,
 * print (table -> bill due), split payment across cash / card / UPI, receipt.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Banknote, CheckCheck, CreditCard, Printer, QrCode, Split } from 'lucide-react'
import { api, money, type BillPreview, type SettleResult } from '../api'
import { useSession } from '../store/session'
import { useLive } from '../ws'
import { Modal, Spinner, toast } from './kit'
import { printOrFallback } from './printAgent'
import SplitBill from './SplitBill'

export function Receipt({ p, paid, date }: { p: BillPreview; paid?: SettleResult | null; date?: string }) {
  const h = p.header
  const c = p.company
  const row = (a: string, b: string | number, bold = false) => (
    <div className={`flex justify-between ${bold ? 'font-bold' : ''}`}><span>{a}</span><span className="num">{typeof b === 'number' ? b.toFixed(2) : b}</span></div>
  )
  return (
    <div className="print-area mx-auto w-[300px] bg-[#fffdf8] p-4 font-mono text-[11.5px] leading-snug text-[#1a1a1a] shadow-2xl">
      <div className="text-center">
        <div className="text-[15px] font-bold tracking-wide">{c.CompName || 'PosInn'}</div>
        {[c.Address1, c.Address2, c.Address3].filter(Boolean).map((a, i) => <div key={i}>{a}</div>)}
        {c.GSTNO && <div>GSTIN: {c.GSTNO}</div>}
        {(c.PhNo || c.MobileNo) && <div>Ph: {c.PhNo || c.MobileNo}</div>}
      </div>
      <div className="my-2 border-t border-dashed border-black/50" />
      {row('Bill', paid?.invNo ?? 'PREVIEW')}
      {row('Date', date ?? new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}
      {row(p.table.code.toLowerCase() === 'parcel' ? 'Order' : 'Table', p.table.code.toLowerCase() === 'parcel' ? 'Takeaway' : p.table.code)}
      {row('Pax', p.pax)}
      {row('Waiter', p.waiter)}
      {row('KOT', p.kotNoString)}
      <div className="my-2 border-t border-dashed border-black/50" />
      <div className="flex font-bold"><span className="flex-1">Item</span><span className="w-8 text-right">Qty</span><span className="w-12 text-right">Rate</span><span className="w-14 text-right">Amt</span></div>
      {p.lines.map((l, i) => (
        <div key={i} className="flex"><span className="flex-1 truncate pr-1">{l.ItemName}</span><span className="w-8 text-right">{l.SVTPRODQTY}</span><span className="w-12 text-right">{l.SVTPRODRATE.toFixed(0)}</span><span className="w-14 text-right">{l.SVTPRODAMOUNT.toFixed(2)}</span></div>
      ))}
      <div className="my-2 border-t border-dashed border-black/50" />
      {row('Sub total', h.TOTBASICAMT ?? 0)}
      {(h.BARTOT ?? 0) > 0 && row('  incl. beverages', h.BARTOT)}
      {row(`CGST @ ${h.CGSTPER}%`, h.CGSTAMT ?? 0)}
      {row(`SGST @ ${h.SGSTPER}%`, h.SGSTAMT ?? 0)}
      {(h.DISCAMT ?? 0) > 0 && row(`Discount ${h.DISCPER}%`, -(h.DISCAMT ?? 0))}
      {row('Round off', h.RNDOFFAMT ?? 0)}
      <div className="my-1 border-t border-black/60" />
      <div className="flex justify-between text-[15px] font-bold"><span>GRAND TOTAL</span><span className="num">₹ {(h.INVVALUE ?? 0).toFixed(2)}</span></div>
      {paid && (
        <div className="mt-2">
          {paid.cash > 0 && row('Paid cash', paid.cash)}{paid.card > 0 && row('Paid card', paid.card)}{paid.upi > 0 && row('Paid UPI', paid.upi)}
          {paid.change > 0 && row('Change', paid.change)}
        </div>
      )}
      {!paid && p.upi && <div className="mt-3 flex flex-col items-center gap-1"><QRCodeSVG value={p.upi} size={110} /><span>Scan to pay via UPI</span></div>}
      <div className="mt-3 text-center">Thank you! Visit again.</div>
    </div>
  )
}

export function BillPanel({ tableId, kotIds, autoPrint, parcel, onDone, onClose }: {
  tableId: number; kotIds?: number[]; onDone?: (r: SettleResult) => void; onClose?: () => void
  /** print the bill (table -> bill due) as soon as it has loaded */
  autoPrint?: boolean
  /** shared takeaway table: no bill-due status, so no separate print step */
  parcel?: boolean
}) {
  const canPrint = useSession((s) => s.allowed('generateBill'))
  const canPay = useSession((s) => s.allowed('receivePayment'))
  const [p, setP] = useState<BillPreview | null>(null)
  const [disc, setDisc] = useState<number | null>(null)
  const [cash, setCash] = useState('')
  const [card, setCard] = useState('')
  const [upi, setUpi] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<SettleResult | null>(null)
  const [showReceipt, setShowReceipt] = useState(false)
  const [empty, setEmpty] = useState(false)
  const [split, setSplit] = useState(false)
  const printed = useRef(false)

  const load = useCallback(async () => {
    try {
      const r = await api.billPreview(tableId, disc ?? undefined, kotIds)
      setP(r); setEmpty(false)
      if (disc == null) setDisc(r.discPer)
    } catch (e: any) {
      if (e.status === 409) { setP(null); setEmpty(true) }
      else toast.err(e)
    }
  }, [tableId, disc, kotIds])
  useEffect(() => { void load() }, [load])
  useLive(['kot.new', 'kot.changed'], () => { if (!done) void load() })

  const total = p?.header.INVVALUE ?? 0
  const n = (s: string) => Math.max(0, Number(s) || 0)
  const paid = n(cash) + n(card) + n(upi)
  const short = Math.max(0, total - paid)
  const fill = (k: 'cash' | 'card' | 'upi') => {
    const rest = Math.max(0, total - (k !== 'cash' ? n(cash) : 0) - (k !== 'card' ? n(card) : 0) - (k !== 'upi' ? n(upi) : 0))
    ;({ cash: setCash, card: setCard, upi: setUpi })[k](String(rest))
  }

  async function print() {
    if (!p) return
    setBusy('print')
    try {
      await api.printBill(tableId, disc ?? 0)
      toast.ok(`Bill printed for ${p.table.code}`)
      setShowReceipt(true)
      const pages = await api.billPrintPages(tableId).catch(() => null)
      if (pages) void printOrFallback(pages, p.table.code, () => setTimeout(() => window.print(), 300))
      else setTimeout(() => window.print(), 300)
    } catch (e) { toast.err(e) } finally { setBusy(null) }
  }
  useEffect(() => {
    if (!autoPrint || !p || !canPrint || printed.current) return
    printed.current = true
    void print()
  })

  async function settle() {
    setBusy('pay')
    try {
      const r = await api.settle(tableId, { cash: n(cash), card: n(card), upi: n(upi), discPer: disc ?? 0, kotIds })
      setDone(r)
      toast.ok(`Paid · ${r.invNo}${r.change ? ` · change ${money(r.change)}` : ''}`)
      onDone?.(r)
    } catch (e) { toast.err(e) } finally { setBusy(null) }
  }

  if (split && p) {
    return <SplitBill p={p} tableId={tableId} discPer={disc ?? 0} kotIds={kotIds} canPay={canPay} onBack={() => setSplit(false)} onDone={onDone} onClose={onClose} />
  }
  if (done && p) {
    return (
      <div className="flex flex-col items-center gap-4 p-6">
        <div className="grid h-14 w-14 place-items-center rounded-full bg-free/20 text-free"><CheckCheck size={28} /></div>
        <div className="text-center"><div className="font-display text-2xl text-cream">Paid · {done.invNo}</div><div className="text-sand">{money(done.value)}{done.change ? ` · change ${money(done.change)}` : ''}</div></div>
        <Receipt p={{ ...p, header: done.header, lines: done.lines }} paid={done} />
        <div className="flex gap-2"><button className="btn-ghost" onClick={() => window.print()}><Printer size={16} /> Print receipt</button>{onClose && <button className="btn-primary" onClick={onClose}>Done</button>}</div>
      </div>
    )
  }
  if (!p) return <div className="grid h-40 place-items-center text-sand">{empty ? 'Nothing to bill on this table.' : <Spinner />}</div>

  const h = p.header
  return (
    <div className="grid gap-5 p-5 lg:grid-cols-[1fr_330px]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-sm text-sand">
          <span className="font-display text-xl text-cream">{p.table.code.toLowerCase() === 'parcel' ? 'Takeaway' : `Table ${p.table.code}`}</span>
          <span>· PAX {p.pax} · {p.waiter} · KOT {p.kotNoString}</span>
          {p.billPrintedAt && <span className="rounded-full bg-bill/15 px-2 py-0.5 text-xs text-bill">Bill printed</span>}
        </div>
        <div className="mt-3 max-h-[42vh] overflow-y-auto rounded-xl border border-line-soft">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-walnut text-left text-xs text-mute"><tr><th className="px-3 py-2 font-medium">Item</th><th className="px-2 text-right font-medium">Qty</th><th className="px-2 text-right font-medium">Rate</th><th className="px-3 text-right font-medium">Amount</th></tr></thead>
            <tbody className="divide-y divide-line-soft">
              {p.lines.map((l, i) => (
                <tr key={i}><td className="px-3 py-2 text-cream">{l.ItemName}{l.remarks && <div className="text-xs italic text-brass/80">{l.remarks}</div>}</td>
                  <td className="num px-2 text-right">{l.SVTPRODQTY}</td><td className="num px-2 text-right text-sand">{l.SVTPRODRATE.toFixed(0)}</td><td className="num px-3 text-right">{l.SVTPRODAMOUNT.toFixed(2)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="space-y-3">
        <div className="rounded-xl border border-line-soft bg-bark/70 p-4 text-sm">
          {[['Items', h.TOTBASICAMT], ['Food (taxable)', h.FOODTOT], ['Beverages', h.BARTOT], [`CGST ${h.CGSTPER}%`, h.CGSTAMT], [`SGST ${h.SGSTPER}%`, h.SGSTAMT]].map(([a, b]) => (
            <div key={String(a)} className="num flex justify-between py-0.5 text-sand"><span>{a}</span><span>{money(Number(b) || 0)}</span></div>
          ))}
          <div className="flex items-center justify-between py-1 text-sand">
            <span>Discount %</span>
            <input className="field !w-20 !py-1 text-right" type="number" min={0} max={100} value={disc ?? 0} onChange={(e) => setDisc(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
          </div>
          {(h.DISCAMT ?? 0) > 0 && <div className="num flex justify-between text-sand"><span>Discount</span><span>−{money(h.DISCAMT)}</span></div>}
          <div className="num flex justify-between text-sand"><span>Round off</span><span>{money(h.RNDOFFAMT ?? 0)}</span></div>
          <div className="num mt-2 flex justify-between border-t border-line pt-2 font-display text-2xl text-cream"><span>Total</span><span>{money(total, 0)}</span></div>
        </div>
        {!parcel && <button className="btn-ghost w-full" disabled={!canPrint || busy != null} onClick={print}>{busy === 'print' ? <Spinner /> : <Printer size={16} />} Print bill</button>}
        <button className="btn-ghost w-full" disabled={!canPay || busy != null} onClick={() => setSplit(true)}><Split size={16} /> Split bill</button>
        <div className="rounded-xl border border-line-soft bg-bark/70 p-4">
          <div className="label mb-2">Payment</div>
          {([['cash', 'Cash', Banknote, cash, setCash], ['card', 'Card', CreditCard, card, setCard], ['upi', 'UPI', QrCode, upi, setUpi]] as const).map(([k, label, Icon, v, set]) => (
            <div key={k} className="mb-2 flex items-center gap-2">
              <button onClick={() => fill(k)} className="chip w-[86px] justify-center !py-2" title={`Put the rest on ${label}`}><Icon size={14} />{label}</button>
              <input className="field num !py-2 text-right" inputMode="decimal" placeholder="0" value={v} onChange={(e) => set(e.target.value.replace(/[^0-9.]/g, ''))} />
            </div>
          ))}
          <div className="num flex justify-between text-sm"><span className="text-sand">{short > 0 ? 'Still due' : 'Change'}</span><span className={short > 0 ? 'text-bill' : 'text-free'}>{money(short > 0 ? short : paid - total)}</span></div>
          {n(upi) > 0 && p.upi && <div className="mt-3 flex justify-center rounded-xl bg-white p-3"><QRCodeSVG value={p.upi.replace(/am=[\d.]+/, `am=${n(upi).toFixed(2)}`)} size={130} /></div>}
          {n(upi) > 0 && !p.upi && <div className="mt-2 text-xs text-mute">Set UPI_VPA in backend/.env to show a payment QR.</div>}
          <button className="btn-primary mt-3 w-full !py-3" disabled={!canPay || short > 0.001 || busy != null} onClick={settle}>{busy === 'pay' ? <Spinner /> : <CheckCheck size={17} />} Receive {money(total, 0)}</button>
        </div>
      </div>
      <Modal open={showReceipt} onClose={() => setShowReceipt(false)} title="Bill preview"><div className="p-5"><Receipt p={p} /></div></Modal>
    </div>
  )
}
