/** Party Order (doc-designer document 202): TrnHdrPORD/TrnDtlPORD — banquet / function booking. */
import { useEffect, useMemo, useState } from 'react'
import { api, money, type MenuItem, type PartyRow } from '../api'
import { PageHeader, Spinner, toast } from '../ui/kit'
import { useMenu } from '../ui/OrderComposer'
import { EditableGrid, EntryToolbar, ItemPicker, RecordNav, SearchBox, useRecordBrowser, type GridColumn } from '../ui/LegacyGrid'

interface Row { key: string; item: MenuItem | null; q: string; qty: number; rate: number; amount: number | null }
const blankRow = (): Row => ({ key: Math.random().toString(36), item: null, q: '', qty: 1, rate: 0, amount: null })

export default function PartyOrder() {
  const menu = useMenu(null)
  const items = menu?.items ?? []
  const [data, setData] = useState<Awaited<ReturnType<typeof api.partyRows>> | null>(null)
  const [rows, setRows] = useState<Row[]>([blankRow()])
  const [name, setName] = useState(''); const [address, setAddress] = useState(''); const [kindAttn, setKindAttn] = useState('')
  const [phone, setPhone] = useState(''); const [mobile, setMobile] = useState(''); const [landmark, setLandmark] = useState('')
  const [funDate, setFunDate] = useState(new Date().toISOString().slice(0, 10)); const [funTime, setFunTime] = useState('')
  const [pax, setPax] = useState(0); const [orderTakenBy, setOrderTakenBy] = useState(''); const [waiters, setWaiters] = useState(0)
  const [cgstPer, setCgstPer] = useState(0); const [sgstPer, setSgstPer] = useState(0); const [otherAmt, setOtherAmt] = useState(0)
  const [remarks1, setRemarks1] = useState('')
  const [editing, setEditing] = useState(true)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [reason, setReason] = useState('')
  const [jump, setJump] = useState('')

  const load = () => api.partyRows().then(setData).catch(toast.err)
  useEffect(() => { void load() }, [])
  const headers = useMemo(() => data?.rows ?? [], [data])
  const browser = useRecordBrowser(headers)

  function resetForm() {
    setRows([blankRow()]); setName(''); setAddress(''); setKindAttn(''); setPhone(''); setMobile(''); setLandmark('')
    setFunDate(new Date().toISOString().slice(0, 10)); setFunTime(''); setPax(0); setOrderTakenBy(''); setWaiters(0)
    setCgstPer(0); setSgstPer(0); setOtherAmt(0); setRemarks1(''); setEditing(true); setDeleting(false); setReason('')
  }
  async function loadRecord(h: PartyRow) {
    setName(h.Name ?? ''); setPhone(h.PHNO ?? ''); setMobile(h.MBLNO ?? ''); setFunDate(String(h.FNDT).slice(0, 10)); setFunTime(h.FNTIME ?? '')
    setPax(h.NoOfPax ?? 0); setOrderTakenBy(h.ORDTKN ?? ''); setOtherAmt(h.OTHAMT ?? 0); setRemarks1('')
    setCgstPer(h.GRSSAMT ? Math.round(((h.CGSTAMT ?? 0) / h.GRSSAMT) * 10000) / 100 : 0)
    setSgstPer(h.GRSSAMT ? Math.round(((h.SGSTAMT ?? 0) / h.GRSSAMT) * 10000) / 100 : 0)
    setAddress(''); setKindAttn(''); setLandmark(''); setWaiters(0)
    setEditing(false); setDeleting(false); setReason('')
    try {
      const d = await api.partyDetail(h.PORDID)
      setAddress(d.header.Address ?? ''); setKindAttn(d.header.KINDATTN ?? ''); setLandmark(d.header.LANDMRK ?? '')
      setOrderTakenBy(d.header.ORDTKN ?? ''); setWaiters(d.header.NOWTR ?? 0); setRemarks1(d.header.RMKS1 ?? '')
      setRows(d.lines.map((l: any) => ({ key: `${h.PORDID}-${l.ItemID}`, item: items.find((m) => m.id === l.ItemID) ?? null, q: '', qty: l.PORDQty, rate: l.ITEMRATE, amount: l.AMOUNT })))
    } catch (e) { toast.err(e) }
  }
  useEffect(() => { if (browser.current) void loadRecord(browser.current); else resetForm() }, [browser.index]) // eslint-disable-line react-hooks/exhaustive-deps

  const cancelled = String(browser.current?.Cancelled ?? 'N').toUpperCase() === 'Y'
  const readOnlyGrid = !browser.isNew && (!editing || cancelled)
  const gross = useMemo(() => rows.filter((l) => l.item).reduce((a, l) => a + (l.amount != null ? l.amount : l.qty * l.rate), 0), [rows])
  const cgst = (gross * cgstPer) / 100, sgst = (gross * sgstPer) / 100, total = gross + otherAmt + cgst + sgst

  const columns: GridColumn<Row>[] = [
    { key: 'code', label: 'Item code', width: '90px', render: (r) => <span className="text-mute">{r.item?.code ?? '—'}</span> },
    { key: 'item', label: 'Item name', render: (r, set, ro) => ro ? <span className="text-cream">{r.item?.name ?? '—'}</span> : (
      <ItemPicker id={`po-items-${r.key}`} query={r.q} item={r.item} list={items} name={(m) => m.name}
        onQuery={(q) => set({ q })} onPick={(it) => set({ item: it, rate: it?.rate || 0, amount: null })} />
    ) },
    { key: 'qty', label: 'Qty', width: '80px', align: 'right', render: (r, set, ro) => ro ? <span className="num">{r.qty}</span> : <input className="field num !w-full !py-1.5 text-right" type="number" min={0.1} step={0.1} value={r.qty} onChange={(e) => set({ qty: Number(e.target.value) || 0, amount: null })} /> },
    { key: 'rate', label: 'Rate', width: '90px', align: 'right', render: (r, set, ro) => ro ? <span className="num">{money(r.rate)}</span> : <input className="field num !w-full !py-1.5 text-right" type="number" min={0} step={0.01} value={r.rate} onChange={(e) => set({ rate: Number(e.target.value) || 0, amount: null })} /> },
    { key: 'amount', label: 'Amount', width: '110px', align: 'right', render: (r) => <span className="num">{money(r.amount != null ? r.amount : r.qty * r.rate, 0)}</span> },
  ]

  async function save() {
    const ok = rows.filter((l) => l.item && l.qty > 0)
    if (!ok.length) return toast.err('Add at least one item')
    if (!name.trim()) return toast.err('Guest / party name is required')
    setBusy(true)
    try {
      const payload = {
        name, address, kindAttn, phone, mobile, landmark, funDate, funTime, priceCat: '', noOfPax: pax,
        orderTakenBy, noOfWaiters: waiters, cgstPer, sgstPer, otherAmt, remarks1, remarks2: '', remarks3: '',
        lines: ok.map((l) => ({ itemId: l.item!.id, qty: l.qty, rate: l.rate })),
      }
      if (browser.isNew) { const r = await api.partyCreate(payload); toast.ok(`Party order ${r.pordNo} booked`); resetForm() }
      else { await api.partyUpdate(browser.current!.PORDID, payload); toast.ok('Booking updated'); setEditing(false) }
      await load()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  async function doDelete() {
    if (!browser.current) return
    setBusy(true)
    try { await api.partyCancel(browser.current.PORDID, reason || 'Deleted from Party Order'); toast.ok('Booking deleted'); await load(); browser.goNew() }
    catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  function doPrint() { window.print() }
  function doJump() {
    const no = Number(jump.trim())
    const i = headers.findIndex((h) => Number(h.PORDNO) === no)
    if (i < 0) return toast.err(`No booking numbered ${jump}`)
    browser.goTo(i); setJump('')
  }

  if (!data) return <div className="grid h-60 place-items-center"><Spinner /></div>
  return (
    <div className="p-5">
      <PageHeader title="Party Order" sub="Document 202 · banquet and function bookings with GST totals." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <EntryToolbar
          canEdit={!cancelled} canDelete={!cancelled} editing={browser.isNew || editing} isNew={browser.isNew} busy={busy}
          onNew={resetForm} onEdit={() => setEditing(true)} onSave={save} onDelete={() => setDeleting((v) => !v)} onClose={resetForm} onPrint={doPrint}
          exportName="party-orders" exportRows={data.rows} exportColumns={[{ key: 'FNDT', label: 'Function' }, { key: 'PORDNO', label: 'No' }, { key: 'Name', label: 'Guest' }, { key: 'NoOfPax', label: 'Pax' }, { key: 'TOT', label: 'Total' }, { key: 'Cancelled', label: 'Cancelled' }]}
        />
        <RecordNav index={browser.index} total={headers.length} label="PORD No." onFirst={browser.goFirst} onPrev={browser.goPrev} onNext={browser.goNext} onLast={browser.goLast} />
        <SearchBox value={jump} onChange={setJump} onJump={doJump} />
        {cancelled && <span className="chip !text-bill">Cancelled</span>}
      </div>
      {deleting && (
        <div className="mb-3 rounded-xl border border-bill/40 bg-bill/10 p-3">
          <div className="mb-2 text-sm text-cream">Delete booking {browser.current?.PORDNO}? This cancels it — the record stays for audit, marked cancelled.</div>
          <div className="flex gap-2">
            <input className="field !py-1.5" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            <button className="btn-ghost !py-1.5" onClick={() => setDeleting(false)}>Keep</button>
            <button className="btn !border !border-bill/50 !py-1.5 text-bill" disabled={busy} onClick={doDelete}>{busy && <Spinner />}Delete</button>
          </div>
        </div>
      )}

      <div className="panel space-y-3 p-5">
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">PORD No.</span><input className="field !py-2 mt-1" value={browser.current?.PORDNO ?? 'New'} disabled /></label>
          <label className="block"><span className="label">Guest / party name *</span><input className="field !py-2 mt-1" value={name} onChange={(e) => setName(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Kind attention</span><input className="field !py-2 mt-1" value={kindAttn} onChange={(e) => setKindAttn(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Phone</span><input className="field !py-2 mt-1" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Mobile</span><input className="field !py-2 mt-1" value={mobile} onChange={(e) => setMobile(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Address</span><input className="field !py-2 mt-1" value={address} onChange={(e) => setAddress(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Landmark</span><input className="field !py-2 mt-1" value={landmark} onChange={(e) => setLandmark(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">No of pax</span><input className="field !py-2 mt-1" type="number" min={0} value={pax || ''} onChange={(e) => setPax(Number(e.target.value) || 0)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Function date</span><input className="field !py-2 mt-1" type="date" value={funDate} onChange={(e) => setFunDate(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Function time</span><input className="field !py-2 mt-1" value={funTime} onChange={(e) => setFunTime(e.target.value)} disabled={readOnlyGrid} /></label>
        </div>
        <EditableGrid<Row> rows={rows} setRows={setRows} columns={columns} readOnly={readOnlyGrid} copyFields={['rate']} newRow={blankRow}
          totals={<div className="num">Gross {money(gross)}</div>} />
        <div className="grid grid-cols-4 gap-2">
          <label className="block"><span className="label">Order taken by</span><input className="field !py-2 mt-1" value={orderTakenBy} onChange={(e) => setOrderTakenBy(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Waiters required</span><input className="field !py-2 mt-1" type="number" min={0} value={waiters || ''} onChange={(e) => setWaiters(Number(e.target.value) || 0)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">CGST %</span><input className="field !py-2 mt-1" type="number" min={0} step={0.01} value={cgstPer || ''} onChange={(e) => setCgstPer(Number(e.target.value) || 0)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">SGST %</span><input className="field !py-2 mt-1" type="number" min={0} step={0.01} value={sgstPer || ''} onChange={(e) => setSgstPer(Number(e.target.value) || 0)} disabled={readOnlyGrid} /></label>
        </div>
        <label className="block"><span className="label">Remarks</span><input className="field !py-2 mt-1" value={remarks1} onChange={(e) => setRemarks1(e.target.value)} disabled={readOnlyGrid} /></label>
        <div className="num flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-sand">
          <span>Gross <b className="text-cream">{money(gross)}</b></span>
          <span>CGST <b className="text-cream">{money(cgst)}</b></span>
          <span>SGST <b className="text-cream">{money(sgst)}</b></span>
          <span>Total <b className="text-cream">{money(total)}</b></span>
        </div>
        {!browser.isNew && <div className="text-xs text-mute">Added by {browser.current?.AddedBy}</div>}
      </div>

      <div className="print-area fixed -left-[10000px] top-0">
        <div className="text-center text-base font-bold">Party Order {browser.current?.PORDNO ?? ''}</div>
        <div>Guest: {name} · Function: {funDate} {funTime}</div>
        <table className="mt-2 w-full text-xs"><tbody>
          {rows.filter((r) => r.item).map((r) => <tr key={r.key}><td>{r.item!.name}</td><td className="text-right">{r.qty}</td><td className="text-right">{money(r.amount ?? r.qty * r.rate, 0)}</td></tr>)}
        </tbody></table>
        <div className="mt-2 flex justify-between font-bold"><span>Total</span><span>{money(total)}</span></div>
      </div>
    </div>
  )
}
