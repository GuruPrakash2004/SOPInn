import type { TableLive } from '../api'

/**
 * Tables matching what has been typed so far, best first. "1", "t1" and "table 1" all find
 * table 1 (and 10, 11...), because the screens show codes both with and without the "T".
 */
export function matchTables(tables: TableLive[], query: string): TableLive[] {
  const q = query.toLowerCase().replace(/\s+/g, '').replace(/^table/, '')
  if (!q) return tables
  const rank = (t: TableLive) => {
    const code = t.code.toLowerCase()
    if (code === q || `t${code}` === q) return 0
    if (code.startsWith(q) || `t${code}`.startsWith(q)) return 1
    return code.includes(q) ? 2 : 3
  }
  return tables.map((t) => [rank(t), t] as const).filter(([r]) => r < 3)
    .sort(([a, x], [b, y]) => a - b || x.code.localeCompare(y.code, undefined, { numeric: true }))
    .map(([, t]) => t)
}
