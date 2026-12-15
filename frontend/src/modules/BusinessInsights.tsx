/**
 * Business Insights: sales, channels, hours, best sellers, staff, payments, GST, cancellations.
 * Charts follow the dataviz rules: validated categorical slots (dark steps, checked against
 * the panel surface #1f1813), thin capped columns with 4px rounded data-ends, hairline grid,
 * hover tooltips, a legend for >= 2 series, and a table view.
 */
import { useEffect, useMemo, useState } from 'react'
import { Table2 } from 'lucide-react'
import { api, money } from '../api'
import { Empty, PageHeader, Segmented, Spinner, toast } from '../ui/kit'

// categorical slots 1-3 and chart chrome come from CSS variables, so light / dark swap in one place (index.css)
const S1 = 'var(--viz-1)', S2 = 'var(--viz-2)', S3 = 'var(--viz-3)'
const GRID = 'var(--viz-grid)', AXIS = 'var(--viz-axis)'
/** One unit style per axis, chosen from the axis maximum. */
const axisLabel = (v: number, max: number) =>
  max >= 1e7 ? `${+(v / 1e7).toFixed(2)}Cr` : max >= 1e5 ? `${+(v / 1e5).toFixed(2)}L` : max >= 1e4 ? `${+(v / 1e3).toFixed(1)}K` : `${Math.round(v)}`
const iso = (d: Date) => d.toISOString().slice(0, 10)

function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? v
}

function StatTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="panel p-4">
      <div className="text-xs text-sand">{label}</div>
      <div className="mt-1 text-[26px] font-semibold leading-tight text-cream">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-mute">{sub}</div>}
    </div>
  )
}

interface Series { key: string; name: string; color: string }

/** Column chart (single or stacked) with one baseline, hairline grid and per-column tooltips. */
function Columns({ data, series, label, height = 220, fmt = money }: {
  data: Record<string, any>[]; series: Series[]; label: (d: any) => string; height?: number; fmt?: (v: number) => string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 640, H = height, L = 44, B = 26, T = 10
  const totals = data.map((d) => series.reduce((a, s) => a + (Number(d[s.key]) || 0), 0))
  const max = niceMax(Math.max(0, ...totals))
  const band = (W - L) / Math.max(1, data.length)
  const bw = Math.min(24, band * 0.6)
  const y = (v: number) => T + (H - T - B) * (1 - v / max)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => k * max)
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Column chart" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W} y1={y(t)} y2={y(t)} style={{ stroke: t === 0 ? AXIS : GRID }} strokeWidth={1} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="fill-sand num" fontSize={11}>{axisLabel(t, max)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = L + band * i + band / 2
          let acc = 0
          const segs = series.map((s, si) => {
            const v = Number(d[s.key]) || 0
            const y0 = y(acc), y1 = y(acc + v)
            acc += v
            const top = si === series.length - 1 || series.slice(si + 1).every((n) => !(Number(d[n.key]) > 0))
            const h = Math.max(0, y0 - y1 - (si > 0 ? 2 : 0))   // 2px surface gap between stacked segments
            if (v <= 0 || h <= 0) return null
            const r = top ? Math.min(4, h) : 0
            const x0 = cx - bw / 2, yt = y1
            const path = `M${x0},${y0 - (si > 0 ? 2 : 0)} V${yt + r} Q${x0},${yt} ${x0 + r},${yt} H${x0 + bw - r} Q${x0 + bw},${yt} ${x0 + bw},${yt + r} V${y0 - (si > 0 ? 2 : 0)} Z`
            return <path key={s.key} d={path} style={{ fill: s.color }} opacity={hover == null || hover === i ? 1 : 0.45} />
          })
          return (
            <g key={i}>
              {segs}
              <rect x={L + band * i} y={T} width={band} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
              {(data.length <= 14 || i % Math.ceil(data.length / 12) === 0) && (
                <text x={cx} y={H - 8} textAnchor="middle" className="fill-sand" fontSize={11}>{label(d)}</text>
              )}
            </g>
          )
        })}
      </svg>
      {hover != null && data[hover] && (
        <div className="pointer-events-none absolute top-0 z-10 rounded-xl border border-line bg-ink/95 px-3 py-2 text-xs shadow-xl"
          style={{ left: `${((L + band * hover + band / 2) / W) * 100}%`, transform: 'translateX(-50%)' }}>
          <div className="mb-1 font-semibold text-cream">{label(data[hover])}</div>
          {series.map((s) => (
            <div key={s.key} className="num flex items-center gap-2 text-sand"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name}<span className="ml-auto pl-3 text-cream">{fmt(Number(data[hover][s.key]) || 0)}</span></div>
          ))}
          {series.length > 1 && <div className="num mt-1 flex justify-between border-t border-line pt-1 text-cream"><span>Total</span><span className="pl-3">{fmt(totals[hover])}</span></div>}
        </div>
      )}
    </div>
  )
}

function LegendRow({ series }: { series: Series[] }) {
  return <div className="flex gap-4 text-xs text-sand">{series.map((s) => <span key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span>)}</div>
}

/** Tall segmented bar: one whole split into parts, share printed inside when it fits. */
function SegmentedBar({ parts }: { parts: { name: string; value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0)
  if (!total) return <div className="text-sm text-mute">No data</div>
  return (
    <div>
      <div className="flex h-7 gap-[2px]" role="img" aria-label={parts.map((p) => `${p.name} ${Math.round((p.value / total) * 100)}%`).join(', ')}>
        {parts.filter((p) => p.value > 0).map((p) => {
          const share = p.value / total
          return (
            <div key={p.name} title={`${p.name}: ${money(p.value, 0)} (${(share * 100).toFixed(1)}%)`} className="flex items-center rounded px-2 text-xs font-semibold text-white" style={{ width: `${share * 100}%`, background: p.color }}>
              {share > 0.12 && `${Math.round(share * 100)}%`}
            </div>
          )
        })}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-sand">
        {parts.map((p) => <span key={p.name} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />{p.name} <span className="num text-cream">{money(p.value, 0)}</span></span>)}
      </div>
    </div>
  )
}

/** Horizontal bars, value at the tip, single series. */
function HBars({ rows, fmt = (v: number) => money(v, 0) }: { rows: { label: string; value: number; sub?: string }[]; fmt?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="group grid grid-cols-[minmax(110px,180px)_1fr] items-center gap-3" title={`${r.label}: ${fmt(r.value)}${r.sub ? ` · ${r.sub}` : ''}`}>
          <div className="truncate text-sm text-cream">{r.label}{r.sub && <span className="ml-1.5 text-xs text-mute">{r.sub}</span>}</div>
          <div className="flex items-center gap-2">
            <div className="h-3.5 rounded-r-[4px] transition group-hover:brightness-125" style={{ width: `${(r.value / max) * 85}%`, background: S1, minWidth: 2 }} />
            <span className="num shrink-0 text-xs text-sand">{fmt(r.value)}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

function Card({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="panel p-5">
      <div className="mb-4 flex items-center justify-between gap-3"><h2 className="font-semibold text-cream">{title}</h2>{right}</div>
      {children}
    </section>
  )
}

export default function BusinessInsights() {
  const [range, setRange] = useState<'7' | '30' | '90'>('7')
  const [end, setEnd] = useState<string>('')          // chosen by the user; '' = last day with bills
  const [shownEnd, setShownEnd] = useState<string>('')
  const [data, setData] = useState<{ s: any; items: any; staff: any; cancels: any; gst: any } | null>(null)
  const [loading, setLoading] = useState(false)
  const [table, setTable] = useState(false)

  useEffect(() => {
    let live = true
    ;(async () => {
      setLoading(true)
      try {
        // the end date defaults to the last day with bills (the server picks it)
        const e = end || undefined
        const s0 = await api.summary(undefined, e)
        const endDate = s0.end as string
        const start = iso(new Date(new Date(endDate).getTime() - (Number(range) - 1) * 86400000))
        const [s, items, staff, cancels, gst] = await Promise.all([
          api.summary(start, endDate), api.itemSales(start, endDate), api.staff(start, endDate), api.cancellations(start, endDate), api.gst(start, endDate),
        ])
        if (live) { setData({ s, items, staff, cancels, gst }); setShownEnd(endDate) }
      } catch (err) { toast.err(err) } finally { if (live) setLoading(false) }
    })()
    return () => { live = false }
  }, [range, end])

  const daily = useMemo(() => (data?.s.daily ?? []).map((d: any) => ({ ...d, dine: (d.sales ?? 0) - (d.takeaway ?? 0) })), [data])
  const hourly = useMemo(() => {
    const by = new Map<number, any>((data?.s.hourly ?? []).map((h: any) => [h.h, h]))
    return Array.from({ length: 24 }, (_, h) => ({ h, sales: by.get(h)?.sales ?? 0, bills: by.get(h)?.bills ?? 0 })).filter((x, i, a) => x.sales > 0 || (i > 0 && a[i - 1].sales > 0))
  }, [data])

  const t = data?.s.totals
  const dayLabel = (d: any) => new Date(d.d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  return (
    <div className="p-5">
      <PageHeader title="Business Insights" sub={data ? `${new Date(data.s.start).toLocaleDateString('en-IN', { dateStyle: 'medium' })} – ${new Date(data.s.end).toLocaleDateString('en-IN', { dateStyle: 'medium' })}` : 'Sales, GST and staff from the live database'}>
        <Segmented value={range} onChange={setRange} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} />
        <input type="date" className="field !w-auto !py-2" value={end || shownEnd} onChange={(e) => setEnd(e.target.value)} aria-label="End date" />
        <button className={`chip !py-2 ${table ? 'chip-on' : ''}`} onClick={() => setTable((x) => !x)}><Table2 size={14} />Table view</button>
      </PageHeader>
      {!data ? <div className="grid h-60 place-items-center">{loading ? <Spinner /> : <Empty title="No data" />}</div> : (
        <div className={`space-y-4 transition ${loading ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatTile label="Sales" value={money(t.sales, 0)} sub={`${data.s.days} day${data.s.days > 1 ? 's' : ''}`} />
            <StatTile label="Bills" value={t.bills.toLocaleString('en-IN')} sub={`${t.kots.toLocaleString('en-IN')} KOTs`} />
            <StatTile label="Average bill" value={money(data.s.avgBill, 0)} sub={`PAX ${t.pax.toLocaleString('en-IN')}`} />
            <StatTile label="Table turnover" value={`${data.s.turnover}×`} sub="dine-in bills per table per day" />
            <StatTile label="GST collected" value={money(t.cgst + t.sgst, 0)} sub={`on food ${money(t.food, 0)}`} />
          </div>

          <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
            <Card title="Daily sales" right={<LegendRow series={[{ key: 'dine', name: 'Dine-in', color: S1 }, { key: 'takeaway', name: 'Takeaway', color: S2 }]} />}>
              {table ? (
                <table className="w-full text-sm"><thead className="text-left text-xs text-mute"><tr><th className="py-1">Day</th><th className="text-right">Bills</th><th className="text-right">Dine-in</th><th className="text-right">Takeaway</th><th className="text-right">Total</th></tr></thead>
                  <tbody className="num divide-y divide-line-soft">{daily.map((d: any) => <tr key={d.d}><td className="py-1.5 text-cream">{dayLabel(d)}</td><td className="text-right">{d.bills}</td><td className="text-right">{money(d.dine, 0)}</td><td className="text-right">{money(d.takeaway, 0)}</td><td className="text-right text-cream">{money(d.sales, 0)}</td></tr>)}</tbody></table>
              ) : daily.length ? (
                <Columns data={daily} label={dayLabel} series={[{ key: 'dine', name: 'Dine-in', color: S1 }, { key: 'takeaway', name: 'Takeaway', color: S2 }]} />
              ) : <Empty title="No bills in this period" />}
            </Card>
            <div className="space-y-4">
              <Card title="Channel mix">
                <SegmentedBar parts={data.s.channels.map((c: any, i: number) => ({ name: c.name, value: c.value, color: i ? S2 : S1 }))} />
              </Card>
              <Card title="Payment modes">
                <SegmentedBar parts={[{ name: 'Cash', value: t.cash, color: S1 }, { name: 'Card', value: t.card, color: S2 }, { name: 'UPI', value: t.upi, color: S3 }]} />
              </Card>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Busy hours" right={<span className="text-xs text-mute">sales by hour the bill was made</span>}>
              {hourly.length ? <Columns data={hourly} height={200} label={(d) => `${String(d.h).padStart(2, '0')}h`} series={[{ key: 'sales', name: 'Sales', color: S1 }]} /> : <Empty title="No bills" />}
            </Card>
            <Card title="Best sellers" right={<span className="text-xs text-mute">by revenue</span>}>
              {data.items.items.length ? <HBars rows={data.items.items.slice(0, 10).map((r: any) => ({ label: r.ItemName, value: r.amount, sub: `${r.qty} sold` }))} /> : <Empty title="No items sold" />}
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Card title="Staff performance">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-mute"><tr><th className="py-1">Staff</th><th className="text-right">Bills</th><th className="text-right">Sales</th><th className="text-right">Avg</th></tr></thead>
                <tbody className="num divide-y divide-line-soft">
                  {data.staff.staff.slice(0, 10).map((r: any) => <tr key={r.WtrID}><td className="py-1.5 text-cream">{r.name}</td><td className="text-right">{r.bills}</td><td className="text-right text-cream">{money(r.sales, 0)}</td><td className="text-right">{money(r.avg, 0)}</td></tr>)}
                </tbody>
              </table>
            </Card>
            <Card title="GST summary">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-mute"><tr><th className="py-1">Rate</th><th className="text-right">Taxable</th><th className="text-right">CGST</th><th className="text-right">SGST</th></tr></thead>
                <tbody className="num divide-y divide-line-soft">
                  {data.gst.rates.map((r: any) => <tr key={r.rate}><td className="py-1.5 text-cream">{r.rate}%</td><td className="text-right">{money(r.taxable, 0)}</td><td className="text-right">{money(r.cgst)}</td><td className="text-right">{money(r.sgst)}</td></tr>)}
                </tbody>
              </table>
              <div className="mt-3 text-xs text-mute">Beverages are billed at 0% in the Billing Category master. Confirm rates with your accountant.</div>
            </Card>
            <Card title="Cancellations" right={<span className="num text-xs text-sand">{data.cancels.total.n} · {money(data.cancels.total.value, 0)}</span>}>
              <div className="max-h-56 space-y-1.5 overflow-y-auto">
                {data.cancels.rows.slice(0, 20).map((r: any, i: number) => (
                  <div key={i} className="flex items-center gap-2 text-sm"><span className="text-mute">T{r.TblCode}</span><span className="min-w-0 flex-1 truncate text-cream">{r.KotQty}× {r.ItemName}</span><span className="truncate text-xs text-mute">{r.Remarks}</span></div>
                ))}
                {!data.cancels.rows.length && <div className="text-sm text-mute">No cancellations.</div>}
              </div>
            </Card>
          </div>

          {data.items.zero.length > 0 && (
            <Card title={`Menu items with no sales (${data.items.zero.length})`}>
              <div className="flex flex-wrap gap-1.5">{data.items.zero.map((z: any) => <span key={z.ItemID} className="chip">{z.ItemName}</span>)}</div>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
