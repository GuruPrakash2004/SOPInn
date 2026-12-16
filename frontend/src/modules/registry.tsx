import type { ComponentType } from 'react'
import { Boxes, ChartLine, ChefHat, ClipboardList, Database, PackageMinus, PartyPopper, Receipt, Trash2, Truck, UserCog, Wallet } from 'lucide-react'

/** The PosInn pages and where they live. `key` is the rights key checked against the user. */
export interface ModuleDef { key: string; path: string; name: string; was: string; icon: ComponentType<{ size?: number; className?: string }>; group: 'Service' | 'Back office' | 'Setup' }

export const MODULES: ModuleDef[] = [
  { key: 'smart-tables', path: 'order', name: 'Create Order', was: 'Tables, KOT, Touch & Takeaway', icon: ClipboardList, group: 'Service' },
  { key: 'kitchen-live', path: 'kitchen', name: 'Kitchen Live', was: 'Kitchen Display', icon: ChefHat, group: 'Service' },
  { key: 'quick-bill', path: 'cashier', name: 'Cashier', was: 'Service Billing', icon: Receipt, group: 'Service' },
  { key: 'party-order', path: 'party-order', name: 'Party Order', was: 'Party Order', icon: PartyPopper, group: 'Service' },
  { key: 'stock-control', path: 'stock', name: 'Stock Control', was: 'Inventory', icon: Boxes, group: 'Back office' },
  { key: 'stock-control', path: 'wastage', name: 'Food Wastage', was: 'Food Wastage', icon: Trash2, group: 'Back office' },
  { key: 'production-issue', path: 'production-issue', name: 'Production Issue', was: 'Production Issue Entry', icon: PackageMinus, group: 'Back office' },
  { key: 'purchase-bill', path: 'purchase', name: 'Purchase Bill', was: 'Purchase Bill', icon: Truck, group: 'Back office' },
  { key: 'expense-entry', path: 'expense', name: 'Expense Entry', was: 'Expense Entry', icon: Wallet, group: 'Back office' },
  { key: 'business-insights', path: 'insights', name: 'Business Insights', was: 'Reports', icon: ChartLine, group: 'Back office' },
  { key: 'masters', path: 'masters', name: 'Masters', was: 'Doc Designer masters', icon: Database, group: 'Setup' },
  { key: 'user-master', path: 'users', name: 'User Master', was: 'User Rights', icon: UserCog, group: 'Setup' },
]
