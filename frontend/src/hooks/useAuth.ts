import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, setUnauthorizedHandler, type User } from '@/lib/api'
import { ME_KEY, replaceSessionCache } from '@/lib/session'
import { useApp } from '@/store/app'

/** The signed-in user, or null for a visitor. `isLoading` is true only until the first answer. */
export function useMe() {
  return useQuery({ queryKey: ME_KEY, queryFn: api.me, staleTime: Infinity, retry: 1 })
}

/** Switching account must not show (or reuse ids from) the previous one's data. */
function switchTo(qc: QueryClient, user: User | null) {
  useApp.getState().resetSession()
  replaceSessionCache(qc, user)
}

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { username: string; password: string; register: boolean }) =>
      v.register ? api.register(v.username, v.password) : api.login(v.username, v.password),
    onSuccess: (user) => switchTo(qc, user),
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: api.logout,
    onSettled: () => switchTo(qc, null), // even if the request failed, drop the local state
  })
}

/** A 401 from any private endpoint means the session is gone: fall back to visitor mode. */
export function useSessionExpiry() {
  const qc = useQueryClient()
  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (qc.getQueryData(ME_KEY)) switchTo(qc, null)
    })
    return () => setUnauthorizedHandler(null)
  }, [qc])
}
