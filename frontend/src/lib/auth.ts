/** Client-side mirror of the backend's credential rules (the server stays the authority). */
export const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/

export function validateCredentials(username: string, password: string, confirm?: string): string | null {
  if (!USERNAME_RE.test(username)) return '用户名需为 3–32 位字母、数字、下划线、点或连字符'
  if (password.length < 8) return '密码至少 8 位'
  if (password.length > 128) return '密码最长 128 位'
  if (confirm !== undefined && confirm !== password) return '两次输入的密码不一致'
  return null
}

/** Only follow in-app paths after login, never a URL someone smuggled into the query/state. */
export function safeRedirect(from: unknown): string {
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/login') && !from.startsWith('/register')
    ? from
    : '/'
}
