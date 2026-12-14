import { useQuery } from '@tanstack/react-query'
import { Columns2, ImageOff, Loader2 } from 'lucide-react'
import { useMe } from '@/hooks/useAuth'
import { api, isTerminal, type Generation } from '@/lib/api'
import { STATUS_LABEL } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { VersionSide } from './VersionCompareDialog'

/** All results made from the same original image, oldest first (v1, v2, …). Signed-in users only. */
export function useVersions(sourceId: string | undefined) {
  const { data: me } = useMe()
  return useQuery({
    queryKey: ['generations', 'versions', sourceId],
    queryFn: () => api.listGenerations({ source_id: sourceId, limit: 100 }),
    enabled: !!sourceId && !!me,
    select: (page) => [...page.items].sort((a, b) => a.created_at.localeCompare(b.created_at)),
  })
}

export function VersionStrip({
  task,
  onSelect,
  onCompare,
}: {
  task: Generation
  onSelect: (id: string) => void
  onCompare: (a: VersionSide, b: VersionSide) => void
}) {
  const { data: versions } = useVersions(task.source_id ?? undefined)
  if (!versions || versions.length < 2) return null

  const side = (v: Generation, i: number): VersionSide | null => {
    const img = v.images[0]
    return img ? { label: `v${i + 1}`, url: img.url, width: img.width, height: img.height } : null
  }
  const currentIndex = versions.findIndex((v) => v.id === task.id)
  const current = currentIndex >= 0 ? side(versions[currentIndex], currentIndex) : null

  return (
    <section className="space-y-2" aria-label="版本历史">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-medium">同一原图的版本（{versions.length}）</h3>
        <span className="text-xs text-muted-foreground">点击切换，右下角按钮与当前版本对比</span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {versions.map((v, i) => {
          const img = v.images[0]
          const isCurrent = v.id === task.id
          const other = side(v, i)
          return (
            <div key={v.id} className="relative shrink-0">
              <button
                onClick={() => onSelect(v.id)}
                title={v.prompt}
                aria-current={isCurrent}
                className={cn(
                  'block size-24 overflow-hidden rounded-lg border-2 bg-muted/40 transition-colors',
                  isCurrent ? 'border-brand' : 'border-transparent hover:border-muted-foreground/40',
                )}
              >
                {img ? (
                  <img src={img.thumbnail_url} alt={`版本 ${i + 1}`} loading="lazy" className="size-full object-cover" />
                ) : (
                  <span className="flex size-full flex-col items-center justify-center gap-1 text-xs text-muted-foreground">
                    {isTerminal(v.status) ? <ImageOff className="size-5" /> : <Loader2 className="size-5 animate-spin" />}
                    {STATUS_LABEL[v.status]}
                  </span>
                )}
              </button>
              <span className="pointer-events-none absolute top-1 left-1 rounded bg-black/65 px-1.5 text-[11px] text-white">
                v{i + 1}
              </span>
              {!isCurrent && other && current && (
                <button
                  onClick={() => onCompare(other, current)}
                  title={`${other.label} 与 ${current.label} 对比`}
                  aria-label={`${other.label} 与 ${current.label} 对比`}
                  className="absolute right-1 bottom-1 flex size-7 items-center justify-center rounded-md bg-black/65 text-white hover:bg-black/80"
                >
                  <Columns2 className="size-4" />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
