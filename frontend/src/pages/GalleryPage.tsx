import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Search, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { PublicDetail } from '@/components/gallery/PublicDetail'
import { DeleteConfirm } from '@/components/history/DeleteConfirm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useMe } from '@/hooks/useAuth'
import { useDebounce } from '@/hooks/useDebounce'
import { api, type PublicGeneration } from '@/lib/api'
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
  const select = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set('id', id)
    else next.delete('id')
    setParams(next, { replace: !id })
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

  return (
    <div className="mx-auto flex h-full max-w-7xl flex-col gap-4 overflow-y-auto p-4 lg:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-xl font-semibold">公开作品</h1>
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
            {items.map((c) => (
              <button
                key={c.id}
                onClick={() => select(c.id)}
                className="group overflow-hidden rounded-xl border bg-card text-left transition-shadow hover:shadow-md"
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
                </div>
                <p className="line-clamp-2 min-h-10 p-3 text-sm">{c.prompt}</p>
              </button>
            ))}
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
      />
      <DeleteConfirm
        open={!!removing}
        pending={takedown.isPending}
        onOpenChange={(o) => !o && setRemoving(null)}
        onConfirm={() => removing && takedown.mutate(removing)}
      />
    </div>
  )
}
