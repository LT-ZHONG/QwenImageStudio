import { Link, Navigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Download, ImageUp, Wand2, type LucideIcon } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { useMe } from '@/hooks/useAuth'
import { api } from '@/lib/api'

const STEPS: { icon: LucideIcon; title: string; desc: string }[] = [
  { icon: ImageUp, title: '上传图片', desc: '选择一张要编辑的图片，可在图上涂抹标记要修改的区域。' },
  { icon: Wand2, title: '输入指令', desc: '用一句话描述想要的修改，实时查看生成进度。' },
  { icon: Download, title: '对比与下载', desc: '拖动滑块对比原图和结果，满意后下载。' },
]

/** Landing page for visitors; signed-in users go straight to the creation page. */
export default function HomePage() {
  const { data: me } = useMe()
  const showcase = useQuery({
    queryKey: ['public', 'home'],
    queryFn: () => api.listPublic({ limit: 6 }),
    enabled: !me,
  })
  if (me) return <Navigate to="/create" replace />
  const items = showcase.data?.items ?? []

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-14 px-4 py-10 lg:py-16">
        <section className="flex flex-col items-center gap-5 text-center">
          <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">用一句话编辑你的图片</h1>
          <p className="max-w-xl text-muted-foreground">
            Qwen Image Studio 基于 Qwen Image 的 AI 图片编辑工具：上传图片，描述修改，几十秒得到结果，并可与原图逐像素对比。
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/create" className={buttonVariants({ size: 'lg' })}>
              开始创作 <ArrowRight />
            </Link>
            <Link to="/register" className={buttonVariants({ size: 'lg', variant: 'outline' })}>
              注册账号
            </Link>
          </div>
          <p className="text-sm text-muted-foreground">
            已有账号？<Link to="/login" className="underline underline-offset-4">登录</Link>
          </p>
        </section>

        {items.length > 0 && (
          <section className="flex flex-col gap-4">
            <div className="flex items-end justify-between">
              <h2 className="text-xl font-semibold">作品展示</h2>
              <Link to="/gallery" className="text-sm text-muted-foreground hover:text-foreground">
                查看全部 →
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {items.map((c) => (
                <Link key={c.id} to="/gallery" className="group overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md">
                  <div className="relative aspect-square bg-muted/40">
                    <img src={c.images[0].thumbnail_url} alt="生成结果" loading="lazy" className="size-full object-cover" />
                    <img
                      src={c.source.thumbnail_url}
                      alt="原图"
                      loading="lazy"
                      className="absolute bottom-2 left-2 size-14 rounded-lg border-2 border-white object-cover shadow"
                    />
                  </div>
                  <p className="line-clamp-2 p-3 text-sm">{c.prompt}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold">三步完成</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, desc }, i) => (
              <div key={title} className="rounded-xl border bg-card p-5">
                <Icon className="mb-3 size-6 text-primary" />
                <h3 className="font-medium">
                  {i + 1}. {title}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border bg-muted/40 p-5 text-sm text-muted-foreground">
          <h2 className="mb-2 font-medium text-foreground">使用须知</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>未登录也可以直接创作，但作品（原图、提示词、结果）会自动公开展示，且无法自行删除。</li>
            <li>注册登录后拥有私有的创作历史；已完成的私有任务和图片会在 24 小时后自动永久删除。</li>
            <li>公开内容未经人工审核，请勿上传涉及他人隐私或违规的图片。</li>
          </ul>
        </section>
      </div>
    </div>
  )
}
