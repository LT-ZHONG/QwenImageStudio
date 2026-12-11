import { Link, Navigate, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BadgeCheck, ChevronRight, Download, Image as ImageIcon, ImageUp, Package, Palette, PenLine, Share2, Sparkles, SquareSplitHorizontal, UserCheck, Wand2, type LucideIcon } from 'lucide-react'
import { useMe } from '@/hooks/useAuth'
import { api, type PublicGeneration } from '@/lib/api'
import { track } from '@/lib/analytics'
import { SCENES, type Scene } from '@/lib/scenes'
import { useApp } from '@/store/app'

function SectionTitle({ children }: { children: string }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{children}</h2>
      <span className="h-1 w-12 rounded-full bg-primary" />
    </div>
  )
}

const SCENE_ICONS: Record<string, LucideIcon> = {
  edit: ImageIcon,
  blog: PenLine,
  social: Share2,
  concept: Palette,
  mockup: Package,
}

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
  const items = showcase.data?.items ?? []

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-14 px-4 py-10 lg:py-16">
        <section className="flex flex-col items-center gap-6 text-center">
          <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">开始你的下一次创作</h1>
          <p className="max-w-2xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg sm:leading-8">
            Qwen Image Studio 是一款面向博主、营销人员、设计师、修图人员和小型团队的免费 AI 图片编辑工具，可用于快速制作视觉草稿。
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              to="/create"
              onClick={() => track('cta_click', '/')}
              className="group relative isolate inline-flex h-16 items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-violet-600 via-indigo-500 to-sky-500 px-12 text-xl font-semibold text-white shadow-lg shadow-indigo-500/30 ring-1 ring-white/20 transition-all duration-300 outline-none hover:-translate-y-0.5 hover:shadow-xl hover:shadow-indigo-500/50 focus-visible:ring-4 focus-visible:ring-indigo-400/50 active:translate-y-0 active:scale-[0.98]"
            >
              <span
                aria-hidden
                className="absolute -inset-1 -z-10 rounded-full bg-gradient-to-r from-violet-500 via-indigo-400 to-sky-400 opacity-40 blur-xl transition-opacity duration-300 group-hover:opacity-70"
              />
              <span aria-hidden className="absolute inset-0 -z-10 overflow-hidden rounded-full">
                <span className="absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/30 to-transparent transition-transform duration-700 ease-out motion-safe:group-hover:translate-x-[400%]" />
              </span>
              <Wand2 className="size-6" />
              免费开始创作
              <ArrowRight className="size-6 transition-transform duration-300 group-hover:translate-x-1" />
            </Link>
          </div>
        </section>

        <section className="flex flex-col items-center gap-5 text-center">
          <SectionTitle>适用场景</SectionTitle>
          <p className="-mt-2 text-sm text-muted-foreground">选择一个场景，自动填入提示词模板</p>
          {/* flex-wrap + justify-center keeps the odd last row centered (5 items never fill a 2- or 3-column grid) */}
          <ul className="flex w-full max-w-4xl flex-wrap justify-center gap-3">
            {SCENES.map((sc) => {
              const Icon = SCENE_ICONS[sc.key]
              return (
                <li key={sc.key} className="flex w-[calc(50%-0.375rem)] sm:w-[calc(33.333%-0.5rem)] lg:w-[calc(20%-0.6rem)]">
                  <button
                    type="button"
                    onClick={() => pickScene(sc)}
                    className="group relative flex w-full cursor-pointer flex-col items-center gap-2 overflow-hidden rounded-2xl border bg-card px-3 py-6 text-sm transition-all duration-300 outline-none hover:border-indigo-400/50 hover:shadow-lg hover:shadow-indigo-500/10 focus-visible:border-indigo-400 focus-visible:ring-4 focus-visible:ring-indigo-400/40 motion-safe:hover:-translate-y-0.5"
                  >
                    <ArrowRight
                      aria-hidden
                      className="absolute top-3 right-3 size-4 text-indigo-400 opacity-0 transition-all duration-300 group-hover:opacity-100 group-focus-visible:opacity-100 motion-safe:-translate-x-1 motion-safe:group-hover:translate-x-0 motion-safe:group-focus-visible:translate-x-0"
                    />
                    <span className="flex size-12 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-indigo-500 to-sky-500 text-white shadow-md shadow-indigo-500/30 ring-1 ring-white/20 transition-transform duration-300 motion-safe:group-hover:scale-105">
                      <Icon aria-hidden className="size-6" />
                    </span>
                    <span className="mt-1 font-semibold">{sc.label}</span>
                    <span className="text-xs leading-snug text-muted-foreground">{sc.hint}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        {items.length > 0 && (
          <section className="flex flex-col gap-4 text-center">
            <SectionTitle>作品展示</SectionTitle>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {items.map((c) => (
                <div key={c.id} className="group relative overflow-hidden rounded-xl transition-shadow duration-300 hover:shadow-xl">
                  <Link to={`/gallery?id=${encodeURIComponent(c.id)}`} className="block">
                    <div className="relative aspect-square overflow-hidden rounded-xl">
                      <img
                        src={c.images[0].thumbnail_url}
                        alt="生成结果"
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <img
                        src={c.source.thumbnail_url}
                        alt="原图"
                        loading="lazy"
                        className="absolute bottom-2 left-2 size-14 rounded-lg border-2 border-white object-cover shadow transition-transform duration-300 group-hover:scale-110"
                      />
                    </div>
                    <p className="line-clamp-2 p-3 text-sm transition-colors group-hover:text-primary">{c.prompt}</p>
                  </Link>
                  <button
                    type="button"
                    title="分享作品"
                    aria-label="分享作品"
                    onClick={() => share(c)}
                    className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-black/60"
                  >
                    <Share2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
            <Link to="/gallery" className="text-sm text-muted-foreground hover:text-foreground">
              查看全部 →
            </Link>
          </section>
        )}

        <section className="flex flex-col gap-4 text-center">
          <SectionTitle>三步完成</SectionTitle>
          <ol className="grid gap-8 text-center sm:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, desc }, i) => (
              <li
                key={title}
                className="group relative flex flex-col items-center rounded-2xl border bg-card p-6 transition-all duration-300 hover:border-indigo-400/50 hover:shadow-lg hover:shadow-indigo-500/10 motion-safe:hover:-translate-y-0.5"
              >
                {/* oversized step number, purely decorative: the <ol> already conveys the order */}
                <span
                  aria-hidden
                  className="pointer-events-none absolute top-3 right-4 font-mono text-5xl leading-none font-bold text-indigo-500/[0.08] select-none dark:text-indigo-400/15"
                >
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="relative flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 via-indigo-500 to-sky-500 text-white shadow-md shadow-indigo-500/30 ring-1 ring-white/20 transition-transform duration-300 motion-safe:group-hover:scale-105">
                  <Icon aria-hidden className="size-7" />
                </div>
                <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{desc}</p>
                {i < STEPS.length - 1 && (
                  <ChevronRight
                    aria-hidden
                    className="absolute bottom-[-1.75rem] left-1/2 size-6 -translate-x-1/2 rotate-90 text-indigo-400 sm:top-10 sm:right-[-1.75rem] sm:bottom-auto sm:left-auto sm:translate-x-0 sm:rotate-0"
                  />
                )}
              </li>
            ))}
          </ol>
        </section>

        <section className="flex flex-col gap-4 text-center">
          <SectionTitle>为什么选择我们的 AI 图片生成器</SectionTitle>
          <div className="mx-auto grid w-full max-w-3xl gap-4 sm:grid-cols-2">
            {WHY.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="group relative overflow-hidden rounded-2xl border bg-card p-6 text-left transition-all duration-300 hover:border-indigo-400/50 hover:shadow-lg hover:shadow-indigo-500/10 motion-safe:hover:-translate-y-0.5"
              >
                {/* oversized watermark icon, purely decorative */}
                <Icon
                  aria-hidden
                  className="pointer-events-none absolute -right-5 -bottom-5 size-32 text-indigo-500/[0.06] transition-transform duration-500 dark:text-indigo-400/10 motion-safe:group-hover:-rotate-6 motion-safe:group-hover:scale-110"
                />
                <div className="relative flex size-12 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-indigo-500 to-sky-500 text-white shadow-md shadow-indigo-500/30 ring-1 ring-white/20">
                  <Icon aria-hidden className="size-6" />
                </div>
                <h3 className="relative mt-4 text-lg font-semibold">{title}</h3>
                <p className="relative mt-2 text-sm leading-relaxed text-muted-foreground">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border bg-muted/40 p-5 text-sm text-muted-foreground">
          <h2 className="mb-2 font-medium text-foreground">使用须知</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>未登录用户也可以直接创作，但作品（原图、提示词、结果）会自动公开展示。</li>
            <li>已登录用户可享受私有的创作历史。</li>
            <li>提示词、任务记录和生成图片将在 24 小时后被永久删除，请及时下载作品，勿提交机密或敏感信息。</li>
            <li>公开作品未经人工审核，请勿上传涉及他人隐私或违规的图片。</li>
          </ul>
        </section>
      </div>
    </div>
  )
}
