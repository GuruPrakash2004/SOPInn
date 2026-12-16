/** Live updates from the server (`/ws`). One socket per tab, auto-reconnecting. */
import { useEffect, useRef, useState } from 'react'
import { useSession } from './store/session'

export type LiveEvent = 'tables.changed' | 'kot.new' | 'kot.changed' | 'kds.changed' | 'bill.changed' | 'token.changed' | 'designer.changed'
type Listener = (event: LiveEvent, data: any) => void

const listeners = new Set<Listener>()
let socket: WebSocket | null = null
let retry = 0
let timer: number | undefined
let ping: number | undefined
const status = { online: false, subs: new Set<(o: boolean) => void>() }

function setOnline(o: boolean) {
  status.online = o
  status.subs.forEach((f) => f(o))
}

function connect() {
  const token = useSession.getState().token
  if (!token || socket) return
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  const ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`)
  socket = ws
  ws.onopen = () => {
    retry = 0
    setOnline(true)
    ping = window.setInterval(() => ws.readyState === 1 && ws.send('ping'), 25000)
    listeners.forEach((l) => l('tables.changed', null)) // resync after (re)connect
  }
  ws.onmessage = (m) => {
    try {
      const { event, data } = JSON.parse(m.data)
      listeners.forEach((l) => l(event, data))
    } catch { /* ignore */ }
  }
  ws.onclose = () => {
    socket = null
    setOnline(false)
    window.clearInterval(ping)
    if (useSession.getState().token) {
      timer = window.setTimeout(connect, Math.min(15000, 800 * 2 ** retry++))
    }
  }
}

export function disconnectLive() {
  window.clearTimeout(timer)
  socket?.close()
  socket = null
}

/** Call `fn` when any of `events` arrives. */
export function useLive(events: LiveEvent[], fn: (event: LiveEvent, data: any) => void) {
  const ref = useRef(fn)
  ref.current = fn
  const key = events.join('|')
  useEffect(() => {
    connect()
    const l: Listener = (e, d) => { if (key.split('|').includes(e)) ref.current(e, d) }
    listeners.add(l)
    return () => { listeners.delete(l) }
  }, [key])
}

export function useOnline() {
  const [o, setO] = useState(status.online)
  useEffect(() => {
    connect()
    status.subs.add(setO)
    return () => { status.subs.delete(setO) }
  }, [])
  return o
}
