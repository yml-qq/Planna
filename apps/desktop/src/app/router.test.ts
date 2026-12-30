// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { router } from './router'

describe('app router', () => {
  it('resolves the dedicated auth screen with login and register query modes', () => {
    const login = router.resolve('/auth')
    expect(login.name).toBe('auth')
    expect(login.matched[0]?.path).toBe('/auth')
    const register = router.resolve('/auth?mode=register')
    expect(register.name).toBe('auth')
    expect(register.query.mode).toBe('register')
  })
})
