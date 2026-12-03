import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { useMe } from '@/hooks/useAuth'
import { referrerHost, track } from '@/lib/analytics'

/** Counts a page view on every route change. The admin's own visits are left out. */
export function PageViewTracker() {
  const { pathname } = useLocation()
  const isAdmin = useMe().data?.role === 'admin'
  const first = useRef(true)
  useEffect(() => {
    if (isAdmin) return
    // the referrer only describes how the visitor arrived, i.e. the first page of the visit
    track('page_view', pathname, first.current ? referrerHost() : '')
    first.current = false
  }, [pathname, isAdmin])
  return null
}
