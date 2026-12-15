/**
 * Masters, rendered by the doc-designer metadata: each master's form is built from
 * UtlTransactions (standard columns) + UtlDocDsgrFlds (designer fields: caption, type,
 * mandatory, list, combo, formula). Plus the Item Master with rates per price category.
 */
import { useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Search } from 'lucide-react'
import { api, money, type DocField, type DocInfo, type MasterRows } from '../api'
import { useLiveStore } from '../store/live'
import { useSession } from '../store/session'
import { Empty, Modal, PageHeader, Spinner, toast } from '../ui/kit'
import { clearMenuCache } from '../ui/OrderComposer'

function FieldInput({ docId, f, value, onChange }: { docId: number; f: DocField | null; value: any; onChange: (v: any) => void }) {
  const [opts, setOpts] = useState<{ value: any; label: string }[] | null>(null)
  useEffect(() => { if (f?.combo) api.docCombo(docId, f.code).then(setOpts).catch(() => setOpts([])) }, [docId, f])
  if (f?.list) return <select className="field !py-2" value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="" />{f.list.map((o) => <option key={o}>{o}</option>)}</select>
  if (f?.combo) return <select className="field !py-2" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}><option value="" />{opts?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
  if (f?.dataType === 'Date') return <input className="field !py-2" type="date" value={value ? String(value).slice(0, 10) : ''} onChange={(e) => onChange(e.target.value)} />
  return <input className="field !py-2" type={f?.dataType === 'Numeric' ? 'number' : 'text'} maxLength={f?.width || undefined} readOnly={f?.readOnly} value={value ?? ''} onChange={(e) => onChange(f?.dataType === 'Numeric' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
}

function SimpleMaster({ doc }: { doc: DocInfo }) {
  const [m, setM] = useState<MasterRows | null>(null)
  const [edit, setEdit] = useState<{ id: number | null; values: Record<string, any>; inactive: boolean } | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => api.masterRows(doc.docId).then(setM).catch(toast.err)
  useEffect(() => { setM(null); void load() }, [doc.docId]) // eslint-disable-line react-hooks/exhaustive-deps

  const fieldMeta = (col: string) => m?.doc.fields.find((f) => f.code.toUpperCase() === col.toUpperCase()) ?? null
  const caption = (col: string) => (col === m?.codeField ? 'Code' : fieldMeta(col)?.caption ?? col)
  const rows = useMemo(() => (m?.rows ?? []).filter((r) => !q.trim() || m!.fields.some((f) => String(r[f] ?? '').toLowerCase().includes(q.trim().toLowerCase()))), [m, q])

  async function save() {
    if (!edit || !m) return
    setBusy(true)
    try {
      if (edit.id == null) await api.masterCreate(doc.docId, edit.values, edit.inactive)
      else await api.masterUpdate(doc.docId, edit.id, edit.values, edit.inactive)
      toast.ok('Saved')
      setEdit(null)
      void load()
      if (doc.docId === 40) void useLiveStore.getState().refresh()   // new tables appear on the floor plan
      clearMenuCache()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }

  if (!m) return <div className="grid h-40 place-items-center"><Spinner /></div>
  return (
    <div className="panel p-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <div className="font-semibold text-cream">{doc.name} <span className="text-mute">({m.rows.length})</span></div>
          <div className="text-xs text-mute">Document {doc.docId} · table {doc.hdrTable} · {m.doc.fields.length} designer field{m.doc.fields.length === 1 ? '' : 's'}</div>
        </div>
        <div className="relative"><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" /><input className="field !w-52 !py-2 !pl-8" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <button className="btn-primary" onClick={() => setEdit({ id: null, values: {}, inactive: false })}><Plus size={16} /> Add</button>
      </div>
      <div className="max-h-[60vh] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-bark text-left text-xs text-mute"><tr>{m.fields.map((f) => <th key={f} className="px-2 py-2 font-medium">{caption(f)}</th>)}<th className="px-2">Status</th><th /></tr></thead>
          <tbody className="divide-y divide-line-soft">
            {rows.map((r) => {
              const inactive = String(r.Inactive ?? r.InActive ?? 'N').toUpperCase() === 'Y'
              return (
                <tr key={r[m.idField]} className={inactive ? 'opacity-50' : ''}>
                  {m.fields.map((f) => <td key={f} className="px-2 py-2 text-cream">{String(r[f] ?? '')}</td>)}
                  <td className="px-2"><span className={`rounded-full px-2 py-0.5 text-xs ${inactive ? 'bg-walnut text-mute' : 'bg-free/15 text-free'}`}>{inactive ? 'Inactive' : 'Active'}</span></td>
                  <td className="px-2 text-right"><button className="rounded-md p-1.5 text-sand hover:bg-walnut" aria-label="Edit" onClick={() => setEdit({ id: r[m.idField], values: Object.fromEntries(m.fields.map((f) => [f, r[f]])), inactive })}><Pencil size={14} /></button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!rows.length && <Empty title="Nothing here yet" />}
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id == null ? `New · ${doc.name}` : `Edit · ${doc.name}`}>
        {edit && (
          <div className="space-y-3 p-6">
            {m.fields.map((col) => {
              const f = fieldMeta(col)
              return (
                <label key={col} className="block">
                  <span className="label">{caption(col)}{(f?.mandatory || col === m.codeField) && <span className="text-bill"> *</span>}</span>
                  <div className="mt-1"><FieldInput docId={doc.docId} f={f} value={edit.values[col]} onChange={(v) => setEdit((e) => e && { ...e, values: { ...e.values, [col]: v } })} /></div>
                  {f?.formula && <span className="text-[11px] text-mute">= {f.formula}</span>}
                </label>
              )
            })}
            <label className="flex items-center gap-2 text-sm text-sand"><input type="checkbox" checked={edit.inactive} onChange={(e) => setEdit({ ...edit, inactive: e.target.checked })} /> Inactive (kept for history, hidden from ordering)</label>
            <div className="flex justify-end gap-2 pt-2"><button className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner />}Save</button></div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function ItemMaster() {
  const [q, setQ] = useState('')
  const [d, setD] = useState<Awaited<ReturnType<typeof api.items>> | null>(null)
  const [edit, setEdit] = useState<any | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { const t = setTimeout(() => api.items(q).then(setD).catch(toast.err), 250); return () => clearTimeout(t) }, [q])
  const designer = d?.doc.fields.filter((f) => f.section === 'Header') ?? []

  async function save() {
    setBusy(true)
    try {
      await api.patchItem(edit.ItemID, {
        inactive: edit.InActive === 'Y', showInMenu: edit.ShowInMenu === 'Y', isVeg: edit.IsVeg === 'Y' ? true : edit.IsVeg === 'N' ? false : undefined,
        rates: Object.fromEntries((d?.priceCats ?? []).map((p) => [p.PriceCatID, Number(edit[`rate${p.PriceCatID}`]) || 0]).filter(([, v]) => v > 0)),
        designer: Object.fromEntries(designer.map((f) => [f.code, edit[f.code] === '' ? null : edit[f.code]])),
        imageUrl: edit.ImageUrl || undefined,
      })
      toast.ok('Item saved'); clearMenuCache(); setEdit(null)
      api.items(q).then(setD).catch(() => {})
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }

  return (
    <div className="panel p-5">
      <div className="mb-4 flex items-center gap-3">
        <div className="mr-auto"><div className="font-semibold text-cream">Item Master</div><div className="text-xs text-mute">Document 2 · MstItem · rates per price category · designer fields {designer.map((f) => f.caption).join(', ')}</div></div>
        <div className="relative"><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" /><input className="field !w-64 !py-2 !pl-8" placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {!d ? <div className="grid h-40 place-items-center"><Spinner /></div> : (
        <div className="max-h-[62vh] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-bark text-left text-xs text-mute"><tr><th className="px-2 py-2">Code</th><th>Item</th><th>Group</th>{d.priceCats.map((p) => <th key={p.PriceCatID} className="text-right">{p.PriceCatCode}</th>)}<th className="px-2">Menu</th><th className="px-2">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-line-soft">
              {d.items.map((r) => (
                <tr key={r.ItemID} className={r.InActive === 'Y' ? 'opacity-50' : ''}>
                  <td className="px-2 py-1.5 text-mute">{r.ItemCode}</td><td className="text-cream">{r.ItemName}</td><td className="text-sand">{r.ItemGroupName}</td>
                  {d.priceCats.map((p) => <td key={p.PriceCatID} className="num text-right">{r[`rate${p.PriceCatID}`] != null ? money(r[`rate${p.PriceCatID}`], 0) : '—'}</td>)}
                  <td className="px-2 text-xs">{r.ShowInMenu === 'Y' ? 'Yes' : 'No'}</td>
                  <td className="px-2"><span className={`rounded-full px-2 py-0.5 text-xs ${r.InActive === 'Y' ? 'bg-walnut text-mute' : 'bg-free/15 text-free'}`}>{r.InActive === 'Y' ? 'Inactive' : 'Active'}</span></td>
                  <td className="text-right"><button className="rounded-md p-1.5 text-sand hover:bg-walnut" aria-label="Edit" onClick={() => setEdit({ ...r })}><Pencil size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.ItemName}>
        {edit && (
          <div className="grid grid-cols-2 gap-3 p-6">
            {d?.priceCats.map((p) => (
              <label key={p.PriceCatID} className="block"><span className="label">Rate · {p.PriceCatCode}</span>
                <input className="field mt-1 !py-2" type="number" min={0} value={edit[`rate${p.PriceCatID}`] ?? ''} onChange={(e) => setEdit({ ...edit, [`rate${p.PriceCatID}`]: e.target.value })} /></label>
            ))}
            {designer.map((f) => (
              <label key={f.code} className="block"><span className="label">{f.caption}</span>
                <div className="mt-1"><FieldInput docId={2} f={f} value={edit[f.code]} onChange={(v) => setEdit({ ...edit, [f.code]: v })} /></div></label>
            ))}
            <label className="col-span-2 block"><span className="label">Photo URL (shown on order screens)</span><input className="field mt-1 !py-2" value={edit.ImageUrl ?? ''} onChange={(e) => setEdit({ ...edit, ImageUrl: e.target.value })} /></label>
            <div className="col-span-2 flex flex-wrap gap-4 text-sm text-sand">
              <label className="flex items-center gap-2"><input type="checkbox" checked={edit.ShowInMenu === 'Y'} onChange={(e) => setEdit({ ...edit, ShowInMenu: e.target.checked ? 'Y' : 'N' })} /> Show in menu</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={edit.InActive === 'Y'} onChange={(e) => setEdit({ ...edit, InActive: e.target.checked ? 'Y' : 'N' })} /> Inactive</label>
              <label className="flex items-center gap-2">Type
                <select className="field !w-auto !py-1" value={edit.IsVeg ?? ''} onChange={(e) => setEdit({ ...edit, IsVeg: e.target.value })}><option value="">Auto</option><option value="Y">Veg</option><option value="N">Non-veg</option></select></label>
            </div>
            <div className="col-span-2 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner />}Save</button></div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function SampleData() {
  const isAdmin = useSession((s) => s.user?.rights.admin)
  const [st, setSt] = useState<Awaited<ReturnType<typeof api.demoStatus>> | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<'seed' | 'clear' | null>(null)
  useEffect(() => { if (isAdmin) api.demoStatus().then(setSt).catch(() => {}) }, [isAdmin])
  if (!isAdmin || !st) return null
  async function run(a: 'seed' | 'clear') {
    setBusy(true)
    try {
      await api.demo(a)
      toast.ok(a === 'seed' ? 'Sample evening loaded' : 'Sample data removed')
      setSt(await api.demoStatus())
      void useLiveStore.getState().refresh()
    } catch (e) { toast.err(e) } finally { setBusy(false); setConfirm(null) }
  }
  return (
    <div className="panel mb-4 flex flex-wrap items-center gap-3 p-4">
      <div className="mr-auto">
        <div className="font-semibold text-cream">Sample data {st.loaded ? <span className="ml-1 rounded-full bg-cooking/15 px-2 py-0.5 text-xs text-cooking">loaded</span> : <span className="ml-1 rounded-full bg-walnut px-2 py-0.5 text-xs text-mute">none</span>}</div>
        <div className="text-xs text-mute">
          {st.loaded ? `${st.kots} KOTs · ${st.bills} bills (DEMO/… numbers) · ${st.tokens} tokens · ${st.wastage} wastage entries, all tagged POSINN-DEMO.` : 'Fill free tables, the kitchen, takeaway and a week of reports with tagged sample rows.'}
        </div>
      </div>
      {st.loaded
        ? <button className="btn-danger" disabled={busy} onClick={() => setConfirm('clear')}>Remove sample data</button>
        : <button className="btn-ghost" disabled={busy} onClick={() => setConfirm('seed')}>Load sample evening</button>}
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm === 'seed' ? 'Load sample data?' : 'Remove sample data?'}>
        <div className="space-y-4 p-6 text-sm text-sand">
          {confirm === 'seed'
            ? <p>This writes tagged sample orders, bills and wastage into the live database. Free tables will look occupied in the legacy POS too, and sample bills appear in date-wise reports until removed. Real bill numbers are not affected.</p>
            : <p>This deletes every row tagged POSINN-DEMO and restores the table statuses and item values the sample data changed.</p>}
          <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setConfirm(null)}>Cancel</button>
            <button className={confirm === 'seed' ? 'btn-primary' : 'btn-danger'} disabled={busy} onClick={() => confirm && run(confirm)}>{busy && <Spinner />}{confirm === 'seed' ? 'Load' : 'Remove'}</button></div>
        </div>
      </Modal>
    </div>
  )
}

export default function Masters() {
  const [docs, setDocs] = useState<DocInfo[] | null>(null)
  const [sel, setSel] = useState<number>(40)
  useEffect(() => { api.docs().then(setDocs).catch(toast.err) }, [])
  const masters = (docs ?? []).filter((d) => d.editable)
  const all = (docs ?? []).filter((d) => !d.editable && d.docId !== 2)
  const doc = docs?.find((d) => d.docId === sel)
  return (
    <div className="p-5">
      <PageHeader title="Masters" sub="Forms come from the doc designer (UtlTransactions + UtlDocDsgrFlds), exactly as the Softvent desktop app defines them." />
      <SampleData />
      <div className="grid gap-4 lg:grid-cols-[250px_1fr]">
        <div className="panel h-fit p-2">
          <div className="label px-3 py-2">Masters</div>
          <button onClick={() => setSel(2)} className={`block w-full rounded-xl px-3 py-2 text-left text-sm ${sel === 2 ? 'bg-brass/15 text-cream' : 'text-sand hover:bg-walnut'}`}>Item Master</button>
          {masters.map((d) => <button key={d.docId} onClick={() => setSel(d.docId)} className={`block w-full rounded-xl px-3 py-2 text-left text-sm ${sel === d.docId ? 'bg-brass/15 text-cream' : 'text-sand hover:bg-walnut'}`}>{d.name}</button>)}
          <div className="label px-3 pb-1 pt-4">Other designer documents</div>
          <div className="max-h-64 overflow-y-auto px-3 pb-2 text-xs text-mute">{all.map((d) => <div key={d.docId} className="py-0.5">{d.docId} · {d.name} <span className="opacity-60">({d.fields} fields)</span></div>)}</div>
        </div>
        <div className="min-w-0">{!docs ? <Spinner /> : sel === 2 ? <ItemMaster /> : doc ? <SimpleMaster doc={doc} /> : null}</div>
      </div>
    </div>
  )
}
