import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMe } from '@/hooks/useAuth'
import { api } from '@/lib/api'
import { useApp } from '@/store/app'

export function useServerSettings() {
  const { data: me } = useMe()
  // settings are per account: visitors keep the locally stored theme
  return useQuery({ queryKey: ['settings'], queryFn: api.getSettings, staleTime: Infinity, enabled: !!me })
}

/** Applies server-stored preferences: theme always, default params on the very first run. */
export function useSyncServerSettings() {
  const { data } = useServerSettings()
  useEffect(() => {
    if (!data) return
    const st = useApp.getState()
    if (st.theme !== data.theme) st.setTheme(data.theme)
    if (!st.defaultsApplied) st.applyDefaults(data.default_params)
  }, [data])
}
