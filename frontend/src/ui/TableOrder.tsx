import { useCallback, useEffect, useState } from 'react'
import { Ban, Check, Flame } from 'lucide-react'
import { api, money, type KdsStatus, type TableOrder as TO } from '../api'
import { useSession } from '../store/session'
import { useLive } from '../ws'
import { Spinner, toast } from './kit'

const KDS: Record<KdsStatus, [string, string]> = {
  N: ['New', '#9b7bd8'], C: ['Cooking', '#e5a823'], R: ['Ready', '#3b82f6'], S: ['Served', '#2bb3a8'],
}

export function useTableOrder(tableId: number | null) {
  const [order, setOrder] = useState<TO | null>(null)
  const [loading, setLoading] = useState(false)
  const load = useCallback(async () => {
    if (tableId == null) { setOrder(null); return }
    setLoading(true)
    try { setOrder(await api.tableOrder(tableId)) } catch (e) { toast.err(e) } finally { setLoading(false) }
  }, [tableId])
  useEffect(() => { void load() }, [load])
  useLive(['tables.changed', 'kot.new', 'kot.changed', 'kds.changed', 'bill.changed'], () => { void load() })
  return { order, loading, reload: load }
}

export function TableOrderView({ tableId, compact }: { tableId: number; compact?: boolean }) {
  const { order, loading, reload } = useTableOrder(tableId)
  const canCancel = useSession((s) => s.allowed('cancelKot'))
  const [cancel, setCancel] = useState<{ kotId: number; itemId: number; name: string; max: number } | null>(null)
  const [qty, setQty] = useState(1)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  async function doCancel() {
    if (!cancel) return
    setBusy(true)
    try {
      await api.cancelKotItem(cancel.kotId, { itemId: cancel.itemId, qty, reason })
      toast.ok(`Cancelled ${qty} × ${cancel.name}`)
      setCancel(null); setReason('')
      await reload()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }

  if (!order) return <div className="grid h-24 place-items-center text-sand">{loading ? <Spinner /> : 'No order'}</div>
  if (!order.kots.length) return <div className="py-6 text-center text-sm text-mute">No KOTs sent for this table yet.</div>
  return (
    <div className="space-y-2.5">
      {order.kots.map((k) => (
        <div key={k.KOTID} className="rounded-xl border border-line-soft bg-bark/70">
          <div className="flex items-center gap-2 border-b border-line-soft px-3 py-2 text-xs">
            <span className="font-semibold text-cream">KOT {k.PrintKOTNO}</span>
            <span className="text-mute">{new Date(k.AddedOn).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
            <span className="text-mute">· {k.waiter}</span>
            <span className="num ml-auto text-sand">{money(k.amount, 0)}</span>
          </div>
          <div className="divide-y divide-line-soft">
            {k.lines.filter((l) => l.KotQty > 0).map((l) => {
              const [label, color] = KDS[l.kds ?? 'N']
              return (
                <div key={l.ItemID} className={`flex items-center gap-2 px-3 ${compact ? 'py-1.5' : 'py-2'}`}>
                  <span className="num w-7 text-right text-sm font-bold text-brass">{l.KotQty}×</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-cream">{l.ItemName}</div>
                    {l.Remarks && <div className="truncate text-xs italic text-brass/90">{l.Remarks}</div>}
                  </div>
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: `${color}22`, color }}>{label}</span>
                  {canCancel && (
                    <button title="Cancel item" aria-label={`Cancel ${l.ItemName}`} className="rounded-md p-1 text-mute hover:bg-bill/15 hover:text-bill"
                      onClick={() => { setCancel({ kotId: k.KOTID, itemId: l.ItemID, name: l.ItemName, max: l.KotQty }); setQty(1) }}>
                      <Ban size={14} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <div className="num flex justify-between px-1 pt-1 text-sm text-sand"><span>Running total</span><span className="font-semibold text-cream">{money(order.amount)}</span></div>
      {cancel && (
        <div className="rounded-xl border border-bill/40 bg-bill/10 p-3">
          <div className="text-sm text-cream">Cancel <b>{cancel.name}</b></div>
          <div className="mt-2 flex gap-2">
            <input className="field !w-20 !py-1.5" type="number" min={1} max={cancel.max} value={qty} onChange={(e) => setQty(Math.min(cancel.max, Math.max(1, Number(e.target.value) || 1)))} />
            <input className="field !py-1.5" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <button className="btn-ghost !py-1.5" onClick={() => setCancel(null)}>Keep</button>
            <button className="btn-danger !py-1.5" disabled={reason.trim().length < 2 || busy} onClick={doCancel}>{busy ? <Spinner /> : 'Cancel item'}</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Items already sent to the kitchen, as cards for the order panel. Cancel asks for a reason. */
export function SentItems({ order, reload }: { order: TO; reload: () => Promise<void> }) {
  const canCancel = useSession((s) => s.allowed('cancelKot'))
  const [cancel, setCancel] = useState<{ kotId: number; itemId: number; max: number } | null>(null)
  const [qty, setQty] = useState(1)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  async function doCancel(name: string) {
    if (!cancel) return
    setBusy(true)
    try {
      await api.cancelKotItem(cancel.kotId, { itemId: cancel.itemId, qty, reason })
      toast.ok(`Cancelled ${qty} × ${name}`)
      setCancel(null); setReason('')
      await reload()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }

  return (
    <>
      {order.kots.flatMap((k) => k.lines.filter((l) => l.KotQty > 0).map((l) => {
        const [label, color] = KDS[l.kds ?? 'N']
        const open = cancel?.kotId === k.KOTID && cancel.itemId === l.ItemID
        return (
          <div key={`${k.KOTID}-${l.ItemID}`} className="mb-1.5 rounded-xl border border-line-soft bg-walnut/60 p-2.5">
            <div className="text-[11px] font-semibold text-mute">KOT {k.PrintKOTNO}</div>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 text-sm font-semibold text-cream">{l.ItemName} <span className="num ml-1 rounded bg-bark px-1.5 text-xs text-sand">x{l.KotQty}</span></div>
              <span className="num text-sm font-semibold text-cream">{money(l.KOTAmt, 0)}</span>
            </div>
            {l.Remarks && <div className="text-xs text-sand">{l.Remarks}</div>}
            <div className="mt-1.5 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold" style={{ background: `${color}22`, color }}>
                {l.kds === 'C' ? <Flame size={11} /> : <Check size={11} />}{label} • {new Date(k.AddedOn).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
              </span>
              {canCancel && (
                <button className="ml-auto rounded-md p-1 text-mute hover:bg-bill/15 hover:text-bill" title="Cancel item" aria-label={`Cancel ${l.ItemName}`}
                  onClick={() => { setCancel({ kotId: k.KOTID, itemId: l.ItemID, max: l.KotQty }); setQty(1); setReason('') }}><Ban size={14} /></button>
              )}
            </div>
            {open && (
              <div className="mt-2 rounded-lg border border-bill/40 bg-bill/10 p-2">
                <div className="flex gap-2">
                  <input className="field !w-16 !py-1.5" type="number" min={1} max={cancel.max} value={qty} aria-label="Quantity to cancel"
                    onChange={(e) => setQty(Math.min(cancel.max, Math.max(1, Number(e.target.value) || 1)))} />
                  <input className="field !py-1.5 text-sm" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
                </div>
                <div className="mt-2 flex justify-end gap-2">
                  <button className="btn-ghost !py-1" onClick={() => setCancel(null)}>Keep</button>
                  <button className="btn !border !border-bill/50 !py-1 text-bill" disabled={reason.trim().length < 2 || busy} onClick={() => doCancel(l.ItemName)}>{busy ? <Spinner /> : 'Cancel item'}</button>
                </div>
              </div>
            )}
          </div>
        )
      }))}
    </>
  )
}
