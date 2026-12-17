import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AnalyticsPanel } from '@/components/settings/AnalyticsPanel'
import { ChangePassword } from '@/components/settings/ChangePassword'
import { FeedbackPanel } from '@/components/settings/FeedbackPanel'
import { useMe } from '@/hooks/useAuth'
import { api } from '@/lib/api'
import { toast } from 'sonner'
import { BRAND_FILL, cn } from '@/lib/utils'
import { useApp, type ThemeMode } from '@/store/app'

const THEMES: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]

export default function SettingsPage() {
  const theme = useApp((s) => s.theme)
  const setTheme = useApp((s) => s.setTheme)
  const qc = useQueryClient()
  const isAdmin = useMe().data?.role === 'admin'

  const save = useMutation({
    mutationFn: api.updateSettings,
    onSuccess: (s) => {
      qc.setQueryData(['settings'], s)
      toast.success('设置已保存')
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const changeTheme = (t: ThemeMode) => {
    setTheme(t)
    save.mutate({ theme: t })
  }

  return (
    // on large screens <main> is overflow-hidden, so each page scrolls itself (as Gallery / History do)
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl space-y-8 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <h1 className="text-xl font-semibold">设置</h1>

        {isAdmin && (
          <section className="space-y-3">
            <h2 className="font-medium">访问统计</h2>
            <AnalyticsPanel />
          </section>
        )}

        {isAdmin && (
          <section className="space-y-3">
            <h2 className="font-medium">用户反馈</h2>
            <FeedbackPanel />
          </section>
        )}

        <section className="space-y-3">
          <h2 className="font-medium">默认主题</h2>
          <div className="inline-flex rounded-lg border p-0.5">
            {THEMES.map((t) => (
              <button
                key={t.value}
                onClick={() => changeTheme(t.value)}
                className={cn(
                  'rounded-md px-4 py-1.5 text-sm',
                  theme === t.value ? BRAND_FILL : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="font-medium">修改密码</h2>
          <ChangePassword />
        </section>
      </div>
    </div>
  )
}
