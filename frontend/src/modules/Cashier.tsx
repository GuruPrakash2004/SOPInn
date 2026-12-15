/** Cashier: bill the open tables and takeaway tokens, make a new bill, and reprint today's bills. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CheckCheck, Plus, Printer, Receipt as ReceiptIcon, Search, ShoppingBag } from 'lucide-react'
import { api, money, STATE_COLOR, type BillPreview, type Invoice, type SettleResult, type TableLive, type TodayBill } from '../api'
import { useLiveTables } from '../store/live'
import { useSession } from '../store/session'
import { useLive } from '../ws'
import { BillPanel, Receipt } from '../ui/BillPanel'
import { DirectBill } from '../ui/DirectBill'
import { Empty, Modal, PageHeader, Segmented, Spinner, ago, toast } from '../ui/kit'
import { useTokens } from '../ui/Takeaway'
import { matchTables } from '../ui/search'

/** Where a table stands for the cashier, most urgent first. */
function stage(t: TableLive): [number, string] {
  if (t.state === 'bill') return [0, 'Bill due']
  if (t.state === 'ready' || t.state === 'dining') return [1, 'Order completed']
  return [2, 'In kitchen']
}

function Reprint({ invId }: { invId: number }) {
  const [inv, setInv] = useState<Invoice | null>(null)
  useEffect(() => { api.invoice(invId).then(setInv).catch(toast.err) }, [invId])
  if (!inv) return <div className="grid h-40 place-items-center"><Spinner /></div>
  const h = inv.header
  const lines = inv.lines.map((l) => ({ ...l, SVTPRODQTY: l.INVQty, SVTPRODRATE: l.InvRate, SVTPRODAMOUNT: l.InvAmt }))
  const p = { table: { code: h.TblCode ?? '' }, company: inv.company, pax: h.NoOfPax, waiter: h.waiter, kotNoString: h.KotNoString, header: h, lines } as unknown as BillPreview
  const paid = { invNo: h.INVNO, cash: h.CASHAMT ?? 0, card: h.CARDAMT ?? 0, upi: h.UPIAMT ?? 0, change: 0 } as SettleResult
  const date = new Date(h.AddedOn).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <div className="flex flex-col items-center gap-4 p-5">
      <Receipt p={p} paid={paid} date={date} />
      <button className="btn-primary" onClick={() => window.print()}><Printer size={16} /> Print</button>
    </div>
  )
}

export default function Cashier() {
  const { tables } = useLiveTables()
  const { tokens, load: loadTokens } = useTokens()
  const canPay = useSession((s) => s.allowed('receivePayment'))
  const canReprint = useSession((s) => s.allowed('reprintBill'))
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<'due' | 'paid'>('due')
  const [bill, setBill] = useState<{ tableId: number; kotIds?: number[]; title: string; parcel?: boolean } | null>(null)
  const [direct, setDirect] = useState(false)
  const [paid, setPaid] = useState<TodayBill[] | null>(null)
  const [reprint, setReprint] = useState<TodayBill | null>(null)
  const [search, setSearch] = useState('')

  const loadPaid = useCallback(async () => { try { setPaid(await api.todayBills()) } catch (e) { toast.err(e) } }, [])
  useEffect(() => { void loadPaid() }, [loadPaid])
  useLive(['bill.changed'], () => { void loadPaid() })

  // newest order first
  const open = useMemo(() => tables.filter((t) => !t.isParcel && t.kots > 0)
    .sort((a, b) => (b.lastOrderAt ?? '').localeCompare(a.lastOrderAt ?? '')), [tables])
  const unpaid = (tokens ?? []).filter((t) => !t.paid && t.status !== 'X').sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const parcelId = tables.find((t) => t.isParcel)?.id

  // search by table, waiter or takeaway customer; in Paid today also by bill number, cashier, mode or amount
  const q = search.trim().toLowerCase()
  const has = (...values: unknown[]) => values.some((v) => String(v ?? '').toLowerCase().includes(q))
  const byTable = matchTables(open, q)
  const openFound = !q ? open : open.filter((t) => byTable.includes(t) || has(t.waiter))
  const unpaidFound = !q ? unpaid : unpaid.filter((t) => has(`token ${t.no}`, t.name, t.phone))
  const paidFound = !q ? paid : paid?.filter((b) => has(b.invNo, b.takeaway ? 'takeaway' : `table ${b.table}`, `t${b.table ?? ''}`, b.by,
    b.cash > 0 && 'cash', b.card > 0 && 'card', b.upi > 0 && 'upi', b.value.toFixed(2))) ?? null
  const paidShown = paidFound && [...paidFound].sort((a, b) => (b.time ?? '').localeCompare(a.time ?? '') || b.invId - a.invId)

  // tables and takeaway tokens share one grid, so the newest is first whichever it is
  const newest = [
    ...openFound.map((t) => ({ at: t.lastOrderAt ?? '', table: t, token: null })),
    ...unpaidFound.map((t) => ({ at: t.createdAt, table: null, token: t })),
  ].sort((a, b) => b.at.localeCompare(a.at))

  // Kitchen Live sends the cashier here for one table
  const asked = Number(params.get('table')) || null
  useEffect(() => {
    const t = open.find((x) => x.id === asked)
    if (!t) return
    setBill({ tableId: t.id, title: `Table ${t.code}` })
    setParams({}, { replace: true })
  }, [asked, open, setParams])

  const tableCard = (t: TableLive, rank: number, label: string) => (
                <button key={t.id} onClick={() => setBill({ tableId: t.id, title: `Table ${t.code}` })}
                  className={`panel p-4 text-left transition hover:-translate-y-0.5 ${rank === 1 ? '!border-free ring-2 ring-free/30' : rank === 0 ? '!border-bill/60' : ''}`}>
                  <div className="flex items-center gap-3">
                    <span className="grid h-12 w-12 place-items-center rounded-xl text-lg font-bold text-onaccent" style={{ background: STATE_COLOR[t.state] }}>{t.code}</span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-cream">Table {t.code}</div>
                      <div className={`text-xs font-bold ${rank === 1 ? 'text-free' : rank === 0 ? 'text-bill' : 'text-cooking'}`}>{label}</div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-2">
                    <span className="text-xs text-mute">PAX {t.pax} · {t.waiter} · {ago(t.since)}</span>
                    <span className="num font-display text-2xl text-cream">{money(t.amount, 0)}</span>
                  </div>
                </button>
  )
  const tokenCard = (t: (typeof unpaid)[number]) => (
              <button key={`tok-${t.id}`} disabled={parcelId == null}
                onClick={() => parcelId != null && setBill({ tableId: parcelId, kotIds: [t.kotId], title: `Token ${t.no}`, parcel: true })}
                className="panel !border-bill/60 p-4 text-left transition hover:-translate-y-0.5">
                <div className="flex items-center gap-3">
                  <span className="grid h-12 w-12 place-items-center rounded-xl bg-brass text-onaccent"><ShoppingBag size={20} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-cream">Token {t.no} · {t.name || 'Walk-in'}</div>
                    <div className="text-xs font-bold text-bill">Takeaway · unpaid</div>
                  </div>
                </div>
                <div className="mt-3 flex items-end justify-between"><span className="text-xs text-mute">{ago(t.createdAt)}</span><span className="num font-display text-2xl text-cream">{money(t.amount, 0)}</span></div>
              </button>
  )

  return (
    <div className="flex h-full flex-col p-5">
      <PageHeader title="Cashier" sub="Completed orders, new bills and everything billed today.">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
          <input className="field !w-64 !py-2 !pl-8 text-sm" placeholder={tab === 'due' ? 'Search table, waiter, token…' : 'Search bill, table, amount…'} aria-label="Search bills"
            value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setSearch('') }} />
        </div>
        <Segmented value={tab} onChange={setTab} options={[{ value: 'due', label: `To bill (${open.length + unpaid.length})` }, { value: 'paid', label: `Paid today (${paid?.length ?? 0})` }]} />
        {canPay && <button className="btn-primary" onClick={() => setDirect(true)}><Plus size={17} /> New bill</button>}
      </PageHeader>

      {tab === 'due' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(230px,1fr))]">
            {newest.map(({ table: t, token }) => {
              if (token) return tokenCard(token)
              const [rank, label] = stage(t!)
              return tableCard(t!, rank, label)
            })}
          </div>
          {!open.length && !unpaid.length && <Empty icon={<ReceiptIcon size={28} />} title="Nothing to bill" sub="Orders appear here as soon as they are sent to the kitchen." />}
          {!!(open.length || unpaid.length) && !openFound.length && !unpaidFound.length && <Empty icon={<Search size={28} />} title={`Nothing matches “${search.trim()}”`} />}
        </div>
      ) : (
        <div className="panel min-h-0 flex-1 overflow-y-auto">
          {!paid || !paidFound ? <div className="grid h-40 place-items-center"><Spinner /></div> : !paid.length ? (
            <Empty icon={<CheckCheck size={28} />} title="No bills yet today" />
          ) : !paidFound.length ? (
            <Empty icon={<Search size={28} />} title={`No bill matches “${search.trim()}”`} />
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-walnut text-left text-xs text-mute">
                <tr><th className="px-4 py-2.5">Bill</th><th>Table</th><th>Time</th><th>Paid by</th><th>Billed by</th><th className="text-right">Amount</th><th className="px-4" /></tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {paidShown!.map((b) => (
                  <tr key={b.invId} className="text-sand">
                    <td className="px-4 py-2.5 font-semibold text-cream">{b.invNo}</td>
                    <td>{b.takeaway ? 'Takeaway' : b.table}</td>
                    <td className="num">{b.time?.slice(0, 5)}</td>
                    <td>{[b.cash > 0 && 'Cash', b.card > 0 && 'Card', b.upi > 0 && 'UPI'].filter(Boolean).join(' + ') || '—'}</td>
                    <td>{b.by}</td>
                    <td className="num text-right font-semibold text-cream">{money(b.value)}</td>
                    <td className="px-4 py-1.5 text-right">{canReprint && <button className="btn-ghost !py-1.5 text-xs" onClick={() => setReprint(b)}><Printer size={14} /> Reprint</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <Modal open={!!bill} onClose={() => setBill(null)} wide title={bill ? `Bill · ${bill.title}` : ''}>
        {bill && <BillPanel tableId={bill.tableId} kotIds={bill.kotIds} parcel={bill.parcel} onDone={() => { void loadPaid(); void loadTokens() }} onClose={() => setBill(null)} />}
      </Modal>
      <Modal open={!!reprint} onClose={() => setReprint(null)} title={reprint ? `Bill ${reprint.invNo}` : ''}>
        {reprint && <Reprint invId={reprint.invId} />}
      </Modal>
      <DirectBill open={direct} onClose={() => { setDirect(false); void loadPaid() }} />
    </div>
  )
}
