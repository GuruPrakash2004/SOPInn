/**
 * PosInn API client. The backend serves this app, so every call is same-origin (`/api/...`);
 * in development Vite proxies `/api` and `/ws` to FastAPI on :8000.
 */
import { useSession } from './store/session'

// ----------------------------------------------------------------- types
export type TableState = 'free' | 'seated' | 'cooking' | 'ready' | 'dining' | 'bill'
export type KdsStatus = 'N' | 'C' | 'R' | 'S'

export interface Rights { admin: boolean; modules: string[]; actions: Record<string, boolean> }
export interface User { id: number; login: string; name: string; rights: Rights }
export interface LoginResult { token: string; user: User; outlet: string }

export interface Floor {
  id: number; name: string; level: number; layout: 'grand' | 'hall'; theme: string
  width: number; depth: number; tables: number; counts: Partial<Record<TableState, number>>
}
export interface TableLive {
  id: number; code: string; status: 'V' | 'O' | 'P'; state: TableState
  floorId: number | null; zone: string | null; x: number; z: number; rot: number
  shape: 'round' | 'rect' | 'square' | 'counter'; seats: number; priceCatId: number
  kots: number; amount: number; pax: number; since: string | null; lastOrderAt: string | null
  waiterId: number | null; waiter: string | null; billPrintedAt: string | null; isParcel: boolean
}
export interface Waiter { id: number; code: string; name: string }
export interface MenuItem {
  id: number; code: string; name: string; groupId: number; kcatId: number; bcatId: number; rate: number
  inMenu: boolean; hotKey: string | null; veg: boolean; image: string | null; modifiers: string[]
  /** meal periods the dish is offered in: any of M (morning), L (lunch), D (dinner) */
  meals: string
}
export interface Menu { priceCatId: number; groups: { id: number; name: string; parentId: number }[]; items: MenuItem[] }
export interface KotLine {
  KOTID: number; ItemID: number; SlNo: number; KotQty: number; Remarks: string; KOTRate: number; KOTAmt: number
  ItemName: string; KCatID: number; BCatID: number; kds?: KdsStatus
}
export interface Kot {
  KOTID: number; KOTNo: number; PrintKOTNO: string; TblID: number; WtrID: number; NoOfPax: number
  AddedOn: string; AddedBy: string; waiter: string; amount: number; lines: KotLine[]
}
export interface TableOrder { tableId: number; kots: Kot[]; amount: number }
export interface CartLine { itemId: number; qty: number; note?: string; modifiers?: string[] }
export interface KotResult { kotId: number; kotNo: number; printKotNo: string; tableId: number; tableCode: string }

export interface BillLine {
  ItemID: number; ItemName: string; KotID: number; KOTNo: number
  SVTPRODQTY: number; SVTPRODRATE: number; SVTPRODAMOUNT: number; BCATID: number; remarks: string
}
export type BillHeader = Record<string, number>
export interface Company { CompName?: string; Address1?: string; Address2?: string; Address3?: string; PhNo?: string; MobileNo?: string; GSTNO?: string; STATENAME?: string }
export interface BillPreview {
  table: { id: number; code: string; status: string }; company: Company
  kots: { id: number; no: number; printNo: string }[]; kotNoString: string; pax: number
  waiterId: number; waiter: string; discPer: number; billPrintedAt: string | null
  header: BillHeader; lines: BillLine[]; categories: Record<string, number>[]; upi?: string | null
}
export interface SettleResult { invId: number; invNo: string; value: number; change: number; cash: number; card: number; upi: number; header: BillHeader; lines: BillLine[] }
export interface SplitShare { kotId: number; itemId: number; qty: number }
export type TableAction = 'seat' | 'ready' | 'served' | 'bill' | 'reopen' | 'free'
export interface DirectResult { bill: SettleResult; preview: BillPreview; tokenNo: number | null }
export interface TodayBill {
  invId: number; invNo: string; time: string; value: number; cash: number; card: number; upi: number
  pax: number; by: string; table: string | null; takeaway: boolean
}
export interface Invoice { header: Record<string, any>; lines: { SlNo: number; ItemName: string; INVQty: number; InvRate: number; InvAmt: number }[]; company: Company }

export interface Ticket {
  kotId: number; kcatId: number; station: string; kotNo: number; printKotNo: string; tableId: number; table: string
  waiter: string; pax: number; status: KdsStatus; createdAt: string; startedAt: string | null; readyAt: string | null
  token: { no: number; name: string; paid: boolean } | null; parcel: boolean; overdueMin: number
  items: { itemId: number; name: string; qty: number; note: string; status: KdsStatus }[]
}
export interface Station { id: number; name: string }
export interface Token {
  id: number; no: number; kotId: number; kotNo: number; name: string; phone: string; pickupAt: string
  status: 'C' | 'R' | 'D' | 'X'; paid: boolean; invNo: string | null; amount: number; createdAt: string
  items: { name: string; qty: number; note: string }[]
}
export interface DocField {
  fldId: number; code: string; caption: string; section: 'Header' | 'Detail' | 'Footer' | 'Total'; dataType: string; width: number
  decimals: number; mandatory: boolean; hidden: boolean; readOnly: boolean; formula: string | null; list: string[] | null
  combo: { table: string; valueField: string; displayCols: string[] } | null; default: string | null; tooltip: string | null; order: number
}
export interface DocSchema { docId: number; docType: string; docName: string; hdrTable: string; dtlTable: string | null; fields: DocField[] }
export interface DocInfo { docId: number; type: string; name: string; hdrTable: string; dtlTable: string; short: string; fields: number; editable: boolean }
export interface MasterRows { doc: DocSchema; idField: string; codeField: string; fields: string[]; rows: Record<string, any>[] }

export interface ItemLookup { ItemID: number; ItemCode: string; ItemName: string; UOMID: number | null; UOMCode: string | null; PURRATE: number }
export interface SupplierLookup { SuppID: number; SuppCode: string; SuppName: string; GSTNO: string | null; MOBNO: string | null }

export interface WastageRow {
  WSTGID: number; WSTGNO: string; WSTGDate: string; OUTLET: string; FRMKS: string; AddedBy: string; TOTWASTEAMT: number
  Cancelled: string; ItemID: number; ItemName: string; WSTGQty: number; RMKS: string; WAMT: number; UOMCode: string | null
}
export interface ExpenseRow {
  EXPID: number; EXPNO: string; EXPDate: string; OUTLET: string; BILLEDBY: string; REFNO: string; RMKS1: string; AddedBy: string
  TOTEXPAMT: number; Cancelled: string; EXPDtlID: number; LEDID: number; LedCode: string; LEDAMT: number; RMKS: string
}
export interface PartyRow {
  PORDID: number; PORDNO: string; PORDDate: string; Name: string; PHNO: string; MBLNO: string; NoOfPax: number
  FNDT: string; FNTIME: string; PCAT: string; GRSSAMT: number; CGSTAMT: number; SGSTAMT: number; OTHAMT: number; TOT: number
  ORDTKN: string; AddedBy: string; Cancelled: string
}
export interface IssueRow {
  PISSID: number; PISSNO: string; PISSDate: string; REFNO: string; REFDT: string | null; RMKS1: string; TOTQTY: number
  AddedBy: string; Cancelled: string; PISSDtlID: number; ItemID: number; ItemName: string; PISSQty: number; RMKS: string; UOMCode: string | null
}
export interface PurchaseRow {
  PBID: number; PBNO: string; PBDate: string; SuppID: number; SuppName: string; SUPPDOCNO: string; SUPPDOCDATE: string | null
  TOTQTY: number; NETTOT: number; RMKS: string; AddedBy: string; Cancelled: string
}

// ----------------------------------------------------------------- core
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

function doFetch(method: string, path: string, body: unknown, token: string | null) {
  return fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = useSession.getState().token
  let res: Response
  try {
    res = await doFetch(method, path, body, token)
  } catch {
    // background polling (GET) hits occasional local network blips; one quiet retry avoids
    // surfacing a scary error for something that resolves itself a moment later
    if (method === 'GET') {
      await new Promise((r) => setTimeout(r, 400))
      try { res = await doFetch(method, path, body, token) }
      catch { throw new ApiError(0, 'Cannot reach the PosInn server. Check the network and try again.') }
    } else {
      throw new ApiError(0, 'Cannot reach the PosInn server. Check the network and try again.')
    }
  }
  if (res.status === 401 && token) useSession.getState().logout()
  const text = await res.text()
  const data = text ? (() => { try { return JSON.parse(text) } catch { return text } })() : null
  if (!res.ok) {
    const d = data && typeof data === 'object' ? (data as any).detail : data
    const msg = Array.isArray(d) ? d.map((e: any) => e.msg).join(', ') : d || res.statusText
    throw new ApiError(res.status, String(msg))
  }
  return data as T
}

const get = <T>(p: string) => request<T>('GET', p)
const post = <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {})
const put = <T>(p: string, b?: unknown) => request<T>('PUT', p, b ?? {})
const patch = <T>(p: string, b?: unknown) => request<T>('PATCH', p, b ?? {})
const qs = (o: Record<string, unknown>) => {
  const s = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
  return s ? `?${s}` : ''
}

// ----------------------------------------------------------------- endpoints
export const api = {
  login: (b: { username?: string; password?: string; pin?: string }) => post<LoginResult>('/api/auth/login', b),
  me: () => get<User>('/api/auth/me'),
  health: () => get<{ ok: boolean; db: string; floors: number; writes: boolean }>('/api/health'),

  // Smart Tables
  floors: () => get<Floor[]>('/api/tables/floors'),
  tables: (floor?: number) => get<TableLive[]>(`/api/tables${qs({ floor })}`),
  tableOrder: (id: number) => get<TableOrder>(`/api/tables/${id}/order`),
  waiters: () => get<Waiter[]>('/api/tables/waiters'),
  shiftTable: (fromId: number, toId: number) => post<{ moved: number; merged: boolean; from: string; to: string }>('/api/tables/shift', { fromId, toId }),
  serveTable: (id: number) => post<{ served: number }>(`/api/tables/${id}/serve`),
  setTableStatus: (id: number, action: TableAction, reason = '') => post<{ code: string }>(`/api/tables/${id}/status`, { action, reason }),
  moveTable: (id: number, x: number, z: number, rot = 0) => put(`/api/tables/${id}/layout`, { x, z, rot }),

  // Smart KOT / Tab Order / Touch POS
  menu: (tableId?: number) => get<Menu>(`/api/kot/menu${qs({ tableId })}`),
  sendKot: (b: { tableId: number; waiterId?: number | null; pax?: number | null; lines: CartLine[] }) => post<KotResult>('/api/kot', b),
  cancelKotItem: (kotId: number, b: { itemId: number; qty: number; reason: string }) => post<{ cancelKotNo: string; remaining: number }>(`/api/kot/${kotId}/cancel`, b),

  // Kitchen Live
  stations: () => get<Station[]>('/api/kds/stations'),
  tickets: (includeDone = false) => get<Ticket[]>(`/api/kds/tickets${qs({ includeDone: includeDone || undefined })}`),
  setTicket: (kotId: number, kcatId: number, status: KdsStatus) => post(`/api/kds/${kotId}/${kcatId}`, { status }),
  setItemTicket: (kotId: number, kcatId: number, itemId: number, status: KdsStatus) =>
    post(`/api/kds/${kotId}/${kcatId}/${itemId}`, { status }),

  // Quick Bill
  billPreview: (tableId: number, disc?: number, kots?: number[]) => get<BillPreview>(`/api/bill/preview/${tableId}${qs({ disc, kots: kots?.join(',') })}`),
  printBill: (tableId: number, discPer: number) => post<BillPreview>(`/api/bill/${tableId}/print`, { discPer }),
  settle: (tableId: number, b: { cash: number; card: number; upi: number; discPer?: number; kotIds?: number[]; contact?: string; customer?: string }) =>
    post<SettleResult>(`/api/bill/${tableId}/settle`, b),
  splitPreview: (tableId: number, b: { bills: SplitShare[][]; discPer: number; kotIds?: number[] }) =>
    post<BillHeader[]>(`/api/bill/${tableId}/split/preview`, b),
  splitSettle: (tableId: number, b: { bills: { lines: SplitShare[]; cash: number; card: number; upi: number }[]; discPer: number; kotIds?: number[] }) =>
    post<(SettleResult & { kotNoString: string })[]>(`/api/bill/${tableId}/split/settle`, b),
  invoice: (invId: number) => get<Invoice>(`/api/bill/invoice/${invId}`),
  todayBills: () => get<TodayBill[]>('/api/bill/today'),
  directBill: (b: {
    tableId: number | null; waiterId?: number | null; pax?: number; lines: CartLine[]; cash: number; card: number; upi: number
    discPer: number; customer: string; phone: string; kitchen: boolean
  }) => post<DirectResult>('/api/bill/direct', b),

  // Takeaway Express
  tokens: () => get<Token[]>('/api/takeaway/tokens'),
  newToken: (b: { lines: CartLine[]; name: string; phone: string; pickupAt: string; waiterId?: number | null; payNow: boolean; cash?: number; card?: number; upi?: number }) =>
    post<KotResult & { tokenId: number; tokenNo: number; bill?: SettleResult }>('/api/takeaway/tokens', b),
  payToken: (id: number, b: { cash: number; card: number; upi: number }) => post<SettleResult>(`/api/takeaway/tokens/${id}/pay`, b),
  tokenStatus: (id: number, status: Token['status']) => post(`/api/takeaway/tokens/${id}/status`, { status }),

  // Stock Control
  bom: () => get<any[]>('/api/stock/bom'),
  reorder: () => get<{ items: any[]; stockTracked: boolean }>('/api/stock/reorder'),
  wastageItems: (q = '') => get<ItemLookup[]>(`/api/stock/wastage/items${qs({ q })}`),
  wastage: (start?: string, end?: string) => get<{ rows: WastageRow[]; byReason: { reason: string; value: number }[]; total: number; start: string; end: string }>(`/api/stock/wastage${qs({ start, end })}`),
  wastageDetail: (id: number) => get<{ header: Record<string, any>; lines: Record<string, any>[] }>(`/api/stock/wastage/${id}`),
  postWastage: (b: { outlet: string; remarks: string; lines: { itemId: number; qty: number; reason: string; note?: string; amount?: number }[] }) => post<{ wstgNo: number }>('/api/stock/wastage', b),
  wastageUpdate: (id: number, b: { outlet: string; remarks: string; lines: { itemId: number; qty: number; reason: string; note?: string; amount?: number }[] }) =>
    put<{ wstgId: number }>(`/api/stock/wastage/${id}`, b),
  wastageCancel: (id: number, reason = '') => post<{ ok: true }>(`/api/stock/wastage/${id}/cancel`, { reason }),

  // Business Insights
  summary: (start?: string, end?: string) => get<any>(`/api/insights/summary${qs({ start, end })}`),
  itemSales: (start?: string, end?: string) => get<any>(`/api/insights/items${qs({ start, end })}`),
  staff: (start?: string, end?: string) => get<any>(`/api/insights/staff${qs({ start, end })}`),
  cancellations: (start?: string, end?: string) => get<any>(`/api/insights/cancellations${qs({ start, end })}`),
  gst: (start?: string, end?: string) => get<any>(`/api/insights/gst${qs({ start, end })}`),

  // Doc designer & masters
  docs: () => get<DocInfo[]>('/api/docs'),
  docSchema: (docId: number) => get<DocSchema>(`/api/docs/${docId}/schema`),
  docCombo: (docId: number, field: string) => get<{ value: any; label: string }[]>(`/api/docs/${docId}/combo/${field}`),
  docCompute: (docId: number, header: Record<string, unknown>, detail: Record<string, unknown>[] = []) =>
    post<{ header: Record<string, number>; detail: Record<string, unknown>[] }>(`/api/docs/${docId}/compute`, { header, detail }),
  masterRows: (docId: number) => get<MasterRows>(`/api/masters/${docId}`),
  masterCreate: (docId: number, values: Record<string, unknown>, inactive = false) => post<{ id: number }>(`/api/masters/${docId}`, { values, inactive }),
  masterUpdate: (docId: number, id: number, values: Record<string, unknown>, inactive = false) => put<{ id: number }>(`/api/masters/${docId}/${id}`, { values, inactive }),
  refreshDesigner: () => post<{ ok: true }>('/api/docs/refresh'),
  designerFields: (docId: number) => get<DocSchema>(`/api/docs/${docId}/designer`),
  designerFieldCreate: (docId: number, b: DesignerFieldBody) => post<{ fldId: number }>(`/api/docs/${docId}/designer/fields`, b),
  designerFieldUpdate: (docId: number, fldId: number, b: DesignerFieldBody) => put<{ updated: number }>(`/api/docs/${docId}/designer/fields/${fldId}`, b),
  designerFieldDelete: (docId: number, fldId: number) => request<{ deleted: number }>('DELETE', `/api/docs/${docId}/designer/fields/${fldId}`),
  items: (q = '', group?: number) => get<{ doc: DocSchema; items: any[]; priceCats: { PriceCatID: number; PriceCatCode: string }[] }>(`/api/items${qs({ q, group })}`),
  demoStatus: () => get<{ loaded: boolean | number; kots?: number; bills?: number; wastage?: number; tokens?: number }>('/api/demo'),
  demo: (action: 'seed' | 'clear') => post<Record<string, any>>(`/api/demo/${action}`),
  patchItem: (id: number, b: { inactive?: boolean; showInMenu?: boolean; rates?: Record<number, number>; designer?: Record<string, unknown>; isVeg?: boolean; imageUrl?: string }) => patch(`/api/items/${id}`, b),

  // Expense Entry
  expenseRows: (start?: string, end?: string) => get<{ rows: ExpenseRow[]; byLedger: { ledger: string; value: number }[]; total: number; start: string; end: string }>(`/api/expense${qs({ start, end })}`),
  expenseDetail: (id: number) => get<{ header: Record<string, any>; lines: Record<string, any>[] }>(`/api/expense/${id}`),
  expenseCreate: (b: { outlet: string; billedBy: string; refNo: string; remarks: string; lines: { ledId: number; amount: number; note?: string }[] }) =>
    post<{ expId: number; expNo: number }>('/api/expense', b),
  expenseUpdate: (id: number, b: { outlet: string; billedBy: string; refNo: string; remarks: string; lines: { ledId: number; amount: number; note?: string }[] }) =>
    put<{ expId: number }>(`/api/expense/${id}`, b),
  expenseCancel: (id: number, reason = '') => post<{ ok: true }>(`/api/expense/${id}/cancel`, { reason }),
  expenseLedgers: () => get<{ value: any; label: string }[]>('/api/docs/205/combo/LEDID'),

  // Party Order
  partyRows: (start?: string, end?: string) => get<{ rows: PartyRow[]; total: number; start: string; end: string }>(`/api/party-order${qs({ start, end })}`),
  partyDetail: (id: number) => get<{ header: Record<string, any>; lines: Record<string, any>[] }>(`/api/party-order/${id}`),
  partyCreate: (b: PartyBody) => post<{ pordId: number; pordNo: number }>('/api/party-order', b),
  partyUpdate: (id: number, b: PartyBody) => put<{ pordId: number }>(`/api/party-order/${id}`, b),
  partyCancel: (id: number, reason = '') => post<{ ok: true }>(`/api/party-order/${id}/cancel`, { reason }),

  // Production Issue Entry
  issueItems: (q = '') => get<ItemLookup[]>(`/api/production-issue/items${qs({ q })}`),
  issueRows: (start?: string, end?: string) => get<{ rows: IssueRow[]; total: number; start: string; end: string }>(`/api/production-issue${qs({ start, end })}`),
  issueDetail: (id: number) => get<{ header: Record<string, any>; lines: Record<string, any>[] }>(`/api/production-issue/${id}`),
  issueCreate: (b: { refNo: string; refDate?: string | null; remarks: string; lines: { itemId: number; uomId?: number | null; qty: number; note?: string }[] }) =>
    post<{ pissId: number; pissNo: number }>('/api/production-issue', b),
  issueUpdate: (id: number, b: { refNo: string; refDate?: string | null; remarks: string; lines: { itemId: number; uomId?: number | null; qty: number; note?: string }[] }) =>
    put<{ pissId: number }>(`/api/production-issue/${id}`, b),
  issueCancel: (id: number, reason = '') => post<{ ok: true }>(`/api/production-issue/${id}/cancel`, { reason }),

  // Purchase Bill
  purchaseItems: (q = '') => get<ItemLookup[]>(`/api/purchase/items${qs({ q })}`),
  suppliers: (q = '') => get<SupplierLookup[]>(`/api/purchase/suppliers${qs({ q })}`),
  purchaseRows: (start?: string, end?: string) => get<{ rows: PurchaseRow[]; total: number; start: string; end: string }>(`/api/purchase${qs({ start, end })}`),
  purchaseDetail: (id: number) => get<{ header: Record<string, any>; lines: Record<string, any>[] }>(`/api/purchase/${id}`),
  purchaseCreate: (b: PurchaseBody) => post<{ pbId: number; pbNo: number }>('/api/purchase', b),
  purchaseUpdate: (id: number, b: PurchaseBody) => put<{ pbId: number }>(`/api/purchase/${id}`, b),
  purchaseCancel: (id: number, reason = '') => post<{ ok: true }>(`/api/purchase/${id}/cancel`, { reason }),

  // Printing
  printAgentUrl: (origin: string) => `/api/print/agent${qs({ origin })}`,
  printers: () => get<PrinterRow[]>('/api/printers'),
  printerCreate: (b: { name: string; stationHost?: string; agentPrinter: string }) => post<{ printerId: number }>('/api/printers', b),
  printerUpdate: (id: number, b: { name: string; stationHost?: string; agentPrinter: string }) => put<{ updated: number }>(`/api/printers/${id}`, b),
  printerDeactivate: (id: number) => request<{ updated: number }>('DELETE', `/api/printers/${id}`),
  kcatPrinters: () => get<{ KCatID: number; PrinterID: number }[]>('/api/kcat/printers'),
  bcatPrinters: () => get<{ BCatID: number; PrinterID: number }[]>('/api/bcat/printers'),
  setKcatPrinter: (kcatId: number, printerId: number | null) => put(`/api/kcat/${kcatId}/printer`, { printerId }),
  setBcatPrinter: (bcatId: number, printerId: number | null) => put(`/api/bcat/${bcatId}/printer`, { printerId }),
  kotPrintPages: (kotId: number, kcatId: number) => get<PrintPages>(`/api/print/kot/${kotId}/${kcatId}`),
  billPrintPages: (tableId: number, printerId?: number) => get<PrintPages>(`/api/print/bill/${tableId}${qs({ printerId })}`),

  // User Master
  users: () => get<{ UserID: number; LoginName: string; UserName: string }[]>('/api/users'),
  userRights: (userId: number) => get<UserRights>(`/api/users/${userId}/rights`),
  setUserRights: (userId: number, b: { modules: Record<string, boolean>; actions: Record<string, boolean> }) =>
    put<{ ok: true }>(`/api/users/${userId}/rights`, b),
}

export interface UserRights {
  user: { UserID: number; LoginName: string; UserName: string }; isAdmin: boolean
  modules: Record<string, boolean>; actions: Record<string, boolean>
}

export interface PrinterRow { PrinterID: number; Name: string; StationHost: string; AgentPrinter: string; Inactive: string }
export interface PrintPages { printerName: string | null; pages: { png: string; w: number; h: number }[] }
export interface DesignerFieldBody {
  code: string; caption: string; section: string; dataType: string; width?: number | null; decimals: number
  mandatory: boolean; hidden: boolean; readOnly: boolean; formula?: string | null; list?: string[] | null
  combo?: { table: string; valueField: string; displayCols: string[] } | null; default?: string | null
  tooltip?: string | null; order: number
}

interface PartyBody {
  name: string; address: string; kindAttn: string; phone: string; mobile: string; landmark: string
  funDate: string; funTime: string; priceCat: string; noOfPax: number; orderTakenBy: string; noOfWaiters: number
  cgstPer: number; sgstPer: number; otherAmt: number; remarks1: string; remarks2: string; remarks3: string
  lines: { itemId: number; qty: number; rate: number }[]
}
interface PurchaseBody {
  supplierId: number; addressId?: number; suppDocNo: string; suppDocDate?: string | null; remarks: string
  lines: { itemId: number; uomId?: number | null; qty: number; convFact: number; rate: number }[]
}

export const money = (v: number | null | undefined, dp = 2) =>
  '₹' + Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp })

export const STATE_LABEL: Record<TableState, string> = {
  free: 'Free', seated: 'Seated', cooking: 'Cooking', ready: 'Ready to serve', dining: 'Dining', bill: 'Bill due',
}
export const STATE_COLOR: Record<TableState, string> = {
  free: '#3fae6a', seated: '#9b7bd8', cooking: '#e5a823', ready: '#3b82f6', dining: '#2bb3a8', bill: '#e0524a',
}
