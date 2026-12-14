import type { ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BadgeCheck, Clock, Download, Globe, ImageUp, Info, Lock, Share2, ShieldAlert, Sparkles, SquareSplitHorizontal, UserCheck, Wand2, type LucideIcon } from 'lucide-react'
import { useMe } from '@/hooks/useAuth'
import { api, type PublicGeneration } from '@/lib/api'
import { track } from '@/lib/analytics'
import { applyScene, SCENES, SCENE_ICONS, type Scene } from '@/lib/scenes'
import { cn } from '@/lib/utils'

/**
 * Bento layout. The page sits next to a 224px sidebar, so the columns are driven by container queries
 * (`@4xl:` etc. on the scroll wrapper) instead of viewport breakpoints.
 */
const TILE = 'relative overflow-hidden rounded-3xl border bg-card p-6'
const TILE_HOVER =
  'transition-all duration-300 hover:border-brand/50 hover:shadow-lg hover:shadow-brand/10 motion-safe:hover:-translate-y-0.5'

const WHY: { icon: LucideIcon; title: string; desc: string }[] = [
  { icon: BadgeCheck, title: '无水印', desc: '生成的图片干净无水印，下载后可直接用于博客、社交平台和设计稿。' },
  { icon: Sparkles, title: '自由创作', desc: '提交后立即开始，无内容限制，想到什么就描述什么。' },
  { icon: UserCheck, title: '无需注册', desc: '不用注册账号，打开页面就能开始创作：上传图片来编辑，或直接输入文字生成。' },
  { icon: SquareSplitHorizontal, title: '逐像素对比', desc: '编辑图片时，拖动滑块可对比原图与生成结果，每一处改动都一目了然。' },
]

const STEPS: { icon: LucideIcon; title: string; desc: string }[] = [
  { icon: ImageUp, title: '上传图片（可选）', desc: '选择一张要编辑的图片，可在图上涂抹标记要修改的区域，若不上传图片则直接根据文字生成图片。' },
  { icon: Wand2, title: '输入描述', desc: '用几句话描述你想要的修改或画面，实时查看生成进度。' },
  { icon: Download, title: '查看与下载', desc: '满意后可下载，编辑图片时还可以拖动滑块对比原图和结果。' },
]

/** `warn` marks the items users are most likely to regret skipping (public by default, auto-deletion, unmoderated). */
const NOTICES: { icon: LucideIcon; text: string; warn?: boolean }[] = [
  { icon: Globe, text: '未登录用户也可以直接创作，但作品（提示词、结果图、上传的原图）会自动公开展示。', warn: true },
  { icon: Lock, text: '已登录用户可享受私有的创作历史。' },
  { icon: Clock, text: '提示词、任务记录和生成图片将在 24 小时后被永久删除，请及时下载作品，勿提交机密或敏感信息。', warn: true },
  { icon: ShieldAlert, text: '公开作品未经人工审核，请勿上传涉及他人隐私或违规的图片，也请勿生成违规内容。', warn: true },
]

/** Gradient icon chip; the icon is half the chip's size, so size the chip with a `size-*` class. */
function IconTile({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-from via-brand-via to-brand-to text-white shadow-md shadow-brand/30 ring-1 ring-white/20',
        className,
      )}
    >
      <Icon aria-hidden className="size-1/2" />
    </span>
  )
}

const TEXT_SCENES = SCENES.filter((sc) => sc.needsImage === false)
const EDIT_SCENES = SCENES.filter((sc) => sc.needsImage !== false)

/** Quiet icon chip for secondary lists; the gradient chip (IconTile) is kept for the feature cards. */
function SoftIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand', className)}>
      <Icon aria-hidden className="size-1/2" />
    </span>
  )
}

function SceneCard({ sc, featured, onPick }: { sc: Scene; featured?: boolean; onPick: (sc: Scene) => void }) {
  const Icon = SCENE_ICONS[sc.key]
  return (
    <button
      type="button"
      onClick={() => onPick(sc)}
      className={cn(
        'group relative flex h-full min-h-11 w-full cursor-pointer rounded-2xl border p-4 text-left transition-colors duration-200 outline-none hover:border-brand/50 hover:bg-brand/5 focus-visible:border-brand focus-visible:ring-4 focus-visible:ring-brand/40',
        featured ? 'items-start gap-4 border-brand/30 bg-brand/[0.04] p-5' : 'flex-col gap-3 bg-background/60',
      )}
    >
      <SoftIcon icon={Icon} className={featured ? 'size-12' : 'size-10'} />
      <span className="min-w-0 flex-1 pr-6">
        <span className="block font-semibold">{sc.label}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{sc.hint}</span>
        {featured && <span className="mt-2 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">{sc.prompt}</span>}
      </span>
      <ArrowRight
        aria-hidden
        className="absolute top-4 right-4 size-4 text-muted-foreground transition-all duration-300 group-hover:text-brand motion-safe:group-hover:translate-x-1"
      />
    </button>
  )
}

function SceneGroup({
  title,
  badge,
  scenes,
  featured,
  onPick,
}: {
  title: string
  badge: string
  scenes: Scene[]
  featured?: boolean
  onPick: (sc: Scene) => void
}) {
  return (
    <div>
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        {title}
        <span className="rounded-full bg-brand/10 px-2 py-0.5 text-xs font-medium text-brand">{badge}</span>
      </h3>
      <ul className={cn('mt-3 grid gap-3', featured ? '@2xl:grid-cols-2' : 'grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-5')}>
        {scenes.map((sc) => (
          <li key={sc.key}>
            <SceneCard sc={sc} featured={featured} onPick={onPick} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function SectionHeader({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div>
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
        {hint && <p className="mt-1.5 text-sm text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

/**
 * A public work as an image-filled tile. The parent decides the size (aspect-ratio or grid spans),
 * because the content is absolutely positioned and has no height of its own.
 */
function WorkTile({
  c,
  onShare,
  large = false,
  className,
}: {
  c: PublicGeneration
  onShare: (c: PublicGeneration) => void
  large?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'group relative overflow-hidden rounded-3xl border bg-muted transition-all duration-300 hover:border-brand/50 hover:shadow-xl hover:shadow-brand/10 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand/40 motion-safe:hover:-translate-y-0.5',
        className,
      )}
    >
      <Link to={`/gallery?id=${encodeURIComponent(c.id)}`} className="absolute inset-0 block outline-none">
        <img
          src={c.images[0].thumbnail_url}
          alt="生成结果"
          loading="lazy"
          className="size-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
        />
        {/* bottom scrim keeps the white prompt text legible on any result */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
        <span
          aria-hidden
          className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-xs font-medium text-indigo-700 shadow-sm backdrop-blur-sm"
        >
          <Sparkles className="size-3" />
          生成结果
        </span>
        <div className="absolute inset-x-3 bottom-3 flex items-end gap-3">
          {c.source && (
            <div className={cn('relative shrink-0 overflow-hidden rounded-xl border-2 border-white shadow-lg', large ? 'size-20' : 'size-12')}>
              <img src={c.source.thumbnail_url} alt="原图" loading="lazy" className="size-full object-cover" />
              <span aria-hidden className="absolute inset-x-0 bottom-0 bg-black/60 text-center text-xs leading-4 text-white">
                原图
              </span>
            </div>
          )}
          <p className={cn('line-clamp-2 min-w-0 text-left leading-snug text-white', large ? 'text-base' : 'text-xs')}>{c.prompt}</p>
        </div>
      </Link>
      <button
        type="button"
        title="分享作品"
        aria-label="分享作品"
        onClick={() => onShare(c)}
        className="absolute top-2 right-2 flex size-10 items-center justify-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-black/60 [@media(hover:none)]:opacity-100"
      >
        <Share2 className="size-4" />
      </button>
    </div>
  )
}

/** Landing page for visitors; signed-in users go straight to the creation page. */
export default function HomePage() {
  const { data: me } = useMe()
  const navigate = useNavigate()
  const showcase = useQuery({
    queryKey: ['public', 'home'],
    queryFn: () => api.listPublic({ limit: 5 }),
    enabled: !me,
  })
  const share = async (c: PublicGeneration) => {
    const url = `${window.location.origin}/gallery?id=${encodeURIComponent(c.id)}`
    try {
      if (navigator.share) await navigator.share({ title: 'Qwen Image Studio 作品', text: c.prompt, url })
      else {
        await navigator.clipboard.writeText(url)
        toast.success('已复制作品图片链接')
      }
    } catch {
      // user dismissed the share sheet, or the browser blocked the clipboard
    }
  }
  const pickScene = (sc: Scene) => {
    track('scene_click', '/', '', sc.key)
    toast.success(applyScene(sc))
    navigate('/create')
  }
  if (me) return <Navigate to="/create" replace />

  const gallery = (showcase.data?.items ?? []).slice(0, 5)
  // one large tile + four small ones fill a 4x2 block exactly; with fewer works fall back to a plain grid
  const bento = gallery.length >= 5

  return (
    <div className="@container h-full overflow-y-auto bg-muted/50 dark:bg-transparent">
      <div className="mx-auto max-w-6xl px-4 py-10 lg:py-16">
        <div className="grid grid-cols-1 gap-4 @4xl:grid-cols-4">
          <section className={cn(TILE, 'col-span-full flex flex-col items-center gap-5 px-6 py-12 text-center sm:py-16')}>
            <div aria-hidden className="pointer-events-none absolute -top-24 -left-20 size-72 rounded-full bg-brand-from/20 blur-3xl" />
            <div aria-hidden className="pointer-events-none absolute -right-20 -bottom-24 size-72 rounded-full bg-brand-to/20 blur-3xl" />
            <span className="relative inline-flex w-fit items-center gap-1.5 rounded-full border border-brand/30 bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
              <Sparkles aria-hidden className="size-3.5" />
              免费 · 无需注册即可使用
            </span>
            <h1 className="relative text-4xl font-bold tracking-tight text-balance sm:text-5xl">开始你的下一次创作</h1>
            <p className="relative max-w-prose text-pretty text-base leading-relaxed text-foreground/75 sm:text-lg sm:leading-8">
              Qwen Image Studio 是一款面向博主、营销人员、设计师、修图人员和小型团队的免费 AI 图片生成与编辑工具，既能文字生成图片，也能编辑已有图片，可用于快速制作视觉草稿。
            </p>
            <Link
              to="/create"
              onClick={() => track('cta_click', '/')}
              className="group relative isolate mt-1 inline-flex h-14 w-fit items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-brand-from via-brand-via to-brand-to px-8 text-lg font-semibold text-white shadow-lg shadow-brand/30 ring-1 ring-white/20 transition-all duration-300 outline-none hover:shadow-xl hover:shadow-brand/50 focus-visible:ring-4 focus-visible:ring-brand/50 active:scale-[0.98] motion-safe:hover:-translate-y-0.5"
            >
              <span
                aria-hidden
                className="absolute -inset-1 -z-10 rounded-full bg-gradient-to-r from-brand-from via-brand-via to-brand-to opacity-40 blur-xl transition-opacity duration-300 group-hover:opacity-70"
              />
              <span aria-hidden className="absolute inset-0 -z-10 overflow-hidden rounded-full">
                <span className="absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/30 to-transparent transition-transform duration-700 ease-out motion-safe:group-hover:translate-x-[400%]" />
              </span>
              <Wand2 aria-hidden className="size-5" />
              免费开始创作
              <ArrowRight aria-hidden className="size-5 transition-transform duration-300 group-hover:translate-x-1" />
            </Link>
          </section>

          <section className="col-span-full">
            {/* no visible title; the h2 keeps the h1 > h2 > h3 outline intact for screen readers */}
            <h2 className="sr-only">产品特点</h2>
            <ul className="grid gap-4 @xl:grid-cols-2 @4xl:grid-cols-4">
              {WHY.map(({ icon: Icon, title, desc }) => (
                <li key={title} className={cn(TILE, 'group', TILE_HOVER)}>
                  {/* oversized watermark icon, purely decorative */}
                  <Icon
                    aria-hidden
                    className="pointer-events-none absolute -right-5 -bottom-5 size-32 text-brand/[0.07] transition-transform duration-500 motion-safe:group-hover:-rotate-6 motion-safe:group-hover:scale-110"
                  />
                  <IconTile icon={Icon} className="relative size-12" />
                  <h3 className="relative mt-4 text-lg font-semibold">{title}</h3>
                  <p className="relative mt-2 text-sm leading-relaxed text-muted-foreground">{desc}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className={cn(TILE, 'col-span-full mt-6')}>
            <h2 className="text-xl font-bold tracking-tight">三步完成</h2>
            <ol className="mt-6 grid gap-8 @3xl:grid-cols-3 @3xl:gap-0">
              {STEPS.map(({ icon: Icon, title, desc }, i) => (
                <li key={title} className="@3xl:pr-8 @3xl:last:pr-0">
                  <div className="flex items-center gap-3">
                    {/* the <ol> already conveys the order, so the big numeral is decoration */}
                    <span aria-hidden className="font-mono text-4xl leading-none font-semibold text-brand/30">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    {i < STEPS.length - 1 && (
                      <span aria-hidden className="hidden h-px flex-1 bg-gradient-to-r from-brand/40 to-transparent @3xl:block" />
                    )}
                  </div>
                  <h3 className="mt-3 flex items-center gap-2 text-base font-semibold">
                    <Icon aria-hidden className="size-5 shrink-0 text-brand" />
                    {title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{desc}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className={cn(TILE, 'col-span-full mt-6')}>
            <h2 className="text-xl font-bold tracking-tight">适用场景</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">选择一个场景，自动填入提示词模板</p>
            <div className="mt-6 space-y-7">
              <SceneGroup title="文字直接生成" badge="无需上传图片" scenes={TEXT_SCENES} onPick={pickScene} featured />
              <SceneGroup title="编辑已有图片" badge="需上传图片" scenes={EDIT_SCENES} onPick={pickScene} />
            </div>
          </section>

          {gallery.length > 0 && (
            <section className="col-span-full mt-6 flex flex-col gap-5">
              <SectionHeader
                title="作品展示"
                action={
                  <Link
                    to="/gallery"
                    className="group inline-flex items-center gap-1.5 rounded-full border bg-card px-5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:border-brand/50 hover:text-brand focus-visible:ring-4 focus-visible:ring-brand/40 focus-visible:outline-none"
                  >
                    查看全部作品
                    <ArrowRight aria-hidden className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
                  </Link>
                }
              />
              <div className="grid grid-cols-2 gap-4 @4xl:grid-cols-4">
                {gallery.map((c, i) => {
                  const big = bento && i === 0
                  return (
                    <WorkTile
                      key={c.id}
                      c={c}
                      onShare={share}
                      large={big}
                      className={cn('aspect-square', big && 'col-span-2 @4xl:row-span-2 @4xl:aspect-auto')}
                    />
                  )
                })}
              </div>
            </section>
          )}

          <section className="col-span-full mt-6 rounded-3xl border bg-gradient-to-br from-brand-from/[0.05] to-brand-to/[0.05] p-6 sm:p-8">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Info aria-hidden className="size-5 text-brand" />
              使用须知
            </h2>
            <ul className="mt-4 grid gap-4 @2xl:grid-cols-2">
              {NOTICES.map(({ icon: Icon, text, warn }) => (
                <li key={text} className="flex items-start gap-3">
                  <span
                    className={cn(
                      'flex size-9 shrink-0 items-center justify-center rounded-lg',
                      warn ? 'bg-amber-500/15 text-amber-800 dark:text-amber-400' : 'bg-brand/10 text-brand',
                    )}
                  >
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <span className="text-sm leading-relaxed text-muted-foreground">{text}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}
