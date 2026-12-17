import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, Search, Sparkles, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { PublicDetail } from '@/components/gallery/PublicDetail'
import { DeleteConfirm } from '@/components/history/DeleteConfirm'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useMe } from '@/hooks/useAuth'
import { useDebounce } from '@/hooks/useDebounce'
import { api, type PublicGeneration } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApp } from '@/store/app'

const PAGE = 24

/** Public showcase: readable without an account. */
export default function GalleryPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { data: me } = useMe()
  const [search, setSearch] = useState('')
  const q = useDebounce(search.trim())
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('id')
  /** The selected work lives in the URL (?id=…), so a link can open it directly. */
  const select = (id: string | null, opts?: { replace?: boolean }) => {
    const next = new URLSearchParams(params)
    if (id) next.set('id', id)
    else next.delete('id')
    setParams(next, { replace: opts?.replace ?? !id })
  }

  const list = useInfiniteQuery({
    queryKey: ['public', q],
    queryFn: ({ pageParam }) => api.listPublic({ limit: PAGE, offset: pageParam, q }),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.offset + last.items.length < last.total ? last.offset + last.items.length : undefined),
  })
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  const listed = items.find((c) => c.id === selectedId) ?? null
  // deep link (?id=…): the work may be past the first page, so fetch it on its own
  const detail = useQuery({
    queryKey: ['public', 'detail', selectedId],
    queryFn: () => api.getPublic(selectedId!),
    enabled: !!selectedId && !listed,
    retry: false,
  })
  const selected = listed ?? detail.data ?? null

  // ← / → in the detail dialog walk the list. At the end of what is loaded, "next" fetches the next page first.
  const at = listed ? items.indexOf(listed) : -1
  const prevItem = at > 0 ? items[at - 1] : null
  const nextItem = at >= 0 && at < items.length - 1 ? items[at + 1] : null
  const [advancing, setAdvancing] = useState(false)
  const canLoadMore = at === items.length - 1 && !!list.hasNextPage
  const goNext = async () => {
    if (nextItem) return select(nextItem.id, { replace: true }) // browsing neighbours must not pile up history entries
    if (!canLoadMore || advancing) return
    setAdvancing(true)
    try {
      const r = await list.fetchNextPage()
      const all = r.data?.pages.flatMap((p) => p.items) ?? []
      const following = all[all.findIndex((c) => c.id === selectedId) + 1]
      if (following) select(following.id, { replace: true })
    } finally {
      setAdvancing(false)
    }
  }
  const gone = !!selectedId && detail.isError
  useEffect(() => {
    if (!gone) return
    toast.error('作品不存在或已下架')
    select(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone])

  const use = (c: PublicGeneration) => {
    useApp.getState().reuseParams(c) // the draft is stored locally; visitors can create too (once)
    toast.success('提示词已填入创作页，请上传你的图片')
    navigate('/create')
  }

  const isAdmin = me?.role === 'admin'
  const [removing, setRemoving] = useState<PublicGeneration | null>(null)
  // moderation: multi-select lives beside the single-case actions, and only admins ever see it
  const [picking, setPicking] = useState(false)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [confirmBulk, setConfirmBulk] = useState(false)
  const pick = (id: string) =>
    setChosen((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const leavePicking = () => {
    setPicking(false)
    setChosen(new Set())
  }
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['public'] })
    qc.invalidateQueries({ queryKey: ['generations'] })
  }
  const unpublish = useMutation({
    mutationFn: (c: PublicGeneration) => api.setPublic(c.id, false),
    onSuccess: () => {
      toast.success('已下架')
      select(null)
      refresh()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const takedown = useMutation({
    mutationFn: (c: PublicGeneration) => api.takedown(c.id),
    onSuccess: () => {
      toast.success('已删除')
      setRemoving(null)
      select(null)
      refresh()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const bulkTakedown = useMutation({
    mutationFn: (ids: string[]) => api.takedownMany(ids),
    onSuccess: (r) => {
      if (r.skipped.length) toast.warning(`已删除 ${r.deleted.length} 条，${r.skipped.length} 条已不在公开列表中`)
      else toast.success(`已删除 ${r.deleted.length} 条作品`)
      setConfirmBulk(false)
      leavePicking()
      select(null)
      refresh()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <div className="mx-auto flex h-full max-w-7xl flex-col gap-4 overflow-y-auto p-4 lg:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-xl font-semibold">公开作品</h1>
        {isAdmin && (
          <Button
            variant={picking ? 'default' : 'outline'}
            onClick={() => {
              if (picking) leavePicking()
              else {
                select(null) // the detail card would cover the grid while picking
                setPicking(true)
              }
            }}
          >
            {picking ? <X /> : <Trash2 />}
            {picking ? '取消多选' : '批量管理'}
          </Button>
        )}
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索提示词" className="pr-8 pl-8" />
          {search && (
            <button className="absolute top-2 right-2 text-muted-foreground" onClick={() => setSearch('')} aria-label="清除搜索">
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>

      {picking && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 text-sm">
          <p className="mr-auto text-muted-foreground">
            已选 <span className="font-medium text-foreground tabular-nums">{chosen.size}</span> 条 · 点击作品进行选择
          </p>
          <Button variant="ghost" size="sm" onClick={() => setChosen(new Set())} disabled={!chosen.size}>
            清空选择
          </Button>
          <Button variant="destructive" size="sm" onClick={() => setConfirmBulk(true)} disabled={!chosen.size || bulkTakedown.isPending}>
            <Trash2 /> 删除所选{chosen.size ? `（${chosen.size}）` : ''}
          </Button>
        </div>
      )}

      {list.isLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="size-8 animate-spin text-muted-foreground" />
        </div>
      ) : list.isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
          <p>加载失败：{(list.error as Error).message}</p>
          <Button variant="outline" onClick={() => list.refetch()}>
            重试
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-20 text-muted-foreground">
          <Sparkles className="size-10" />
          <p className="text-lg font-medium text-foreground">{q ? '没有符合条件的作品' : '还没有公开作品'}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {items.map((c) => {
              const selected = chosen.has(c.id)
              return (
                <button
                  key={c.id}
                  onClick={() => (picking ? pick(c.id) : select(c.id))}
                  aria-pressed={picking ? selected : undefined}
                  className={cn(
                    'group overflow-hidden rounded-xl border bg-card text-left transition-shadow hover:shadow-md',
                    picking && 'relative',
                    picking && selected && 'ring-2 ring-brand',
                  )}
                >
                  <div className="relative aspect-square bg-muted/40">
                    <img src={c.images[0].thumbnail_url} alt="生成结果" loading="lazy" className="size-full object-cover" />
                    {c.source && (
                      <img
                        src={c.source.thumbnail_url}
                        alt="原图"
                        loading="lazy"
                        className="absolute bottom-2 left-2 size-14 rounded-lg border-2 border-white object-cover shadow"
                      />
                    )}
                    {picking && (
                      <span
                        className={cn(
                          'absolute top-2 right-2 flex size-6 items-center justify-center rounded-full border text-white',
                          selected ? 'border-brand bg-brand' : 'border-white/80 bg-black/30',
                        )}
                      >
                        {selected ? <Check className="size-4" /> : null}
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 min-h-10 p-3 text-sm">{c.prompt}</p>
                </button>
              )
            })}
          </div>
          {list.hasNextPage && (
            <Button variant="outline" className="mx-auto" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
              {list.isFetchingNextPage && <Loader2 className="animate-spin" />} 加载更多
            </Button>
          )}
        </>
      )}

      <PublicDetail
        item={selected}
        onClose={() => select(null)}
        onUse={use}
        onUnpublish={isAdmin && !unpublish.isPending ? (c) => unpublish.mutate(c) : undefined}
        onRemove={isAdmin ? (c) => setRemoving(c) : undefined}
        onPrev={prevItem ? () => select(prevItem.id, { replace: true }) : undefined}
        onNext={nextItem || canLoadMore ? () => void goNext() : undefined}
      />
      <DeleteConfirm
        open={!!removing}
        pending={takedown.isPending}
        onOpenChange={(o) => !o && setRemoving(null)}
        onConfirm={() => removing && takedown.mutate(removing)}
      />
      <AlertDialog open={confirmBulk} onOpenChange={(o) => !o && !bulkTakedown.isPending && setConfirmBulk(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除选中的 {chosen.size} 条公开作品？</AlertDialogTitle>
            <AlertDialogDescription>
              将同时删除这些作品的生成图片文件；如果输入图片没有被其他记录使用，也会一并删除。此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkTakedown.isPending}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={bulkTakedown.isPending}
              onClick={() => bulkTakedown.mutate([...chosen])}
            >
              {bulkTakedown.isPending ? '删除中…' : '删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
