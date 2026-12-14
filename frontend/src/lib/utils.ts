import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Selected / active fill: brand gradient with white text. Every gradient stop is >= 5.2:1 against white
 * (see the --brand notes in index.css), so this is safe in both light and dark mode.
 */
export const BRAND_FILL = 'bg-gradient-to-br from-brand-from via-brand-via to-brand-to text-white'

/** "16:9" -> [16, 9]; anything unreadable counts as square. */
export function parseRatio(ratio: string | null | undefined): [number, number] {
  const [w, h] = (ratio ?? '').split(':').map(Number)
  return w > 0 && h > 0 ? [w, h] : [1, 1]
}
