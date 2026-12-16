/** Food Wastage (doc-designer document 206): TrnHdrWSTG/TrnDtlWSTG — dishes written off with a reason. */
import { useEffect, useMemo, useState } from 'react'
import { api, money, type ItemLookup, type WastageRow } from '../api'
import { PageHeader, Spinner, toast } from '../ui/kit'
import { EditableGrid, EntryToolbar, ItemPicker, RecordNav, SearchBox, useItemSearch, useRecordBrowser, type GridColumn } from '../ui/LegacyGrid'

const REASONS = ['Spoilage', 'Breakage', 'Internal use', 'Count mismatch', 'Returned']

interface Row { key: string; item: ItemLookup | null; q: string; qty: number; reason: string; note: string; amount: number | null }
const blankRow = (): Row => ({ key: Math.random().toString(36), item: null, q: '', qty: 1, reason: REASONS[0], note: '', amount: null })

/** One row per entry (the list endpoint flattens one row per line); keeps the newest-first order. */
function headersOf(rows: WastageRow[]): WastageRow[] {
  const seen = new Set<number>()
  return rows.filter((r) => (seen.has(r.WSTGID) ? false : (seen.add(r.WSTGID), true)))
}

export default function FoodWastage() {
  const items = useItemSearch<ItemLookup>(api.wastageItems, 'ItemID')
  const [data, setData] = useState<Awaited<ReturnType<typeof api.wastage>> | null>(null)
  const [rows, setRows] = useState<Row[]>([blankRow()])
  const [outlet, setOutlet] = useState('')
  const [remarks, setRemarks] = useState('')
  const [editing, setEditing] = useState(true)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [reason, setReason] = useState('')
  const [jump, setJump] = useState('')

  const load = () => api.wastage().then(setData).catch(toast.err)
  useEffect(() => { void load() }, [])
  const headers = useMemo(() => (data ? headersOf(data.rows) : []), [data])
  const browser = useRecordBrowser(headers)

  function resetForm() {
    setRows([blankRow()]); setOutlet(''); setRemarks(''); setEditing(true); setDeleting(false); setReason('')
  }
  function loadRecord(h: WastageRow) {
    const lines = data!.rows.filter((r) => r.WSTGID === h.WSTGID)
    setOutlet(h.OUTLET ?? ''); setRemarks(h.FRMKS ?? '')
    setRows(lines.map((l) => {
      const [why, ...rest] = String(l.RMKS ?? '').split(':')
      const item = items.byId(l.ItemID) ?? { ItemID: l.ItemID, ItemCode: '', ItemName: l.ItemName, UOMID: null, UOMCode: l.UOMCode, PURRATE: 0 }
      return { key: `${l.WSTGID}-${l.ItemID}`, item, q: '', qty: l.WSTGQty, reason: REASONS.includes(why.trim()) ? why.trim() : REASONS[0], note: rest.join(':').trim(), amount: l.WAMT }
    }))
    setEditing(false); setDeleting(false); setReason('')
  }
  useEffect(() => { if (browser.current) loadRecord(browser.current); else resetForm() }, [browser.index]) // eslint-disable-line react-hooks/exhaustive-deps

  const cancelled = String(browser.current?.Cancelled ?? 'N').toUpperCase() === 'Y'
  const sameDay = browser.current ? String(browser.current.WSTGDate).slice(0, 10) === new Date().toISOString().slice(0, 10) : true
  const readOnlyGrid = !browser.isNew && (!editing || cancelled)
  const totals = useMemo(() => {
    const ok = rows.filter((l) => l.item)
    const qty = ok.reduce((a, l) => a + l.qty, 0)
    const value = ok.reduce((a, l) => a + (l.amount != null ? l.amount : (l.item!.PURRATE || 0) * l.qty), 0)
    return { qty, value }
  }, [rows])

  const columns: GridColumn<Row>[] = [
    { key: 'code', label: 'Item code', width: '90px', render: (r) => <span className="text-mute">{r.item?.ItemCode ?? '—'}</span> },
    { key: 'item', label: 'Item name', render: (r, set, ro) => ro ? <span className="text-cream">{r.item?.ItemName ?? '—'}</span> : (
      <ItemPicker id={`fw-items-${r.key}`} query={r.q} item={r.item} list={items.list} name={(m) => m.ItemName}
        onQuery={(q) => { set({ q }); items.search(q) }} onPick={(it) => set({ item: it, amount: null })} />
    ) },
    { key: 'uom', label: 'UOM', width: '70px', render: (r) => <span className="text-mute">{r.item?.UOMCode ?? ''}</span> },
    { key: 'qty', label: 'Qty', width: '80px', align: 'right', render: (r, set, ro) => ro ? <span className="num">{r.qty}</span> : <input className="field num !w-full !py-1.5 text-right" type="number" min={0.1} step={0.1} value={r.qty} onChange={(e) => set({ qty: Number(e.target.value) || 0, amount: null })} /> },
    { key: 'reason', label: 'Remarks', render: (r, set, ro) => ro ? <span className="text-sand">{r.reason}{r.note ? `: ${r.note}` : ''}</span> : (
      <div className="flex gap-1">
        <select className="field !w-32 !py-1.5" value={r.reason} onChange={(e) => set({ reason: e.target.value })}>{REASONS.map((x) => <option key={x}>{x}</option>)}</select>
        <input className="field !py-1.5" placeholder="Note" value={r.note} onChange={(e) => set({ note: e.target.value })} />
      </div>
    ) },
    { key: 'amount', label: 'Wastage amt', width: '110px', align: 'right', render: (r) => <span className="num">{money(r.amount != null ? r.amount : (r.item?.PURRATE ?? 0) * r.qty, 0)}</span> },
  ]

  async function save() {
    const ok = rows.filter((l) => l.item && l.qty > 0)
    if (!ok.length) return toast.err('Add at least one item')
    setBusy(true)
    try {
      const payload = { outlet, remarks, lines: ok.map((l) => ({ itemId: l.item!.ItemID, qty: l.qty, reason: l.reason, note: l.note })) }
      if (browser.isNew) { const r = await api.postWastage(payload); toast.ok(`Wastage entry ${r.wstgNo} posted`); resetForm() }
      else { await api.wastageUpdate(browser.current!.WSTGID, payload); toast.ok('Entry updated'); setEditing(false) }
      await load()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  async function doDelete() {
    if (!browser.current) return
    setBusy(true)
    try { await api.wastageCancel(browser.current.WSTGID, reason || 'Deleted from Food Wastage'); toast.ok('Entry deleted'); await load(); browser.goNew() }
    catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  function doPrint() { window.print() }
  function doJump() {
    const no = Number(jump.trim())
    const i = headers.findIndex((h) => Number(h.WSTGNO) === no)
    if (i < 0) return toast.err(`No entry numbered ${jump}`)
    browser.goTo(i); setJump('')
  }

  if (!data) return <div className="grid h-60 place-items-center"><Spinner /></div>
  return (
    <div className="p-5">
      <PageHeader title="Food Wastage" sub="Document 206 · write off spoiled or mistaken dishes with a reason." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <EntryToolbar
          canEdit={!cancelled && sameDay} canDelete={!cancelled} editing={browser.isNew || editing} isNew={browser.isNew} busy={busy}
          onNew={resetForm} onEdit={() => setEditing(true)} onSave={save} onDelete={() => setDeleting((v) => !v)} onClose={resetForm} onPrint={doPrint}
          exportName="food-wastage" exportRows={data.rows} exportColumns={[{ key: 'WSTGDate', label: 'Date' }, { key: 'WSTGNO', label: 'No' }, { key: 'ItemName', label: 'Item' }, { key: 'WSTGQty', label: 'Qty' }, { key: 'RMKS', label: 'Reason' }, { key: 'WAMT', label: 'Amount' }, { key: 'Cancelled', label: 'Cancelled' }]}
        />
        <RecordNav index={browser.index} total={headers.length} label="WSTG No." onFirst={browser.goFirst} onPrev={browser.goPrev} onNext={browser.goNext} onLast={browser.goLast} />
        <SearchBox value={jump} onChange={setJump} onJump={doJump} />
        {cancelled && <span className="chip !text-bill">Cancelled</span>}
      </div>
      {deleting && (
        <div className="mb-3 rounded-xl border border-bill/40 bg-bill/10 p-3">
          <div className="mb-2 text-sm text-cream">Delete entry {browser.current?.WSTGNO}? This cancels it — the record stays for audit, marked cancelled.</div>
          <div className="flex gap-2">
            <input className="field !py-1.5" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            <button className="btn-ghost !py-1.5" onClick={() => setDeleting(false)}>Keep</button>
            <button className="btn !border !border-bill/50 !py-1.5 text-bill" disabled={busy} onClick={doDelete}>{busy && <Spinner />}Delete</button>
          </div>
        </div>
      )}

      <div className="panel space-y-3 p-5">
        <div className="grid grid-cols-3 gap-2">
          <label className="block"><span className="label">WSTG No.</span><input className="field !py-2 mt-1" value={browser.current?.WSTGNO ?? 'New'} disabled /></label>
          <label className="block"><span className="label">Date</span><input className="field !py-2 mt-1" value={browser.current ? new Date(browser.current.WSTGDate).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN')} disabled /></label>
          <label className="block"><span className="label">Outlet</span><input className="field !py-2 mt-1" maxLength={25} value={outlet} onChange={(e) => setOutlet(e.target.value)} disabled={readOnlyGrid} /></label>
        </div>
        <EditableGrid<Row> rows={rows} setRows={setRows} columns={columns} readOnly={readOnlyGrid} copyFields={['reason', 'note']} newRow={blankRow}
          totals={<div className="num flex justify-between"><span>Total Qty {totals.qty}</span><span>Total Wastage Amt {money(totals.value)}</span></div>} />
        <label className="block"><span className="label">Remarks</span><input className="field !py-2 mt-1" value={remarks} onChange={(e) => setRemarks(e.target.value)} disabled={readOnlyGrid} /></label>
        {readOnlyGrid && !cancelled && <div className="text-xs text-mute">Click Edit to change this entry{!sameDay ? ' — only same-day entries can be edited; use Delete instead.' : '.'}</div>}
        {!browser.isNew && (
          <div className="text-xs text-mute">Added by {browser.current?.AddedBy}{data.byReason.length ? ` · ${data.byReason.length} reasons tracked in the last 30 days` : ''}</div>
        )}
      </div>

      <div className="print-area fixed -left-[10000px] top-0">
        <div className="text-center text-base font-bold">Food Wastage {browser.current?.WSTGNO ?? ''}</div>
        <div>Date: {browser.current ? new Date(browser.current.WSTGDate).toLocaleDateString('en-IN') : ''}</div>
        <div>Outlet: {outlet}</div>
        <table className="mt-2 w-full text-xs"><tbody>
          {rows.filter((r) => r.item).map((r) => (
            <tr key={r.key}><td>{r.item!.ItemName}</td><td className="text-right">{r.qty} {r.item!.UOMCode}</td><td className="text-right">{money(r.amount ?? (r.item!.PURRATE || 0) * r.qty, 0)}</td></tr>
          ))}
        </tbody></table>
        <div className="mt-2 flex justify-between font-bold"><span>Total Qty {totals.qty}</span><span>{money(totals.value)}</span></div>
        <div>Remarks: {remarks}</div>
      </div>
    </div>
  )
}
