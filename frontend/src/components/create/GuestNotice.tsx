import { Link } from 'react-router-dom'
import { Globe } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Shown to visitors on the create page. Everything a visitor creates is published, and they have no private
 * history, so they must knowingly agree before generating.
 */
export function GuestNotice({
  consent,
  onConsent,
  disabled,
}: {
  consent: boolean
  onConsent: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
      <p className="flex items-start gap-2">
        <Globe className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>
          未登录用户的所有作品都将成为<strong>公开作品</strong>：上传的原图、提示词和生成结果会展示给所有人，
          <strong>没有私有的创作历史</strong>，也无法自行删除。想保留私有记录，请先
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
