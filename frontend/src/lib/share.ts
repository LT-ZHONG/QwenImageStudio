/** A public work's shareable page. Same URL the home page tiles hand out. */
export const workUrl = (origin: string, id: string): string => `${origin}/gallery?id=${encodeURIComponent(id)}`

export type ShareOutcome = 'shared' | 'copied' | 'dismissed'

/**
 * Share a public work: the native share sheet where the browser has one, otherwise copy its link.
 * Returns what happened so the caller can toast only when the link was copied.
 */
export async function shareWork(
  work: { id: string; prompt: string },
  origin: string = window.location.origin,
): Promise<ShareOutcome> {
  const url = workUrl(origin, work.id)
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Qwen Image Studio 作品', text: work.prompt, url })
      return 'shared'
    }
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch {
    // the user dismissed the share sheet, or the browser refused the clipboard
    return 'dismissed'
  }
}
