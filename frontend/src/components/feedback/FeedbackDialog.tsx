import { useState } from 'react'
import { Bug, Lightbulb, MessageCircleQuestion } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api, type FeedbackKind } from '@/lib/api'
import { BRAND_FILL, cn } from '@/lib/utils'
import { useApp } from '@/store/app'

const KINDS: { value: FeedbackKind; label: string; icon: typeof Bug }[] = [
  { value: 'bug', label: '遇到问题', icon: Bug },
  { value: 'suggestion', label: '我有建议', icon: Lightbulb },
  { value: 'other', label: '其他', icon: MessageCircleQuestion },
]

function currentPath(): string {
  const p = window.location.pathname
  return p.length > 0 && p.length <= 128 ? p : '/'
}

/**
 * Bug reports and suggestions. Mounted once by AppLayout and opened through `useApp().requestFeedback()`.
 * The route and, when it came from a failed task, that task's id are attached automatically.
 */
export function FeedbackDialog() {
  const request = useApp((s) => s.feedbackRequest)
  const close = useApp((s) => s.clearFeedback)
  const [kind, setKind] = useState<FeedbackKind>('bug')
  const [body, setBody] = useState('')
  const [contact, setContact] = useState('')

  const send = useMutation({
    mutationFn: api.sendFeedback,
    onSuccess: () => {
      toast.success('反馈已提交，谢谢！')
      setBody('')
      setContact('')
      close()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const submit = () => {
    if (!body.trim()) return toast.error('请先填写反馈内容')
    send.mutate({ kind, body: body.trim(), contact: contact.trim(), path: currentPath(), context: request?.context })
  }

  return (
    <Dialog
      open={!!request}
      onOpenChange={(o) => {
        if (!o) close()
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>用户反馈</DialogTitle>
        <DialogDescription>
          问题或者建议，我们会尽快处理
        </DialogDescription>

        <div className="inline-flex rounded-lg border p-0.5">
          {KINDS.map((k) => (
            <button
              key={k.value}
              type="button"
              onClick={() => setKind(k.value)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm',
                kind === k.value ? BRAND_FILL : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <k.icon className="size-4" />
              {k.label}
            </button>
          ))}
        </div>

        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={2000}
          placeholder="越具体越好：哪一步失败了、看到什么提示、用什么设备和浏览器…"
          className="min-h-28"
        />

        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">联系方式（可选）</span>
          <Input
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            maxLength={128}
            placeholder="邮箱 / 微信号 / QQ"
          />
        </label>

        {request?.context && <p className="text-xs text-muted-foreground">已附带上下文：{request.context}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            取消
          </Button>
          <Button disabled={!body.trim() || send.isPending} onClick={submit}>
            提交反馈
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
