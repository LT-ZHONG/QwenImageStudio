import { beforeEach, describe, expect, it } from 'vitest'
import { useApp } from '@/store/app'
import { applyScene, SCENES, SCENE_ICONS } from './scenes'

const scene = (key: string) => SCENES.find((s) => s.key === key)!

describe('scenes', () => {
  beforeEach(() => useApp.setState({ uploadId: 'u1', originalUploadId: null, prompt: '' }))

  it('has an icon for every scene and unique analytics keys (a-z, 0-9, -, _; max 32)', () => {
    for (const s of SCENES) expect(SCENE_ICONS[s.key], s.key).toBeDefined()
    expect(new Set(SCENES.map((s) => s.key)).size).toBe(SCENES.length)
    for (const s of SCENES) expect(s.key).toMatch(/^[a-z0-9_-]{1,32}$/)
  })

  it('offers at least two text-to-image starters', () =>
    expect(SCENES.filter((s) => s.needsImage === false).length).toBeGreaterThanOrEqual(2))

  it('an editing scene keeps the picture and asks for one', () => {
    const msg = applyScene(scene('edit'))
    expect(useApp.getState().uploadId).toBe('u1')
    expect(useApp.getState().prompt).toBe(scene('edit').prompt)
    expect(msg).toContain('上传图片')
  })

  it('a text-to-image scene detaches the picture so the request really is text-to-image', () => {
    const msg = applyScene(scene('t2i-art'))
    expect(useApp.getState().uploadId).toBeNull()
    expect(useApp.getState().prompt).toBe(scene('t2i-art').prompt)
    expect(msg).toContain('无需上传图片')
  })
})
