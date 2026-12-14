import { Globe, ImageOff, Loader2, Trash2 } from 'lucide-react'
import { isTerminal, type Generation } from '@/lib/api'
import { formatTime } from '@/lib/format'
import { StatusBadge } from './StatusBadge'

export function HistoryCard({
  task,
  onOpen,
  onDelete,
  badge,
}: {
  task: Generation
  onOpen: () => void
  onDelete: () => void
  /** e.g. “v3” when showing the versions of one original */
  badge?: string
}) {
  const result = task.images[0]
  const p = task.generation_params
  return (
    <div className="group relative overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md">
      <button onClick={onOpen} className="block w-full text-left">
        <div className="relative aspect-square bg-muted/40">
          {result ? (
            <img src={result.thumbnail_url} alt="生成结果" loading="lazy" className="size-full object-cover" />
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-1 text-muted-foreground">
              {isTerminal(task.status) ? <ImageOff className="size-8" /> : <Loader2 className="size-8 animate-spin" />}
              <span className="text-xs">
                {task.status === 'succeeded' ? '图片已删除' : isTerminal(task.status) ? '无结果' : '处理中'}
              </span>
            </div>
          )}
          {task.source && (
            <img
              src={task.source.thumbnail_url}
              alt="输入图片"
              loading="lazy"
              className="absolute bottom-2 left-2 size-14 rounded-lg border-2 border-white object-cover shadow"
            />
          )}
          <StatusBadge status={task.status} className="absolute top-2 left-2" />
          {task.is_public && (
            <span title="已公开" className="absolute top-2 left-16 flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-xs text-white">
              <Globe className="size-3" /> 公开
            </span>
          )}
          {badge && <span className="absolute right-2 bottom-2 rounded-md bg-black/65 px-1.5 py-0.5 text-xs text-white">{badge}</span>}
        </div>
        <div className="space-y-1 p-3">
          <p className="line-clamp-2 min-h-10 text-sm">{task.prompt}</p>
          <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
            <span>Seed {p.seed}</span>
            {result && (
              <span>
                {result.width}×{result.height}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{formatTime(task.created_at)}</p>
        </div>
      </button>
      {isTerminal(task.status) && (
        <button
          onClick={onDelete}
          title="删除"
          className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-lg bg-background/90 opacity-100 shadow transition-opacity hover:text-destructive md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
        >
          <Trash2 className="size-4" />
        </button>
      )}
    </div>
  )
}
