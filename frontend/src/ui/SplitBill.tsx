/**
 * Split bill. By amount / equally (or by guests): ONE GST invoice, paid in shares.
 * By items: a separate invoice for each bill, all written together by the server.
 */
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CheckCheck, Minus, Plus, Printer, Trash, Users } from 'lucide-react'
import { api, money, type BillHeader, type BillLine, type BillPreview, type SettleResult } from '../api'
import { Receipt } from './BillPanel'
import { Segmented, Spinner, toast } from './kit'

type Mode = 'items' | 'amount' | 'equal'
type Pay = 'cash' | 'card' | 'upi'
type Paid = SettleResult & { kotNoString?: string }

const keyOf = (l: BillLine) => `${l.KotID}:${l.ItemID}`
const round2 = (v: number) => Math.round(v * 100) / 100

/** `total` in `n` near-equal whole-rupee shares. */
const equalShares = (total: number, n: number) => {
  const base = Math.floor(total / n)
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? round2(total - base * (n - 1)) : base))
}

function PayPick({ value, onChange }: { value: Pay; onChange: (v: Pay) => void }) {
  return <Segmented size="sm" value={value} onChange={onChange} options={[{ value: 'cash', label: 'Cash' }, { value: 'card', label: 'Card' }, { value: 'upi', label: 'UPI' }]} />
}

function Totals({ sub, gst, total }: { sub: number; gst: number; total: number }) {
  return (
    <div className="num text-sm">
      <div className="flex justify-between text-sand"><span>Subtotal</span><span>{money(sub)}</span></div>
      <div className="flex justify-between text-sand"><span>GST</span><span>{money(gst)}</span></div>
      <div className="mt-1 flex justify-between border-t border-line pt-1 text-lg font-bold text-cream"><span>Total</span><span>{money(total)}</span></div>
    </div>
  )
}

export default function SplitBill({ p, tableId, discPer, kotIds, canPay, onBack, onDone, onClose }: {
  p: BillPreview; tableId: number; discPer: number; kotIds?: number[]; canPay: boolean
  onBack: () => void; onDone?: (r: SettleResult) => void; onClose?: () => void
}) {
  const h = p.header
  const total = h.INVVALUE ?? 0
  const [mode, setMode] = useState<Mode>('items')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<Paid[] | null>(null)
  const [shown, setShown] = useState(0)

  // by items: alloc[bill][lineKey] = quantity on that bill
  const [alloc, setAlloc] = useState<Record<string, number>[]>([{}, {}])
  const [pays, setPays] = useState<Pay[]>(['cash', 'cash'])
  const [heads, setHeads] = useState<BillHeader[]>([])
  // by amount / equally
  const [shares, setShares] = useState<{ amount: string; pay: Pay }[]>(() => equalShares(total, Math.max(2, p.pax)).map((a) => ({ amount: String(a), pay: 'cash' })))
  const [count, setCount] = useState(Math.max(2, p.pax))
  const [each, setEach] = useState('')

  // a changed order (new KOT, cancelled item) starts the split again
  const signature = p.lines.map((l) => `${keyOf(l)}x${l.SVTPRODQTY}`).join()
  useEffect(() => { setAlloc((a) => a.map(() => ({}))) }, [signature])
  useEffect(() => {
    if (mode === 'equal') setShares(equalShares(total, count).map((a) => ({ amount: String(a), pay: 'cash' })))
  }, [mode, count, total])

  const lineOf = useMemo(() => new Map(p.lines.map((l) => [keyOf(l), l])), [p.lines])
  const toShares = (bill: Record<string, number>) => Object.entries(bill).filter(([, q]) => q > 0).map(([k, qty]) => {
    const l = lineOf.get(k)!
    return { kotId: l.KotID, itemId: l.ItemID, qty }
  })
  const onBills = (k: string) => alloc.reduce((a, b) => a + (b[k] ?? 0), 0)
  const unassigned = p.lines.reduce((a, l) => a + Math.max(0, l.SVTPRODQTY - onBills(keyOf(l))), 0)

  useEffect(() => {
    if (mode !== 'items') return
    const t = setTimeout(() => {
      const bills = alloc.map((b) => toShares(b).filter((s) => lineOf.has(`${s.kotId}:${s.itemId}`)))
      api.splitPreview(tableId, { bills, discPer, kotIds }).then(setHeads).catch(toast.err)
    }, 200)
    return () => clearTimeout(t)
  }, [mode, alloc, discPer, lineOf]) // eslint-disable-line react-hooks/exhaustive-deps

  const move = (bill: number, l: BillLine, delta: number) => {
    const k = keyOf(l)
    setAlloc((all) => {
      const free = l.SVTPRODQTY - all.reduce((a, b) => a + (b[k] ?? 0), 0)
      const next = Math.max(0, (all[bill][k] ?? 0) + Math.min(delta, free))
      return all.map((b, i) => (i === bill ? { ...b, [k]: round2(next) } : b))
    })
  }

  const sum = round2(shares.reduce((a, s) => a + (Number(s.amount) || 0), 0))
  const left = round2(total - sum)
  const gstAll = (h.CGSTAMT ?? 0) + (h.SGSTAMT ?? 0)
  const itemsReady = unassigned < 1e-6 && alloc.every((b) => toShares(b).length > 0) && heads.length === alloc.length
  const sharesReady = Math.abs(left) < 0.005 && shares.length > 1 && shares.every((s) => Number(s.amount) > 0)
  const ready = mode === 'items' ? itemsReady : sharesReady

  function splitEvery() {
    const v = Number(each)
    if (!(v > 0) || v >= total) return toast.info(`Enter an amount below ${money(total, 0)}`)
    if (total / v > 20) return toast.info('That makes more than 20 shares')
    const list: number[] = []
    for (let rest = total; rest > 0.005; rest = round2(rest - v)) list.push(Math.min(v, rest))
    setShares(list.map((a) => ({ amount: String(round2(a)), pay: 'cash' })))
  }

  async function settle() {
    setBusy(true)
    try {
      if (mode === 'items') {
        const bills = alloc.map((b, i) => {
          const value = heads[i]?.INVVALUE ?? 0
          return { lines: toShares(b), cash: 0, card: 0, upi: 0, [pays[i]]: value }
        })
        const r = await api.splitSettle(tableId, { bills, discPer, kotIds })
        setDone(r)
        toast.ok(`Paid · ${r.length} bills`)
        onDone?.(r[0])
      } else {
        const by = { cash: 0, card: 0, upi: 0 }
        for (const s of shares) by[s.pay] = round2(by[s.pay] + Number(s.amount))
        const r = await api.settle(tableId, { ...by, discPer, kotIds })
        setDone([r])
        toast.ok(`Paid · ${r.invNo}`)
        onDone?.(r)
      }
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }

  if (done) {
    const r = done[Math.min(shown, done.length - 1)]
    return (
      <div className="flex flex-col items-center gap-4 p-6">
        <div className="grid h-14 w-14 place-items-center rounded-full bg-free/20 text-free"><CheckCheck size={28} /></div>
        <div className="font-display text-2xl text-cream">{done.length > 1 ? `${done.length} bills paid` : `Paid · ${r.invNo} · ${shares.length} shares`}</div>
        {done.length > 1 && <Segmented size="sm" value={String(shown)} onChange={(v) => setShown(Number(v))} options={done.map((d, i) => ({ value: String(i), label: `Bill ${i + 1} · ${money(d.value, 0)}` }))} />}
        <Receipt p={{ ...p, header: r.header, lines: r.lines, kotNoString: r.kotNoString ?? p.kotNoString }} paid={r} />
        <div className="flex gap-2"><button className="btn-ghost" onClick={() => window.print()}><Printer size={16} /> Print this receipt</button>{onClose && <button className="btn-primary" onClick={onClose}>Done</button>}</div>
      </div>
    )
  }

  return (
    <div className="space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-ghost !px-3 !py-2" onClick={onBack}><ArrowLeft size={16} /> Bill</button>
        <Segmented value={mode} onChange={setMode} options={[{ value: 'items', label: 'By items' }, { value: 'amount', label: 'By amount' }, { value: 'equal', label: 'Equally' }]} />
        <div className="ml-auto text-right text-sm text-sand">
          <div>Table {p.table.code} · KOT {p.kotNoString} · PAX {p.pax}</div>
          <div className="num text-lg font-bold text-cream">Order value {money(total)}</div>
        </div>
      </div>

      {mode === 'items' ? (
        <>
          <div className="flex items-center gap-3 text-sm">
            <span className={unassigned > 0 ? 'text-bill' : 'text-free'}>{unassigned > 0 ? `${round2(unassigned)} item(s) still to assign` : 'All items assigned'}</span>
            <button className="chip ml-auto" disabled={alloc.length >= 20} onClick={() => { setAlloc((a) => [...a, {}]); setPays((x) => [...x, 'cash']) }}><Plus size={13} /> Add bill</button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-line-soft">
            <table className="w-full text-sm">
              <thead className="bg-walnut text-xs text-mute">
                <tr><th className="px-3 py-2 text-left font-medium">Item</th><th className="px-2 font-medium">Left</th>
                  {alloc.map((_, i) => <th key={i} className="min-w-[110px] px-2 font-semibold text-cream">Bill {i + 1}
                    {alloc.length > 2 && <button className="ml-1 align-middle text-mute hover:text-bill" aria-label={`Remove bill ${i + 1}`}
                      onClick={() => { setAlloc((a) => a.filter((_, k) => k !== i)); setPays((x) => x.filter((_, k) => k !== i)); setHeads([]) }}><Trash size={12} /></button>}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {p.lines.map((l) => {
                  const free = round2(l.SVTPRODQTY - onBills(keyOf(l)))
                  return (
                    <tr key={keyOf(l)}>
                      <td className="px-3 py-2 text-cream">{l.ItemName}<div className="num text-xs text-mute">{money(l.SVTPRODRATE)} × {l.SVTPRODQTY} · KOT {l.KOTNo}</div></td>
                      <td className={`num px-2 text-center font-bold ${free > 0 ? 'text-bill' : 'text-mute'}`}>{free}</td>
                      {alloc.map((b, i) => (
                        <td key={i} className="px-2 text-center">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-coal p-0.5">
                            <button className="grid h-7 w-7 place-items-center rounded-md hover:bg-walnut disabled:opacity-30" disabled={!b[keyOf(l)]} onClick={() => move(i, l, -1)} aria-label={`Less ${l.ItemName} on bill ${i + 1}`}><Minus size={13} /></button>
                            <span className="num w-6 font-bold">{b[keyOf(l)] ?? 0}</span>
                            <button className="grid h-7 w-7 place-items-center rounded-md hover:bg-walnut disabled:opacity-30" disabled={free <= 0} onClick={() => move(i, l, 1)} aria-label={`More ${l.ItemName} on bill ${i + 1}`}><Plus size={13} /></button>
                          </span>
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {alloc.map((_, i) => {
              const b = heads[i] ?? {}
              return (
                <div key={i} className="rounded-xl border border-line-soft bg-bark/70 p-3">
                  <div className="mb-2 flex items-center justify-between"><span className="font-semibold text-cream">Bill {i + 1}</span><PayPick value={pays[i]} onChange={(v) => setPays((x) => x.map((y, k) => (k === i ? v : y)))} /></div>
                  <Totals sub={b.TOTBASICAMT ?? 0} gst={(b.CGSTAMT ?? 0) + (b.SGSTAMT ?? 0)} total={b.INVVALUE ?? 0} />
                </div>
              )
            })}
          </div>
          <div className="text-xs text-mute">Each bill is a separate GST invoice and is rounded on its own, so the bills may add up to a rupee or so more or less than the order value.</div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {mode === 'equal' ? (
              <>
                <span className="text-sand">Shares</span>
                <input className="field !w-20 !py-1.5" type="number" min={2} max={20} value={count} onChange={(e) => setCount(Math.min(20, Math.max(2, Number(e.target.value) || 2)))} />
                <button className="chip" onClick={() => setCount(Math.min(20, Math.max(2, p.pax)))}><Users size={13} /> By PAX ({p.pax})</button>
              </>
            ) : (
              <>
                <span className="text-sand">Split every ₹</span>
                <input className="field !w-28 !py-1.5" inputMode="decimal" value={each} onChange={(e) => setEach(e.target.value.replace(/[^0-9.]/g, ''))} />
                <button className="chip" onClick={splitEvery}>Apply</button>
                <button className="chip" disabled={shares.length >= 20} onClick={() => setShares((s) => [...s, { amount: left > 0 ? String(left) : '', pay: 'cash' }])}><Plus size={13} /> Add share</button>
              </>
            )}
            <span className={`num ml-auto ${Math.abs(left) < 0.005 ? 'text-free' : 'text-bill'}`}>{Math.abs(left) < 0.005 ? 'Matches the total' : left > 0 ? `${money(left)} still to share` : `${money(-left)} too much`}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shares.map((s, i) => {
              const amt = Number(s.amount) || 0
              const gst = total ? (gstAll * amt) / total : 0
              return (
                <div key={i} className="rounded-xl border border-line-soft bg-bark/70 p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="mr-auto font-semibold text-cream">Bill {i + 1}</span>
                    <PayPick value={s.pay} onChange={(v) => setShares((x) => x.map((y, k) => (k === i ? { ...y, pay: v } : y)))} />
                    {mode === 'amount' && shares.length > 2 && <button className="text-mute hover:text-bill" aria-label={`Remove share ${i + 1}`} onClick={() => setShares((x) => x.filter((_, k) => k !== i))}><Trash size={13} /></button>}
                  </div>
                  {mode === 'amount' && <input className="field num mb-2 !py-1.5 text-right" inputMode="decimal" value={s.amount} aria-label={`Amount of bill ${i + 1}`}
                    onChange={(e) => setShares((x) => x.map((y, k) => (k === i ? { ...y, amount: e.target.value.replace(/[^0-9.]/g, '') } : y)))} />}
                  <Totals sub={amt - gst} gst={gst} total={amt} />
                </div>
              )
            })}
          </div>
          <div className="text-xs text-mute">One GST invoice for the whole order, paid in these shares. Subtotal and GST per share are shown in proportion.</div>
        </>
      )}

      <button className="btn-primary w-full !py-3" disabled={!canPay || !ready || busy} onClick={settle}>
        {busy ? <Spinner /> : <CheckCheck size={17} />} {mode === 'items' ? `Receive payment · ${alloc.length} bills` : `Receive ${money(total, 0)} · 1 invoice`}
      </button>
    </div>
  )
}
