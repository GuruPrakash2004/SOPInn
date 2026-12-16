/**
 * User Master: grant or revoke module and KOT-action rights per user — the same
 * MstUserRights / MstUserRightsKOT rows the legacy app's user rights screen edits.
 * Admin only (enforced server-side too).
 */
import { useEffect, useState } from 'react'
import { ShieldCheck, Users } from 'lucide-react'
import { api } from '../api'
import { Empty, PageHeader, Spinner, toast } from '../ui/kit'

const MODULE_LABEL: Record<string, string> = {
  'smart-tables': 'Create Order', 'smart-kot': 'Smart KOT', 'kitchen-live': 'Kitchen Live',
  'quick-bill': 'Cashier', 'takeaway-express': 'Takeaway Express', 'stock-control': 'Stock Control / Food Wastage',
  'business-insights': 'Business Insights', masters: 'Masters', 'expense-entry': 'Expense Entry',
  'party-order': 'Party Order', 'production-issue': 'Production Issue', 'purchase-bill': 'Purchase Bill',
}
const MODULE_KEYS = Object.keys(MODULE_LABEL)
const ACTION_LABEL: Record<string, string> = {
  shiftTable: 'Shift table', receivePayment: 'Receive payment', generateBill: 'Generate bill',
  reprintKot: 'Reprint KOT', reprintBill: 'Reprint bill', cancelKot: 'Cancel KOT item', sendKot: 'Send KOT',
}
const ACTION_KEYS = Object.keys(ACTION_LABEL)

export default function UserMaster() {
  const [users, setUsers] = useState<{ UserID: number; LoginName: string; UserName: string }[] | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [rights, setRights] = useState<Awaited<ReturnType<typeof api.userRights>> | null>(null)
  const [draft, setDraft] = useState<{ modules: Record<string, boolean>; actions: Record<string, boolean> } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { api.users().then(setUsers).catch(toast.err) }, [])
  useEffect(() => {
    if (sel == null) { setRights(null); setDraft(null); return }
    setRights(null)
    api.userRights(sel).then((r) => { setRights(r); setDraft({ modules: { ...r.modules }, actions: { ...r.actions } }) }).catch(toast.err)
  }, [sel])

  async function save() {
    if (sel == null || !draft) return
    setBusy(true)
    try {
      await api.setUserRights(sel, draft)
      toast.ok('Rights updated')
      setRights(await api.userRights(sel))
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }

  const dirty = rights && draft && (JSON.stringify(rights.modules) !== JSON.stringify(draft.modules) || JSON.stringify(rights.actions) !== JSON.stringify(draft.actions))

  return (
    <div className="p-5">
      <PageHeader title="User Master" sub="Grant or revoke module and KOT-action rights per user, like the legacy app's user rights screen." />
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <div className="panel h-fit p-2">
          <div className="label flex items-center gap-1.5 px-3 py-2"><Users size={13} /> Users</div>
          {!users ? <Spinner /> : users.map((u) => (
            <button key={u.UserID} onClick={() => setSel(u.UserID)} className={`block w-full rounded-xl px-3 py-2 text-left text-sm ${sel === u.UserID ? 'bg-brass/15 text-cream' : 'text-sand hover:bg-walnut'}`}>
              {u.UserName} <span className="text-xs text-mute">({u.LoginName})</span>
            </button>
          ))}
          {users && !users.length && <Empty title="No users found" />}
        </div>
        <div className="min-w-0">
          {sel == null ? (
            <div className="panel grid h-40 place-items-center text-sm text-mute">Choose a user to manage rights</div>
          ) : !rights || !draft ? <Spinner /> : (
            <div className="panel p-5">
              <div className="mb-4 flex items-center gap-3">
                <div className="mr-auto">
                  <div className="font-semibold text-cream">{rights.user.UserName}</div>
                  <div className="text-xs text-mute">{rights.user.LoginName}</div>
                </div>
                {rights.isAdmin && <span className="flex items-center gap-1 rounded-full bg-free/15 px-2 py-1 text-xs text-free"><ShieldCheck size={13} /> Admin — always has full access</span>}
                <button className="btn-primary" disabled={!dirty || busy} onClick={save}>{busy && <Spinner />}Save</button>
              </div>
              {rights.isAdmin && <p className="mb-3 text-xs text-mute">Admin status comes from the login itself (UserID 1 or login "ADMIN"), not from these rows — the checkboxes below have no effect for this user.</p>}
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <div className="label mb-2">Modules</div>
                  <div className="space-y-1.5">
                    {MODULE_KEYS.map((m) => (
                      <label key={m} className="flex items-center gap-2 text-sm text-sand">
                        <input type="checkbox" checked={draft.modules[m] ?? false} onChange={(e) => setDraft({ ...draft, modules: { ...draft.modules, [m]: e.target.checked } })} />
                        {MODULE_LABEL[m]}
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="label mb-2">KOT actions</div>
                  <div className="space-y-1.5">
                    {ACTION_KEYS.map((a) => (
                      <label key={a} className="flex items-center gap-2 text-sm text-sand">
                        <input type="checkbox" checked={draft.actions[a] ?? false} onChange={(e) => setDraft({ ...draft, actions: { ...draft.actions, [a]: e.target.checked } })} />
                        {ACTION_LABEL[a]}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
