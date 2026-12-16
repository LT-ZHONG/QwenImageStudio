export type TaskStatus =
  | 'queued'
  | 'submitting'
  | 'running'
  | 'cancelling'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

export const TERMINAL: TaskStatus[] = ['succeeded', 'failed', 'cancelled']
export const isTerminal = (s: TaskStatus) => TERMINAL.includes(s)

export interface Upload {
  id: string
  original_name: string
  mime_type: string
  size_bytes: number
  width: number
  height: number
  created_at: string
  url: string
  thumbnail_url: string
}

export interface ImageAsset {
  id: string
  task_id: string
  width: number
  height: number
  size_bytes: number
  format: string
  created_at: string
  url: string
  thumbnail_url: string
}

export interface GenerationParams {
  seed: number
  steps: number
  cfg: number
  denoise: number
  resolution: number
  seed_mode: 'random' | 'fixed'
  /** text-to-image tasks only */
  aspect_ratio?: string | null
}

export interface User {
  id: string
  username: string
  role: 'user' | 'admin'
  created_at: string
}

/** What visitors get for a showcase case: no owner, no original filename, only the clean original. */
export interface PublicUpload {
  id: string
  width: number
  height: number
  url: string
  thumbnail_url: string
}

export interface AnalyticsSummary {
  days: number
  totals: {
    visitors: number
    home_visitors: number
    page_views: number
    cta_visitors: number
    cta_clicks: number
    scene_visitors: number
    scene_clicks: number
    start_visitors: number
  }
  daily: { date: string; visitors: number; page_views: number; cta_visitors: number; cta_clicks: number }[]
  scenes: { scene: string; visitors: number; clicks: number }[]
  top_referrers: [string, number][]
}

export type FeedbackKind = 'bug' | 'suggestion' | 'other'

export interface FeedbackItem {
  id: number
  kind: FeedbackKind
  body: string
  contact: string
  path: string
  user_agent: string
  context: string
  /** "user:<name>" once the reporter was signed in, else "guest" / "anonymous" */
  actor: string
  is_resolved: boolean
  created_at: string
}

export interface FeedbackCreate {
  kind: FeedbackKind
  body: string
  contact?: string
  path?: string
  /** what the report is about, e.g. a task id */
  context?: string
}

export interface PublicGeneration {
  id: string
  prompt: string
  negative_prompt: string
  model: string
  generation_params: GenerationParams
  published_at: string
  /** null for text-to-image works (nothing was uploaded) */
  source: PublicUpload | null
  images: ImageAsset[]
}

export interface Generation {
  id: string
  prompt_id: string | null
  /** null for text-to-image tasks */
  upload_id: string | null
  /** Clean original this version belongs to (== upload_id unless upload_id is a marked-up copy). */
  source_id: string | null
  prompt: string
  negative_prompt: string
  model: string
  generation_params: GenerationParams
  status: TaskStatus
  progress: number
  error_message: string | null
  is_public: boolean
  published_at: string | null
  created_at: string
  started_at: string | null
  completed_at: string | null
  upload: Upload | null
  source: Upload | null
  images: ImageAsset[]
}

export interface VersionGroup {
  /** the original's id, or the task's own id for a text-to-image task */
  source_id: string
  source: Upload | null
  version_count: number
  succeeded_count: number
  latest: Generation
  last_activity: string
}

export interface Page<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface ParamSpec {
  default?: number
  min?: number
  max?: number
  step?: number
}

export interface ModelsInfo {
  model: string
  files: Record<string, string>
  params: Record<'resolution' | 'steps' | 'cfg' | 'denoise' | 'seed', ParamSpec>
  /** text-to-image picture shapes, e.g. "16:9" */
  aspect_ratios: string[]
  default_aspect_ratio: string | null
}

export interface ComfyStatus {
  online: boolean
  url: string
  comfyui_version: string | null
  detail: string | null
}

export interface GenerationCreate {
  /** null = text-to-image (no input picture) */
  upload_id: string | null
  source_upload_id?: string | null
  prompt: string
  negative_prompt: string
  seed: number | null
  steps: number
  cfg: number
  denoise: number
  resolution: number
  aspect_ratio?: string | null
}

export type ThemeSetting = 'light' | 'dark' | 'system'

export interface DefaultParams {
  steps: number
  cfg: number
  denoise: number
  resolution: number
  seed_mode: 'random' | 'fixed'
}

export interface Settings {
  theme: ThemeSetting
  default_params: DefaultParams
}

export interface QueueStatus {
  waiting: number
  running: number
  limit: number
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const BASE = '/api/v1'

let onUnauthorized: (() => void) | null = null
/** Called when a signed-in-only endpoint answers 401 (session expired or revoked). */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn
}

function detailToMessage(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((d: { loc?: unknown[]; msg?: string }) => `${(d.loc ?? []).slice(1).join('.')}: ${d.msg}`)
      .join('；')
  }
  return '请求失败'
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE + path, init)
  } catch {
    throw new ApiError(0, '无法连接后端服务')
  }
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`
    try {
      msg = detailToMessage((await res.json()).detail)
    } catch {
      /* non-JSON error body */
    }
    // /auth/* uses 401 for "wrong password", which the login form shows itself
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized?.()
    throw new ApiError(res.status, msg)
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
})

const qs = (params: object) => {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && q.set(k, String(v)))
  return q.toString()
}

export const api = {
  me: () => request<User | null>('/auth/me'),
  login: (username: string, password: string) => request<User>('/auth/login', json('POST', { username, password })),
  register: (username: string, password: string) =>
    request<User>('/auth/register', json('POST', { username, password })),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  changePassword: (old_password: string, new_password: string) =>
    request<void>('/auth/password', json('POST', { old_password, new_password })),

  listPublic: (params: { limit?: number; offset?: number; q?: string } = {}) =>
    request<Page<PublicGeneration>>(`/public/generations?${qs(params)}`),
  analytics: (days: number) =>
    request<AnalyticsSummary>(`/admin/analytics?${qs({ days, tz_offset: -new Date().getTimezoneOffset() })}`),
  getPublic: (id: string) => request<PublicGeneration>(`/public/generations/${encodeURIComponent(id)}`),
  setPublic: (id: string, is_public: boolean) =>
    request<Generation>(`/admin/generations/${id}/public`, json('PUT', { is_public })),
  /** admin moderation: delete a public case (and its files) */
  takedown: (id: string) => request<void>(`/admin/generations/${id}`, { method: 'DELETE' }),
  /** admin moderation: delete several public cases in one request; skipped ids are returned, not failed */
  takedownMany: (ids: string[]) =>
    request<{ deleted: string[]; skipped: string[] }>('/admin/generations', json('DELETE', ids)),

  comfyStatus: () => request<ComfyStatus>('/comfyui/status'),
  models: () => request<ModelsInfo>('/models'),

  uploadImage: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<Upload>('/uploads', { method: 'POST', body: form })
  },
  getUpload: (id: string) => request<Upload>(`/uploads/${id}`),
  deleteUpload: (id: string) => request<void>(`/uploads/${id}`, { method: 'DELETE' }),

  createGeneration: (body: GenerationCreate) => request<Generation>('/generations', json('POST', body)),
  listGenerations: (params: { limit?: number; offset?: number; q?: string; status?: TaskStatus; source_id?: string } = {}) => {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)))
    return request<Page<Generation>>(`/generations?${qs}`)
  },
  queueStatus: () => request<QueueStatus>('/generations/queue'),
  listGroups: (params: { limit?: number; offset?: number; q?: string; status?: TaskStatus } = {}) => {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)))
    return request<Page<VersionGroup>>(`/generations/groups?${qs}`)
  },
  getGeneration: (id: string) => request<Generation>(`/generations/${id}`),
  deleteGeneration: (id: string) => request<void>(`/generations/${id}`, { method: 'DELETE' }),
  getSettings: () => request<Settings>('/settings'),
  updateSettings: (patch: Partial<Settings>) => request<Settings>('/settings', json('PUT', patch)),
  cancelGeneration: (id: string) => request<Generation>(`/generations/${id}/cancel`, { method: 'POST' }),
  retryGeneration: (id: string) => request<Generation>(`/generations/${id}/retry`, json('POST', {})),

  sendFeedback: (body: FeedbackCreate) => request<void>('/feedback', json('POST', body)),
  listFeedback: (includeResolved = false) =>
    request<FeedbackItem[]>(`/admin/feedback?${qs({ include_resolved: includeResolved })}`),
  resolveFeedback: (id: number, isResolved = true) =>
    request<FeedbackItem>(`/admin/feedback/${id}?${qs({ is_resolved: isResolved })}`, { method: 'PUT' }),
  deleteFeedback: (id: number) => request<void>(`/admin/feedback/${id}`, { method: 'DELETE' }),
}

export function generationWsUrl(taskId: string): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}${BASE}/ws/generations/${taskId}`
}
