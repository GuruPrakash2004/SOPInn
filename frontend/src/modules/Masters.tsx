/**
 * Masters, rendered by the doc-designer metadata: each master's form is built from
 * UtlTransactions (standard columns) + UtlDocDsgrFlds (designer fields: caption, type,
 * mandatory, list, combo, formula). Plus the Item Master with rates per price category.
 */
import { useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Search, Settings2, Trash2 } from 'lucide-react'
import { api, money, type DocField, type DocInfo, type DocSchema, type MasterRows, type PrinterRow } from '../api'
import { useLiveStore } from '../store/live'
import { useSession } from '../store/session'
import { Empty, Modal, PageHeader, Spinner, toast } from '../ui/kit'
import { clearMenuCache } from '../ui/OrderComposer'
import { useLive } from '../ws'

export function FieldInput({ docId, f, value, onChange }: { docId: number; f: DocField | null; value: any; onChange: (v: any) => void }) {
  const [opts, setOpts] = useState<{ value: any; label: string }[] | null>(null)
  useEffect(() => { if (f?.combo) api.docCombo(docId, f.code).then(setOpts).catch(() => setOpts([])) }, [docId, f])
  if (f?.list) return <select className="field !py-2" value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="" />{f.list.map((o) => <option key={o}>{o}</option>)}</select>
  if (f?.combo) return <select className="field !py-2" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}><option value="" />{opts?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
  if (f?.dataType === 'Date') return <input className="field !py-2" type="date" value={value ? String(value).slice(0, 10) : ''} onChange={(e) => onChange(e.target.value)} />
  return <input className="field !py-2" type={f?.dataType === 'Numeric' ? 'number' : 'text'} maxLength={f?.width || undefined} readOnly={f?.readOnly} value={value ?? ''} onChange={(e) => onChange(f?.dataType === 'Numeric' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
}

// ---------------------------------------------------------------- field designer (admin)
// PosInn's equivalent of the legacy DNDocDsgr.exe: create/edit/delete the designer fields
// (UtlDocDsgrFlds) behind any document's forms, masters and totals.
interface FieldForm {
  fldId: number | null; code: string; caption: string; section: string; dataType: string
  width: string; decimals: number; mandatory: boolean; hidden: boolean; readOnly: boolean
  formula: string; list: string; comboTable: string; comboValue: string; comboDisplay: string
  default: string; tooltip: string; order: number
}
const blankField = (order: number): FieldForm => ({
  fldId: null, code: '', caption: '', section: 'Header', dataType: 'Text', width: '', decimals: 0,
  mandatory: false, hidden: false, readOnly: false, formula: '', list: '', comboTable: '', comboValue: '',
  comboDisplay: '', default: '', tooltip: '', order,
})
const fieldToForm = (f: DocField): FieldForm => ({
  fldId: f.fldId, code: f.code, caption: f.caption, section: f.section, dataType: f.dataType,
  width: f.width ? String(f.width) : '', decimals: f.decimals, mandatory: f.mandatory, hidden: f.hidden,
  readOnly: f.readOnly, formula: f.formula ?? '', list: (f.list ?? []).join('|'),
  comboTable: f.combo?.table ?? '', comboValue: f.combo?.valueField ?? '', comboDisplay: (f.combo?.displayCols ?? []).join(','),
  default: f.default ?? '', tooltip: f.tooltip ?? '', order: f.order,
})

export function FieldDesignerModal({ open, onClose, docId, docName }: { open: boolean; onClose: () => void; docId: number; docName: string }) {
  const [doc, setDoc] = useState<DocSchema | null>(null)
  const [form, setForm] = useState<FieldForm | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => api.designerFields(docId).then(setDoc).catch(toast.err)
  useEffect(() => { if (open) { setDoc(null); setForm(null); void load() } }, [open, docId]) // eslint-disable-line react-hooks/exhaustive-deps
  const fields = useMemo(() => [...(doc?.fields ?? [])].sort((a, b) => a.order - b.order), [doc])

  async function save() {
    if (!form) return
    if (!form.code.trim()) { toast.err('Field code is required'); return }
    const body = {
      code: form.code.trim(), caption: form.caption.trim(), section: form.section, dataType: form.dataType,
      width: form.width ? Number(form.width) : null, decimals: form.decimals, mandatory: form.mandatory,
      hidden: form.hidden, readOnly: form.readOnly, formula: form.formula.trim() || null,
      list: form.list.trim() ? form.list.split('|').map((s) => s.trim()).filter(Boolean) : null,
      combo: form.comboTable.trim() ? { table: form.comboTable.trim(), valueField: form.comboValue.trim(), displayCols: form.comboDisplay.split(',').map((s) => s.trim()).filter(Boolean) } : null,
      default: form.default.trim() || null, tooltip: form.tooltip.trim() || null, order: form.order,
    }
    setBusy(true)
    try {
      if (form.fldId == null) await api.designerFieldCreate(docId, body)
      else await api.designerFieldUpdate(docId, form.fldId, body)
      toast.ok('Field saved')
      setForm(null)
      void load()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  async function remove(f: DocField) {
    if (!confirm(`Delete field "${f.caption}"? This removes it from ${docName} everywhere.`)) return
    try { await api.designerFieldDelete(docId, f.fldId); toast.ok('Field deleted'); void load() } catch (e) { toast.err(e) }
  }

  return (
    <Modal open={open} onClose={onClose} title={`Field designer · ${docName}`}>
      <div className="max-h-[75vh] min-w-[640px] overflow-auto p-6">
        {!doc ? <Spinner /> : form ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className="label">Field code *</span><input className="field mt-1 !py-2" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></label>
              <label className="block"><span className="label">Caption</span><input className="field mt-1 !py-2" value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} /></label>
              <label className="block"><span className="label">Section</span>
                <select className="field mt-1 !py-2" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })}>
                  {['Header', 'Detail', 'Footer', 'Total'].map((s) => <option key={s}>{s}</option>)}
                </select></label>
              <label className="block"><span className="label">Data type</span>
                <select className="field mt-1 !py-2" value={form.dataType} onChange={(e) => setForm({ ...form, dataType: e.target.value })}>
                  {['Text', 'Numeric', 'Date'].map((s) => <option key={s}>{s}</option>)}
                </select></label>
              <label className="block"><span className="label">Width</span><input className="field mt-1 !py-2" type="number" value={form.width} onChange={(e) => setForm({ ...form, width: e.target.value })} /></label>
              <label className="block"><span className="label">Decimals</span><input className="field mt-1 !py-2" type="number" value={form.decimals} onChange={(e) => setForm({ ...form, decimals: Number(e.target.value) || 0 })} /></label>
              <label className="block"><span className="label">Order</span><input className="field mt-1 !py-2" type="number" value={form.order} onChange={(e) => setForm({ ...form, order: Number(e.target.value) || 0 })} /></label>
              <label className="block"><span className="label">Default value</span><input className="field mt-1 !py-2" value={form.default} onChange={(e) => setForm({ ...form, default: e.target.value })} /></label>
            </div>
            <label className="block"><span className="label">Formula (read-only field, computed)</span><input className="field mt-1 !py-2" value={form.formula} onChange={(e) => setForm({ ...form, formula: e.target.value })} /></label>
            <label className="block"><span className="label">Fixed list, pipe-separated (e.g. Y|N)</span><input className="field mt-1 !py-2" value={form.list} onChange={(e) => setForm({ ...form, list: e.target.value })} /></label>
            <div className="grid grid-cols-3 gap-3">
              <label className="block"><span className="label">Combo table</span><input className="field mt-1 !py-2" value={form.comboTable} onChange={(e) => setForm({ ...form, comboTable: e.target.value })} /></label>
              <label className="block"><span className="label">Combo value field</span><input className="field mt-1 !py-2" value={form.comboValue} onChange={(e) => setForm({ ...form, comboValue: e.target.value })} /></label>
              <label className="block"><span className="label">Combo display cols (comma)</span><input className="field mt-1 !py-2" value={form.comboDisplay} onChange={(e) => setForm({ ...form, comboDisplay: e.target.value })} /></label>
            </div>
            <label className="block"><span className="label">Tooltip</span><input className="field mt-1 !py-2" value={form.tooltip} onChange={(e) => setForm({ ...form, tooltip: e.target.value })} /></label>
            <div className="flex flex-wrap gap-4 text-sm text-sand">
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.mandatory} onChange={(e) => setForm({ ...form, mandatory: e.target.checked })} /> Mandatory</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.hidden} onChange={(e) => setForm({ ...form, hidden: e.target.checked })} /> Hidden</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.readOnly} onChange={(e) => setForm({ ...form, readOnly: e.target.checked })} /> Read-only</label>
            </div>
            <div className="flex justify-end gap-2 pt-2"><button className="btn-ghost" onClick={() => setForm(null)}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner />}Save</button></div>
          </div>
        ) : (
          <>
            <div className="mb-3 flex items-center justify-between">
              <div className="text-xs text-mute">{fields.length} field{fields.length === 1 ? '' : 's'} · {doc.hdrTable}{doc.dtlTable ? ` / ${doc.dtlTable}` : ''}</div>
              <button className="btn-primary !py-1.5 !px-3 text-xs" onClick={() => setForm(blankField((fields.at(-1)?.order ?? 0) + 10))}><Plus size={14} /> Add field</button>
            </div>
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-bark text-left text-xs text-mute"><tr><th className="px-2 py-1.5">Code</th><th>Caption</th><th>Section</th><th>Type</th><th>Flags</th><th /></tr></thead>
              <tbody className="divide-y divide-line-soft">
                {fields.map((f) => (
                  <tr key={f.fldId}>
                    <td className="px-2 py-1.5 font-mono text-xs text-cream">{f.code}</td>
                    <td className="text-cream">{f.caption}</td>
                    <td className="text-sand">{f.section}</td>
                    <td className="text-sand">{f.dataType}</td>
                    <td className="text-xs text-mute">{[f.mandatory && 'Mandatory', f.hidden && 'Hidden', f.readOnly && 'Read-only', f.combo && 'Combo', f.formula && 'Formula'].filter(Boolean).join(', ')}</td>
                    <td className="px-2 text-right">
                      <button className="rounded-md p-1.5 text-sand hover:bg-walnut" aria-label="Edit" onClick={() => setForm(fieldToForm(f))}><Pencil size={14} /></button>
                      <button className="rounded-md p-1.5 text-bill hover:bg-walnut" aria-label="Delete" onClick={() => void remove(f)}><Trash2 size={14} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!fields.length && <Empty title="No fields yet" />}
          </>
        )}
      </div>
    </Modal>
  )
}

// documents whose rows can have a default print-agent printer assigned (kitchen / bill category)
const PRINTER_CAT: Record<number, 'kcat' | 'bcat'> = { 43: 'kcat', 39: 'bcat' }

function SimpleMaster({ doc }: { doc: DocInfo }) {
  const isAdmin = useSession((s) => s.user?.rights.admin)
  const [m, setM] = useState<MasterRows | null>(null)
  const [edit, setEdit] = useState<{ id: number | null; values: Record<string, any>; inactive: boolean; printerId: number | null } | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [showFields, setShowFields] = useState(false)
  const [printers, setPrinters] = useState<PrinterRow[]>([])
  const [assign, setAssign] = useState<Record<number, number>>({})
  const printerCat = PRINTER_CAT[doc.docId]
  const load = () => api.masterRows(doc.docId).then(setM).catch(toast.err)
  useEffect(() => { setM(null); void load() }, [doc.docId]) // eslint-disable-line react-hooks/exhaustive-deps
  useLive(['designer.changed'], () => void load())
  useEffect(() => {
    if (!printerCat) return
    void api.printers().then(setPrinters).catch(() => {})
    const list = printerCat === 'kcat' ? api.kcatPrinters() : api.bcatPrinters()
    void list.then((rows) => setAssign(Object.fromEntries(rows.map((r: any) => [r.KCatID ?? r.BCatID, r.PrinterID])))).catch(() => {})
  }, [printerCat])

  const fieldMeta = (col: string) => m?.doc.fields.find((f) => f.code.toUpperCase() === col.toUpperCase()) ?? null
  const caption = (col: string) => (col === m?.codeField ? 'Code' : fieldMeta(col)?.caption ?? col)
  const rows = useMemo(() => (m?.rows ?? []).filter((r) => !q.trim() || m!.fields.some((f) => String(r[f] ?? '').toLowerCase().includes(q.trim().toLowerCase()))), [m, q])

  async function save() {
    if (!edit || !m) return
    setBusy(true)
    try {
      let id = edit.id
      if (id == null) id = (await api.masterCreate(doc.docId, edit.values, edit.inactive)).id
      else await api.masterUpdate(doc.docId, id, edit.values, edit.inactive)
      if (printerCat && id != null) {
        if (printerCat === 'kcat') await api.setKcatPrinter(id, edit.printerId)
        else await api.setBcatPrinter(id, edit.printerId)
        setAssign((a) => ({ ...a, [id as number]: edit.printerId as number }))
      }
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
        {isAdmin && <button className="btn-ghost" onClick={() => setShowFields(true)} title="Create, edit or delete this document's designer fields"><Settings2 size={16} /> Fields</button>}
        <button className="btn-primary" onClick={() => setEdit({ id: null, values: {}, inactive: false, printerId: null })}><Plus size={16} /> Add</button>
      </div>
      <FieldDesignerModal open={showFields} onClose={() => setShowFields(false)} docId={doc.docId} docName={doc.name} />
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
                  <td className="px-2 text-right"><button className="rounded-md p-1.5 text-sand hover:bg-walnut" aria-label="Edit" onClick={() => setEdit({ id: r[m.idField], values: Object.fromEntries(m.fields.map((f) => [f, r[f]])), inactive, printerId: assign[r[m.idField]] ?? null })}><Pencil size={14} /></button></td>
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
            {printerCat && (
              <label className="block">
                <span className="label">Default printer</span>
                <select className="field mt-1 !py-2" value={edit.printerId ?? ''} onChange={(e) => setEdit({ ...edit, printerId: e.target.value === '' ? null : Number(e.target.value) })}>
                  <option value="">This counter's own default printer</option>
                  {printers.map((p) => <option key={p.PrinterID} value={p.PrinterID}>{p.Name}</option>)}
                </select>
                <span className="mt-1 block text-[11px] text-mute">Which printer a KOT for this {printerCat === 'kcat' ? 'kitchen station' : 'bill category'} prints to via the local print agent.</span>
              </label>
            )}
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
  useLive(['designer.changed'], () => void api.items(q).then(setD).catch(() => {}))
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

function PrinterMaster() {
  const [list, setList] = useState<PrinterRow[] | null>(null)
  const [edit, setEdit] = useState<{ id: number | null; name: string; stationHost: string; agentPrinter: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => api.printers().then(setList).catch(toast.err)
  useEffect(() => { void load() }, [])

  async function save() {
    if (!edit) return
    if (!edit.name.trim() || !edit.agentPrinter.trim()) { toast.err('Name and the Windows printer name are required'); return }
    setBusy(true)
    try {
      const b = { name: edit.name.trim(), stationHost: edit.stationHost.trim(), agentPrinter: edit.agentPrinter.trim() }
      if (edit.id == null) await api.printerCreate(b)
      else await api.printerUpdate(edit.id, b)
      toast.ok('Printer saved')
      setEdit(null)
      void load()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  async function remove(p: PrinterRow) {
    if (!confirm(`Remove printer "${p.Name}"? Any kitchen/bill category using it falls back to the counter's own default printer.`)) return
    try { await api.printerDeactivate(p.PrinterID); toast.ok('Printer removed'); void load() } catch (e) { toast.err(e) }
  }

  return (
    <div className="panel p-5">
      <div className="mb-4 flex items-center gap-3">
        <div className="mr-auto">
          <div className="font-semibold text-cream">Printers <span className="text-mute">({list?.length ?? 0})</span></div>
          <div className="text-xs text-mute">Each row is one physical printer, reached through the print agent running on its counter PC. Assign these to a KOT category or bill category from that master's edit screen.</div>
        </div>
        <button className="btn-primary" onClick={() => setEdit({ id: null, name: '', stationHost: '', agentPrinter: '' })}><Plus size={16} /> Add printer</button>
      </div>
      {!list ? <Spinner /> : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-mute"><tr><th className="px-2 py-2">Name</th><th>Counter PC</th><th>Windows printer name</th><th /></tr></thead>
          <tbody className="divide-y divide-line-soft">
            {list.map((p) => (
              <tr key={p.PrinterID}>
                <td className="px-2 py-2 text-cream">{p.Name}</td>
                <td className="text-sand">{p.StationHost || '—'}</td>
                <td className="font-mono text-xs text-sand">{p.AgentPrinter}</td>
                <td className="px-2 text-right">
                  <button className="rounded-md p-1.5 text-sand hover:bg-walnut" aria-label="Edit" onClick={() => setEdit({ id: p.PrinterID, name: p.Name, stationHost: p.StationHost ?? '', agentPrinter: p.AgentPrinter })}><Pencil size={14} /></button>
                  <button className="rounded-md p-1.5 text-bill hover:bg-walnut" aria-label="Remove" onClick={() => void remove(p)}><Trash2 size={14} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list && !list.length && <Empty title="No printers registered yet" />}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id == null ? 'New printer' : 'Edit printer'}>
        {edit && (
          <div className="space-y-3 p-6">
            <label className="block"><span className="label">Name *</span><input className="field mt-1 !py-2" placeholder="e.g. Kitchen - Hot" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label className="block"><span className="label">Counter PC (informational)</span><input className="field mt-1 !py-2" placeholder="e.g. Kitchen-PC" value={edit.stationHost} onChange={(e) => setEdit({ ...edit, stationHost: e.target.value })} /></label>
            <label className="block">
              <span className="label">Windows printer name *</span>
              <input className="field mt-1 !py-2" placeholder="Exactly as it appears in that PC's print agent" value={edit.agentPrinter} onChange={(e) => setEdit({ ...edit, agentPrinter: e.target.value })} />
              <span className="mt-1 block text-[11px] text-mute">Open Settings → Download print agent on that counter PC first, then check its printer list (it prints what Windows calls it).</span>
            </label>
            <div className="flex justify-end gap-2 pt-2"><button className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner />}Save</button></div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function DesignerOnly({ doc }: { doc: DocInfo }) {
  const isAdmin = useSession((s) => s.user?.rights.admin)
  const [showFields, setShowFields] = useState(false)
  return (
    <div className="panel p-5">
      <div className="mb-4 flex items-center gap-3">
        <div className="mr-auto">
          <div className="font-semibold text-cream">{doc.name}</div>
          <div className="text-xs text-mute">Document {doc.docId} · {doc.hdrTable}{doc.dtlTable ? ` / ${doc.dtlTable}` : ''} · {doc.fields} designer field{doc.fields === 1 ? '' : 's'}</div>
        </div>
        {isAdmin && <button className="btn-primary" onClick={() => setShowFields(true)}><Settings2 size={16} /> Manage fields</button>}
      </div>
      <p className="text-sm text-mute">PosInn doesn't have a row-list screen for this document, but its designer fields (captions, formulas, combos) can still be managed here — the same UtlDocDsgrFlds rows the legacy DNDocDsgr.exe edits.</p>
      <FieldDesignerModal open={showFields} onClose={() => setShowFields(false)} docId={doc.docId} docName={doc.name} />
    </div>
  )
}

export default function Masters() {
  const [docs, setDocs] = useState<DocInfo[] | null>(null)
  const [sel, setSel] = useState<number>(40)
  useEffect(() => { api.docs().then(setDocs).catch(toast.err) }, [])
  useLive(['designer.changed'], () => void api.docs().then(setDocs).catch(() => {}))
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
          <button onClick={() => setSel(-1)} className={`block w-full rounded-xl px-3 py-2 text-left text-sm ${sel === -1 ? 'bg-brass/15 text-cream' : 'text-sand hover:bg-walnut'}`}>Printers</button>
          <div className="label px-3 pb-1 pt-4">Other designer documents</div>
          <div className="max-h-64 overflow-y-auto pb-2 text-xs">
            {all.map((d) => (
              <button key={d.docId} onClick={() => setSel(d.docId)} className={`block w-full truncate rounded-xl px-3 py-1 text-left ${sel === d.docId ? 'bg-brass/15 text-cream' : 'text-mute hover:bg-walnut hover:text-sand'}`}>
                {d.docId} · {d.name} <span className="opacity-60">({d.fields} fields)</span>
              </button>
            ))}
          </div>
        </div>
        <div className="min-w-0">{!docs ? <Spinner /> : sel === 2 ? <ItemMaster /> : sel === -1 ? <PrinterMaster /> : doc?.editable ? <SimpleMaster doc={doc} /> : doc ? <DesignerOnly doc={doc} /> : null}</div>
      </div>
    </div>
  )
}
