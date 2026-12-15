/**
 * TypeScript mirror of backend/app/docdesigner/formula.py, so totals update live while typing.
 * The server always recomputes before saving. Grammar: numbers, #FIELD#, + - * / ( ),
 * SVTCOLSUM(#COL#), SVTCOLSUMGROUP(#COL#, #GRP#, n), SVTROUNDOFFAMT(x), SVTROUND50(x).
 */
import type { DocField } from './api'

type Tok = { t: 'num'; v: number } | { t: 'ref'; v: string } | { t: 'fn'; v: string } | { t: 'op'; v: string }

const cache = new Map<string, Tok[]>()

function lex(src: string): Tok[] {
  const hit = cache.get(src)
  if (hit) return hit
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) { i++; continue }
    if (c === '#') { const j = src.indexOf('#', i + 1); out.push({ t: 'ref', v: src.slice(i + 1, j).trim().toUpperCase() }); i = j + 1; continue }
    if (/[0-9.]/.test(c)) { let j = i; while (j < src.length && /[0-9.]/.test(src[j])) j++; out.push({ t: 'num', v: parseFloat(src.slice(i, j)) }); i = j; continue }
    if (/[A-Za-z_]/.test(c)) { let j = i; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++; out.push({ t: 'fn', v: src.slice(i, j).toUpperCase() }); i = j; continue }
    if ('+-*/(),'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue }
    throw new Error(`Unexpected '${c}' in formula`)
  }
  cache.set(src, out)
  return out
}

export const money = (v: number, places = 2) => {
  const f = 10 ** places
  return Math.sign(v) * Math.round(Math.abs(v) * f + 1e-9) / f
}

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0 }

export function evaluate(src: string, values: Record<string, unknown>, detail: Record<string, unknown>[] = []): number {
  const toks = lex(src)
  let p = 0
  const peek = () => toks[p]
  const take = () => toks[p++]
  const expect = (v: string) => { const t = take(); if (!t || t.t !== 'op' || t.v !== v) throw new Error(`Expected ${v}`) }
  const colArg = () => { const t = take(); if (!t || t.t !== 'ref') throw new Error('Expected #FIELD#'); return t.v }

  function primary(): number {
    const t = take()
    if (!t) throw new Error('Unexpected end')
    if (t.t === 'num') return t.v
    if (t.t === 'ref') return num(values[t.v])
    if (t.t === 'op' && t.v === '(') { const v = expr(); expect(')'); return v }
    if (t.t === 'op' && t.v === '-') return -primary()
    if (t.t === 'op' && t.v === '+') return primary()
    if (t.t === 'fn') {
      expect('(')
      let v = 0
      if (t.v === 'SVTCOLSUM') { const c = colArg(); v = detail.reduce((a, r) => a + num(r[c]), 0) }
      else if (t.v === 'SVTCOLSUMGROUP') {
        const c = colArg(); expect(','); const g = colArg(); expect(','); const want = expr()
        v = detail.reduce((a, r) => a + (num(r[g]) === want ? num(r[c]) : 0), 0)
      } else if (t.v === 'SVTROUNDOFFAMT') { const x = expr(); v = money(money(x, 0) - money(x)) }
      else if (t.v === 'SVTROUND50') { const x = expr(); v = money(Math.round(x * 2) / 2) }
      else throw new Error(`Function ${t.v} not allowed`)
      expect(')')
      return v
    }
    throw new Error('Bad formula')
  }
  function term(): number {
    let v = primary()
    while (peek()?.t === 'op' && (peek()!.v === '*' || peek()!.v === '/')) {
      const op = take().v, r = primary()
      v = op === '*' ? v * r : r ? v / r : 0
    }
    return v
  }
  function expr(): number {
    let v = term()
    while (peek()?.t === 'op' && (peek()!.v === '+' || peek()!.v === '-')) {
      const op = take().v, r = term()
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  const v = expr()
  if (p < toks.length) throw new Error('Trailing tokens in formula')
  return v
}

/** Same algorithm as the server: detail formulas per row, then header/total/footer until stable. */
export function compute(fields: DocField[], header: Record<string, unknown>, detail: Record<string, unknown>[]) {
  const det = fields.filter((f) => f.section === 'Detail' && f.formula).sort((a, b) => a.order - b.order)
  for (const row of detail) for (const f of det) row[f.code] = money(evaluate(f.formula!, row))
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(header)) out[k] = num(v)
  for (const f of fields) if (f.section !== 'Detail' && (header[f.code] === undefined || header[f.code] === '') && f.default) out[f.code] = num(f.default)
  const hdr = fields.filter((f) => f.section !== 'Detail' && f.formula).sort((a, b) => a.order - b.order)
  for (let pass = 0; pass < 4; pass++) {
    let changed = false
    for (const f of hdr) {
      const v = money(evaluate(f.formula!, out, detail))
      if (out[f.code] !== v) { out[f.code] = v; changed = true }
    }
    if (!changed) break
  }
  return out
}
