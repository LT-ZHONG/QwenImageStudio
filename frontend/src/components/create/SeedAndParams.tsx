import { useEffect } from 'react'
import { ChevronDown, Dices, History, RotateCcw } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useMe } from '@/hooks/useAuth'
import { useServerSettings } from '@/hooks/useServerSettings'
import { api, type ParamSpec } from '@/lib/api'
import { BRAND_FILL, cn, parseRatio } from '@/lib/utils'
import { useApp } from '@/store/app'

const RESOLUTION_PRESETS = [512, 768, 1024, 1280, 1536, 2048]
/** The Resolution value the “2K” switch selects (output is ~4 MP). */
export const HQ_RESOLUTION = 2048
const FALLBACK_RESOLUTION = 1024

/**
 * How the 2K switch behaves for this viewer: visitors see it locked (a 4 MP render is far heavier on
 * the shared GPU), and it disappears entirely when the workflow's ceiling is below 2K.
 */
export function hqSwitchState(cap: number | undefined, isGuest: boolean): 'locked' | 'hidden' | 'available' {
  if (isGuest) return 'locked'
  return cap !== undefined && cap < HQ_RESOLUTION ? 'hidden' : 'available'
}

export function useModels() {
  return useQuery({ queryKey: ['models'], queryFn: api.models, staleTime: Infinity })
}

export function SeedControl({ disabled, lastSeed }: { disabled?: boolean; lastSeed?: number }) {
  const seedMode = useApp((s) => s.seedMode)
  const seed = useApp((s) => s.seed)
  const setDraft = useApp((s) => s.setDraft)
  const max = useModels().data?.params.seed.max ?? Number.MAX_SAFE_INTEGER

  return (
    <div className="space-y-2">
      <Label>Seed</Label>
      <div className="flex gap-2">
        <div className="inline-flex rounded-lg border p-0.5">
          {(['random', 'fixed'] as const).map((m) => (
            <button
              key={m}
              disabled={disabled}
              onClick={() => setDraft({ seedMode: m })}
              className={cn(
                'rounded-md px-3 py-1 text-sm transition-colors',
                seedMode === m ? BRAND_FILL : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {m === 'random' ? '随机' : '固定'}
            </button>
          ))}
        </div>
        {seedMode === 'fixed' && (
          <>
            <Input
              type="number"
              min={0}
              max={max}
              step={1}
              value={seed}
              disabled={disabled}
              onChange={(e) => setDraft({ seed: Math.trunc(Number(e.target.value)) })}
              className="min-w-0 flex-1"
            />
            <Button
              variant="outline"
              size="icon"
              disabled={disabled}
              title="随机生成一个 Seed"
              onClick={() => setDraft({ seed: Math.floor(Math.random() * max) })}
            >
              <Dices />
            </Button>
            <Button
              variant="outline"
              size="icon"
              disabled={disabled || lastSeed === undefined}
              title="使用上一次任务的 Seed"
              onClick={() => lastSeed !== undefined && setDraft({ seed: lastSeed })}
            >
              <History />
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

export function HqSwitch({ disabled }: { disabled?: boolean }) {
  const resolution = useApp((s) => s.resolution)
  const setDraft = useApp((s) => s.setDraft)
  const defaultRes = useServerSettings().data?.default_params.resolution
  const cap = useModels().data?.params.resolution.max
  const isGuest = !useMe().data
  const on = resolution === HQ_RESOLUTION
  // switching off returns to the server default (or 1024 if that is itself 2K)
  const off = defaultRes && defaultRes !== HQ_RESOLUTION ? defaultRes : FALLBACK_RESOLUTION
  // 4 MP renders are heavy on the shared GPU, so the option is closed to visitors
  const locked = hqSwitchState(cap, isGuest) === 'locked'

  // a saved draft from a signed-in session must not keep 2K after logging out
  useEffect(() => {
    if (locked && on) setDraft({ resolution: off })
  }, [locked, on, off, setDraft])

  if (hqSwitchState(cap, isGuest) === 'hidden') return null // the workflow has no 2K option

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="space-y-0.5">
        <Label htmlFor="hq-switch">开启 2K 画质</Label>
        <p className="text-xs text-muted-foreground">
          {locked ? '登录后可用' : '耗时会更久'}
        </p>
      </div>
      <Switch
        id="hq-switch"
        checked={on && !locked}
        disabled={disabled || locked}
        onCheckedChange={(v) => setDraft({ resolution: v ? HQ_RESOLUTION : off })}
      />
    </div>
  )
}

const NO_RATIOS: string[] = []

/** Text-to-image only (no input picture): the output shape. With a picture the output follows that picture. */
export function AspectRatioPicker({ disabled }: { disabled?: boolean }) {
  const hasImage = useApp((s) => !!s.uploadId)
  const aspectRatio = useApp((s) => s.aspectRatio)
  const setDraft = useApp((s) => s.setDraft)
  const info = useModels().data
  const ratios = info?.aspect_ratios ?? NO_RATIOS

  // a saved choice the server no longer offers falls back to its default
  useEffect(() => {
    if (info && ratios.length && !ratios.includes(aspectRatio)) setDraft({ aspectRatio: info.default_aspect_ratio ?? ratios[0] })
  }, [info, ratios, aspectRatio, setDraft])

  if (hasImage || !ratios.length) return null
  return (
    <div className="space-y-2">
      <Label id="aspect-label">画面比例</Label>
      <div role="radiogroup" aria-labelledby="aspect-label" className="grid grid-cols-4 gap-2">
        {ratios.map((r) => {
          const [w, h] = parseRatio(r)
          const on = r === aspectRatio
          const box = 22 // px of the longer side of the little preview
          return (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => setDraft({ aspectRatio: r })}
              className={cn(
                'flex flex-col items-center gap-1 rounded-lg border px-1 py-1.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none disabled:opacity-50',
                on ? 'border-brand bg-brand/10 text-foreground' : 'text-muted-foreground hover:border-brand/50',
              )}
            >
              <span className="flex size-6 items-center justify-center">
                <span
                  aria-hidden
                  className="rounded-[3px] border-2 border-current"
                  style={{ width: w >= h ? box : (box * w) / h, height: h >= w ? box : (box * h) / w }}
                />
              </span>
              {r}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function SliderRow({
  label,
  value,
  spec,
  step,
  disabled,
  onChange,
}: {
  label: string
  value: number
  spec: ParamSpec | undefined
  step: number
  disabled?: boolean
  onChange: (v: number) => void
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <Label>{label}</Label>
        <span className="tabular-nums text-muted-foreground">{value}</span>
      </div>
      <Slider
        value={[value]}
        min={spec?.min ?? 0}
        max={spec?.max ?? 1}
        step={step}
        disabled={disabled || !spec}
        onValueChange={(v) => onChange(Array.isArray(v) ? v[0] : v)}
      />
    </div>
  )
}

export const RESOLUTIONS_FOR = (res: ParamSpec | undefined) =>
  RESOLUTION_PRESETS.filter(
    (r) => res && r >= (res.min ?? 0) && r <= (res.max ?? Infinity) && r % (res.step ?? 1) === 0,
  )

export function AdvancedParams({ disabled }: { disabled?: boolean }) {
  const { steps, cfg, denoise, resolution, setDraft } = useApp()
  const hasImage = useApp((s) => !!s.uploadId) // text-to-image always starts from noise, so there is no denoise
  const params = useModels().data?.params
  const res = params?.resolution
  const resolutions = RESOLUTIONS_FOR(res)
  const defaults = useServerSettings().data?.default_params

  return (
    <Collapsible>
      <div className="flex items-center justify-between">
        <CollapsibleTrigger className="group flex items-center gap-1 text-sm font-medium">
          <ChevronDown className="size-4 transition-transform group-data-[panel-open]:rotate-180" />
          高级参数
        </CollapsibleTrigger>
        <Button
          size="xs"
          variant="ghost"
          disabled={disabled || !defaults}
          onClick={() => defaults && useApp.getState().applyDefaults(defaults)}
        >
          <RotateCcw /> 恢复默认
        </Button>
      </div>
      <CollapsibleContent>
        <div className="space-y-4 pt-3">
          <SliderRow label="Steps" value={steps} spec={params?.steps} step={1} disabled={disabled} onChange={(v) => setDraft({ steps: v })} />
          <SliderRow label="CFG" value={cfg} spec={params?.cfg} step={0.1} disabled={disabled} onChange={(v) => setDraft({ cfg: Math.round(v * 10) / 10 })} />
          {hasImage && (
            <SliderRow label="Denoise" value={denoise} spec={params?.denoise} step={0.05} disabled={disabled} onChange={(v) => setDraft({ denoise: Math.round(v * 100) / 100 })} />
          )}
          <div className="flex items-center justify-between">
            <Label>Resolution</Label>
            <Select
              value={String(resolution)}
              disabled={disabled || !res}
              onValueChange={(v) => v && setDraft({ resolution: Number(v) })}
            >
              <SelectTrigger className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {resolutions.map((r) => (
                  <SelectItem key={r} value={String(r)}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
