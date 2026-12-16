import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { useProgress } from '@react-three/drei'
import Stage from './three/Stage'
import { useSession } from './store/session'
import { useStage } from './store/stage'
import { Toaster } from './ui/kit'
import { Logo } from './ui/Logo'
import LoginPage from './pages/LoginPage'
import WelcomePage from './pages/WelcomePage'
import AppShell from './pages/AppShell'

const CreateOrder = lazy(() => import('./modules/CreateOrder'))
const KitchenLive = lazy(() => import('./modules/KitchenLive'))
const Cashier = lazy(() => import('./modules/Cashier'))
const StockControl = lazy(() => import('./modules/StockControl'))
const BusinessInsights = lazy(() => import('./modules/BusinessInsights'))
const Masters = lazy(() => import('./modules/Masters'))
const ExpenseEntry = lazy(() => import('./modules/ExpenseEntry'))
const PartyOrder = lazy(() => import('./modules/PartyOrder'))
const ProductionIssue = lazy(() => import('./modules/ProductionIssue'))
const PurchaseBill = lazy(() => import('./modules/PurchaseBill'))
const FoodWastage = lazy(() => import('./modules/FoodWastage'))
const UserMaster = lazy(() => import('./modules/UserMaster'))

function RequireAuth({ children }: { children: ReactNode }) {
  const token = useSession((s) => s.token)
  const loc = useLocation()
  return token ? <>{children}</> : <Navigate to="/login" replace state={{ from: loc.pathname }} />
}

/** Warm white flash that hides the cut between scenes. */
function Flash() {
  const n = useStage((s) => s.flash)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!n) return
    setOn(true)
    const t = setTimeout(() => setOn(false), 620)
    return () => clearTimeout(t)
  }, [n])
  return (
    <AnimatePresence>
      {on && (
        <motion.div
          className="pointer-events-none fixed inset-0 z-[70]"
          style={{ background: 'radial-gradient(circle at 50% 55%, #fff4e2 0%, #ffd9a6 45%, #c98a4a 100%)' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.32, ease: 'easeIn' } }} exit={{ opacity: 0, transition: { duration: 0.9, ease: 'easeOut' } }}
        />
      )}
    </AnimatePresence>
  )
}

/** Branded loader while HDRIs, fonts and textures stream in. */
function Loader() {
  const { active, progress } = useProgress()
  const scene = useStage((s) => s.scene)
  const show = active && scene !== 'hidden'
  return (
    <AnimatePresence>
      {show && (
        <motion.div className="fixed inset-0 z-[65] grid place-items-center bg-ink" initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.8 } }}>
          <div className="flex flex-col items-center gap-5">
            <Logo className="h-40" />
            <div className="h-[2px] w-56 overflow-hidden rounded bg-line">
              <motion.div className="h-full bg-gradient-to-r from-brass-deep to-brass" animate={{ width: `${Math.max(6, progress)}%` }} />
            </div>
            <div className="label">Setting the tables · {Math.round(progress)}%</div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function Fallback() {
  return <div className="grid h-full place-items-center text-sand">Loading…</div>
}

function ThemeSync() {
  const theme = useStage((s) => s.theme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f6f1e9' : '#120d0a')
  }, [theme])
  return null
}

export default function App() {
  const token = useSession((s) => s.token)
  return (
    <BrowserRouter>
      <ThemeSync />
      <Stage />
      <Flash />
      <Loader />
      <Suspense fallback={<Fallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/welcome" element={<RequireAuth><WelcomePage /></RequireAuth>} />
          <Route path="/app" element={<RequireAuth><AppShell /></RequireAuth>}>
            <Route index element={<Navigate to="order" replace />} />
            <Route path="order" element={<CreateOrder />} />
            <Route path="kitchen" element={<KitchenLive />} />
            <Route path="cashier" element={<Cashier />} />
            {['tables', 'kot', 'touch', 'tab', 'takeaway'].map((p) => <Route key={p} path={p} element={<Navigate to="../order" replace />} />)}
            <Route path="bill" element={<Navigate to="../cashier" replace />} />
            <Route path="stock" element={<StockControl />} />
            <Route path="wastage" element={<FoodWastage />} />
            <Route path="expense" element={<ExpenseEntry />} />
            <Route path="party-order" element={<PartyOrder />} />
            <Route path="production-issue" element={<ProductionIssue />} />
            <Route path="purchase" element={<PurchaseBill />} />
            <Route path="insights" element={<BusinessInsights />} />
            <Route path="masters" element={<Masters />} />
            <Route path="users" element={<UserMaster />} />
          </Route>
          <Route path="*" element={<Navigate to={token ? '/welcome' : '/login'} replace />} />
        </Routes>
      </Suspense>
      <Toaster />
    </BrowserRouter>
  )
}
