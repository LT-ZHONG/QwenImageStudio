import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import type { User } from './api'
import { ME_KEY, replaceSessionCache } from './session'

const alice: User = { id: '1', username: 'alice', role: 'admin', created_at: '2026-01-01T00:00:00Z' }

function watchMe(qc: QueryClient) {
  const obs = new QueryObserver<User | null>(qc, { queryKey: ME_KEY, queryFn: async () => null, staleTime: Infinity })
  const unsubscribe = obs.subscribe(() => {})
  return { obs, unsubscribe }
}

describe('replaceSessionCache', () => {
  it('an already-mounted subscriber sees the new user (regression: index route kept redirecting to /gallery)', () => {
    const qc = new QueryClient()
    qc.setQueryData(ME_KEY, null) // visitor
    const { obs, unsubscribe } = watchMe(qc) // e.g. the router, mounted before login
    expect(obs.getCurrentResult().data).toBeNull()

    replaceSessionCache(qc, alice)

    expect(obs.getCurrentResult().data).toEqual(alice)
    unsubscribe()
  })

  it('and sees the visitor again after logout', () => {
    const qc = new QueryClient()
    qc.setQueryData(ME_KEY, alice)
    const { obs, unsubscribe } = watchMe(qc)
    replaceSessionCache(qc, null)
    expect(obs.getCurrentResult().data).toBeNull()
    unsubscribe()
  })

  it("drops the previous account's data but keeps what is not account-specific", () => {
    const qc = new QueryClient()
    qc.setQueryData(['generations', 'history'], { items: ['private'] })
    qc.setQueryData(['generation', 'abc'], { id: 'abc' })
    qc.setQueryData(['settings'], { theme: 'dark' })
    qc.setQueryData(['public', ''], { items: ['showcase'] })
    qc.setQueryData(['models'], { model: 'm' })

    replaceSessionCache(qc, alice)

    expect(qc.getQueryData(['generations', 'history'])).toBeUndefined()
    expect(qc.getQueryData(['generation', 'abc'])).toBeUndefined()
    expect(qc.getQueryData(['settings'])).toBeUndefined()
    expect(qc.getQueryData(['public', ''])).toBeDefined()
    expect(qc.getQueryData(['models'])).toBeDefined()
    expect(qc.getQueryData(ME_KEY)).toEqual(alice)
  })

  it('refetches models: the resolution ceiling depends on who asks (2K is login-only)', () => {
    const qc = new QueryClient()
    qc.setQueryData(['models'], { params: { resolution: { max: 1536 } } }) // what the visitor was served
    replaceSessionCache(qc, alice)
    expect(qc.getQueryState(['models'])?.isInvalidated).toBe(true)
  })
})
