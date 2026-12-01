import { Link } from 'react-router-dom'
import { Globe, LogIn } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import type { GuestQuota } from '@/lib/api'
import { cn } from '@/lib/utils'

/**
 * Shown to visitors on the create page. A visitor's creation is published automatically, so they must
 * knowingly agree before spending it; once it is spent they are pointed to sign-up.
 */
export function GuestNotice({
  quota,
  consent,
  onConsent,
  disabled,
}: {
  quota: GuestQuota | undefined
  consent: boolean
  onConsent: (v: boolean) => void
  disabled?: boolean
}) {
  if (!quota) return null

  if (!quota.enabled || quota.exhausted) {
    return (
      <div className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm" role="status">
        <p>
          {quota.enabled
            ? '你的免费创作次数已用完，作品已展示在「公开作品」中。登录或注册后可继续创作，并保存自己的私有历史。'
            : '当前未开放免费体验，请登录或注册后使用。'}
        </p>
        <div className="flex gap-2">
          <Link to="/login" state={{ from: '/' }} className={buttonVariants({ size: 'sm' })}>
            <LogIn /> 登录
          </Link>
          <Link to="/register" state={{ from: '/' }} className={buttonVariants({ size: 'sm', variant: 'outline' })}>
            注册
          </Link>
        </div>
      </div>
    )
  }

  const left = quota.limit - quota.used
  return (
    <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
      <p className="flex items-start gap-2">
        <Globe className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>
          未登录可免费创作 <strong>{left}</strong> 次。上传的<strong>原图、提示词和生成结果会自动公开展示</strong>在「公开作品」，
          且无法自行删除。想保留私有记录，请先
          <Link to="/register" state={{ from: '/' }} className="mx-1 underline">
            注册
          </Link>
          或
          <Link to="/login" state={{ from: '/' }} className="mx-1 underline">
            登录
          </Link>
          。
        </span>
      </p>
      <label className={cn('flex cursor-pointer items-center gap-2', disabled && 'cursor-not-allowed opacity-60')}>
        <input
          type="checkbox"
          checked={consent}
          disabled={disabled}
          onChange={(e) => onConsent(e.target.checked)}
          className="size-4 accent-primary"
        />
        我已知晓，并同意公开展示
      </label>
    </div>
  )
}
