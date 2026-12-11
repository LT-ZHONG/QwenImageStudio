import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BrandMark } from '@/components/layout/BrandMark'
import { useLogin, useMe } from '@/hooks/useAuth'
import { safeRedirect, validateCredentials } from '@/lib/auth'

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const register = mode === 'register'
  const { data: me } = useMe()
  const loc = useLocation()
  const login = useLogin()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  // already signed in (or just did): go where we were headed
  if (me) return <Navigate to={safeRedirect((loc.state as { from?: string } | null)?.from)} replace />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const name = username.trim()
    // on login only emptiness is checked: accounts made under older rules must still get in
    const err = register ? validateCredentials(name, password, confirm) : !name || !password ? '请输入用户名和密码' : null
    setProblem(err)
    if (!err) login.mutate({ username: name, password, register })
  }

  const error = problem ?? (login.error as Error | null)?.message
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-xl border bg-card p-6 shadow-sm" noValidate>
        <div className="flex items-center gap-2">
          <BrandMark />
          <span className="font-semibold">Qwen Image Studio</span>
        </div>
        <h1 className="text-xl font-semibold">{register ? '创建账号' : '登录'}</h1>

        <div className="space-y-2">
          <Label htmlFor="username">用户名</Label>
          <Input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            autoFocus
            placeholder={register ? '3–32 位字母、数字、_ . -' : undefined}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">密码</Label>
          <Input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={register ? 'new-password' : 'current-password'}
            placeholder={register ? '至少 8 位' : undefined}
          />
        </div>
        {register && (
          <div className="space-y-2">
            <Label htmlFor="confirm">确认密码</Label>
            <Input
              id="confirm"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
            />
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={login.isPending}>
          {login.isPending && <Loader2 className="animate-spin" />} {register ? '注册' : '登录'}
        </Button>

        <div className="flex justify-between text-sm text-muted-foreground">
          {register ? (
            <Link to="/login" state={loc.state} className="hover:text-foreground">
              已有账号？去登录
            </Link>
          ) : (
            <Link to="/register" state={loc.state} className="hover:text-foreground">
              没有账号？去注册
            </Link>
          )}
          <Link to="/gallery" className="hover:text-foreground">
            先看看公开作品
          </Link>
        </div>
      </form>
    </div>
  )
}
