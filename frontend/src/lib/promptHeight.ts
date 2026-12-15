/**
 * Height rules for the prompt box. The native CSS resize handle is unusable on touch screens, so a drag
 * handle drives the height instead; these helpers keep it within sane bounds on every device.
 */
export const MIN_PROMPT_HEIGHT = 128 // matches the textarea's min-h-32
export const MAX_PROMPT_HEIGHT = 720 // deeper than this and the form pushes the generate button off-screen
export const PROMPT_HEIGHT_KEY_STEP = 16

const fit = (h: number, max: number) => Math.min(max, Math.max(MIN_PROMPT_HEIGHT, Math.round(h)))

/** Fit `h` between the limits, never taller than 60% of the viewport (so the button below stays reachable). */
export function clampPromptHeight(h: number, viewportHeight: number): number {
  return fit(h, Math.min(MAX_PROMPT_HEIGHT, Math.max(MIN_PROMPT_HEIGHT, Math.round(viewportHeight * 0.6))))
}

/** Height after dragging the handle by `deltaY` pixels from `start`. */
export function draggedHeight(start: number, deltaY: number, viewportHeight: number): number {
  return clampPromptHeight(start + deltaY, viewportHeight)
}

/** A stored height is only trusted if it is a sane number; anything else falls back to the default. */
export function sanitizePromptHeight(h: unknown): number | null {
  return typeof h === 'number' && Number.isFinite(h) && h > 0 ? fit(h, MAX_PROMPT_HEIGHT) : null
}
