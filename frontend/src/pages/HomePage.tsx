import type { ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BadgeCheck, Clock, Download, Globe, ImageUp, Info, Lock, Share2, ShieldAlert, Sparkles, SquareSplitHorizontal, UserCheck, Wand2, type LucideIcon } from 'lucide-react'
import { useMe } from '@/hooks/useAuth'
import { api, type PublicGeneration } from '@/lib/api'
import { track } from '@/lib/analytics'
import { SCENES, SCENE_ICONS, type Scene } from '@/lib/scenes'
import { cn } from '@/lib/utils'
import { useApp } from '@/store/app'

/**
 * Bento layout. The page sits next to a 224px sidebar, so the columns are driven by container queries
 * (`@4xl:` etc. on the scroll wrapper) instead of viewport breakpoints.
 */
const TILE = 'relative overflow-hidden rounded-3xl border bg-card p-6'
const TILE_HOVER =
  'transition-all duration-300 hover:border-brand/50 hover:shadow-lg hover:shadow-brand/10 motion-safe:hover:-translate-y-0.5'

const WHY: { icon: LucideIcon; title: string; desc: string }[] = [
  { icon: BadgeCheck, title: '无水印', desc: '生成的图片干净无水印，下载后可直接用于博客、社交平台和设计稿。' },
  { icon: Sparkles, title: '自由创作', desc: '提交后立即开始生成，无需等待放行，想到什么就描述什么。' },
  { icon: UserCheck, title: '无需注册即可使用', desc: '不用注册账号，打开页面就能上传图片、开始创作。' },
  { icon: SquareSplitHorizontal, title: '原图与结果逐像素对比', desc: '拖动滑块即可对比原图与生成结果，每一处改动都一目了然。' },
]

const STEPS: { icon: LucideIcon; title: string; desc: string }[] = [
  { icon: ImageUp, title: '上传图片', desc: '选择一张要编辑的图片，可在图上涂抹标记要修改的区域。' },
  { icon: Wand2, title: '输入指令', desc: '用一句话描述想要的修改，实时查看生成进度。' },
  { icon: Download, title: '对比与下载', desc: '拖动滑块对比原图和结果，满意后下载。' },
]

/** `warn` marks the items users are most likely to regret skipping (public by default, auto-deletion, unmoderated). */
const NOTICES: { icon: LucideIcon; text: string; warn?: boolean }[] = [
  { icon: Globe, text: '未登录用户也可以直接创作，但作品（原图、提示词、结果）会自动公开展示。', warn: true },
  { icon: Lock, text: '已登录用户可享受私有的创作历史。' },
  { icon: Clock, text: '提示词、任务记录和生成图片将在 24 小时后被永久删除，请及时下载作品，勿提交机密或敏感信息。', warn: true },
  { icon: ShieldAlert, text: '公开作品未经人工审核，请勿上传涉及他人隐私或违规的图片。', warn: true },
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
          <div className={cn('relative shrink-0 overflow-hidden rounded-xl border-2 border-white shadow-lg', large ? 'size-20' : 'size-12')}>
            <img src={c.source.thumbnail_url} alt="原图" loading="lazy" className="size-full object-cover" />
            <span aria-hidden className="absolute inset-x-0 bottom-0 bg-black/60 text-center text-xs leading-4 text-white">
              原图
            </span>
          </div>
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

/** Stands in for the featured work while it loads (reserves the space) or when there are no public works yet. */
function FeaturedPlaceholder({ pending }: { pending: boolean }) {
  const size = 'aspect-[4/3] @4xl:aspect-auto'
  if (pending) return <div aria-hidden className={cn('rounded-3xl bg-muted motion-safe:animate-pulse', size)} />
  return (
    <div className={cn(TILE, 'flex flex-col items-center justify-center gap-3 text-center', size)}>
      <div aria-hidden className="pointer-events-none absolute -top-16 -left-16 size-56 rounded-full bg-brand-from/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -right-16 -bottom-16 size-56 rounded-full bg-brand-to/20 blur-3xl" />
      <IconTile icon={Sparkles} className="relative size-14" />
      <p className="relative text-lg font-semibold">上传图片，一句话描述修改</p>
      <p className="relative text-sm text-muted-foreground">几秒得到结果，并可与原图逐像素对比。</p>
    </div>
  )
}

/** Landing page for visitors; signed-in users go straight to the creation page. */
export default function HomePage() {
  const { data: me } = useMe()
  const navigate = useNavigate()
  const showcase = useQuery({
    queryKey: ['public', 'home'],
    queryFn: () => api.listPublic({ limit: 6 }),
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
    useApp.getState().setDraft({ prompt: sc.prompt })
    toast.success(`已填入「${sc.label}」提示词模板，请上传图片并补全“……”`)
    navigate('/create')
  }
  if (me) return <Navigate to="/create" replace />

  const [featured, ...rest] = showcase.data?.items ?? []
  const gallery = rest.slice(0, 5)
  // one large tile + four small ones fill a 4x2 block exactly; with fewer works fall back to a plain grid
  const bento = gallery.length >= 5

  return (
    <div className="@container h-full overflow-y-auto bg-muted/50 dark:bg-transparent">
      <div className="mx-auto max-w-6xl px-4 py-10 lg:py-16">
        <div className="grid grid-cols-1 gap-4 @4xl:grid-cols-4">
          <section className={cn(TILE, 'flex flex-col justify-center gap-5 p-8 sm:p-10 @4xl:col-span-2')}>
            <div aria-hidden className="pointer-events-none absolute -top-24 -left-20 size-72 rounded-full bg-brand-from/20 blur-3xl" />
            <div aria-hidden className="pointer-events-none absolute -right-20 -bottom-24 size-72 rounded-full bg-brand-to/20 blur-3xl" />
            <span className="relative inline-flex w-fit items-center gap-1.5 rounded-full border border-brand/30 bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
              <Sparkles aria-hidden className="size-3.5" />
              免费 · 无需注册即可使用
            </span>
            <h1 className="relative text-4xl font-bold tracking-tight text-balance sm:text-5xl">开始你的下一次创作</h1>
            <p className="relative max-w-prose text-pretty text-base leading-relaxed text-foreground/75 sm:text-lg sm:leading-8">
              Qwen Image Studio 是一款面向博主、营销人员、设计师、修图人员和小型团队的免费 AI 图片编辑工具，可用于快速制作视觉草稿。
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

          {featured ? (
            <WorkTile c={featured} onShare={share} large className="aspect-[4/3] @4xl:col-span-2 @4xl:aspect-auto" />
          ) : (
            <div className="@4xl:col-span-2">
              <FeaturedPlaceholder pending={showcase.isPending} />
            </div>
          )}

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

          <section className={cn(TILE, 'mt-6 flex flex-col @4xl:col-span-2')}>
            <h2 className="text-xl font-bold tracking-tight">三步完成</h2>
            <ol className="mt-5 flex flex-col">
              {STEPS.map(({ icon: Icon, title, desc }, i) => (
                <li key={title} className="flex gap-4 pb-6 last:pb-0">
                  <div className="flex flex-col items-center">
                    <IconTile icon={Icon} className="size-12" />
                    {i < STEPS.length - 1 && <span aria-hidden className="mt-2 w-px flex-1 bg-gradient-to-b from-brand/50 to-transparent" />}
                  </div>
                  <div className="min-w-0 pt-1">
                    <h3 className="flex items-center gap-2 text-base font-semibold">
                      {/* the <ol> already conveys the order */}
                      <span aria-hidden className="font-mono text-xs text-brand">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      {title}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className={cn(TILE, 'mt-6 flex flex-col @4xl:col-span-2')}>
            <h2 className="text-xl font-bold tracking-tight">适用场景</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">选择一个场景，自动填入提示词模板</p>
            <ul className="mt-5 flex flex-col gap-2">
              {SCENES.map((sc) => (
                <li key={sc.key}>
                  <button
                    type="button"
                    onClick={() => pickScene(sc)}
                    className="group flex w-full cursor-pointer items-center gap-3 rounded-2xl border bg-background/60 p-3 text-left transition-colors duration-200 outline-none hover:border-brand/50 hover:bg-brand/5 focus-visible:border-brand focus-visible:ring-4 focus-visible:ring-brand/40"
                  >
                    <IconTile icon={SCENE_ICONS[sc.key]} className="size-11" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{sc.label}</span>
                      <span className="block text-xs text-muted-foreground">{sc.hint}</span>
                    </span>
                    <ArrowRight
                      aria-hidden
                      className="size-4 shrink-0 text-muted-foreground transition-all duration-300 group-hover:text-brand motion-safe:group-hover:translate-x-1"
                    />
                  </button>
                </li>
              ))}
            </ul>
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
