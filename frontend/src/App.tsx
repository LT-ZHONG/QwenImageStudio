import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { AppLayout } from '@/components/layout/AppLayout'
import { PageViewTracker } from '@/components/layout/PageViewTracker'
import { RequireAuth } from '@/components/layout/RequireAuth'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useMe, useSessionExpiry } from '@/hooks/useAuth'
import { useApplyTheme } from '@/hooks/useTheme'
import { useSyncServerSettings } from '@/hooks/useServerSettings'
import AuthPage from '@/pages/AuthPage'
import CreatePage from '@/pages/CreatePage'
import GalleryPage from '@/pages/GalleryPage'
import HomePage from '@/pages/HomePage'
import HistoryPage from '@/pages/HistoryPage'
import SettingsPage from '@/pages/SettingsPage'

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
})

function Shell() {
  useApplyTheme()
  useSessionExpiry()
  useSyncServerSettings()
  const { isLoading } = useMe()
  if (isLoading) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }
  return (
    <TooltipProvider>
        <BrowserRouter>
          <PageViewTracker />
          <Routes>
            <Route path="login" element={<AuthPage mode="login" />} />
            <Route path="register" element={<AuthPage mode="register" />} />
            <Route element={<AppLayout />}>
              {/* open to visitors too: they get one free creation, which is then published */}
              <Route index element={<HomePage />} />
              <Route path="create" element={<CreatePage />} />
              <Route path="gallery" element={<GalleryPage />} />
              <Route path="history" element={<RequireAuth><HistoryPage /></RequireAuth>} />
              <Route path="settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-center" richColors />
    </TooltipProvider>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>
  )
}
