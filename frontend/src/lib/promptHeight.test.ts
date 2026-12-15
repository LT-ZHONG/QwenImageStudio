import { describe, expect, it } from 'vitest'
import {
  clampPromptHeight,
  draggedHeight,
  MAX_PROMPT_HEIGHT,
  MIN_PROMPT_HEIGHT,
  sanitizePromptHeight,
} from './promptHeight'

describe('clampPromptHeight', () => {
  it('keeps heights inside the box limits', () => {
    expect(clampPromptHeight(200, 800)).toBe(200)
    expect(clampPromptHeight(10, 800)).toBe(MIN_PROMPT_HEIGHT)
    expect(clampPromptHeight(5000, 1600)).toBe(MAX_PROMPT_HEIGHT) // even on a tall screen the box stops at 720
  })

  it('never takes more than 60% of a short viewport, so the generate button stays reachable', () => {
    expect(clampPromptHeight(720, 500)).toBe(300)
    expect(clampPromptHeight(720, 400)).toBe(240)
  })

  it('still honours the minimum once 60% of the viewport is smaller than it', () => {
    expect(clampPromptHeight(300, 100)).toBe(MIN_PROMPT_HEIGHT)
  })

  it('rounds fractional drag positions to whole pixels', () => {
    expect(clampPromptHeight(200.4, 800)).toBe(200)
    expect(clampPromptHeight(200.6, 800)).toBe(201)
  })
})

describe('draggedHeight', () => {
  it('moves by the drag distance and stops at the limits', () => {
    expect(draggedHeight(200, 50, 800)).toBe(250)
    expect(draggedHeight(200, -500, 800)).toBe(MIN_PROMPT_HEIGHT) // dragging up too far
    expect(draggedHeight(200, 5000, 1600)).toBe(MAX_PROMPT_HEIGHT) // dragging down too far
  })
})

describe('sanitizePromptHeight', () => {
  it('passes stored heights through the clamp', () => {
    expect(sanitizePromptHeight(240)).toBe(240)
    expect(sanitizePromptHeight(99999)).toBe(MAX_PROMPT_HEIGHT)
  })

  it('treats missing or broken stored values as "default height"', () => {
    for (const v of [null, undefined, 0, -10, NaN, Infinity, '300', {}]) expect(sanitizePromptHeight(v)).toBeNull()
  })
})
