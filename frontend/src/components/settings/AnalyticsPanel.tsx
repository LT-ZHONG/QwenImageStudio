import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { api } from '@/lib/api'
import { SCENES } from '@/lib/scenes'
import { cn } from '@/lib/utils'

const RANGES = [7, 30, 90]

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-xl border p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

/** Admin only: how many people visited and how many clicked "开始创作". */
export function AnalyticsPanel() {
  const [days, setDays] = useState(7)
  const q = useQuery({ queryKey: ['analytics', days], queryFn: () => api.analytics(days) })
  const t = q.data?.totals
  const rate = t && t.home_visitors > 0 ? `${((t.start_visitors / t.home_visitors) * 100).toFixed(1)}%` : '—'
  const sceneLabel = (key: string) => SCENES.find((s) => s.key === key)?.label ?? key

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-lg border p-0.5">
        {RANGES.map((d) => (
          <button
            key={d}
            onClick={() => setDays(d)}
            className={cn(
              'rounded-md px-3 py-1 text-sm',
              days === d ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            近 {d} 天
          </button>
        ))}
      </div>

      {q.isLoading ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : q.isError || !q.data || !t ? (
        <p className="text-sm text-destructive">加载失败：{(q.error as Error | null)?.message}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="访问人数" value={t.visitors} hint={`浏览 ${t.page_views} 次`} />
            <Stat label="首页访问人数" value={t.home_visitors} />
            <Stat label="点击「开始创作」" value={t.cta_visitors} hint={`共点击 ${t.cta_clicks} 次`} />
            <Stat label="点击适用场景" value={t.scene_visitors} hint={`共点击 ${t.scene_clicks} 次`} />
            <Stat label="进入创作页转化率" value={rate} hint={`按钮或场景点击人数 ${t.start_visitors} ÷ 首页访问人数`} />
          </div>

          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="px-3 py-2 font-normal">日期</th>
                  <th className="px-3 py-2 text-right font-normal">访问人数</th>
                  <th className="px-3 py-2 text-right font-normal">浏览次数</th>
                  <th className="px-3 py-2 text-right font-normal">点击人数</th>
                  <th className="px-3 py-2 text-right font-normal">点击次数</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[...q.data.daily].reverse().map((d) => (
                  <tr key={d.date} className="border-b last:border-0">
                    <td className="px-3 py-2">{d.date}</td>
                    <td className="px-3 py-2 text-right">{d.visitors}</td>
                    <td className="px-3 py-2 text-right">{d.page_views}</td>
                    <td className="px-3 py-2 text-right">{d.cta_visitors}</td>
                    <td className="px-3 py-2 text-right">{d.cta_clicks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {q.data.scenes.length > 0 && (
            <div className="space-y-1 text-sm">
              <div className="text-muted-foreground">场景点击排行（人数 / 次数）</div>
              <ul className="space-y-0.5">
                {q.data.scenes.map((s) => (
                  <li key={s.scene} className="flex justify-between gap-4">
                    <span className="truncate">{sceneLabel(s.scene)}</span>
                    <span className="tabular-nums">
                      {s.visitors} / {s.clicks}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {q.data.top_referrers.length > 0 && (
            <div className="space-y-1 text-sm">
              <div className="text-muted-foreground">来源网站（访问人数）</div>
              <ul className="space-y-0.5">
                {q.data.top_referrers.map(([host, n]) => (
                  <li key={host} className="flex justify-between gap-4">
                    <span className="truncate">{host}</span>
                    <span className="tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}
