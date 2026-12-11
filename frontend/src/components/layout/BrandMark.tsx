import { Wand2 } from 'lucide-react'
import { BRAND_FILL, cn } from '@/lib/utils'

/** The app's logo chip (brand gradient + wand). Decorative: the product name is always rendered next to it. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn(BRAND_FILL, 'flex size-7 shrink-0 items-center justify-center rounded-lg shadow-sm shadow-brand/30', className)}>
      <Wand2 aria-hidden className="size-4" />
    </span>
  )
}
