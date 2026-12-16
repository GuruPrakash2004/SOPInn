/** Expense Entry (doc-designer document 205): TrnHdrEXP/TrnDtlEXP, lines against the expense ledger master. */
import { useEffect, useMemo, useState } from 'react'
import { api, money, type ExpenseRow } from '../api'
import { PageHeader, Spinner, toast } from '../ui/kit'
import { EditableGrid, EntryToolbar, RecordNav, SearchBox, useRecordBrowser, type GridColumn } from '../ui/LegacyGrid'

interface Row { key: string; ledId: number | ''; ledger: string; amount: number; note: string }
const blankRow = (): Row => ({ key: Math.random().toString(36), ledId: '', ledger: '', amount: 0, note: '' })

function headersOf(rows: ExpenseRow[]): ExpenseRow[] {
  const seen = new Set<number>()
  return rows.filter((r) => (seen.has(r.EXPID) ? false : (seen.add(r.EXPID), true)))
}

export default function ExpenseEntry() {
  const [ledgers, setLedgers] = useState<{ value: any; label: string }[]>([])
  const [data, setData] = useState<Awaited<ReturnType<typeof api.expenseRows>> | null>(null)
  const [rows, setRows] = useState<Row[]>([blankRow()])
  const [outlet, setOutlet] = useState(''); const [billedBy, setBilledBy] = useState(''); const [refNo, setRefNo] = useState('')
  const [remarks, setRemarks] = useState('')
  const [editing, setEditing] = useState(true)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [reason, setReason] = useState('')
  const [jump, setJump] = useState('')

  const load = () => api.expenseRows().then(setData).catch(toast.err)
  useEffect(() => { void load(); api.expenseLedgers().then(setLedgers).catch(() => {}) }, [])
  const headers = useMemo(() => (data ? headersOf(data.rows) : []), [data])
  const browser = useRecordBrowser(headers)

  function resetForm() {
    setRows([blankRow()]); setOutlet(''); setBilledBy(''); setRefNo(''); setRemarks(''); setEditing(true); setDeleting(false); setReason('')
  }
  function loadRecord(h: ExpenseRow) {
    const lines = data!.rows.filter((r) => r.EXPID === h.EXPID)
    setOutlet(h.OUTLET ?? ''); setBilledBy(h.BILLEDBY ?? ''); setRefNo(h.REFNO ?? ''); setRemarks(h.RMKS1 ?? '')
    setRows(lines.map((l) => ({ key: `${l.EXPID}-${l.EXPDtlID}`, ledId: l.LEDID, ledger: l.LedCode ?? '', amount: l.LEDAMT, note: l.RMKS ?? '' })))
    setEditing(false); setDeleting(false); setReason('')
  }
  useEffect(() => { if (browser.current) loadRecord(browser.current); else resetForm() }, [browser.index]) // eslint-disable-line react-hooks/exhaustive-deps

  const cancelled = String(browser.current?.Cancelled ?? 'N').toUpperCase() === 'Y'
  const sameDay = browser.current ? String(browser.current.EXPDate).slice(0, 10) === new Date().toISOString().slice(0, 10) : true
  const readOnlyGrid = !browser.isNew && (!editing || cancelled)
  const total = useMemo(() => rows.filter((l) => l.ledId !== '').reduce((a, l) => a + l.amount, 0), [rows])

  const columns: GridColumn<Row>[] = [
    { key: 'ledger', label: 'Expense name', render: (r, set, ro) => ro ? <span className="text-cream">{r.ledger}</span> : (
      <select className="field !w-full !py-1.5" value={r.ledId} onChange={(e) => set({ ledId: e.target.value === '' ? '' : Number(e.target.value), ledger: ledgers.find((o) => String(o.value) === e.target.value)?.label ?? '' })}>
        <option value="">Expense name…</option>
        {ledgers.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    ) },
    { key: 'amount', label: 'Amount', width: '110px', align: 'right', render: (r, set, ro) => ro ? <span className="num">{money(r.amount)}</span> : <input className="field num !w-full !py-1.5 text-right" type="number" min={0} step={0.01} value={r.amount || ''} onChange={(e) => set({ amount: Number(e.target.value) || 0 })} /> },
    { key: 'note', label: 'Remarks', render: (r, set, ro) => ro ? <span className="text-sand">{r.note}</span> : <input className="field !py-1.5" value={r.note} onChange={(e) => set({ note: e.target.value })} /> },
  ]

  async function save() {
    const ok = rows.filter((l) => l.ledId !== '' && l.amount > 0)
    if (!ok.length) return toast.err('Add at least one expense line')
    setBusy(true)
    try {
      const payload = { outlet, billedBy, refNo, remarks, lines: ok.map((l) => ({ ledId: l.ledId as number, amount: l.amount, note: l.note })) }
      if (browser.isNew) { const r = await api.expenseCreate(payload); toast.ok(`Expense entry ${r.expNo} posted`); resetForm() }
      else { await api.expenseUpdate(browser.current!.EXPID, payload); toast.ok('Entry updated'); setEditing(false) }
      await load()
    } catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  async function doDelete() {
    if (!browser.current) return
    setBusy(true)
    try { await api.expenseCancel(browser.current.EXPID, reason || 'Deleted from Expense Entry'); toast.ok('Entry deleted'); await load(); browser.goNew() }
    catch (e) { toast.err(e) } finally { setBusy(false) }
  }
  function doPrint() { window.print() }
  function doJump() {
    const no = Number(jump.trim())
    const i = headers.findIndex((h) => Number(h.EXPNO) === no)
    if (i < 0) return toast.err(`No entry numbered ${jump}`)
    browser.goTo(i); setJump('')
  }

  if (!data) return <div className="grid h-60 place-items-center"><Spinner /></div>
  return (
    <div className="p-5">
      <PageHeader title="Expense Entry" sub="Document 205 · post day-to-day outlet expenses against the ledger master." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <EntryToolbar
          canEdit={!cancelled && sameDay} canDelete={!cancelled} editing={browser.isNew || editing} isNew={browser.isNew} busy={busy}
          onNew={resetForm} onEdit={() => setEditing(true)} onSave={save} onDelete={() => setDeleting((v) => !v)} onClose={resetForm} onPrint={doPrint}
          exportName="expense-entries" exportRows={data.rows} exportColumns={[{ key: 'EXPDate', label: 'Date' }, { key: 'EXPNO', label: 'No' }, { key: 'LedCode', label: 'Ledger' }, { key: 'LEDAMT', label: 'Amount' }, { key: 'OUTLET', label: 'Outlet' }, { key: 'Cancelled', label: 'Cancelled' }]}
        />
        <RecordNav index={browser.index} total={headers.length} label="EXP No." onFirst={browser.goFirst} onPrev={browser.goPrev} onNext={browser.goNext} onLast={browser.goLast} />
        <SearchBox value={jump} onChange={setJump} onJump={doJump} />
        {cancelled && <span className="chip !text-bill">Cancelled</span>}
      </div>
      {deleting && (
        <div className="mb-3 rounded-xl border border-bill/40 bg-bill/10 p-3">
          <div className="mb-2 text-sm text-cream">Delete entry {browser.current?.EXPNO}? This cancels it — the record stays for audit, marked cancelled.</div>
          <div className="flex gap-2">
            <input className="field !py-1.5" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            <button className="btn-ghost !py-1.5" onClick={() => setDeleting(false)}>Keep</button>
            <button className="btn !border !border-bill/50 !py-1.5 text-bill" disabled={busy} onClick={doDelete}>{busy && <Spinner />}Delete</button>
          </div>
        </div>
      )}

      <div className="panel space-y-3 p-5">
        <div className="grid grid-cols-4 gap-2">
          <label className="block"><span className="label">EXP No.</span><input className="field !py-2 mt-1" value={browser.current?.EXPNO ?? 'New'} disabled /></label>
          <label className="block"><span className="label">Outlet</span><input className="field !py-2 mt-1" maxLength={25} value={outlet} onChange={(e) => setOutlet(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Billed by</span><input className="field !py-2 mt-1" maxLength={50} value={billedBy} onChange={(e) => setBilledBy(e.target.value)} disabled={readOnlyGrid} /></label>
          <label className="block"><span className="label">Ref no</span><input className="field !py-2 mt-1" maxLength={25} value={refNo} onChange={(e) => setRefNo(e.target.value)} disabled={readOnlyGrid} /></label>
        </div>
        <EditableGrid<Row> rows={rows} setRows={setRows} columns={columns} readOnly={readOnlyGrid} copyFields={['note']} newRow={blankRow}
          totals={<div className="num">Total Expense Amt {money(total)}</div>} />
        <label className="block"><span className="label">Remarks</span><input className="field !py-2 mt-1" value={remarks} onChange={(e) => setRemarks(e.target.value)} disabled={readOnlyGrid} /></label>
        {readOnlyGrid && !cancelled && <div className="text-xs text-mute">Click Edit to change this entry{!sameDay ? ' — only same-day entries can be edited; use Delete instead.' : '.'}</div>}
        {!browser.isNew && <div className="text-xs text-mute">Added by {browser.current?.AddedBy}</div>}
      </div>

      <div className="print-area fixed -left-[10000px] top-0">
        <div className="text-center text-base font-bold">Expense Entry {browser.current?.EXPNO ?? ''}</div>
        <div>Date: {browser.current ? new Date(browser.current.EXPDate).toLocaleDateString('en-IN') : ''}</div>
        <div>Outlet: {outlet}</div>
        <table className="mt-2 w-full text-xs"><tbody>
          {rows.filter((r) => r.ledId !== '').map((r) => <tr key={r.key}><td>{r.ledger}</td><td className="text-right">{money(r.amount, 0)}</td></tr>)}
        </tbody></table>
        <div className="mt-2 font-bold">Total {money(total)}</div>
        <div>Remarks: {remarks}</div>
      </div>
    </div>
  )
}
