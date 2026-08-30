import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * A horizontally-scrollable row with no visible scrollbar.
 *
 * `scrollbar-hide` alone is not enough: inside Telegram's webview a scrollbar
 * still painted despite `scrollbar-width: none` and `::-webkit-scrollbar`
 * being applied and supported (verified against Chrome 151). The reliable fix
 * is geometric — the scroller reserves space for the bar with `pb-5` and then
 * pulls it back with `-mb-5`, so the bar renders past the wrapper's clip line.
 *
 * The row stays swipeable on touch and wheel/drag-scrollable on desktop.
 *
 * `-mx-4` lets the row bleed to the screen edges inside the standard `px-4`
 * page padding, while items keep their inset via the inner `px-4`.
 */
export function ScrollRow({
  children,
  className,
  bleed = true,
}: {
  children: ReactNode
  /** Applied to the scroller — use for `gap-*` and any extra spacing. */
  className?: string
  /** Set false when the row should not extend past the page padding. */
  bleed?: boolean
}) {
  return (
    <div className={cn('overflow-hidden', bleed && '-mx-4')}>
      <div
        className={cn(
          'flex overflow-x-auto scrollbar-hide pb-5 -mb-5',
          bleed && 'px-4',
          className
        )}
      >
        {children}
      </div>
    </div>
  )
}
