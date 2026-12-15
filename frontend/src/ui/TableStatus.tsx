/** Staff override of a table's status. Only changes that make sense for its current state are offered. */
import { useState } from 'react'
import { api, type TableAction, type TableLive } from '../api'
import { useLiveStore } from '../store/live'
import { useSession } from '../store/session'
import { Spinner, toast } from './kit'

export function TableStatus({ t }: { t: TableLive }) {
  const canBill = useSession((s) => s.allowed('generateBill'))
  const canCancel = useSession((s) => s.allowed('cancelKot'))
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  if (t.isParcel) return null

  const options: [TableAction, string][] = []
  if (t.state === 'free') options.push(['seat', 'Seat guests'])
  if (t.kots > 0) {
    if (t.state === 'cooking') options.push(['ready', 'Mark ready'])
    if (t.state === 'cooking' || t.state === 'ready') options.push(['served', 'Mark served'])
    if (t.state !== 'bill' && canBill) options.push(['bill', 'Bill due (print)'])
  }
  if (t.state === 'bill' && canBill) options.push(['reopen', 'Reopen order'])
  if (t.state !== 'free' && (t.kots === 0 || canCancel)) options.push(['free', t.kots ? 'Cancel order & free table' : 'Free table'])
  if (!options.length) return null

  async function apply(action: TableAction, why = '') {
    setBusy(true)
    try {
      await api.setTableStatus(t.id, action, why)
      toast.ok(`Table ${t.code} updated`)
      setAsking(false); setReason('')
      await useLiveStore.getState().refresh()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }

  return (
    <div>
      <select className="field !w-auto max-w-[150px] !rounded-lg !px-2 !py-1 text-xs" value="" disabled={busy} aria-label="Change table status"
        onChange={(e) => {
          const a = e.target.value as TableAction
          if (a === 'free' && t.kots) setAsking(true)
          else void apply(a)
        }}>
        <option value="" disabled>Status…</option>
        {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      {asking && (
        <div className="mt-2 min-w-[220px] rounded-xl border border-bill/40 bg-bill/10 p-2">
          <div className="text-xs text-cream">This cancels every dish on table {t.code}.</div>
          <input className="field mt-1.5 !py-1.5 text-sm" placeholder="Reason (required)" value={reason} autoFocus onChange={(e) => setReason(e.target.value)} />
          <div className="mt-1.5 flex justify-end gap-2">
            <button className="btn-ghost !py-1" onClick={() => setAsking(false)}>Keep</button>
            <button className="btn !border !border-bill/50 !py-1 text-bill" disabled={busy || reason.trim().length < 2} onClick={() => apply('free', reason)}>{busy ? <Spinner /> : 'Cancel order'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
