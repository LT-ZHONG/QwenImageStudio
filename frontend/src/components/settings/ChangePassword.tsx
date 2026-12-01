import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { validateNewPassword } from '@/lib/auth'

export function ChangePassword() {
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  const change = useMutation({
    mutationFn: () => api.changePassword(oldPw, newPw),
    onSuccess: () => {
      toast.success('密码已修改，其他设备上的登录已退出')
      setOldPw('')
      setNewPw('')
      setConfirm('')
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const err = validateNewPassword(oldPw, newPw, confirm)
    setProblem(err)
    if (!err) change.mutate()
  }

  const error = problem ?? (change.error as Error | null)?.message
  return (
    <form onSubmit={submit} className="max-w-sm space-y-3" noValidate>
      <div className="space-y-2">
        <Label htmlFor="old-password">当前密码</Label>
        <Input id="old-password" type="password" autoComplete="current-password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="new-password">新密码</Label>
        <Input
          id="new-password"
          type="password"
          autoComplete="new-password"
          placeholder="至少 8 位"
          value={newPw}
          onChange={(e) => setNewPw(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm-password">确认新密码</Label>
        <Input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={change.isPending}>
        {change.isPending && <Loader2 className="animate-spin" />} 修改密码
      </Button>
    </form>
  )
}
