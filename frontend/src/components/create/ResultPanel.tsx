import { useState } from 'react'
import { AlertCircle, ChevronDown, Columns2, Copy, Download, Loader2, Maximize2, RotateCcw, Sparkles, Square } from 'lucide-react'
import { toast } from 'sonner'
import { Button, buttonVariants } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { isTerminal, type Generation, type ImageAsset } from '@/lib/api'
import { formatBytes, formatTime, STATUS_LABEL } from '@/lib/format'
import { SCENES, SCENE_ICONS, type Scene } from '@/lib/scenes'
import { cn, parseRatio } from '@/lib/utils'
import { useApp } from '@/store/app'
import { CompareSlider } from './CompareSlider'
import { PreviewDialog } from './PreviewDialog'
import { VersionCompareDialog, type VersionSide } from './VersionCompareDialog'
import { VersionStrip } from './VersionStrip'

function ProgressView({ task, onCancel }: { task: Generation; onCancel: () => void }) {
  // Only real ComfyUI sampling progress is shown as a percentage; otherwise indeterminate.
  const determinate = task.status === 'running' && task.progress > 0
  const pct = Math.round(task.progress * 100)
  const label =
    task.status === 'running' && !determinate ? '生成中' : STATUS_LABEL[task.status]
  // Screen readers get status changes and coarse progress only; a live region that spoke every percent would be noise.
  const announce = determinate ? `${label}，进度 ${Math.floor(pct / 25) * 25}%` : label
  const fill = 'bg-gradient-to-r from-brand-from via-brand-via to-brand-to'
  return (
    <div className="mx-auto w-full max-w-xl space-y-4">
      <div className="relative overflow-hidden rounded-xl border bg-muted/30">
        {task.upload ? (
          <img src={task.upload.url} alt="输入图片" className="mx-auto max-h-[55dvh] object-contain opacity-40 blur-[2px]" />
        ) : (
          // text-to-image: an empty canvas in the shape being generated
          <div
            aria-hidden
            className="mx-auto bg-muted/60"
            style={{
              aspectRatio: parseRatio(task.generation_params.aspect_ratio).join(' / '),
              width: `min(100%, calc(55dvh * ${parseRatio(task.generation_params.aspect_ratio).join(' / ')}))`,
            }}
          />
        )}
        {/* sheen sweeping over the blurred source image; hidden when the user prefers reduced motion */}
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute inset-y-0 left-0 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-brand/20 to-transparent motion-safe:animate-[shimmer_2s_linear_infinite] motion-reduce:hidden" />
        </div>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
          <Loader2 aria-hidden className="size-8 animate-spin text-brand" />
          <span className="text-sm font-medium">{label}</span>
        </div>
      </div>
      <div className="space-y-1.5">
        <p role="status" className="sr-only">
          {announce}
        </p>
        <div
          role="progressbar"
          aria-label="生成进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={determinate ? pct : undefined}
          aria-valuetext={determinate ? `${pct}%` : label}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          {determinate ? (
            <div className={`h-full rounded-full transition-[width] duration-300 ${fill}`} style={{ width: `${pct}%` }} />
          ) : (
            <div
              className={`h-full w-1/3 rounded-full opacity-80 motion-safe:animate-[indeterminate_1.4s_ease-in-out_infinite] motion-reduce:w-full motion-reduce:opacity-40 ${fill}`}
            />
          )}
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{determinate ? `进度 ${pct}%` : STATUS_LABEL[task.status]}</span>
          <Button size="xs" variant="outline" disabled={task.status === 'cancelling'} onClick={onCancel}>
            <Square /> {task.status === 'cancelling' ? '取消中…' : '取消生成'}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Shown before the first generation: tells the user what to do and offers scene starters (same templates as the home page). */
function EmptyState() {
  const setDraft = useApp((s) => s.setDraft)
  const pick = (sc: Scene) => {
    setDraft({ prompt: sc.prompt })
    toast.success(`已填入「${sc.label}」提示词模板，请上传图片并补全“……”`)
  }
  return (
    <>
      <span className="flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-from via-brand-via to-brand-to text-white shadow-lg shadow-brand/30 ring-1 ring-white/20">
        <Sparkles aria-hidden className="size-8" />
      </span>
      <p className="text-lg font-medium text-foreground">生成结果会显示在这里</p>
      <p className="max-w-sm text-sm">
        上传一张图片并输入编辑指令；或者不上传图片，直接描述想要的画面，让它凭空画出来。
      </p>
      <div className="mt-2 flex max-w-md flex-col items-center gap-2">
        <p className="text-xs">或者从一个场景开始</p>
        <div className="flex flex-wrap justify-center gap-2">
          {SCENES.map((sc) => {
            const Icon = SCENE_ICONS[sc.key]
            return (
              <button
                key={sc.key}
                type="button"
                title={sc.hint}
                onClick={() => pick(sc)}
                className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-sm text-foreground transition-colors hover:border-brand/50 hover:bg-brand/5 focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none"
              >
                <Icon aria-hidden className="size-4 text-brand" />
                {sc.label}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}

function Details({ task }: { task: Generation }) {
  const p = task.generation_params
  const rows: [string, string][] = [
    ['模型', task.model],
    ['Seed', `${p.seed}${p.seed_mode === 'random' ? '（随机）' : ''}`],
    task.upload
      ? ['Steps / CFG / Denoise', `${p.steps} / ${p.cfg} / ${p.denoise}`]
      : ['Steps / CFG', `${p.steps} / ${p.cfg}`],
    ['Resolution', String(p.resolution)],
    ...(p.aspect_ratio ? ([['画面比例', p.aspect_ratio]] as [string, string][]) : []),
    ['创建时间', formatTime(task.created_at)],
    ['完成时间', formatTime(task.completed_at)],
  ]
  return (
    <Collapsible className="rounded-xl border">
      <CollapsibleTrigger className="group flex w-full items-center justify-between px-4 py-3 text-sm font-medium">
        提示词与生成参数
        <ChevronDown className="size-4 transition-transform group-data-[panel-open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-3 border-t px-4 py-3 text-sm">
          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
              提示词
              <button
                className="inline-flex items-center gap-1 hover:text-foreground"
                onClick={() => navigator.clipboard.writeText(task.prompt).then(() => toast.success('已复制'))}
              >
                <Copy className="size-3" /> 复制
              </button>
            </div>
            <p className="whitespace-pre-wrap">{task.prompt}</p>
          </div>
          {task.negative_prompt && (
            <div>
              <div className="mb-1 text-xs text-muted-foreground">负面提示词</div>
              <p className="whitespace-pre-wrap">{task.negative_prompt}</p>
            </div>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function ResultPanel({
  task,
  loading,
  onCancel,
  onRetry,
  onSelectVersion,
}: {
  task: Generation | undefined
  loading: boolean
  onCancel: () => void
  onRetry: () => void
  onSelectVersion: (id: string) => void
}) {
  const [preview, setPreview] = useState<ImageAsset | null>(null)
  const [compare, setCompare] = useState(false)
  const [versionPair, setVersionPair] = useState<{ a: VersionSide; b: VersionSide } | null>(null)

  if (!task) {
    return (
      <div className="flex h-full min-h-80 flex-col items-center justify-center gap-3 text-center text-muted-foreground">
        {loading ? (
          <Loader2 className="size-8 animate-spin" />
        ) : (
          <EmptyState />
        )}
      </div>
    )
  }

  if (!isTerminal(task.status)) return <ProgressView task={task} onCancel={onCancel} />

  if (task.status !== 'succeeded') {
    const failed = task.status === 'failed'
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
        <AlertCircle className={cn('size-10', failed ? 'text-destructive' : 'text-muted-foreground')} />
        <p className="text-lg font-medium">{failed ? '生成失败' : '任务已取消'}</p>
        {task.error_message && <p className="text-sm break-words text-muted-foreground">{task.error_message}</p>}
        <Button onClick={onRetry}>
          <RotateCcw /> 重试
        </Button>
      </div>
    )
  }

  const main = task.images[0]
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {task.source && (
          <Button size="sm" variant={compare ? 'default' : 'outline'} onClick={() => setCompare((v) => !v)}>
            <Columns2 /> 对比原图
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => setPreview(main)}>
          <Maximize2 /> 全屏预览
        </Button>
        <a
          href={main.url}
          download
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <Download /> 下载原图
        </a>
        <span className="ml-auto text-xs text-muted-foreground">
          {main.width}×{main.height} · {formatBytes(main.size_bytes)} · {main.format.toUpperCase()}
        </span>
      </div>

      {compare && task.source ? (
        <div className="flex justify-center rounded-xl border bg-muted/30">
          <CompareSlider before={task.source.url} after={main.url} aspect={main.width / main.height} />
        </div>
      ) : (
        <div className={cn('grid gap-3', task.images.length > 1 && 'sm:grid-cols-2')}>
          {task.images.map((img) => (
            <button
              key={img.id}
              onClick={() => setPreview(img)}
              className="group relative flex justify-center overflow-hidden rounded-xl border bg-muted/30"
            >
              <img src={img.url} alt="生成结果" className="max-h-[70dvh] object-contain" />
            </button>
          ))}
        </div>
      )}

      <VersionStrip task={task} onSelect={onSelectVersion} onCompare={(a, b) => setVersionPair({ a, b })} />
      <Details task={task} />

      <PreviewDialog task={task} image={preview} onClose={() => setPreview(null)} />
      <VersionCompareDialog pair={versionPair} onClose={() => setVersionPair(null)} />
    </div>
  )
}
