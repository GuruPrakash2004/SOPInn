import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Eye, EyeOff, Delete, KeyRound, LogIn, User } from 'lucide-react'
import { api } from '../api'
import { useSession } from '../store/session'
import { useStage } from '../store/stage'
import { Logo } from '../ui/Logo'
import { SoftventCard } from '../ui/SoftventCard'
import { Segmented, Spinner } from '../ui/kit'
import { QualityPicker, ThemeToggle } from './AppShell'

/** Kept on this device after logout when "Remember me" is ticked. */
const REMEMBER = 'posinn-remember'
function remembered(): { username: string; password: string } | null {
  try { return JSON.parse(localStorage.getItem(REMEMBER) ?? 'null') } catch { return null }
}

export default function LoginPage() {
  const nav = useNavigate()
  const scene = useStage((s) => s.scene)
  const setScene = useStage((s) => s.setScene)
  const token = useSession((s) => s.token)
  const [mode, setMode] = useState<'password' | 'pin'>('password')
  const [saved] = useState(remembered)
  const [username, setUsername] = useState(saved?.username ?? '')
  const [password, setPassword] = useState(saved?.password ?? '')
  const [remember, setRemember] = useState(saved != null)
  const [showPassword, setShowPassword] = useState(false)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shake, setShake] = useState(0)

  useEffect(() => {
    if (useStage.getState().scene !== 'opening') setScene('entrance')
  }, [setScene])
  // the door sequence ends by switching to the building scene
  useEffect(() => { if (scene === 'building' && token) nav('/welcome', { replace: true }) }, [scene, token, nav])

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      const r = await api.login(mode === 'pin' ? { pin } : { username, password })
      useSession.getState().set(r.token, r.user, r.outlet)
      if (!remember) localStorage.removeItem(REMEMBER)
      else if (mode === 'password') localStorage.setItem(REMEMBER, JSON.stringify({ username, password }))
      setScene('opening')
    } catch (err: any) {
      setError(err.message)
      setShake((n) => n + 1)
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  const opening = scene === 'opening'
  const key = (k: string) => {
    if (k === 'del') setPin((p) => p.slice(0, -1))
    else if (pin.length < 6) setPin((p) => p + k)
  }

  return (
    <div className="relative z-10 flex h-full flex-col">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-black/50" />
      <header className="relative flex items-center justify-between px-6 py-5 md:px-10">
        <div className="glass flex items-center gap-3 rounded-2xl py-1.5 pl-3 pr-4">
          <Logo className="h-14" />
          <div className="label !text-[10px]">Restaurant POS</div>
        </div>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <QualityPicker />
          {opening && (
            <button className="chip" onClick={() => { useStage.getState().setScene('building'); }}>Skip intro</button>
          )}
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-end gap-4 overflow-y-auto px-4 pb-6 md:flex-row md:items-center md:justify-end md:px-16 md:pb-0">
        <AnimatePresence>
          {!opening && (
            <motion.form
              key={shake}
              onSubmit={submit}
              initial={{ opacity: 0, x: 40, filter: 'blur(8px)' }}
              animate={{ opacity: 1, x: shake ? [0, -10, 10, -6, 6, 0] : 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.94, y: 20, filter: 'blur(10px)', transition: { duration: 0.5 } }}
              transition={{ duration: shake ? 0.45 : 0.9, delay: shake ? 0 : 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="glass w-full max-w-[400px] rounded-[28px] p-7 md:p-8"
            >
              <div className="label !text-brass">Welcome to</div>
              <h1 className="mt-1"><Logo className="mx-auto h-32 [@media(max-height:760px)]:h-20" /></h1>
              <p className="mt-2 text-sm text-sand">Sign in to open your point of sale.</p>

              <div className="mt-6">
                <Segmented value={mode} onChange={(m) => { setMode(m); setError('') }} options={[{ value: 'password', label: 'Password' }, { value: 'pin', label: 'Quick PIN' }]} />
              </div>

              {mode === 'password' ? (
                <div className="mt-5 space-y-3">
                  <label className="block">
                    <span className="label">User</span>
                    <div className="relative mt-1.5">
                      <User size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
                      <input className="field !pl-10" autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. ADMIN" />
                    </div>
                  </label>
                  <label className="block">
                    <span className="label">Password</span>
                    <div className="relative mt-1.5">
                      <KeyRound size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
                      <input className="field !pl-10 !pr-11" type={showPassword ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••" />
                      <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-mute hover:text-brass">
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </label>
                </div>
              ) : (
                <div className="mt-5">
                  <div className="flex justify-center gap-2.5 py-2" aria-label={`${pin.length} digits entered`}>
                    {Array.from({ length: 4 }, (_, i) => (
                      <span key={i} className={`h-3.5 w-3.5 rounded-full border transition ${i < pin.length ? 'border-brass bg-brass' : 'border-line'}`} />
                    ))}
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) => k === '' ? <span key="x" /> : (
                      <button type="button" key={k} onClick={() => key(k)} className="btn-ghost !py-3.5 text-lg" aria-label={k === 'del' ? 'Delete' : k}>
                        {k === 'del' ? <Delete size={18} /> : k}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {mode === 'password' && (
                <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-sand">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--color-brass)]" checked={remember}
                    onChange={(e) => { setRemember(e.target.checked); if (!e.target.checked) localStorage.removeItem(REMEMBER) }} />
                  Remember me on this device
                </label>
              )}

              {error && <div className="mt-4 rounded-xl border border-bill/40 bg-bill/10 px-3.5 py-2.5 text-sm text-[#ffbdb5]" role="alert">{error}</div>}

              <button type="submit" className="btn-primary mt-6 w-full !py-3.5 text-base" disabled={busy || (mode === 'pin' ? pin.length < 3 : !username || !password)}>
                {busy ? <Spinner /> : <LogIn size={18} />} Open Point of Sale
              </button>
            </motion.form>
          )}
        </AnimatePresence>
        {!opening && <SoftventCard className="w-full max-w-[320px] shrink-0 md:absolute md:bottom-6 md:left-10" />}
      </div>
    </div>
  )
}
