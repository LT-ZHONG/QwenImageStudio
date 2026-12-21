import { beforeEach, describe, expect, it } from 'vitest'
import { useApp } from '@/store/app'
import { applyScene, SCENES, SCENE_ICONS } from './scenes'

const scene = (key: string) => SCENES.find((s) => s.key === key)!

describe('scenes', () => {
  beforeEach(() => useApp.setState({ uploadId: 'u1', originalUploadId: null, prompt: '', negativePrompt: 'old' }))

  it('has an icon for every scene and unique analytics keys (a-z, 0-9, -, _; max 32)', () => {
    for (const s of SCENES) expect(SCENE_ICONS[s.key], s.key).toBeDefined()
    expect(new Set(SCENES.map((s) => s.key)).size).toBe(SCENES.length)
    for (const s of SCENES) expect(s.key).toMatch(/^[a-z0-9_-]{1,32}$/)
  })

  it('offers at least two text-to-image starters', () =>
    expect(SCENES.filter((s) => s.needsImage === false).length).toBeGreaterThanOrEqual(2))

  it('the studio-portrait scene shows an image and fills both prompts', () => {
    const sc = scene('studio-portrait')
    expect(sc.image).toBe('/scenes/studio-portrait.webp')
    expect(sc.prompt).toContain('professional studio portrait')
    expect(sc.negativePrompt).toContain('cartoon')
  })

  it('an image-editing scene keeps the picture, fills prompt and negative prompt, and asks for one', () => {
    const msg = applyScene(scene('studio-portrait'))
    expect(useApp.getState().uploadId).toBe('u1')
    expect(useApp.getState().prompt).toBe(scene('studio-portrait').prompt)
    expect(useApp.getState().negativePrompt).toBe(scene('studio-portrait').negativePrompt)
    expect(msg).toContain('上传图片')
    expect(msg).not.toContain('请补全') // the portrait prompt is complete
  })

  it('a text-to-image scene detaches the picture and clears the previous negative prompt', () => {
    const msg = applyScene(scene('t2i-art'))
    expect(useApp.getState().uploadId).toBeNull()
    expect(useApp.getState().prompt).toBe(scene('t2i-art').prompt)
    expect(useApp.getState().negativePrompt).toBe('')
    expect(msg).toContain('无需上传图片')
    expect(msg).toContain('请补全')
  })
})
