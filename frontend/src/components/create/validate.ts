import type { GenerationCreate, ModelsInfo } from '@/lib/api'

export function validateDraft(d: GenerationCreate, models: ModelsInfo | undefined): string | null {
  if (!d.prompt.trim()) return d.upload_id ? '请输入提示词' : '请输入想要生成的画面描述，或上传一张图片进行编辑'
  if (!models) return '正在加载参数配置，请稍后再试'
  if (!d.upload_id && !models.aspect_ratios.includes(d.aspect_ratio ?? '')) return '请选择画面比例'
  const p = models.params
  const check = (name: string, v: number, spec: { min?: number; max?: number }) =>
    !Number.isFinite(v) || (spec.min !== undefined && v < spec.min) || (spec.max !== undefined && v > spec.max)
      ? `${name} 需在 ${spec.min}–${spec.max} 之间`
      : null
  return (
    check('Steps', d.steps, p.steps) ||
    check('CFG', d.cfg, p.cfg) ||
    (d.upload_id ? check('Denoise', d.denoise, p.denoise) : null) || // text-to-image has no denoise
    check('Resolution', d.resolution, p.resolution) ||
    (d.resolution % (p.resolution.step ?? 1) ? `Resolution 必须是 ${p.resolution.step} 的倍数` : null) ||
    (d.seed !== null && (!Number.isInteger(d.seed) || d.seed < 0 || d.seed > (p.seed.max ?? Infinity))
      ? 'Seed 必须是有效的非负整数'
      : null)
  )
}
