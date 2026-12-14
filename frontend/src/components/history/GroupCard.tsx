import { ImageOff, Layers } from 'lucide-react'
import type { VersionGroup } from '@/lib/api'
import { formatTime } from '@/lib/format'

/** One original image with all the versions made from it. */
export function GroupCard({ group, onOpen }: { group: VersionGroup; onOpen: () => void }) {
  const result = group.latest.images[0]
  return (
    <button
      onClick={onOpen}
      className="group relative block overflow-hidden rounded-xl border bg-card text-left transition-shadow hover:shadow-md"
    >
      <div className="relative aspect-square bg-muted/40">
        {result ? (
          <img src={result.thumbnail_url} alt="最新版本" loading="lazy" className="size-full object-cover" />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-1 text-muted-foreground">
            <ImageOff className="size-8" />
            <span className="text-xs">暂无结果</span>
          </div>
        )}
        {group.source && (
          <img
            src={group.source.thumbnail_url}
            alt="原图"
            loading="lazy"
            className="absolute bottom-2 left-2 size-14 rounded-lg border-2 border-white object-cover shadow"
          />
        )}
        <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-black/65 px-2 py-0.5 text-xs text-white">
          <Layers className="size-3.5" /> {group.version_count} 个版本
        </span>
      </div>
      <div className="space-y-1 p-3">
        <p className="line-clamp-2 min-h-10 text-sm">{group.latest.prompt}</p>
        <p className="text-xs text-muted-foreground">
          {group.succeeded_count} 个已完成 · {formatTime(group.last_activity)}
        </p>
      </div>
    </button>
  )
}
