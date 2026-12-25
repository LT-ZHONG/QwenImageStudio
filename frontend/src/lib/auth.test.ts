import { describe, expect, it } from 'vitest'
import { safeRedirect, validateCredentials, validateNewPassword } from './auth'

describe('validateNewPassword', () => {
  it('accepts a valid change', () => expect(validateNewPassword('old-password', 'new-password', 'new-password')).toBeNull())
  it('rejects the usual mistakes', () => {
    expect(validateNewPassword('', 'new-password', 'new-password')).toMatch(/当前密码/)
    expect(validateNewPassword('old-password', 'short', 'short')).toMatch(/8/)
    expect(validateNewPassword('old-password', 'x'.repeat(129), 'x'.repeat(129))).toMatch(/128/)
    expect(validateNewPassword('same-password', 'same-password', 'same-password')).toMatch(/相同/)
    expect(validateNewPassword('old-password', 'new-password', 'other-password')).toMatch(/不一致/)
  })
})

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
  it('keeps in-app paths', () => {
    expect(safeRedirect('/history')).toBe('/history')
    expect(safeRedirect('/')).toBe('/') // an explicit target is honoured, even the home page
  })
  it('refuses external / protocol-relative / auth-page targets and falls back to the creation page', () => {
    for (const bad of ['https://evil.example', '//evil.example', 'history', '/login', '/register', undefined, 42])
      expect(safeRedirect(bad)).toBe('/create')
  })
})
