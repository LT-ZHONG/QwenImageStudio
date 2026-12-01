import { useQuery } from '@tanstack/react-query'
import { useMe } from '@/hooks/useAuth'
import { api } from '@/lib/api'

export const GUEST_QUOTA_KEY = ['guest-quota']

/**
 * The anonymous visitor's free-creation allowance. `isGuest` is false for signed-in users, who aren't limited
 * (and for whom the query doesn't run).
 */
export function useGuestQuota() {
  const { data: me } = useMe()
  const isGuest = !me
  const q = useQuery({ queryKey: GUEST_QUOTA_KEY, queryFn: api.guestQuota, enabled: isGuest, staleTime: 30_000 })
  return { isGuest, quota: q.data, loading: isGuest && q.isLoading }
}
