import { describe, expect, it } from 'vitest'
import { HQ_RESOLUTION, hqSwitchState } from './SeedAndParams'

describe('hqSwitchState', () => {
  it('gives signed-in users the switch when the workflow reaches 2K', () => {
    expect(hqSwitchState(HQ_RESOLUTION, false)).toBe('available')
  })

  it('locks it for visitors, whatever ceiling the server reports or before it is known', () => {
    expect(hqSwitchState(HQ_RESOLUTION, true)).toBe('locked')
    expect(hqSwitchState(1536, true)).toBe('locked')
    expect(hqSwitchState(undefined, true)).toBe('locked')
  })

  it('hides it when the workflow itself tops out below 2K', () => {
    expect(hqSwitchState(1536, false)).toBe('hidden')
    expect(hqSwitchState(undefined, false)).toBe('available') // not known yet: don't flash-hide
  })
})
