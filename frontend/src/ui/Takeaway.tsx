/** Takeaway: parcel orders with a token. Send to Kitchen (pay at pickup) or Print Bill (pay now). */
import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { PackageCheck, Phone, ShoppingBag } from 'lucide-react'
import { api, money, type Token } from '../api'
import { useLiveTables } from '../store/live'
import { useSession } from '../store/session'
import { useLive } from '../ws'
import { BillPanel } from './BillPanel'
import { Empty, Modal, Spinner, ago, toast } from './kit'
import { OrderComposer, toCart, type Line } from './OrderComposer'

const TOKEN_STATUS: Record<Token['status'], [string, string]> = { C: ['Cooking', '#e5a823'], R: ['Ready', '#3b82f6'], D: ['Handed over', '#2bb3a8'], X: ['Cancelled', '#8f7f6f'] }

export function useTokens() {
  const [tokens, setTokens] = useState<Token[] | null>(null)
  const load = useCallback(async () => { try { setTokens(await api.tokens()) } catch (e) { toast.err(e) } }, [])
  useEffect(() => { void load() }, [load])
  useLive(['token.changed', 'kds.changed', 'bill.changed', 'kot.changed'], () => { void load() })
  return { tokens, load }
}

export default function Takeaway() {
  const { tables } = useLiveTables()
  const parcelId = tables.find((t) => t.isParcel)?.id ?? null
  const canBill = useSession((s) => s.can('quick-bill'))
  const { tokens, load } = useTokens()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [pickup, setPickup] = useState('')
  const [pay, setPay] = useState<{ no: number; kotIds: number[] } | null>(null)

  async function create(lines: Line[]) {
    const r = await api.newToken({ lines: toCart(lines), name, phone, pickupAt: pickup, payNow: false })
    toast.ok(`Token ${r.tokenNo} sent to the kitchen`)
    setName(''); setPhone(''); setPickup('')
    void load()
    return r
  }
  async function setStatus(t: Token, s: Token['status']) {
    try { await api.tokenStatus(t.id, s); void load() } catch (e) { toast.err(e) }
  }

  const live = (tokens ?? []).filter((t) => t.status === 'C' || t.status === 'R' || (!t.paid && t.status !== 'X'))
  const doneToday = (tokens ?? []).filter((t) => t.status === 'D').length

  return (
    <div className="flex h-full min-h-0 gap-3 p-3">
      <div className="min-w-0 flex-1">
        <OrderComposer
          tableId={null}
          extra={
            <div className="space-y-2 border-b border-line-soft px-4 py-3">
              <div className="grid grid-cols-2 gap-2">
                <input className="field !py-2" placeholder="Customer name" value={name} onChange={(e) => setName(e.target.value)} />
                <div className="relative"><Phone size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                  <input className="field !py-2 !pl-8" inputMode="tel" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^0-9+ ]/g, ''))} /></div>
              </div>
              <label className="flex items-center gap-2"><span className="label">Pickup</span>
                <input className="field !w-32 !py-1.5" type="time" value={pickup} onChange={(e) => setPickup(e.target.value)} />
              </label>
            </div>
          }
          onSend={async (lines) => { if (lines.length) await create(lines) }}
          onBill={canBill ? async (lines) => {
            if (!lines.length) return false
            const r = await create(lines)
            setPay({ no: r.tokenNo, kotIds: [r.kotId] })
          } : undefined}
        />
      </div>

      <div className="panel flex w-[320px] shrink-0 flex-col">
        <div className="flex items-center gap-2 border-b border-line-soft px-4 py-3">
          <ShoppingBag size={16} className="text-brass" /><span className="font-semibold text-cream">Token board</span>
          <span className="ml-auto text-xs text-mute">{doneToday} handed over today</span>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {!tokens && <div className="grid h-20 place-items-center"><Spinner /></div>}
          <AnimatePresence initial={false}>
            {live.map((t) => (
              <motion.div key={t.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className={`rounded-2xl border p-3 ${!t.paid ? 'border-bill/60 bg-bill/5' : 'border-line-soft bg-bark/70'}`}>
                <div className="flex items-center gap-3">
                  <span className="grid h-12 w-12 place-items-center rounded-xl font-display text-xl text-onaccent" style={{ background: TOKEN_STATUS[t.status][1] }}>{t.no}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-cream">{t.name || 'Walk-in'} {t.phone && <span className="text-xs font-normal text-mute">· {t.phone}</span>}</div>
                    <div className="text-xs text-sand">{TOKEN_STATUS[t.status][0]} · {ago(t.createdAt)}{t.pickupAt ? ` · pickup ${t.pickupAt}` : ''}</div>
                  </div>
                  <div className="text-right"><div className="num text-sm font-semibold text-brass">{money(t.amount, 0)}</div><div className={`text-[11px] font-bold ${t.paid ? 'text-free' : 'text-bill'}`}>{t.paid ? 'PAID' : 'UNPAID'}</div></div>
                </div>
                <div className="mt-2 truncate text-xs text-mute">{t.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</div>
                <div className="mt-2.5 flex gap-1.5">
                  {t.status === 'C' && <button className="btn-ghost flex-1 !py-2 text-xs" onClick={() => setStatus(t, 'R')}>Packed · ready</button>}
                  {!t.paid && canBill && <button className="btn-ghost flex-1 !py-2 text-xs" onClick={() => setPay({ no: t.no, kotIds: [t.kotId] })}>Print bill</button>}
                  {t.status === 'R' && <button className="btn-primary flex-1 !py-2 text-xs" disabled={!t.paid} onClick={() => setStatus(t, 'D')} title={t.paid ? '' : 'Record the payment first'}><PackageCheck size={14} /> Hand over</button>}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {tokens && !live.length && <Empty icon={<ShoppingBag size={26} />} title="No tokens waiting" sub="New parcel orders show up here." />}
        </div>
      </div>

      <Modal open={!!pay} onClose={() => setPay(null)} wide title={pay ? `Bill · Token ${pay.no}` : ''}>
        {pay && parcelId != null && <BillPanel tableId={parcelId} kotIds={pay.kotIds} parcel onDone={() => void load()} onClose={() => setPay(null)} />}
      </Modal>
    </div>
  )
}
