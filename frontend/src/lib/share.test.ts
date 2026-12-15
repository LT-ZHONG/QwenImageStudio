import { afterEach, describe, expect, it, vi } from 'vitest'
import { shareWork, workUrl } from './share'

const work = { id: 'abc123' }
const stubNav = (n: { share?: unknown; clipboard?: unknown }) => vi.stubGlobal('navigator', n)

afterEach(() => vi.unstubAllGlobals())

describe('workUrl', () => {
  it('points at the gallery entry for that work', () => {
    expect(workUrl('https://example.com', 'abc123')).toBe('https://example.com/gallery?id=abc123')
  })

  it('encodes ids so a stray character cannot break the link', () => {
    expect(workUrl('https://example.com', 'a b/c')).toBe('https://example.com/gallery?id=a%20b%2Fc')
  })
})

describe('shareWork', () => {
  it('uses the native share sheet when the browser has one, and copies nothing', async () => {
    const share = vi.fn(async () => {})
    const writeText = vi.fn()
    stubNav({ share, clipboard: { writeText } })
    expect(await shareWork(work, 'https://example.com')).toBe('shared')
    // the prompt must not travel with the link: it can be long personal text
    expect(share).toHaveBeenCalledWith({ title: 'Qwen Image Studio 作品', url: 'https://example.com/gallery?id=abc123' })
    expect(writeText).not.toHaveBeenCalled()
  })

  it('falls back to copying the link on browsers without a share sheet', async () => {
    const writeText = vi.fn(async () => {})
    stubNav({ clipboard: { writeText } })
    expect(await shareWork(work, 'https://example.com')).toBe('copied')
    expect(writeText).toHaveBeenCalledWith('https://example.com/gallery?id=abc123')
  })

  it('reports a dismissal instead of pretending the work was shared', async () => {
    stubNav({ share: vi.fn(async () => Promise.reject(new Error('AbortError'))) })
    expect(await shareWork(work, 'https://example.com')).toBe('dismissed')
  })

  it('reports failure when the clipboard is blocked (e.g. no user gesture)', async () => {
    stubNav({ clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('NotAllowedError'))) } })
    expect(await shareWork(work, 'https://example.com')).toBe('dismissed')
  })
})
