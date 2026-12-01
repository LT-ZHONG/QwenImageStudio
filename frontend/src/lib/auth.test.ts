import { describe, expect, it } from 'vitest'
import { safeRedirect, validateCredentials } from './auth'

describe('validateCredentials', () => {
  it('accepts a normal pair', () => expect(validateCredentials('alice_1', 'longenough')).toBeNull())
  it('rejects short or odd usernames', () => {
    expect(validateCredentials('ab', 'longenough')).toMatch(/用户名/)
    expect(validateCredentials('a b c', 'longenough')).toMatch(/用户名/)
    expect(validateCredentials('x'.repeat(33), 'longenough')).toMatch(/用户名/)
  })
  it('enforces password length and confirmation', () => {
    expect(validateCredentials('alice', 'short')).toMatch(/8/)
    expect(validateCredentials('alice', 'x'.repeat(129))).toMatch(/128/)
    expect(validateCredentials('alice', 'longenough', 'different')).toMatch(/不一致/)
    expect(validateCredentials('alice', 'longenough', 'longenough')).toBeNull()
  })
})

describe('safeRedirect', () => {
  it('keeps in-app paths', () => expect(safeRedirect('/history')).toBe('/history'))
  it('refuses external / protocol-relative / auth-page targets', () => {
    for (const bad of ['https://evil.example', '//evil.example', 'history', '/login', '/register', undefined, 42])
      expect(safeRedirect(bad)).toBe('/')
  })
})
