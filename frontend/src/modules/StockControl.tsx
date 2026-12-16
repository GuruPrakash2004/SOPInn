/** Stock Control (basic): recipe costing, reorder watch. Food Wastage moved to its own top-level page. */
import { useEffect, useState } from 'react'
import { api, money } from '../api'
import { Empty, PageHeader, Segmented, Spinner, toast } from '../ui/kit'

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
  const [tab, setTab] = useState<'recipes' | 'reorder'>('recipes')
  return (
    <div className="p-5">
      <PageHeader title="Stock Control" sub="Recipe costing and reorder levels. Food Wastage is its own page now.">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'recipes', label: 'Recipes & cost' }, { value: 'reorder', label: 'Reorder watch' }]} />
      </PageHeader>
      {tab === 'recipes' ? <Recipes /> : <Reorder />}
    </div>
  )
}
