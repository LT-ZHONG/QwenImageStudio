import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { DefaultParams, Generation } from '@/lib/api'

export type ThemeMode = 'light' | 'dark' | 'system'

export const DEFAULT_PROMPT = '移除画面中的人物，保持背景环境、光照和构图自然一致。'

/** The seeded edit instruction means nothing without a picture, so a text-to-image request starts empty. */
export const promptFor = (prompt: string, hasImage: boolean) => (!hasImage && prompt === DEFAULT_PROMPT ? '' : prompt)

interface Draft {
  prompt: string
  negativePrompt: string
  seedMode: 'random' | 'fixed'
  seed: number
  steps: number
  cfg: number
  denoise: number
  resolution: number
  /** text-to-image only: the picture shape, e.g. "9:16" */
  aspectRatio: string
}

export type ReusableParams = Pick<Generation, 'prompt' | 'negative_prompt' | 'generation_params'>

interface AppState extends Draft {
  theme: ThemeMode
  sidebarCollapsed: boolean
  uploadId: string | null
  /** When uploadId is a marked-up copy, the clean original it was made from (for re-editing / clearing marks). */
  originalUploadId: string | null
  /** Colour names used by the marks on the current marked upload (for prompt wording). */
  markColors: string[]
  activeTaskId: string | null
  /** true once the server-side default params were copied into the draft (first run only) */
  defaultsApplied: boolean
  /** Height of the prompt box in px as dragged by the user; null = the default content-sized box. */
  promptHeight: number | null
  /**
   * Opens the feedback dialog. `context` (e.g. a task id) is attached to the report.
   * Not persisted: it is a transient UI request.
   */
  feedbackRequest: { context?: string } | null

  setDraft: (patch: Partial<Draft>) => void
  setTheme: (t: ThemeMode) => void
  toggleSidebar: () => void
  setUploadId: (id: string | null) => void
  setMarkedUpload: (markedId: string, originalId: string, colors?: string[]) => void
  clearMarks: () => void
  setActiveTaskId: (id: string | null) => void
  setPromptHeight: (h: number | null) => void
  /** Ask the layout to open the feedback dialog, carrying an optional context string. */
  requestFeedback: (context?: string) => void
  clearFeedback: () => void
  applyDefaults: (d: DefaultParams) => void
  /** Forget everything tied to the previous account (its upload / task ids would 404 for the next one). */
  resetSession: () => void
  /** Copy a past task's (or a showcase case's) prompt/params back into the creation form. */
  reuseParams: (g: ReusableParams, opts?: { keepSeed?: boolean }) => void
}

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      theme: 'system',
      sidebarCollapsed: false,
      uploadId: null,
      originalUploadId: null,
      markColors: ['红色'],
      activeTaskId: null,
      defaultsApplied: false,
      promptHeight: null,
      feedbackRequest: null,
      prompt: DEFAULT_PROMPT,
      negativePrompt: '',
      seedMode: 'random',
      seed: 0,
      steps: 25,
      cfg: 1,
      denoise: 1,
      resolution: 1024,
      aspectRatio: '9:16',

      setDraft: (patch) => set(patch),
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setUploadId: (uploadId) => set({ uploadId, originalUploadId: null }),
      setMarkedUpload: (uploadId, originalUploadId, colors) =>
        set({ uploadId, originalUploadId, markColors: colors?.length ? colors : ['红色'] }),
      clearMarks: () => set((s) => ({ uploadId: s.originalUploadId ?? s.uploadId, originalUploadId: null })),
      setActiveTaskId: (activeTaskId) => set({ activeTaskId }),
      setPromptHeight: (promptHeight) => set({ promptHeight }),
      requestFeedback: (context) => set({ feedbackRequest: { context } }),
      clearFeedback: () => set({ feedbackRequest: null }),
      resetSession: () =>
        set({ uploadId: null, originalUploadId: null, activeTaskId: null, defaultsApplied: false }),
      applyDefaults: (d) =>
        set({
          steps: d.steps,
          cfg: d.cfg,
          denoise: d.denoise,
          resolution: d.resolution,
          seedMode: d.seed_mode,
          defaultsApplied: true,
        }),
      reuseParams: (g, opts) =>
        set((s) => ({
          aspectRatio: g.generation_params.aspect_ratio ?? s.aspectRatio,
          prompt: g.prompt,
          negativePrompt: g.negative_prompt,
          steps: g.generation_params.steps,
          cfg: g.generation_params.cfg,
          denoise: g.generation_params.denoise,
          resolution: g.generation_params.resolution,
          ...(opts?.keepSeed
            ? { seedMode: 'fixed' as const, seed: g.generation_params.seed }
            : { seedMode: g.generation_params.seed_mode }),
        })),
    }),
    {
      name: 'qwen-image-studio',
      version: 2,
      // v1 visitors were all seeded by the old 2:3 default; move them to the new one.
      migrate: (state: unknown, version: number) =>
        version < 2 ? { ...(state as AppState), aspectRatio: '9:16' } : (state as AppState),
      partialize: (s) => ({ ...s, feedbackRequest: null }),
    },
  ),
)
