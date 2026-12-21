import { useEffect, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Copy, Download, GlobeLock, Share2, Trash2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { CompareSlider } from '@/components/create/CompareSlider'
import { Button, buttonVariants } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { PublicGeneration } from '@/lib/api'
import { formatTime } from '@/lib/format'
import { shareWork } from '@/lib/share'
import { BRAND_FILL, cn } from '@/lib/utils'

type View = 'compare' | 'result' | 'original'
const VIEWS: [View, string][] = [
  ['compare', '对比'],
  ['result', '生成结果'],
  ['original', '原图'],
]

export function PublicDetail({
  item,
  onClose,
  onUse,
  onUnpublish,
  onRemove,
  onPrev,
  onNext,
}: {
  item: PublicGeneration | null
  onClose: () => void
  onUse: (c: PublicGeneration) => void
  /** admins only: take the case off the public page but keep it (it stays its owner's) */
  onUnpublish?: (c: PublicGeneration) => void
  /** admins only: delete the case and its files (moderation) */
  onRemove?: (c: PublicGeneration) => void
  /** neighbours in the list; undefined = there is none in that direction (the arrow is hidden) */
  onPrev?: () => void
  onNext?: () => void
}) {
  const [picked, setView] = useState<View>('compare')
  const source = item?.source ?? null
  const view: View = source ? picked : 'result' // text-to-image works have no original to compare with
  const result = item?.images[0]
  const p = item?.generation_params

  // ← / → browse the list. Typing in a field must keep its own arrow keys, and so must modifier shortcuts.
  useEffect(() => {
    if (!item) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (e.key === 'ArrowLeft' && onPrev) {
        e.preventDefault()
        onPrev()
      } else if (e.key === 'ArrowRight' && onNext) {
        e.preventDefault()
        onNext()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item, onPrev, onNext])

  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success('已复制'))
  const share = async () => {
    if (item && (await shareWork(item)) === 'copied') toast.success('已复制作品链接')
  }

  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] w-[min(64rem,96vw)] max-w-none gap-0 overflow-hidden p-0 sm:max-w-none">
        <DialogTitle className="sr-only">作品详情</DialogTitle>
        <DialogDescription className="sr-only">原图、生成结果、提示词与参数</DialogDescription>
        {item && result && p && (
          <div className="grid max-h-[92dvh] min-h-0 overflow-y-auto md:grid-cols-[1.3fr_1fr]">
            <div className="relative space-y-3 bg-muted/30 p-4">
              {onPrev && (
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="上一个作品"
                  title="上一个作品（←）"
                  className="absolute top-1/2 left-2 z-10 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border bg-background/85 shadow-sm backdrop-blur hover:bg-background focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none"
                >
                  <ChevronLeft className="size-5" />
                </button>
              )}
              {onNext && (
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="下一个作品"
                  title="下一个作品（→）"
                  className="absolute top-1/2 right-2 z-10 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border bg-background/85 shadow-sm backdrop-blur hover:bg-background focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none"
                >
                  <ChevronRight className="size-5" />
                </button>
              )}
              {source && (
              <div className="inline-flex rounded-lg border bg-background p-0.5 text-sm">
                {VIEWS.map(([v, label]) => (
                  <button
                    key={v}
                    onClick={() => setView(v)}
                    className={cn('rounded-md px-3 py-1', view === v ? BRAND_FILL : 'text-muted-foreground')}
                  >
                    {label}
                  </button>
                ))}
              </div>
              )}
              <div className="flex min-h-64 items-center justify-center">
                {view === 'compare' && source ? (
                  <CompareSlider before={source.url} after={result.url} aspect={result.width / result.height} maxHeight="60dvh" />
                ) : (
                  <img
                    src={view === 'original' && source ? source.url : result.url}
                    alt={view === 'original' ? '原图' : '生成结果'}
                    className="max-h-[60dvh] max-w-full rounded object-contain"
                  />
                )}
              </div>
              <a href={result.url} download className={buttonVariants({ size: 'sm', variant: 'outline' })}>
                <Download /> 下载结果
              </a>
            </div>

            <div className="space-y-4 p-4 pt-12 text-sm">
              {/* key resets the open state when browsing to the next / previous work */}
              <Collapsible key={item.id}>
                <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                  <span>提示词</span>
                  <div className="flex items-center gap-2">
                    <CollapsibleTrigger className="group inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none">
                      <span className="group-data-[panel-open]:hidden">展开提示词</span>
                      <span className="hidden group-data-[panel-open]:inline">收起提示词</span>
                      <ChevronDown aria-hidden className="size-3.5 transition-transform group-data-[panel-open]:rotate-180" />
                    </CollapsibleTrigger>
                    <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => copy(item.prompt)}>
                      <Copy aria-hidden className="size-3" /> 复制
                    </button>
                  </div>
                </div>
                <CollapsibleContent>
                  <p className="rounded-lg border bg-muted/30 p-2.5 whitespace-pre-wrap">{item.prompt}</p>
                </CollapsibleContent>
              </Collapsible>
              {item.negative_prompt && (
                <div>
                  <div className="mb-1 text-xs text-muted-foreground">负面提示词</div>
                  <p className="whitespace-pre-wrap">{item.negative_prompt}</p>
                </div>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
                {(
                  [
                    ['模型', item.model],
                    ['Seed', String(p.seed)],
                    source
                      ? ['Steps / CFG / Denoise', `${p.steps} / ${p.cfg} / ${p.denoise}`]
                      : ['Steps / CFG', `${p.steps} / ${p.cfg}`],
                    ['Resolution', String(p.resolution)],
                    ...(p.aspect_ratio ? ([['画面比例', p.aspect_ratio]] as [string, string][]) : []),
                    ['发布时间', formatTime(item.published_at)],
                  ] as [string, string][]
                ).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="break-all tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button size="sm" onClick={() => onUse(item)}>
                  <Wand2 /> 用这个提示词创作
                </Button>
                <Button size="sm" variant="outline" onClick={share}>
                  <Share2 /> 分享
                </Button>
                {onUnpublish && (
                  <Button size="sm" variant="outline" onClick={() => onUnpublish(item)}>
                    <GlobeLock /> 下架
                  </Button>
                )}
                {onRemove && (
                  <Button size="sm" variant="ghost" className="text-destructive" onClick={() => onRemove(item)}>
                    <Trash2 /> 删除
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
