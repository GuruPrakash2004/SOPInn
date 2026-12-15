/** Stock Control (basic): recipe costing, reorder watch, food wastage (doc-designer document 206). */
import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash } from 'lucide-react'
import { api, money, type DocSchema, type MenuItem } from '../api'
import { compute } from '../docformula'
import { Empty, PageHeader, Segmented, Spinner, toast } from '../ui/kit'
import { useMenu } from '../ui/OrderComposer'

const REASONS = ['Spoilage', 'Breakage', 'Internal use', 'Count mismatch', 'Returned']

function Wastage() {
  const menu = useMenu(null)
  const [schema, setSchema] = useState<DocSchema | null>(null)
  const [data, setData] = useState<Awaited<ReturnType<typeof api.wastage>> | null>(null)
  const [lines, setLines] = useState<{ item: MenuItem | null; q: string; qty: number; reason: string; note: string }[]>([{ item: null, q: '', qty: 1, reason: REASONS[0], note: '' }])
  const [outlet, setOutlet] = useState('')
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => api.wastage().then(setData).catch(toast.err)
  useEffect(() => { void load(); api.docSchema(206).then(setSchema).catch(() => {}) }, [])

  // live totals from the designer's own formulas (TOTQTY = SVTCOLSUM(#SVTPRODQTY#), TOTWASTEAMT = SVTCOLSUM(#WAMT#))
  const totals = useMemo(() => schema ? compute(schema.fields, {}, lines.filter((l) => l.item).map((l) => ({ SVTPRODQTY: l.qty, WAMT: (l.item!.rate || 0) * l.qty }))) : null, [schema, lines])

  async function post() {
    const ok = lines.filter((l) => l.item && l.qty > 0)
    if (!ok.length) return
    setBusy(true)
    try {
      const r = await api.postWastage({ outlet, remarks, lines: ok.map((l) => ({ itemId: l.item!.id, qty: l.qty, reason: l.reason, note: l.note })) })
      toast.ok(`Wastage entry ${r.wstgNo} posted`)
      setLines([{ item: null, q: '', qty: 1, reason: REASONS[0], note: '' }]); setRemarks('')
      void load()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
      <section className="panel p-5">
        <div className="mb-1 font-semibold text-cream">New wastage entry</div>
        <div className="mb-4 text-xs text-mute">Document 206 · {schema?.docName ?? 'Food Wastage'} · every entry needs a reason</div>
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_70px_130px_auto] items-start gap-2">
              <div className="relative">
                <input className="field !py-2" list={`w-items-${i}`} placeholder="Item" value={l.item ? l.item.name : l.q}
                  onChange={(e) => {
                    const it = menu?.items.find((m) => m.name === e.target.value) ?? null
                    setLines((ls) => ls.map((x, k) => (k === i ? { ...x, q: e.target.value, item: it } : x)))
                  }} />
                <datalist id={`w-items-${i}`}>{menu?.items.filter((m) => m.name.toLowerCase().includes((l.q || '').toLowerCase())).slice(0, 40).map((m) => <option key={m.id} value={m.name} />)}</datalist>
                <input className="field mt-1.5 !py-1.5 text-xs" placeholder="Note (optional)" value={l.note} onChange={(e) => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)))} />
              </div>
              <input className="field !py-2" type="number" min={0.1} step={0.1} value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, qty: Number(e.target.value) || 0 } : x)))} aria-label="Quantity" />
              <select className="field !py-2" value={l.reason} onChange={(e) => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, reason: e.target.value } : x)))} aria-label="Reason">
                {REASONS.map((r) => <option key={r}>{r}</option>)}
              </select>
              <button className="btn-ghost !px-2.5 !py-2" aria-label="Remove line" onClick={() => setLines((ls) => ls.length > 1 ? ls.filter((_, k) => k !== i) : ls)}><Trash size={14} /></button>
            </div>
          ))}
        </div>
        <button className="chip mt-3" onClick={() => setLines((ls) => [...ls, { item: null, q: '', qty: 1, reason: REASONS[0], note: '' }])}><Plus size={13} /> Add line</button>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <input className="field !py-2" placeholder="Outlet" maxLength={25} value={outlet} onChange={(e) => setOutlet(e.target.value)} />
          <input className="field !py-2" placeholder="Remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </div>
        <div className="mt-4 flex items-center justify-between">
          <div className="num text-sm text-sand">Qty <b className="text-cream">{totals?.TOTQTY ?? 0}</b> · Value <b className="text-cream">{money(totals?.TOTWASTEAMT ?? 0)}</b></div>
          <button className="btn-primary" disabled={busy || !lines.some((l) => l.item)} onClick={post}>{busy && <Spinner />}Post adjustment</button>
        </div>
      </section>
      <section className="panel p-5">
        <div className="mb-3 flex items-center justify-between"><div className="font-semibold text-cream">Last 30 days</div><div className="num text-sm text-bill">{money(data?.total ?? 0, 0)}</div></div>
        {data?.byReason.length ? (
          <div className="mb-4 space-y-2">
            {data.byReason.map((r) => (
              <div key={r.reason} className="text-sm">
                <div className="flex justify-between"><span className="text-cream">{r.reason}</span><span className="num text-sand">{money(r.value, 0)}</span></div>
                <div className="mt-1 h-2 rounded-full bg-walnut"><div className="h-2 rounded-full bg-[var(--viz-1)]" style={{ width: `${(r.value / Math.max(1, data.total)) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        ) : null}
        <div className="max-h-[46vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-mute"><tr><th className="py-1">Date</th><th>Item</th><th className="px-3 text-right">Qty</th><th>Reason</th><th className="text-right">Value</th></tr></thead>
            <tbody className="divide-y divide-line-soft">
              {data?.rows.map((r, i) => <tr key={i}><td className="py-1.5 text-mute">{new Date(r.WSTGDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</td><td className="text-cream">{r.ItemName}</td><td className="num px-3 text-right">{r.WSTGQty}</td><td className="text-xs text-sand">{r.RMKS}</td><td className="num text-right">{money(r.WAMT, 0)}</td></tr>)}
            </tbody>
          </table>
          {data && !data.rows.length && <Empty title="No wastage recorded" sub="Entries posted here roll up into the reason breakdown." />}
        </div>
      </section>
    </div>
  )
}

function Recipes() {
  const [bom, setBom] = useState<any[] | null>(null)
  const [sel, setSel] = useState(0)
  useEffect(() => { api.bom().then(setBom).catch(toast.err) }, [])
  if (!bom) return <div className="grid h-40 place-items-center"><Spinner /></div>
  if (!bom.length) return <Empty title="No recipes yet" sub="Recipes (Bill of Materials) from the legacy master appear here." />
  const b = bom[sel]
  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      <div className="panel p-2">
        {bom.map((r, i) => <button key={r.BOMID} onClick={() => setSel(i)} className={`block w-full rounded-xl px-3 py-2.5 text-left text-sm ${i === sel ? 'bg-brass/15 text-cream' : 'text-sand hover:bg-walnut'}`}>{r.ItemName}</button>)}
      </div>
      <div className="panel p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="font-display text-2xl text-cream">{b.ItemName}</div>
          <span className="chip">Food cost <b className="num text-cream">{money(b.foodCost)}</b></span>
          <span className="chip">Sell price <b className="num text-cream">{money(b.ITEMRATE)}</b></span>
          {b.margin != null && <span className="chip">Margin <b className="num text-cream">{b.margin}%</b></span>}
        </div>
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-xs text-mute"><tr><th className="py-1">Ingredient</th><th className="text-right">Qty / plate</th><th className="text-right">Unit cost</th><th className="text-right">Line cost</th></tr></thead>
          <tbody className="num divide-y divide-line-soft">
            {b.lines.map((l: any) => <tr key={l.ItemID}><td className="py-1.5 text-cream">{l.ItemName}</td><td className="text-right">{l.Qty} {l.UOMCode}</td><td className="text-right">{money(l.PURRATE)}</td><td className="text-right">{money(l.cost)}</td></tr>)}
          </tbody>
        </table>
        <div className="mt-3 text-xs text-mute">Unit costs come from the item's purchase rate; set them in Masters → Item Master.</div>
      </div>
    </div>
  )
}

function Reorder() {
  const [d, setD] = useState<{ items: any[]; stockTracked: boolean } | null>(null)
  useEffect(() => { api.reorder().then(setD).catch(toast.err) }, [])
  if (!d) return <div className="grid h-40 place-items-center"><Spinner /></div>
  return (
    <div className="panel p-5">
      {!d.stockTracked && <div className="mb-4 rounded-xl border border-cooking/40 bg-cooking/10 px-4 py-3 text-sm text-[#f3d27a]">Live stock is not tracked in this database yet (no stock ledger rows). The list shows every item with a reorder or minimum level, so purchasing can be planned.</div>}
      {d.items.length ? (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-mute"><tr><th className="py-1">Item</th><th>Group</th><th className="text-right">Min</th><th className="text-right">Reorder at</th><th className="text-right">Reorder qty</th><th className="text-right">Purchase rate</th></tr></thead>
          <tbody className="num divide-y divide-line-soft">{d.items.map((r) => <tr key={r.ItemID}><td className="py-1.5 text-cream">{r.ItemName}</td><td className="text-sand">{r.grp}</td><td className="text-right">{r.MINLEVEL}</td><td className="text-right">{r.ROL}</td><td className="text-right">{r.ROQ}</td><td className="text-right">{money(r.PURRATE)}</td></tr>)}</tbody>
        </table>
      ) : <Empty title="No reorder levels set" sub="Set minimum / reorder levels in Masters → Item Master (doc-designer fields MINLEVEL, ROL)." />}
    </div>
  )
}

export default function StockControl() {
  const [tab, setTab] = useState<'wastage' | 'recipes' | 'reorder'>('wastage')
  return (
    <div className="p-5">
      <PageHeader title="Stock Control" sub="Recipes, reorder levels and wastage with a reason for every entry.">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'wastage', label: 'Wastage' }, { value: 'recipes', label: 'Recipes & cost' }, { value: 'reorder', label: 'Reorder watch' }]} />
      </PageHeader>
      {tab === 'wastage' ? <Wastage /> : tab === 'recipes' ? <Recipes /> : <Reorder />}
    </div>
  )
}
