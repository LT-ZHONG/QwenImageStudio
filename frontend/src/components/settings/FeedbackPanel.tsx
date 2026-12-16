import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bug, Check, Lightbulb, Loader2, MessageCircleQuestion, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { api, type FeedbackItem, type FeedbackKind } from '@/lib/api'
import { BRAND_FILL, cn } from '@/lib/utils'

const KIND_META: Record<FeedbackKind, { label: string; icon: typeof Bug; className: string }> = {
  bug: { label: '问题', icon: Bug, className: 'text-destructive' },
  suggestion: { label: '建议', icon: Lightbulb, className: 'text-amber-600 dark:text-amber-500' },
  other: { label: '其他', icon: MessageCircleQuestion, className: 'text-muted-foreground' },
}

function ago(iso: string): string {
  // backend stores naive UTC timestamps in SQLite; treat missing zone as UTC
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z')
  const s = Math.floor((Date.now() - d.getTime()) / 1000)
  if (s < 60) return '刚刚'
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`
  return `${Math.floor(s / 86400)} 天前`
}

function Row({ item, onChanged }: { item: FeedbackItem; onChanged: () => void }) {
  const meta = KIND_META[item.kind] ?? KIND_META.other
  const mutate = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => {
      onChanged()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const resolve = () =>
    mutate.mutate(() => api.resolveFeedback(item.id, !item.is_resolved).then((f) => toast.success(f.is_resolved ? '已标记为处理' : '已重新打开')))
  const remove = () =>
    mutate.mutate(() => api.deleteFeedback(item.id).then(() => toast.success('已删除')))

  return (
    <li className="rounded-xl border p-3 text-sm">
      <div className="flex items-center gap-2">
        <meta.icon className={cn('size-4 shrink-0', meta.className)} />
        <span className="font-medium">{meta.label}</span>
        <span className="text-xs text-muted-foreground">{ago(item.created_at)}</span>
        <span className="text-xs text-muted-foreground">
          {item.actor} · {item.path}
        </span>
        {item.is_resolved && <span className="text-xs text-emerald-600">已处理</span>}
        <div className="ml-auto flex gap-1">
          <Button variant="ghost" size="icon-sm" title={item.is_resolved ? '重新打开' : '标记为已处理'} onClick={resolve}>
            <Check />
          </Button>
          <Button variant="ghost" size="icon-sm" title="删除这条反馈" onClick={remove}>
            <Trash2 />
          </Button>
        </div>
      </div>
      <p className="mt-1.5 whitespace-pre-wrap break-words">{item.body}</p>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {item.contact && <span>联系：{item.contact}</span>}
        {item.context && <span>上下文：{item.context}</span>}
        {item.user_agent && <span title={item.user_agent}>浏览器：{item.user_agent.slice(0, 60)}{item.user_agent.length > 60 ? '…' : ''}</span>}
      </div>
    </li>
  )
}

/** Admin only: visitor bug reports and suggestions, newest first. */
export function FeedbackPanel() {
  const [resolved, setResolved] = useState(false)
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['feedback', resolved],
    queryFn: () => api.listFeedback(resolved),
  })
  const reload = () => qc.invalidateQueries({ queryKey: ['feedback'] })

  return (
    <div className="space-y-3">
      <div className="inline-flex rounded-lg border p-0.5">
        {[false, true].map((r) => (
          <button
            key={String(r)}
            onClick={() => setResolved(r)}
            className={cn(
              'rounded-md px-3 py-1 text-sm',
              resolved === r ? BRAND_FILL : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {r ? '含已处理' : '待处理'}
          </button>
        ))}
      </div>

      {q.isLoading ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : q.isError ? (
        <p className="text-sm text-destructive">加载失败：{(q.error as Error | null)?.message}</p>
      ) : !q.data?.length ? (
        <p className="text-sm text-muted-foreground">{resolved ? '还没有反馈。' : '没有待处理的反馈。'}</p>
      ) : (
        <ul className="space-y-2">
          {q.data.map((f) => (
            <Row key={f.id} item={f} onChanged={reload} />
          ))}
        </ul>
      )}
    </div>
  )
}
