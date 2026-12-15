import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { create } from 'zustand'
import { X } from 'lucide-react'
import { STATE_COLOR, STATE_LABEL, type TableState } from '../api'

// ---------------------------------------------------------------- toasts
interface Toast { id: number; kind: 'ok' | 'err' | 'info'; text: string }
const useToasts = create<{ list: Toast[]; push: (k: Toast['kind'], t: string) => void; drop: (id: number) => void }>((set) => ({
  list: [],
  push: (kind, text) => {
    const id = Date.now() + Math.random()
    set((s) => ({ list: [...s.list.slice(-3), { id, kind, text }] }))
    setTimeout(() => set((s) => ({ list: s.list.filter((t) => t.id !== id) })), kind === 'err' ? 6000 : 3200)
  },
  drop: (id) => set((s) => ({ list: s.list.filter((t) => t.id !== id) })),
}))
export const toast = {
  ok: (t: string) => useToasts.getState().push('ok', t),
  err: (t: unknown) => useToasts.getState().push('err', t instanceof Error ? t.message : String(t)),
  info: (t: string) => useToasts.getState().push('info', t),
}

export function Toaster() {
  const { list, drop } = useToasts()
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[80] flex -translate-x-1/2 flex-col items-center gap-2" role="status" aria-live="polite">
      <AnimatePresence>
        {list.map((t) => (
          <motion.button
            key={t.id} onClick={() => drop(t.id)}
            initial={{ opacity: 0, y: 16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.98 }}
            className={`pointer-events-auto glass max-w-[90vw] rounded-xl px-4 py-2.5 text-sm font-medium ${t.kind === 'err' ? '!border-bill/60 text-[#ffc2bb]' : t.kind === 'ok' ? '!border-free/50 text-cream' : 'text-cream'}`}
          >
            <span className={`mr-2 inline-block h-2 w-2 rounded-full ${t.kind === 'err' ? 'bg-bill' : t.kind === 'ok' ? 'bg-free' : 'bg-brass'}`} />
            {t.text}
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  )
}

// ---------------------------------------------------------------- overlays
export function Modal({ open, onClose, title, children, wide, full }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean; full?: boolean }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  // rendered on <body>: inside an animated or blurred panel, `fixed` would be trapped in that panel
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="pointer-events-auto fixed inset-0 z-[60] flex items-stretch justify-end bg-black/55" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.div
            role="dialog" aria-modal="true"
            onMouseDown={(e) => e.stopPropagation()}
            initial={{ y: 24, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 16, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className={full
              ? 'flex h-full w-full flex-col bg-coal'
              : `glass m-auto flex max-h-[92vh] w-[94vw] flex-col rounded-3xl ${wide ? 'max-w-5xl' : 'max-w-lg'}`}
          >
            {title !== undefined && (
              <div className="flex items-center justify-between border-b border-line-soft px-6 py-4">
                <div className="font-display text-xl text-cream">{title}</div>
                <button onClick={onClose} className="rounded-lg p-1.5 text-sand hover:bg-walnut hover:text-cream" aria-label="Close"><X size={18} /></button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-auto">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

// ---------------------------------------------------------------- bits
export function StateDot({ state, size = 10 }: { state: TableState; size?: number }) {
  return <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: STATE_COLOR[state], boxShadow: `0 0 10px ${STATE_COLOR[state]}88` }} />
}

export function StateBadge({ state }: { state: TableState }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: `${STATE_COLOR[state]}22`, color: STATE_COLOR[state] }}>
      <StateDot state={state} size={7} />{STATE_LABEL[state]}
    </span>
  )
}

export function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-sand">
      {(['free', 'seated', 'cooking', 'ready', 'dining', 'bill'] as TableState[]).map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5"><StateDot state={s} size={8} />{STATE_LABEL[s]}</span>
      ))}
    </div>
  )
}

export function Kpi({ label, value, sub, accent }: { label: string; value: ReactNode; sub?: ReactNode; accent?: string }) {
  return (
    <div className="panel relative overflow-hidden p-4">
      <div className="absolute inset-x-0 top-0 h-[2px]" style={{ background: `linear-gradient(90deg, ${accent ?? '#e0a95c'}, transparent)` }} />
      <div className="label">{label}</div>
      <div className="num mt-1.5 font-display text-[28px] leading-none text-cream">{value}</div>
      {sub && <div className="mt-1.5 text-xs text-sand">{sub}</div>}
    </div>
  )
}

export function Segmented<T extends string>({ value, options, onChange, size = 'md' }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-coal/70 p-1">
      {options.map((o) => (
        <button
          key={o.value} onClick={() => onChange(o.value)}
          className={`relative rounded-lg font-semibold transition ${size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm'} ${value === o.value ? 'text-onaccent' : 'text-sand hover:text-cream'}`}
        >
          {value === o.value && <motion.span layoutId={`seg-${options.map((x) => x.value).join()}`} className="absolute inset-0 rounded-lg bg-brass" transition={{ type: 'spring', damping: 30, stiffness: 400 }} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

export function Empty({ icon, title, sub }: { icon?: ReactNode; title: string; sub?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      {icon && <div className="mb-1 text-brass/70">{icon}</div>}
      <div className="font-display text-lg text-cream">{title}</div>
      {sub && <div className="max-w-sm text-sm text-mute">{sub}</div>}
    </div>
  )
}

export function Spinner({ className = '' }: { className?: string }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} aria-label="Loading" />
}

export function PageHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-[30px] leading-tight text-cream">{title}</h1>
        {sub && <div className="mt-0.5 text-sm text-sand">{sub}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

export function ago(iso: string | null | undefined) {
  if (!iso) return ''
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return `${Math.floor(s)}s`
  const m = Math.floor(s / 60)
  if (m >= 1440) return `${Math.floor(m / 1440)}d`
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}
