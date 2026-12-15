/** The order screen for one table, the same in every Create Order view: dishes, Send to Kitchen, Print Bill. */
import { useState } from 'react'
import { api, type TableLive } from '../api'
import { useLiveStore } from '../store/live'
import { useSession } from '../store/session'
import { BillPanel } from './BillPanel'
import { Modal, toast } from './kit'
import { OrderComposer, toCart, type Line } from './OrderComposer'
import { TableStatus } from './TableStatus'

export function OrderPane({ t, big, onSent, onBilled }: {
  t: TableLive; big?: boolean
  /** after dishes went to the kitchen */
  onSent?: () => void
  /** after the bill window is closed */
  onBilled?: () => void
}) {
  const waiters = useLiveStore((s) => s.waiters)
  const canSend = useSession((s) => s.allowed('sendKot'))
  const canPrint = useSession((s) => s.allowed('generateBill'))
  const canBill = useSession((s) => s.can('quick-bill'))
  const [billing, setBilling] = useState(false)

  async function send(lines: Line[], meta: { waiterId: number | null; pax: number }) {
    if (!canSend) throw new Error('You are not allowed to send orders to the kitchen')
    const r = await api.sendKot({ tableId: t.id, waiterId: meta.waiterId, pax: meta.pax, lines: toCart(lines) })
    toast.ok(`KOT ${r.printKotNo} sent to the kitchen · Table ${r.tableCode}`)
    void useLiveStore.getState().refresh()
  }
  function closeBill() { setBilling(false); onBilled?.() }

  return (
    <>
      <OrderComposer
        big={big} tableId={t.id} table={t} showSent waiters={waiters} defaultWaiterId={t.waiterId}
        tools={<TableStatus t={t} />}
        onSend={async (lines, meta) => {
          if (!lines.length) return
          await send(lines, meta)
          onSent?.()
        }}
        onBill={canBill ? async (lines, meta) => {
          if (lines.length) await send(lines, meta)   // unsent dishes go to the kitchen first
          setBilling(true)
        } : undefined}
      />
      <Modal open={billing} onClose={closeBill} wide title={`Bill · Table ${t.code}`}>
        <BillPanel tableId={t.id} autoPrint={canPrint} onClose={closeBill} />
      </Modal>
    </>
  )
}
