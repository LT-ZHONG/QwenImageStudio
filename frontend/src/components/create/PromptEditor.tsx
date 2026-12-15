import { cloneElement, useRef, useState, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, GripHorizontal, History, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { maskAreaLabel } from '@/lib/paint'
import { cn } from '@/lib/utils'
import { clampPromptHeight, draggedHeight, PROMPT_HEIGHT_KEY_STEP, sanitizePromptHeight } from '@/lib/promptHeight'
import { promptFor, useApp } from '@/store/app'

const MAX_LEN = 4000
const markTemplates = (area: string) =>
  [
    ['替换', `将${area}内的内容替换成……，${area.replace('区域', '')}之外的内容保持不变。`],
    ['移除', `移除${area}内的内容，用周围环境自然补全，${area.replace('区域', '')}之外的内容保持不变。`],
    ['修改', `将${area}内的……修改为……，${area.replace('区域', '')}之外的内容保持不变。`],
  ] as const
const T2I_EXAMPLES = [
  '一只在雪地里奔跑的柴犬，电影感光影，浅景深，毛发细节清晰。',
  '清晨的江南水乡，薄雾、石桥与乌篷船，水墨风格。',
  '赛博朋克风格的雨夜街头，霓虹灯招牌倒映在湿润的路面上，广角镜头。',
  '极简风格的产品海报：一瓶香水放在白色大理石台面上，柔和侧光，干净的浅色背景。',
  '一副红色春联，上联“万象更新”，下联“五福临门”，书法字体，纸张纹理清晰。',
]
const EXAMPLES = [
  '移除画面中的人物，保持背景环境、光照和构图自然一致。',
  '把背景替换成傍晚的海边，保持主体不变。',
  '把左侧桌子上的咖啡杯换成一个青花瓷茶壶，保持桌面的木纹纹理、阴影和整体暖色调照明不变。',
  '将画面调整为黑白电影质感，保留原有构图。',
  '把招牌上的“稻穗”两个字改成“过海”，保持原有的字体风格、颜色、透视效果以及光照阴影不变，高清印刷质感。',
]

export function PromptEditor({ disabled, canBrowseHistory = true }: { disabled?: boolean; canBrowseHistory?: boolean }) {
  const hasImage = useApp((s) => !!s.uploadId)
  // the seeded edit instruction is meaningless without a picture, so text-to-image shows an empty box
  const prompt = useApp((s) => promptFor(s.prompt, !!s.uploadId))
  const negative = useApp((s) => s.negativePrompt)
  const setDraft = useApp((s) => s.setDraft)
  const marked = useApp((s) => !!s.originalUploadId)
  const markColors = useApp((s) => s.markColors)
  const area = maskAreaLabel(markColors)
  const [showHistory, setShowHistory] = useState(false)
  const promptHeight = useApp((s) => s.promptHeight)
  const setPromptHeight = useApp((s) => s.setPromptHeight)
  const fixed = sanitizePromptHeight(promptHeight)

  const history = useQuery({
    queryKey: ['generations', 'prompt-history'],
    queryFn: () => api.listGenerations({ limit: 30 }),
    enabled: showHistory && canBrowseHistory, // visitors have no history of their own to browse
  })
  const pastPrompts = [...new Set(history.data?.items.map((g) => g.prompt) ?? [])].slice(0, 8)

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label htmlFor="prompt">提示词</Label>
        <div className="flex items-center gap-1">
          {canBrowseHistory && (
            <Button size="xs" variant="ghost" onClick={() => setShowHistory((v) => !v)} disabled={disabled}>
              <History /> 历史
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => setDraft({ prompt: '' })} disabled={disabled || !prompt}>
            <X /> 清空
          </Button>
        </div>
      </div>
      <PromptResizer disabled={disabled} height={fixed} onChange={setPromptHeight}>
        <Textarea
          id="prompt"
          value={prompt}
          maxLength={MAX_LEN}
          disabled={disabled}
          onChange={(e) => setDraft({ prompt: e.target.value })}
          placeholder={hasImage ? '描述你想如何编辑这张图片（支持中文和英文）' : '描述你想生成的画面（支持中文和英文）'}
          className="min-h-32 resize-none focus-visible:border-brand focus-visible:ring-brand/30"
        />
      </PromptResizer>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        {/* a reliable touch-sized way back: double-click does not fire on phones (and would zoom instead) */}
        {fixed ? (
          <Button size="xs" variant="ghost" className="h-6 px-1.5" onClick={() => setPromptHeight(null)}>
            恢复默认高度
          </Button>
        ) : (
          <span />
        )}
        <span className="tabular-nums">
          {prompt.length} / {MAX_LEN}
        </span>
      </div>

      {showHistory && (
        <div className="space-y-1 rounded-lg border p-2">
          <p className="px-1 text-xs text-muted-foreground">历史提示词</p>
          {history.isLoading && <p className="px-1 text-xs">加载中…</p>}
          {!history.isLoading && pastPrompts.length === 0 && <p className="px-1 text-xs">暂无历史记录</p>}
          {pastPrompts.map((p) => (
            <button
              key={p}
              className="block w-full truncate rounded px-2 py-1 text-left text-sm hover:bg-muted"
              onClick={() => {
                setDraft({ prompt: p })
                setShowHistory(false)
              }}
            >
              {p}
            </button>
          ))}
        </div>
      )}

      {marked && (
        <div className="space-y-1.5 rounded-lg border border-red-500/30 bg-red-500/5 p-2 text-xs">
          <p className="text-muted-foreground">
            图片已标记。提示词里请写明“{area}”要怎么改，标记的笔迹会被模型当作修改范围。
            {!markColors.some((c) => prompt.includes(c)) && (
              <span className="ml-1 text-red-600 dark:text-red-400">当前提示词没有提到{markColors.join('、')}区域。</span>
            )}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {markTemplates(area).map(([label, text]) => (
              <button key={label} disabled={disabled} onClick={() => setDraft({ prompt: text })}
                className="rounded-full border px-2.5 py-0.5 hover:bg-muted disabled:opacity-50" title={text}>
                {label}模板
              </button>
            ))}
          </div>
        </div>
      )}

      <Collapsible>
        <CollapsibleTrigger className="group flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronDown className="size-4 transition-transform group-data-[panel-open]:rotate-180" />
          示例提示词
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="flex flex-wrap gap-1.5 pt-2">
            {(hasImage ? EXAMPLES : T2I_EXAMPLES).map((ex) => (
              <button
                key={ex}
                disabled={disabled}
                onClick={() => setDraft({ prompt: ex })}
                // wraps instead of truncating, so keyboard and touch users can read the whole suggestion
                className="inline-flex max-w-full items-start gap-1.5 rounded-xl border px-2.5 py-1.5 text-left text-xs leading-snug text-muted-foreground transition-colors hover:border-brand/50 hover:bg-brand/5 hover:text-foreground focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none disabled:opacity-50"
              >
                <Sparkles aria-hidden className="mt-0.5 size-3 shrink-0 text-brand" />
                <span className="min-w-0">{ex}</span>
              </button>
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>

      <Collapsible>
        <CollapsibleTrigger className="group flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronDown className="size-4 transition-transform group-data-[panel-open]:rotate-180" />
          负面提示词
        </CollapsibleTrigger>
        <CollapsibleContent>
          <Textarea
            value={negative}
            maxLength={MAX_LEN}
            disabled={disabled}
            onChange={(e) => setDraft({ negativePrompt: e.target.value })}
            placeholder="不希望出现的内容（可选）"
            className="mt-2 min-h-20 resize-y"
          />
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

/** A fixed height must switch the textarea off `field-sizing: content`, or the CSS auto-size wins. */
const boxStyle = (height: number | null): CSSProperties | undefined =>
  height ? ({ height, fieldSizing: 'fixed' } as CSSProperties) : undefined

/**
 * The prompt box plus a drag handle under it. Touch browsers have no native resize handle, so this is the
 * only way to make the box taller on a phone; the chosen height is stored and reused on the next visit.
 */
function PromptResizer({
  height,
  onChange,
  disabled,
  children,
}: {
  height: number | null
  onChange: (h: number | null) => void
  disabled?: boolean
  children: React.ReactElement<{ style?: CSSProperties }>
}) {
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ y: number; start: number } | null>(null)
  const [liveHeight, setLiveHeight] = useState<number | null>(null)
  const shown = liveHeight ?? height

  const textareaHeight = () => box.current?.querySelector('textarea')?.offsetHeight ?? height ?? 0

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return
    e.preventDefault() // no text selection while dragging
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ y: e.clientY, start: textareaHeight() })
    setLiveHeight(textareaHeight())
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    setLiveHeight(draggedHeight(drag.start, e.clientY - drag.y, window.innerHeight))
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (liveHeight !== null) onChange(liveHeight)
    setDrag(null)
    setLiveHeight(null)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const base = textareaHeight()
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      onChange(clampPromptHeight(base + (e.key === 'ArrowDown' ? PROMPT_HEIGHT_KEY_STEP : -PROMPT_HEIGHT_KEY_STEP), window.innerHeight))
    } else if (e.key === 'Home') {
      e.preventDefault() // back to the default, content-sized box
      onChange(null)
    }
  }

  return (
    <div ref={box}>
      {cloneElement(children, { style: boxStyle(shown) })}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="调整提示词输入框高度"
        aria-valuenow={shown ?? undefined}
        tabIndex={disabled ? -1 : 0}
        title="上下拖动调整提示词框高度"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
        className={cn(
          '-mt-px flex h-6 touch-none items-center justify-center rounded-b-lg text-muted-foreground/50',
          'cursor-ns-resize hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        <GripHorizontal aria-hidden className="size-4" />
      </div>
    </div>
  )
}
