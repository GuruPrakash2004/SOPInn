/**
 * Talks to the local print agent (`tools/printagent`) running on this counter PC at
 * 127.0.0.1:8787. Only this browser tab's own machine can reach that address, so the
 * backend only ever builds the page images (`api.kotPrintPages`/`billPrintPages`) —
 * this module does the actual silent print.
 */
import type { PrintPages } from '../api'

const AGENT = 'http://127.0.0.1:8787'

export async function agentAvailable(timeoutMs = 1200): Promise<boolean> {
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), timeoutMs)
    const res = await fetch(`${AGENT}/health`, { signal: ctrl.signal })
    clearTimeout(t)
    return res.ok
  } catch {
    return false
  }
}

/** Sends pages to the local agent. Throws if the agent isn't reachable or refuses the job. */
export async function agentPrint(job: PrintPages, name = ''): Promise<void> {
  const res = await fetch(`${AGENT}/print`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ printer: job.printerName ?? '', copies: 1, name, pages: job.pages }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || `Print agent returned ${res.status}`)
  }
}

/** Prints via the local agent if it's reachable, otherwise falls back to the caller's `fallback`. */
export async function printOrFallback(job: PrintPages, name: string, fallback: () => void): Promise<void> {
  if (!(await agentAvailable())) {
    fallback()
    return
  }
  try {
    await agentPrint(job, name)
  } catch {
    fallback()
  }
}
