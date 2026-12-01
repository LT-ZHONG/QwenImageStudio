import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useMe } from '@/hooks/useAuth'

/** Private pages: visitors are sent to the login page and come back here afterwards. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { data: me } = useMe()
  const loc = useLocation()
  if (!me) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />
  return children
}
