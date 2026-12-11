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
