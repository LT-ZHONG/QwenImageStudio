/** First-party anonymous stats: a random id kept in localStorage, no cookies, nothing personal. */
export type AnalyticsEvent = 'page_view' | 'cta_click' | 'scene_click'

const KEY = 'qis_vid'

export function getVisitorId(): string {
  try {
    let id = localStorage.getItem(KEY)
    if (!id || !/^[0-9a-f]{32}$/.test(id)) {
      id = crypto.randomUUID().replaceAll('-', '')
      localStorage.setItem(KEY, id)
    }
    return id
  } catch {
    return '' // storage blocked: don't count this visitor rather than count them on every page
  }
}

function enabled(): boolean {
  return !import.meta.env.DEV && navigator.doNotTrack !== '1'
}

export function referrerHost(): string {
  try {
    const h = new URL(document.referrer).hostname
    return h && h !== location.hostname ? h : ''
  } catch {
    return ''
  }
}

/** Fire and forget: analytics must never break or slow the page. */
export function track(name: AnalyticsEvent, path: string = location.pathname, referrer = '', detail = ''): void {
  if (!enabled()) return
  const visitor_id = getVisitorId()
  if (!visitor_id) return
  fetch('/api/v1/analytics/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, visitor_id, path: path.slice(0, 128), referrer: referrer.slice(0, 128), detail }),
    keepalive: true, // survives the navigation that a button click triggers
  }).catch(() => {})
}
