/** Purchase Bill (doc-designer document 215): TrnHdrPB/TrnDtlPB against a supplier. */
import { useEffect, useMemo, useState } from 'react'
import { api, money, type ItemLookup, type PurchaseRow, type SupplierLookup } from '../api'
import { PageHeader, Spinner, toast } from '../ui/kit'
import { EditableGrid, EntryToolbar, ItemPicker, RecordNav, SearchBox, useItemSearch, useRecordBrowser, type GridColumn } from '../ui/LegacyGrid'

interface Row { key: string; item: ItemLookup | null; q: string; qty: number; convFact: number; rate: number; amount: number | null }
const blankRow = (): Row => ({ key: Math.random().toString(36), item: null, q: '', qty: 1, convFact: 1, rate: 0, amount: null })

function headersOf(rows: PurchaseRow[]): PurchaseRow[] { return rows }   // the list endpoint is already one row per bill

export default function PurchaseBill() {
  const items = useItemSearch<ItemLookup>(api.purchaseItems, 'ItemID')
  const [suppliers, setSuppliers] = useState<SupplierLookup[]>([])
  const [data, setData] = useState<Awaited<ReturnType<typeof api.purchaseRows>> | null>(null)
  const [rows, setRows] = useState<Row[]>([blankRow()])
  const [supplierId, setSupplierId] = useState<number | ''>('')
  const [suppDocNo, setSuppDocNo] = useState('')
  const [suppDocDate, setSuppDocDate] = useState('')
  const [remarks, setRemarks] = useState('')
  const [editing, setEditing] = useState(true)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [reason, setReason] = useState('')
  const [jump, setJump] = useState('')

  const load = () => api.purchaseRows().then(setData).catch(toast.err)
  useEffect(() => { void load(); api.suppliers().then(setSuppliers).catch(() => {}) }, [])
  const headers = useMemo(() => (data ? headersOf(data.rows) : []), [data])
  const browser = useRecordBrowser(headers)

  function resetForm() {
    setRows([blankRow()]); setSupplierId(''); setSuppDocNo(''); setSuppDocDate(''); setRemarks(''); setEditing(true); setDeleting(false); setReason('')
  }
  async function loadRecord(h: PurchaseRow) {
    setSupplierId(h.SuppID); setSuppDocNo(h.SUPPDOCNO ?? ''); setSuppDocDate(h.SUPPDOCDATE ? String(h.SUPPDOCDATE).slice(0, 10) : ''); setRemarks(h.RMKS ?? '')
    setEditing(false); setDeleting(false); setReason('')
    try {
      const d = await api.purchaseDetail(h.PBID)
      setRows(d.lines.map((l: any) => ({
        key: `${h.PBID}-${l.ItemID}`, item: items.byId(l.ItemID) ?? { ItemID: l.ItemID, ItemCode: '', ItemName: l.ItemName, UOMID: null, UOMCode: l.UOMCode, PURRATE: 0 },
        q: '', qty: l.PBQty, convFact: l.CONVFACT ?? 1, rate: l.RATE ?? 0, amount: l.NETAMT ?? null,
      })))
    } catch (e) { toast.err(e) }
  }
  useEffect(() => { if (browser.current) void loadRecord(browser.current); else resetForm() }, [browser.index]) // eslint-disable-line react-hooks/exhaustive-deps

  const cancelled = String(browser.current?.Cancelled ?? 'N').toUpperCase() === 'Y'
  const sameDay = browser.current ? String(browser.current.PBDate).slice(0, 10) === new Date().toISOString().slice(0, 10) : true
  const readOnlyGrid = !browser.isNew && (!editing || cancelled)
  const totals = useMemo(() => {
    const ok = rows.filter((l) => l.item)
    const qty = ok.reduce((a, l) => a + l.qty, 0)
    const net = ok.reduce((a, l) => a + (l.amount != null ? l.amount : l.qty * l.rate), 0)
    return { qty, net }
  }, [rows])

  const columns: GridColumn<Row>[] = [
    { key: 'code', label: 'Item code', width: '90px', render: (r) => <span className="text-mute">{r.item?.ItemCode ?? '—'}</span> },
    { key: 'item', label: 'Item name', render: (r, set, ro) => ro ? <span className="text-cream">{r.item?.ItemName ?? '—'}</span> : (
      <ItemPicker id={`pb-items-${r.key}`} query={r.q} item={r.item} list={items.list} name={(m) => m.ItemName}
        onQuery={(q) => { set({ q }); items.search(q) }} onPick={(it) => set({ item: it, rate: it?.PURRATE || 0, amount: null })} />
    ) },
    { key: 'uom', label: 'UOM', width: '70px', render: (r) => <span className="text-mute">{r.item?.UOMCode ?? ''}</span> },
    { key: 'qty', label: 'Qty', width: '80px', align: 'right', render: (r, set, ro) => ro ? <span className="num">{r.qty}</span> : <input className="field num !w-full !py-1.5 text-right" type="number" min={0.1} step={0.1} value={r.qty} onChange={(e) => set({ qty: Number(e.target.value) || 0, amount: null })} /> },
    { key: 'conv', label: 'Conv. factor', width: '90px', align: 'right', render: (r, set, ro) => ro ? <span className="num">{r.convFact}</span> : <input className="field num !w-full !py-1.5 text-right" type="number" min={0.01} step={0.01} value={r.convFact} onChange={(e) => set({ convFact: Number(e.target.value) || 1 })} /> },
    { key: 'rate', label: 'Rate', width: '90px', align: 'right', render: (r, set, ro) => ro ? <span className="num">{money(r.rate)}</span> : <input className="field num !w-full !py-1.5 text-right" type="number" min={0} step={0.01} value={r.rate} onChange={(e) => set({ rate: Number(e.target.value) || 0, amount: null })} /> },
    { key: 'amount', label: 'Net amount', width: '110px', align: 'right', render: (r) => <span className="num">{money(r.amount != null ? r.amount : r.qty * r.rate, 0)}</span> },
  ]

  async function save() {
    const ok = rows.filter((l) => l.item && l.qty > 0)
    if (!ok.length) return toast.err('Add at least one item')
    if (!supplierId) return toast.err('Select a supplier')
    setBusy(true)
    try {
      const payload = { supplierId, suppDocNo, suppDocDate: suppDocDate || null, remarks, lines: ok.map((l) => ({ itemId: l.item!.ItemID, uomId: l.item!.UOMID, qty: l.qty, convFact: l.convFact || 1, rate: l.rate })) }
      if (browser.isNew) { const r = await api.purchaseCreate(payload); toast.ok(`Purchase bill ${r.pbNo} posted`); resetForm() }
      else { await api.purchaseUpdate(browser.current!.PBID, payload); toast.ok('Entry updated'); setEditing(false) }
      await load()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  async function doDelete() {
    if (!browser.current) return
    setBusy(true)
    try { await api.purchaseCancel(browser.current.PBID, reason || 'Deleted from Purchase Bill'); toast.ok('Entry deleted'); await load(); browser.goNew() }
    catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  function doPrint() { window.print() }
  function doJump() {
    const no = Number(jump.trim())
    const i = headers.findIndex((h) => Number(h.PBNO) === no)
    if (i < 0) return toast.err(`No entry numbered ${jump}`)
    browser.goTo(i); setJump('')
  }

  if (!data) return <div className="grid h-60 place-items-center"><Spinner /></div>
  return (
    <div className="p-5">
      <PageHeader title="Purchase Bill" sub="Document 215 · goods received from a supplier." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <EntryToolbar
          canEdit={!cancelled && sameDay} canDelete={!cancelled} editing={browser.isNew || editing} isNew={browser.isNew} busy={busy}
          onNew={resetForm} onEdit={() => setEditing(true)} onSave={save} onDelete={() => setDeleting((v) => !v)} onClose={resetForm} onPrint={doPrint}
          exportName="purchase-bill" exportRows={data.rows} exportColumns={[{ key: 'PBDate', label: 'Date' }, { key: 'PBNO', label: 'No' }, { key: 'SuppName', label: 'Supplier' }, { key: 'NETTOT', label: 'Net total' }, { key: 'Cancelled', label: 'Cancelled' }]}
        />
        <RecordNav index={browser.index} total={headers.length} label="PB No." onFirst={browser.goFirst} onPrev={browser.goPrev} onNext={browser.goNext} onLast={browser.goLast} />
        <SearchBox value={jump} onChange={setJump} onJump={doJump} />
        {cancelled && <span className="chip !text-bill">Cancelled</span>}
      </div>
      {deleting && (
        <div className="mb-3 rounded-xl border border-bill/40 bg-bill/10 p-3">
          <div className="mb-2 text-sm text-cream">Delete entry {browser.current?.PBNO}? This cancels it — the record stays for audit, marked cancelled.</div>
          <div className="flex gap-2">
            <input className="field !py-1.5" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            <button className="btn-ghost !py-1.5" onClick={() => setDeleting(false)}>Keep</button>
            <button className="btn !border !border-bill/50 !py-1.5 text-bill" disabled={busy} onClick={doDelete}>{busy && <Spinner />}Delete</button>
          </div>
        </div>
      )}

      <div className="panel space-y-3 p-5">
        <div className="grid grid-cols-5 gap-2">
          <label className="block"><span className="label">PB No.</span><input className="field !py-2 mt-1" value={browser.current?.PBNO ?? 'New'} disabled /></label>
          <label className="block"><span className="label">Date</span><input className="field !py-2 mt-1" value={browser.current ? new Date(browser.current.PBDate).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN')} disabled /></label>
          <label className="block"><span className="label">Supplier</span>
            <select className="field !py-2 mt-1" value={supplierId} onChange={(e) => setSupplierId(e.target.value === '' ? '' : Number(e.target.value))} disabled={readOnlyGrid}>
              <option value="">Select…</option>
              {suppliers.map((s) => <option key={s.SuppID} value={s.SuppID}>{s.SuppName}</option>)}
            </select>
          </label>
          <label className="block"><span className="label">Supp doc no</span><input className="field !py-2 mt-1" maxLength={25} value={suppDocNo} onChange={(e) => setSuppDocNo(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Supp doc date</span><input className="field !py-2 mt-1" type="date" value={suppDocDate} onChange={(e) => setSuppDocDate(e.target.value)} disabled={readOnlyGrid} /></label>
        </div>
        <EditableGrid<Row> rows={rows} setRows={setRows} columns={columns} readOnly={readOnlyGrid} copyFields={['convFact', 'rate']} newRow={blankRow}
          totals={<div className="num flex justify-between"><span>Total Qty {totals.qty}</span><span>Net Total {money(totals.net)}</span></div>} />
        <label className="block"><span className="label">Remarks</span><input className="field !py-2 mt-1" value={remarks} onChange={(e) => setRemarks(e.target.value)} disabled={readOnlyGrid} /></label>
        {readOnlyGrid && !cancelled && <div className="text-xs text-mute">Click Edit to change this entry{!sameDay ? ' — only same-day entries can be edited; use Delete instead.' : '.'}</div>}
        {!browser.isNew && <div className="text-xs text-mute">Added by {browser.current?.AddedBy}</div>}
      </div>

      <div className="print-area fixed -left-[10000px] top-0">
        <div className="text-center text-base font-bold">Purchase Bill {browser.current?.PBNO ?? ''}</div>
        <div>Date: {browser.current ? new Date(browser.current.PBDate).toLocaleDateString('en-IN') : ''}</div>
        <div>Supplier: {suppliers.find((s) => s.SuppID === supplierId)?.SuppName ?? ''}</div>
        <table className="mt-2 w-full text-xs"><tbody>
          {rows.filter((r) => r.item).map((r) => (
            <tr key={r.key}><td>{r.item!.ItemName}</td><td className="text-right">{r.qty} {r.item!.UOMCode}</td><td className="text-right">{money(r.amount ?? r.qty * r.rate, 0)}</td></tr>
          ))}
        </tbody></table>
        <div className="mt-2 flex justify-between font-bold"><span>Total Qty {totals.qty}</span><span>{money(totals.net)}</span></div>
        <div>Remarks: {remarks}</div>
      </div>
    </div>
  )
}
