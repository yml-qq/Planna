import { describe, expect, it } from 'vitest'
import {
  accountErrorText,
  cooldownLabel,
  formatDeviceTime,
  isValidEmail,
  platformLabel,
  validateEmailChange,
  validatePasswordChange,
  validatePasswordReset,
  validateRegistration
} from './auth'

describe('auth helpers', () => {
  it('validates registration fields and password confirmation', () => {
    const valid = {
      nickname: ' 小明 ',
      email: ' user@example.test ',
      password: 'strong-password-1',
      confirmPassword: 'strong-password-1',
      code: '123456'
    }
    expect(validateRegistration(valid)).toEqual({})
    expect(isValidEmail('user@example.test')).toBe(true)
    expect(isValidEmail('not-an-email')).toBe(false)

    const errors = validateRegistration({
      nickname: '',
      email: 'bad',
      password: 'short',
      confirmPassword: 'different',
      code: '12ab'
    })
    expect(errors.nickname).toBeTruthy()
    expect(errors.email).toBeTruthy()
    expect(errors.password).toBeTruthy()
    expect(errors.confirmPassword).toBe('两次输入的密码不一致')
    expect(errors.code).toBeTruthy()
  })

  it('validates password reset fields without a nickname', () => {
    const valid = {
      email: 'legacy@example.test',
      password: 'new-strong-password',
      confirmPassword: 'new-strong-password',
      code: '123456'
    }
    expect(validatePasswordReset(valid)).toEqual({})
    const errors = validatePasswordReset({
      email: 'bad',
      password: 'short',
      confirmPassword: 'other',
      code: '12ab'
    })
    expect(errors.email).toBeTruthy()
    expect(errors.password).toBeTruthy()
    expect(errors.confirmPassword).toBe('两次输入的密码不一致')
    expect(errors.code).toBeTruthy()
  })

  it('validates change-password fields', () => {
    expect(
      validatePasswordChange({
        currentPassword: 'old-password-123',
        newPassword: 'new-password-123',
        confirmPassword: 'new-password-123'
      })
    ).toEqual({})
    const errors = validatePasswordChange({
      currentPassword: '',
      newPassword: 'short',
      confirmPassword: 'other'
    })
    expect(errors.currentPassword).toBeTruthy()
    expect(errors.newPassword).toBeTruthy()
    expect(errors.confirmPassword).toBe('两次输入的新密码不一致')
    expect(
      validatePasswordChange({
        currentPassword: 'same-password-123',
        newPassword: 'same-password-123',
        confirmPassword: 'same-password-123'
      }).newPassword
    ).toBe('新密码不能与当前密码相同')
  })

  it('validates email change fields', () => {
    expect(
      validateEmailChange({
        newEmail: 'new@example.test',
        confirmEmail: ' NEW@example.test ',
        currentPassword: 'current-password',
        code: '123456'
      })
    ).toEqual({})
    const errors = validateEmailChange({
      newEmail: 'bad',
      confirmEmail: 'other@example.test',
      currentPassword: '',
      code: '12ab'
    })
    expect(errors.newEmail).toBeTruthy()
    expect(errors.confirmEmail).toBe('两次输入的新邮箱不一致')
    expect(errors.currentPassword).toBeTruthy()
    expect(errors.code).toBeTruthy()
  })

  it('maps account errors and formats cooldown/device labels', () => {
    expect(accountErrorText('INVALID_CREDENTIALS')).toContain('邮箱或密码')
    expect(accountErrorText('EMAIL_ALREADY_REGISTERED')).toContain('已注册')
    expect(accountErrorText('ACCOUNT_MISMATCH')).toContain('其他账号')
    expect(accountErrorText('INVALID_PASSWORD_RESET')).toContain('密码和验证码')
    expect(accountErrorText('INVALID_CURRENT_PASSWORD')).toContain('当前登录密码')
    expect(accountErrorText('EMAIL_UNAVAILABLE')).toContain('其他账号')
    expect(accountErrorText('UNKNOWN')).toContain('没有完成')
    expect(accountErrorText(null)).toBe('')
    expect(cooldownLabel(0)).toBe('获取验证码')
    expect(cooldownLabel(42)).toBe('重新获取 (42s)')
    expect(platformLabel('windows')).toBe('Windows')
    expect(platformLabel('macos')).toBe('macOS')
    expect(formatDeviceTime('not-a-date')).toBe('not-a-date')
    expect(formatDeviceTime('2026-12-26T12:00:00Z')).not.toBe('')
  })
})