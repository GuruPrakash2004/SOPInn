/** The POSInn crest. The wordmark is black on light surfaces and white on dark ones. */
import { useStage } from '../store/stage'

export function Logo({ className = '' }: { className?: string }) {
  const light = useStage((s) => s.theme) === 'light'
  return <img src={light ? '/brand/posinn-light.png' : '/brand/posinn-dark.png'} alt="POSInn" draggable={false} className={`object-contain ${className}`} />
}
