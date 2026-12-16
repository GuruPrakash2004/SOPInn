/**
 * Shared "legacy form" building blocks for the Windows-style transaction pages (Food Wastage,
 * Expense Entry, Party Order, Production Issue, Purchase Bill): a record navigator (first/prev/
 * next/last/search, like the old doc-designer screens), a New/Edit/Delete/Close/Print/Options
 * toolbar, and an inline-editable line grid with Remove Row / Replace Rest / Copy Prev Row Data.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, CopyPlus, FilePlus2, Pencil, Plus, Printer, Search, Settings, Trash, Trash2, X } from 'lucide-react'
import { exportCsv, toast } from './kit'

/** Debounced server-side item search: loads a starter page once, then re-queries as the user types
 * so a 50-row cap doesn't hide items that sort past the first page. Keeps found items cached by id
 * so a row that already picked one still shows its code/name/UOM after the query result moves on. */
export function useItemSearch<T extends { [k: string]: any }>(fetcher: (q: string) => Promise<T[]>, idKey: keyof T) {
  const [list, setList] = useState<T[]>([])
  const cache = useRef(new Map<any, T>())
  useEffect(() => { fetcher('').then((r) => { r.forEach((i) => cache.current.set(i[idKey], i)); setList(r) }).catch(() => {}) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const search = (q: string) => {
    fetcher(q).then((r) => { r.forEach((i) => cache.current.set(i[idKey], i)); setList(r) }).catch(() => {})
  }
  const byId = (id: any) => cache.current.get(id)
  return { list, search, byId }
}

/** A searchable item input for a grid cell. Matches the typed text against the item list as it
 * arrives (the search result lands async, after the keystroke that produced a full match), so
 * typing the exact name and tabbing away still selects it even though no further input event fires. */
export function ItemPicker<T>({ id, query, item, list, name, onQuery, onPick }: {
  id: string; query: string; item: T | null; list: T[]; name: (i: T) => string
  onQuery: (q: string) => void; onPick: (i: T | null) => void
}) {
  useEffect(() => {
    if (!item && query) {
      const hit = list.find((m) => name(m) === query)
      if (hit) onPick(hit)
    }
  }, [list]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="relative">
      <input className="field !w-full !py-1.5" list={id} placeholder="Item" value={item ? name(item) : query}
        onChange={(e) => { const hit = list.find((m) => name(m) === e.target.value) ?? null; onPick(hit); onQuery(e.target.value) }} />
      <datalist id={id}>{list.map((m, i) => <option key={i} value={name(m)} />)}</datalist>
    </div>
  )
}

// ---------------------------------------------------------------- record navigator
export function useRecordBrowser<T>(rows: T[]) {
  const [index, setIndex] = useState<number | null>(null)   // null = a fresh, unsaved record
  const current = index != null ? rows[index] ?? null : null
  const clamp = (i: number) => Math.max(0, Math.min(rows.length - 1, i))
  return {
    index, current, isNew: index == null,
    goNew: () => setIndex(null),
    goFirst: () => rows.length && setIndex(rows.length - 1),   // rows are newest-first; "first" = oldest
    goPrev: () => rows.length && setIndex((i) => clamp((i ?? -1) + 1)),
    goNext: () => rows.length && setIndex((i) => clamp((i ?? rows.length) - 1)),
    goLast: () => rows.length && setIndex(0),
    goTo: (i: number) => rows.length && setIndex(clamp(i)),
    atFirst: index === rows.length - 1, atLast: index === 0,
  }
}

export function RecordNav({ index, total, onFirst, onPrev, onNext, onLast, label }: {
  index: number | null; total: number; onFirst: () => void; onPrev: () => void; onNext: () => void; onLast: () => void; label: string
}) {
  const pos = index == null ? 'New' : `${total - index} of ${total}`
  return (
    <div className="flex items-center gap-1 rounded-xl border border-line-soft bg-bark px-1.5 py-1">
      <button className="rounded-lg p-1.5 text-sand hover:bg-walnut disabled:opacity-30" disabled={!total || index === total - 1} onClick={onFirst} title="First record" aria-label="First record"><ChevronFirst size={15} /></button>
      <button className="rounded-lg p-1.5 text-sand hover:bg-walnut disabled:opacity-30" disabled={!total || index === total - 1} onClick={onPrev} title="Previous record" aria-label="Previous record"><ChevronLeft size={15} /></button>
      <span className="min-w-[82px] px-1 text-center text-xs font-semibold text-cream">{label} · {pos}</span>
      <button className="rounded-lg p-1.5 text-sand hover:bg-walnut disabled:opacity-30" disabled={!total || index === 0} onClick={onNext} title="Next record" aria-label="Next record"><ChevronRight size={15} /></button>
      <button className="rounded-lg p-1.5 text-sand hover:bg-walnut disabled:opacity-30" disabled={!total || index === 0} onClick={onLast} title="Last record" aria-label="Last record"><ChevronLast size={15} /></button>
    </div>
  )
}

// ---------------------------------------------------------------- toolbar
export function EntryToolbar({ canEdit, canDelete, editing, isNew, busy, onNew, onEdit, onSave, onDelete, onClose, onPrint, exportName, exportColumns, exportRows }: {
  canEdit: boolean; canDelete: boolean; editing: boolean; isNew: boolean; busy?: boolean
  onNew: () => void; onEdit: () => void; onSave: () => void; onDelete: () => void; onClose: () => void; onPrint: () => void
  exportName?: string; exportColumns?: { key: string; label: string }[]; exportRows?: Record<string, any>[]
}) {
  const [opts, setOpts] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line-soft bg-bark p-1.5">
      <button className="chip !py-1.5" onClick={onNew}><FilePlus2 size={14} /> New</button>
      {editing ? (
        <button className="chip !py-1.5 !text-free" disabled={busy} onClick={onSave}><Pencil size={14} /> Save</button>
      ) : (
        <button className="chip !py-1.5" disabled={isNew || !canEdit} onClick={onEdit}><Pencil size={14} /> Edit</button>
      )}
      <button className="chip !py-1.5 !text-bill" disabled={isNew || !canDelete} onClick={onDelete}><Trash2 size={14} /> Delete</button>
      <button className="chip !py-1.5" onClick={onClose}><X size={14} /> Close</button>
      <button className="chip !py-1.5" disabled={isNew} onClick={onPrint}><Printer size={14} /> Print</button>
      {exportName && exportColumns && exportRows && (
        <div className="relative">
          <button className="chip !py-1.5" onClick={() => setOpts((v) => !v)}><Settings size={14} /> Options</button>
          {opts && (
            <div className="absolute left-0 top-full z-10 mt-1 w-44 rounded-xl border border-line-soft bg-coal p-1 shadow-xl">
              <button className="w-full rounded-lg px-2.5 py-2 text-left text-sm text-sand hover:bg-walnut hover:text-cream"
                onClick={() => { exportCsv(exportName, exportColumns, exportRows); setOpts(false) }}>Export CSV</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- editable grid
export interface GridColumn<R> { key: string; label: string; width?: string; align?: 'left' | 'right'; render: (row: R, set: (patch: Partial<R>) => void, readOnly: boolean) => ReactNode }

/** An inline-editable line grid, as close to the legacy item grid as the web lets it get:
 * add/remove rows, "Replace Rest" (push the focused row's editable fields down to every row
 * below it) and "Copy Prev Row Data" (pull the row above's editable fields into the focused row). */
export function EditableGrid<R extends { key: string }>({ rows, setRows, columns, readOnly, copyFields, newRow, totals }: {
  rows: R[]; setRows: (f: (rs: R[]) => R[]) => void; columns: GridColumn<R>[]; readOnly?: boolean
  /** fields "Replace Rest" / "Copy Prev Row Data" carry between rows (e.g. reason, rate, remarks — not item/qty) */
  copyFields: (keyof R)[]
  newRow: () => R
  totals?: ReactNode
}) {
  const [focus, setFocus] = useState(0)
  const set = (i: number, patch: Partial<R>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const remove = (i: number) => setRows((rs) => (rs.length > 1 ? rs.filter((_, k) => k !== i) : rs))
  const replaceRest = (i: number) => setRows((rs) => rs.map((r, k) => {
    if (k <= i) return r
    const patch: Partial<R> = {}
    for (const f of copyFields) patch[f] = rs[i][f]
    return { ...r, ...patch }
  }))
  const copyPrev = (i: number) => {
    if (i === 0) return toast.err('No previous row')
    setRows((rs) => rs.map((r, k) => {
      if (k !== i) return r
      const patch: Partial<R> = {}
      for (const f of copyFields) patch[f] = rs[i - 1][f]
      return { ...r, ...patch }
    }))
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-line-soft">
      <table className="w-full text-sm">
        <thead className="bg-walnut text-left text-xs text-mute">
          <tr>
            <th className="px-2 py-2 font-medium">SI</th>
            {columns.map((c) => <th key={c.key} className={`px-2 py-2 font-medium ${c.align === 'right' ? 'text-right' : ''}`} style={{ width: c.width }}>{c.label}</th>)}
            {!readOnly && <th className="px-2 py-2 font-medium">Row</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {rows.map((r, i) => (
            <tr key={r.key} className={focus === i && !readOnly ? 'bg-walnut/40' : ''} onFocus={() => setFocus(i)}>
              <td className="num px-2 py-1 text-mute">{i + 1}</td>
              {columns.map((c) => <td key={c.key} className={`px-2 py-1 ${c.align === 'right' ? 'text-right' : ''}`}>{c.render(r, (patch) => set(i, patch), !!readOnly)}</td>)}
              {!readOnly && (
                <td className="px-2 py-1">
                  <div className="flex items-center gap-0.5">
                    <button className="rounded-md p-1 text-mute hover:bg-bill/15 hover:text-bill" title="Remove row" aria-label={`Remove row ${i + 1}`} onClick={() => remove(i)}><Trash size={13} /></button>
                    <button className="rounded-md p-1 text-mute hover:bg-walnut hover:text-cream" title="Copy prev row data" aria-label={`Copy previous row into row ${i + 1}`} onClick={() => copyPrev(i)}><CopyPlus size={13} /></button>
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
        {totals && (
          <tfoot><tr className="border-t border-line-soft bg-walnut/40 font-semibold text-cream">
            <td className="px-2 py-2" />
            <td colSpan={columns.length + (readOnly ? 0 : 1)} className="px-2 py-2">{totals}</td>
          </tr></tfoot>
        )}
      </table>
      {!readOnly && (
        <div className="flex items-center gap-2 border-t border-line-soft bg-bark p-2">
          <button className="chip !py-1.5" onClick={() => setRows((rs) => [...rs, newRow()])}><Plus size={13} /> Add row</button>
          <button className="chip !py-1.5" onClick={() => replaceRest(focus)} title="Replace Rest — push this row's values down to every row below it"><CopyPlus size={13} /> Replace Rest</button>
          <span className="text-[11px] text-mute">applies to row {focus + 1}</span>
        </div>
      )}
    </div>
  )
}

export function SearchBox({ value, onChange, onJump }: { value: string; onChange: (v: string) => void; onJump: () => void }) {
  return (
    <form className="relative" onSubmit={(e) => { e.preventDefault(); onJump() }}>
      <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-mute" />
      <input className="field !w-36 !py-1.5 !pl-8 text-sm" placeholder="Go to no…" value={value} onChange={(e) => onChange(e.target.value)} />
    </form>
  )
}
