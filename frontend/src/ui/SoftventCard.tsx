/** "Designed & developed by" credit for Softvent, with the support numbers. Uses the app theme. */
import { Mail, Phone } from 'lucide-react'

export function SoftventCard({ compact = false, className = '' }: { compact?: boolean; className?: string }) {
  const line = `flex items-center justify-center gap-1.5 font-semibold text-cream ${compact ? 'text-[10.5px]' : 'text-sm'}`
  return (
    <div className={`rounded-2xl text-center ${compact ? 'panel p-2.5' : 'glass px-6 py-4'} ${className}`}>
      <div className={`font-semibold uppercase text-brass ${compact ? 'text-[9px] tracking-[0.12em]' : 'text-[11px] tracking-[0.14em]'}`}>Designed &amp; developed by</div>
      {/* the logo is maroon and grey, so it keeps a white plate in both themes */}
      <div className={`mx-auto mt-2 w-fit rounded-lg border border-line-soft bg-white ${compact ? 'px-2 py-1' : 'px-4 py-1.5'}`}>
        <img src="/brand/softvent.png" alt="Softvent" className={compact ? 'h-6' : 'h-9'} />
      </div>
      <div className={`border-t border-line-soft ${compact ? 'mt-2 pt-1.5' : 'mt-3 pt-3'}`}>
        <div className={line}>
          <Phone size={compact ? 10 : 14} className="shrink-0 text-brass" />
          <span><a className="hover:text-brass" href="tel:9945036934">9945036934</a> / <a className="hover:text-brass" href="tel:9880606365">9880606365</a></span>
        </div>
        <div className={`mt-1 ${line}`}>
          <Mail size={compact ? 10 : 14} className="shrink-0 text-brass" />
          <a className="hover:text-brass" href="mailto:mail@softvent.com">mail@softvent.com</a>
        </div>
      </div>
    </div>
  )
}
